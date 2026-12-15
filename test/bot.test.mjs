import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { newDb } from 'pg-mem';
import { insertDraft, getDraft } from '../lib/db.mjs';
import { validateDraft } from '../lib/validation.mjs';
import { handleTelegramUpdate } from '../lib/bot.mjs';

async function setup() {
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
  const { row } = await insertDraft(db, 'example:release:bot-test', payload);
  await db.query("UPDATE drafts SET render_status='ready',image_file_id='photo-1',cover_revision=1 WHERE id=$1", [row.id]);
  process.env.TELEGRAM_BOT_TOKEN = 'fake-token';
  process.env.EDITOR_CHAT_ID = '-1001234567890';
  process.env.TARGET_CHANNEL_ID = '@faberlabteam';
  process.env.ALLOWED_USER_IDS = '11,22';
  return { db, id: row.id };
}

function callback(id, action, actor = 11, revision = 1, chat = -1001234567890) {
  return { callback_query: { id: 'callback-id', from: { id: actor }, message: { chat: { id: chat } }, data: `${action}:${id}:${revision}` } };
}

test('forum commands, edit prompts and confirmations stay in their topic', async () => {
  const { db, id } = await setup();
  const calls = [];
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    calls.push({ method: url.split('/').at(-1), payload: JSON.parse(options.body) });
    return Response.json({ ok: true, result: { message_id: 45 } });
  };
  const topic = { chat: { id: -1001234567890, is_forum: true }, message_thread_id: 123, is_topic_message: true };
  try {
    await handleTelegramUpdate(db, { message: { ...topic, from: { id: 11 }, text: '/drafts@faberlabbot' } });
    await handleTelegramUpdate(db, { message: { ...topic, from: { id: 11 }, text: '/settopic' } });
    assert.equal(Number((await db.query('SELECT topic_id FROM editor_topics')).rows[0].topic_id), 123);
    const edit = callback(id, 'title');
    Object.assign(edit.callback_query.message, topic);
    await handleTelegramUpdate(db, edit);
    await handleTelegramUpdate(db, { message: { ...topic, from: { id: 11 }, reply_to_message: { message_id: 45 }, text: 'Новый заголовок' } });
    const sends = calls.filter((call) => call.method === 'sendMessage' || call.method === 'sendPhoto');
    assert.ok(sends.length >= 5);
    for (const call of sends) assert.equal(call.payload.message_thread_id, 123);
    assert.equal(Number((await db.query('SELECT editor_thread_id FROM jobs WHERE input_revision=2')).rows[0].editor_thread_id), 123);
  } finally { globalThis.fetch = oldFetch; await db.end(); }
});

test('start menu and draft list show sections, date and cover readiness', async () => {
  const { db } = await setup();
  const calls = [];
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    calls.push({ method: url.split('/').at(-1), payload: JSON.parse(options.body) });
    return Response.json({ ok: true, result: { message_id: 45 } });
  };
  try {
    const message = (text) => ({ message: { from: { id: 11 }, chat: { id: -1001234567890 }, text } });
    await handleTelegramUpdate(db, message('/start'));
    await handleTelegramUpdate(db, message('/drafts@faberlabbot'));
    assert.equal(calls[0].payload.reply_markup.inline_keyboard[0][0].text, 'Черновики');
    assert.match(calls[1].payload.reply_markup.inline_keyboard[0][0].text, /Example AI · \d\d\.\d\d · готова/);
  } finally { globalThis.fetch = oldFetch; await db.end(); }
});

test('uncertain publications remain visible in their own list', async () => {
  const { db, id } = await setup();
  await db.query("UPDATE drafts SET status='publication_unknown' WHERE id=$1", [id]);
  const calls = [];
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    calls.push({ method: url.split('/').at(-1), payload: JSON.parse(options.body) });
    return Response.json({ ok: true, result: { message_id: 45 } });
  };
  try {
    await handleTelegramUpdate(db, { message: { from: { id: 11 }, chat: { id: -1001234567890 }, text: '/uncertain@faberlabbot' } });
    assert.match(calls[0].payload.text, /Проверить публикацию/);
    assert.match(calls[0].payload.reply_markup.inline_keyboard[0][0].callback_data, new RegExp(id));
  } finally { globalThis.fetch = oldFetch; await db.end(); }
});

test('only allowed team members can publish, and stale double-click sends once', async () => {
  const { db, id } = await setup();
  const calls = [];
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    const method = url.split('/').at(-1);
    calls.push({ method, payload: JSON.parse(options.body) });
    return Response.json({ ok: true, result: method === 'sendPhoto' ? { message_id: 44 } : { message_id: 45 } });
  };
  try {
    await handleTelegramUpdate(db, callback(id, 'publish', 999));
    await handleTelegramUpdate(db, callback(id, 'publish', 11, 1, -999));
    assert.equal(calls.length, 0);
    await handleTelegramUpdate(db, callback(id, 'publish', 11));
    await handleTelegramUpdate(db, callback(id, 'publish', 22));
    const channelSends = calls.filter((call) => call.method === 'sendPhoto' && call.payload.chat_id === '@faberlabteam');
    assert.equal(channelSends.length, 1);
    assert.equal(channelSends[0].payload.reply_markup, undefined);
    assert.equal((await getDraft(db, id)).status, 'published');
    assert.equal((await getDraft(db, id)).publication_message_id, 44);
  } finally { globalThis.fetch = oldFetch; await db.end(); }
});

test('uncertain Telegram result blocks automatic second publish', async () => {
  const { db, id } = await setup();
  const calls = [];
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const method = url.split('/').at(-1);
    calls.push(method);
    if (method === 'sendPhoto') throw new Error('network timeout');
    return Response.json({ ok: true, result: { message_id: 45 } });
  };
  try {
    await handleTelegramUpdate(db, callback(id, 'publish'));
    assert.equal((await getDraft(db, id)).status, 'publication_unknown');
    await handleTelegramUpdate(db, callback(id, 'publish'));
    assert.equal(calls.filter((method) => method === 'sendPhoto').length, 1);
  } finally { globalThis.fetch = oldFetch; await db.end(); }
});

test('editor can change cover title and replace image without stale job overwriting it', async () => {
  const { db, id } = await setup();
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async (url) => Response.json({ ok: true, result: { message_id: url.endsWith('/sendMessage') ? 45 : 46 } });
  try {
    await handleTelegramUpdate(db, callback(id, 'title'));
    await handleTelegramUpdate(db, { message: { from: { id: 11 }, chat: { id: -1001234567890 }, text: 'Случайная реплика' } });
    assert.equal((await getDraft(db, id)).revision, 1);
    await handleTelegramUpdate(db, { message: { from: { id: 11 }, chat: { id: -1001234567890 }, reply_to_message: { message_id: 45 }, text: 'Новый заголовок' } });
    let row = await getDraft(db, id);
    assert.equal(row.revision, 2);
    assert.equal(row.render_status, 'pending');
    assert.equal(row.image_file_id, null);
    assert.equal(row.payload.cover_title, 'Новый заголовок');
    await handleTelegramUpdate(db, callback(id, 'image', 22, 2));
    await handleTelegramUpdate(db, { message: { from: { id: 22 }, chat: { id: -1001234567890 }, reply_to_message: { message_id: 45 }, photo: [{ file_id: 'manual-photo' }] } });
    row = await getDraft(db, id);
    assert.equal(row.revision, 3);
    assert.equal(row.image_file_id, 'manual-photo');
    assert.equal(row.render_status, 'ready');
    assert.equal((await db.query('SELECT id FROM jobs WHERE input_revision=2')).rowCount, 1);
  } finally { globalThis.fetch = oldFetch; await db.end(); }
});

test('editor can change only the screenshot page and queue a new cover', async () => {
  const { db, id } = await setup();
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ ok: true, result: { message_id: 45 } });
  try {
    const before = await getDraft(db, id);
    await handleTelegramUpdate(db, callback(id, 'screen'));
    await handleTelegramUpdate(db, { message: { from: { id: 11 }, chat: { id: -1001234567890 }, reply_to_message: { message_id: 45 }, text: 'https://example.com/official-story' } });
    const after = await getDraft(db, id);
    assert.equal(after.payload.tool_url, 'https://example.com/official-story');
    assert.equal(after.payload.action_url, before.payload.action_url);
    assert.equal(after.revision, 2);
    assert.equal(after.render_status, 'pending');
    assert.equal(after.image_file_id, null);
    assert.equal((await db.query('SELECT id FROM jobs WHERE input_revision=2')).rowCount, 1);
  } finally { globalThis.fetch = oldFetch; await db.end(); }
});

test('unknown publication can be reconciled with channel link', async () => {
  const { db, id } = await setup();
  await db.query("UPDATE drafts SET status='publication_unknown' WHERE id=$1", [id]);
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async (url) => Response.json({ ok: true, result: { message_id: url.endsWith('/sendMessage') ? 45 : 46 } });
  try {
    await handleTelegramUpdate(db, callback(id, 'linkpub'));
    await handleTelegramUpdate(db, { message: { from: { id: 11 }, chat: { id: -1001234567890 }, reply_to_message: { message_id: 45 }, text: 'https://t.me/faberlabteam/123' } });
    const row = await getDraft(db, id);
    assert.equal(row.status, 'published');
    assert.equal(row.publication_message_id, 123);
  } finally { globalThis.fetch = oldFetch; await db.end(); }
});

test('private test channel uses its own post link for reconciliation', async () => {
  const { db, id } = await setup();
  process.env.TARGET_CHANNEL_ID = '-1005919215044';
  delete process.env.TARGET_CHANNEL_PUBLIC_URL;
  await db.query("UPDATE drafts SET status='publication_unknown' WHERE id=$1", [id]);
  const calls = [];
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    calls.push(JSON.parse(options.body));
    return Response.json({ ok: true, result: { message_id: 45 } });
  };
  try {
    await handleTelegramUpdate(db, callback(id, 'linkpub'));
    assert.match(calls[1].text, /t\.me\/c\/5919215044\/123/);
    await handleTelegramUpdate(db, { message: { from: { id: 11 }, chat: { id: -1001234567890 }, reply_to_message: { message_id: 45 }, text: 'https://t.me/c/5919215044/123' } });
    const row = await getDraft(db, id);
    assert.equal(row.status, 'published');
    assert.equal(row.publication_message_id, 123);
  } finally { globalThis.fetch = oldFetch; await db.end(); }
});

test('two editors share the queue and can archive and restore a draft', async () => {
  const { db, id } = await setup();
  const calls = [];
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    calls.push({ method: url.split('/').at(-1), payload: JSON.parse(options.body) });
    return Response.json({ ok: true, result: { message_id: 45 } });
  };
  try {
    await handleTelegramUpdate(db, { message: { from: { id: 11 }, chat: { id: -1001234567890 }, text: '/drafts@faberlabbot' } });
    await handleTelegramUpdate(db, { message: { from: { id: 22 }, chat: { id: -1001234567890 }, text: '/drafts' } });
    assert.equal(calls.filter((call) => call.payload.text?.startsWith('Черновики')).length, 2);
    await handleTelegramUpdate(db, callback(id, 'archive', 22));
    assert.equal((await getDraft(db, id)).status, 'archived');
    await handleTelegramUpdate(db, callback(id, 'restore', 11, 2));
    assert.equal((await getDraft(db, id)).status, 'draft');
    assert.equal((await getDraft(db, id)).revision, 3);
  } finally { globalThis.fetch = oldFetch; await db.end(); }
});

test('explicit retry of uncertain publication requires a new button press', async () => {
  const { db, id } = await setup();
  await db.query("UPDATE drafts SET status='publication_unknown' WHERE id=$1", [id]);
  const calls = [];
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    calls.push(url.split('/').at(-1));
    return Response.json({ ok: true, result: { message_id: 45 } });
  };
  try {
    await handleTelegramUpdate(db, callback(id, 'retry'));
    assert.equal((await getDraft(db, id)).status, 'draft');
    assert.equal((await getDraft(db, id)).revision, 2);
    assert.equal(calls.filter((method) => method === 'sendPhoto' && method !== 'sendMessage').length, 1); // preview only
    await handleTelegramUpdate(db, callback(id, 'publish', 11, 2));
    assert.equal((await getDraft(db, id)).status, 'published');
  } finally { globalThis.fetch = oldFetch; await db.end(); }
});
