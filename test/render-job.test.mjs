import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { newDb } from 'pg-mem';
import { insertDraft, getDraft } from '../lib/db.mjs';
import { validateDraft } from '../lib/validation.mjs';
import { processRenderJob } from '../lib/jobs.mjs';

test('render job makes a branded fallback and stores Telegram file_id', async () => {
  const memory = newDb();
  memory.public.registerFunction({ name: 'now', returns: 'timestamptz', implementation: () => new Date() });
  const { Pool } = memory.adapters.createPg();
  const db = new Pool();
  const schema = await readFile(new URL('../db/schema.sql', import.meta.url), 'utf8');
  await db.query(schema.replaceAll(' REFERENCES drafts(id)', ''));
  const payload = validateDraft({
    schema_version: 1, tool_name: 'Example AI', title: 'Поиск по документам',
    paragraphs: ['Инструмент ищет ответы в документах компании.', 'Поддержка находит нужную инструкцию перед ответом клиенту.'],
    source_url: 'https://example.com/news', action_url: 'https://example.com/demo', action_label: 'Посмотреть демо',
    tool_url: 'https://example.com/', cover_title: 'Поиск по документам', checked_at: '2026-12-11T09:00:00Z',
  });
  const { row } = await insertDraft(db, 'example:release:render-test', payload);
  const jobId = (await db.query('SELECT id FROM jobs')).rows[0].id;
  process.env.TELEGRAM_BOT_TOKEN = 'fake-token';
  process.env.EDITOR_CHAT_ID = '-1001234567890';
  process.env.EDITOR_POSTS_TOPIC_ID = '78';
  process.env.ENABLE_AUTOMATIC_SCREENSHOTS = '0';
  const oldFetch = globalThis.fetch;
  const methods = [];
  globalThis.fetch = async (url, options) => {
    methods.push(url.split('/').at(-1));
    if (url.endsWith('/sendPhoto')) {
      assert.equal(options.body.get('chat_id'), '-1001234567890');
      assert.equal(options.body.get('message_thread_id'), '78');
      assert.equal(JSON.parse(options.body.get('reply_markup')).inline_keyboard[0][0].text, 'Открыть посты');
      const png = Buffer.from(await options.body.get('photo').arrayBuffer());
      assert.ok(png.length > 5000);
      assert.equal(png.readUInt32BE(16), 1200);
      assert.equal(png.readUInt32BE(20), 1000);
      return Response.json({ ok: true, result: { message_id: 20, photo: [{ file_id: 'photo-1' }] } });
    }
    return Response.json({ ok: true, result: { message_id: 21 } });
  };
  try {
    const result = await processRenderJob(db, jobId);
    assert.equal(result.fallback, true);
    const saved = await getDraft(db, row.id);
    assert.equal(saved.image_file_id, 'photo-1');
    assert.equal(saved.render_status, 'fallback');
    assert.deepEqual(methods, ['sendPhoto']);
    assert.equal((await processRenderJob(db, jobId)).skipped, true);
  } finally { globalThis.fetch = oldFetch; await db.end(); }
});
