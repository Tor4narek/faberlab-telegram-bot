import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { newDb } from 'pg-mem';
import { makeHandler } from '../lib/http.mjs';

const sample = {
  schema_version: 1, tool_name: 'Example AI', title: 'Поиск по документам',
  paragraphs: ['Инструмент ищет ответы в документах компании.', 'Поддержка находит нужную инструкцию перед ответом клиенту.'],
  source_url: 'https://example.com/news', action_url: 'https://example.com/demo', action_label: 'Посмотреть демо',
  tool_url: 'https://example.com/', cover_title: 'Поиск по документам', checked_at: '2026-12-11T09:00:00Z',
};

async function setup() {
  const memory = newDb();
  memory.public.registerFunction({ name: 'now', returns: 'timestamptz', implementation: () => new Date() });
  const { Pool } = memory.adapters.createPg();
  const db = new Pool();
  const schema = await readFile(new URL('../db/schema.sql', import.meta.url), 'utf8');
  await db.query(schema.replaceAll(' REFERENCES drafts(id)', ''));
  process.env.DOT_INGEST_API_KEY = 'test-secret';
  return db;
}

async function invoke(handler, method, url, body, headers = {}) {
  let code, output, responseHeaders;
  await handler({ method, url, body, headers }, { writeHead(status, fields) { code = status; responseHeaders = fields; }, end(text) { output = JSON.parse(text); } });
  return { code, output, headers: responseHeaders };
}

test('Dot API creates, deduplicates, rejects changed body and protects lookup', async () => {
  const db = await setup();
  const started = [];
  const handler = makeHandler({ db, onDraftCreated: (id) => started.push(id) });
  const headers = { authorization: 'Bearer test-secret', 'idempotency-key': 'example:release:2026-12-11' };
  const denied = await invoke(handler, 'POST', '/api/drafts', sample, { 'idempotency-key': headers['idempotency-key'] });
  assert.equal(denied.code, 401);
  const first = await invoke(handler, 'POST', '/api/drafts', sample, headers);
  assert.equal(first.code, 201);
  assert.equal(started.length, 1);
  const second = await invoke(handler, 'POST', '/api/drafts', sample, headers);
  assert.equal(second.code, 200);
  assert.equal(second.output.id, first.output.id);
  assert.equal(second.output.deduplicated, true);
  assert.equal(started.length, 1);
  const conflict = await invoke(handler, 'POST', '/api/drafts', { ...sample, title: 'Другая новость' }, headers);
  assert.equal(conflict.code, 409);
  const lookup = await invoke(handler, 'GET', `/api/drafts/${first.output.id}`, undefined, headers);
  assert.equal(lookup.code, 200);
  assert.equal(lookup.output.status, 'draft');
  assert.equal((await db.query('SELECT id FROM drafts')).rowCount, 1);
  for (let i = 0; i < 57; i++) await invoke(handler, 'POST', '/api/drafts', sample, headers);
  const limited = await invoke(handler, 'POST', '/api/drafts', sample, headers);
  assert.equal(limited.code, 429);
  assert.ok(Number(limited.headers['Retry-After']) > 0);
  await db.end();
});

test('private test channel is discovered from a signed channel update', async () => {
  const db = await setup();
  process.env.TELEGRAM_WEBHOOK_SECRET = 'test-webhook-secret';
  process.env.INTERNAL_JOB_KEY = 'test-admin-secret';
  const handler = makeHandler({ db });
  const update = { update_id: 9001, channel_post: { message_id: 1, chat: { id: -1001234567890, type: 'channel', title: 'Private test' } } };
  const denied = await invoke(handler, 'POST', '/api/telegram/webhook', update);
  assert.equal(denied.code, 401);
  const accepted = await invoke(handler, 'POST', '/api/telegram/webhook', update, { 'x-telegram-bot-api-secret-token': 'test-webhook-secret' });
  assert.equal(accepted.code, 200);
  const list = await invoke(handler, 'POST', '/api/admin/discovered-chats', {}, { authorization: 'Bearer test-admin-secret' });
  assert.equal(list.code, 200);
  assert.equal(list.output.chats.length, 1);
  assert.equal(String(list.output.chats[0].chat_id), '-1001234567890');
  assert.equal(list.output.chats[0].title, 'Private test');
  await db.end();
});
