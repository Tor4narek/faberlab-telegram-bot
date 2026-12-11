import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { newDb } from 'pg-mem';
import { insertDraft, getDraft } from '../lib/db.mjs';
import { validateDraft } from '../lib/validation.mjs';
import { postHtml, captionLength } from '../lib/post.mjs';

const sample = {
  schema_version: 1,
  tool_name: 'Example AI',
  title: 'Новый поиск по документам',
  paragraphs: ['Example AI ищет ответы в документах компании.', 'Сотрудник поддержки быстрее находит пункт инструкции.'],
  source_url: 'https://example.com/news', action_url: 'https://example.com/demo', action_label: 'Посмотреть демо',
  tool_url: 'https://example.com/', cover_title: 'Поиск по документам', checked_at: '2026-12-11T09:00:00Z',
};

test('post has one protected footer and escaped dynamic text', () => {
  const data = validateDraft({ ...sample, title: '<Обновление>' });
  const html = postHtml(data);
  assert.match(html, /&lt;Обновление&gt;/);
  assert.equal((html.match(/#faber_технологии/g) ?? []).length, 1);
  assert.match(html, /https:\/\/t\.me\/faberlabteam/);
  assert.match(html, /faberlab@inbox\.ru/);
  assert.ok(captionLength(data) < 950);
});

test('caption rejects excess instead of truncating', () => {
  assert.throws(() => validateDraft({ ...sample, paragraphs: ['а'.repeat(600), 'б'.repeat(600)] }), /длиннее 950/);
});

test('idempotent insert creates one draft and one render job', async () => {
  const memory = newDb();
  memory.public.registerFunction({ name: 'now', returns: 'timestamptz', implementation: () => new Date() });
  const { Pool } = memory.adapters.createPg();
  const db = new Pool();
  const schema = await readFile(new URL('../db/schema.sql', import.meta.url), 'utf8');
  // pg-mem's ON CONFLICT + deferred visibility is incomplete for FK checks;
  // real PostgreSQL retains the foreign keys in db/schema.sql.
  await db.query(schema.replaceAll(' REFERENCES drafts(id)', ''));
  const payload = validateDraft(sample);
  const first = await insertDraft(db, 'example-ai:release-2026-12-11', payload);
  const second = await insertDraft(db, 'example-ai:release-2026-12-11', payload);
  assert.equal(first.created, true);
  assert.equal(second.created, false);
  assert.equal(first.row.id, second.row.id);
  assert.equal((await db.query('SELECT id FROM jobs')).rowCount, 1);
  assert.equal((await getDraft(db, first.row.id)).status, 'draft');
  const conflict = await insertDraft(db, 'example-ai:release-2026-12-11', { ...payload, title: 'Другое обновление' });
  assert.equal(conflict.conflict, true);
  await db.end();
});
