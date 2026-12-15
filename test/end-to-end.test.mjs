import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { makeHandler } from '../lib/http.mjs';
import { processRenderJob } from '../lib/jobs.mjs';
import { getDraft } from '../lib/db.mjs';
import { handleTelegramUpdate } from '../lib/bot.mjs';

const adapter = (engine) => ({
  query: (sql, params) => engine.query(sql, params),
  connect: async () => ({ query: (sql, params) => engine.query(sql, params), release() {} }),
});

test('Dot request → cover → team edit → one channel publication', async () => {
  const engine = new PGlite();
  await engine.exec(await readFile(new URL('../db/schema.sql', import.meta.url), 'utf8'));
  const db = adapter(engine);
  Object.assign(process.env, {
    DOT_INGEST_API_KEY: 'test-ingest-key', TELEGRAM_BOT_TOKEN: 'fake-token', EDITOR_CHAT_ID: '-1001234567890',
    ALLOWED_USER_IDS: '11,22', TARGET_CHANNEL_ID: '@test_faberlab', ENABLE_AUTOMATIC_SCREENSHOTS: '0',
  });
  const calls = [];
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    const method = url.split('/').at(-1);
    const payload = options.body instanceof FormData ? { chat_id: options.body.get('chat_id'), caption: options.body.get('caption') } : JSON.parse(options.body);
    calls.push({ method, payload });
    if (method === 'sendPhoto' && options.body instanceof FormData) return Response.json({ ok: true, result: { message_id: 50, photo: [{ file_id: 'photo-from-cover' }] } });
    return Response.json({ ok: true, result: { message_id: method === 'sendPhoto' ? 77 : 55 } });
  };
  try {
    const handler = makeHandler({ db });
    const body = {
      schema_version: 1, tool_name: 'Example AI', title: 'Документы в одном поиске',
      paragraphs: ['Example AI ищет ответы в документах компании.', 'Поддержка находит нужную инструкцию перед ответом клиенту.'],
      source_url: 'https://example.com/news', action_url: 'https://example.com/demo', action_label: 'Посмотреть демо',
      tool_url: 'https://example.com/', cover_title: 'Поиск по документам', checked_at: '2026-12-11T09:00:00Z',
    };
    let status, response;
    await handler({ method: 'POST', url: '/api/drafts', body, headers: { authorization: 'Bearer test-ingest-key', 'idempotency-key': 'example:release:e2e' } }, { writeHead(code) { status = code; }, end(text) { response = JSON.parse(text); } });
    assert.equal(status, 201);
    const id = response.id;
    const jobId = (await db.query('SELECT id FROM jobs')).rows[0].id;
    assert.equal((await processRenderJob(db, jobId)).fallback, true);
    assert.equal((await getDraft(db, id)).image_file_id, 'photo-from-cover');
    await handleTelegramUpdate(db, { callback_query: { id: 'c1', from: { id: 11 }, message: { chat: { id: -1001234567890 } }, data: `edit:${id}:1` } });
    await handleTelegramUpdate(db, { message: { from: { id: 11 }, chat: { id: -1001234567890 }, reply_to_message: { message_id: 55 }, text: 'Обновлённый заголовок\n\nНовый первый абзац.\n\nКонкретный пример для поддержки.' } });
    assert.equal((await getDraft(db, id)).revision, 2);
    await handleTelegramUpdate(db, { callback_query: { id: 'c2', from: { id: 22 }, message: { chat: { id: -1001234567890 } }, data: `publish:${id}:2` } });
    assert.equal((await getDraft(db, id)).status, 'draft');
    await handleTelegramUpdate(db, { callback_query: { id: 'c3', from: { id: 22 }, message: { chat: { id: -1001234567890 } }, data: `sendpub:${id}:2` } });
    assert.equal((await getDraft(db, id)).status, 'published');
    assert.equal((await db.query("SELECT id FROM publications WHERE status='published'")).rows.length, 1);
    const channelSends = calls.filter((call) => call.method === 'sendPhoto' && call.payload.chat_id === '@test_faberlab');
    assert.equal(channelSends.length, 1);
    assert.match(channelSends[0].payload.caption, /Обновлённый заголовок/);
    assert.match(channelSends[0].payload.caption, /#faber_технологии/);
    assert.equal(channelSends[0].payload.reply_markup, undefined);
  } finally { globalThis.fetch = oldFetch; await engine.close(); }
});
