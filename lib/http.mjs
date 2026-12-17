import { timingSafeEqual } from 'node:crypto';
import { getPool, getDraft, insertDraft, countIngestRequest } from './db.mjs';
import { InputError, validateDraft, validateIdempotencyKey } from './validation.mjs';
import { handleTelegramUpdate, showList } from './bot.mjs';
import { processRenderJob } from './jobs.mjs';
import { tg } from './telegram.mjs';
import { handleDotTelegram } from './dot-telegram.mjs';
import { handleWorkspaceTelegram } from './workspace-telegram.mjs';
import { handleWorkspaceInline } from './workspace-inline.mjs';

const json = (res, status, data, extraHeaders = {}) => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extraHeaders });
  res.end(JSON.stringify(data));
};

const safeEqual = (a, b) => {
  const left = Buffer.from(a ?? '');
  const right = Buffer.from(b ?? '');
  return left.length === right.length && timingSafeEqual(left, right);
};

async function bodyJson(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  let text = '';
  for await (const chunk of req) {
    text += chunk;
    if (Buffer.byteLength(text) > 32768) throw new InputError('Запрос превышает 32 КБ', 413);
  }
  try { return JSON.parse(text); } catch { throw new InputError('Некорректный JSON'); }
}

export function makeHandler({ db = getPool(), onDraftCreated = async () => {}, onDraftChecked = async () => {} } = {}) {
  return async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname === '/api/health') return json(res, 200, { ok: true });
      if (url.pathname.startsWith('/api/admin/') && req.method === 'POST') {
        if (!process.env.INTERNAL_JOB_KEY || !safeEqual(req.headers.authorization, `Bearer ${process.env.INTERNAL_JOB_KEY}`)) return json(res, 401, { error: 'Unauthorized' });
        if (url.pathname === '/api/admin/set-webhook') {
          const base = new URL(process.env.PUBLIC_BASE_URL);
          if (base.protocol !== 'https:') throw new InputError('PUBLIC_BASE_URL должен быть HTTPS');
          const result = await tg('setWebhook', { url: new URL('/api/telegram/webhook', base).href, secret_token: process.env.TELEGRAM_WEBHOOK_SECRET, allowed_updates: ['message','callback_query','channel_post','my_chat_member','inline_query'] });
          return json(res, 200, { ok: result });
        }
        if (url.pathname === '/api/admin/webhook-info') {
          const result = await tg('getWebhookInfo', {});
          return json(res, 200, { url: result.url, pending_update_count: result.pending_update_count, last_error_message: result.last_error_message ?? null });
        }
        if (url.pathname === '/api/admin/bot-info') {
          const result = await tg('getMe', {});
          return json(res, 200, { id: result.id, username: result.username, name: result.first_name });
        }
        if (url.pathname === '/api/admin/set-commands') {
          const commands = [
            { command: 'start', description: 'Открыть разделы' },

            { command: 'dotcancel', description: 'Отменить правку результата' },
            { command: 'drafts', description: 'Посты — черновики и опубликованные' },
            { command: 'emoji', description: 'Импорт пака эмодзи' },
            { command: 'clients', description: 'Клиенты и письма' },
            { command: 'published', description: 'Опубликованные посты' },

            { command: 'uncertain', description: 'Проверить публикацию' },
            { command: 'cancel', description: 'Отменить правку' },
            { command: 'settopic', description: 'Выбрать тему для новых карточек' },
            { command: 'id', description: 'Показать ID пользователя и чата' },
          ];
          await tg('setMyCommands', { commands, scope: { type: 'all_group_chats' } });
          return json(res, 200, { commands: await tg('getMyCommands', { scope: { type: 'all_group_chats' } }) });
        }
        if (url.pathname === '/api/admin/show-drafts') {
          await showList(db, 'draft');
          return json(res, 200, { sent_to_chat_id: process.env.EDITOR_CHAT_ID });
        }
        if (url.pathname === '/api/admin/discovered-chats') {
          const result = await db.query("SELECT chat_id,chat_type,title,username,bot_status,last_seen_at FROM discovered_chats WHERE chat_type='channel' ORDER BY last_seen_at DESC LIMIT 10");
          return json(res, 200, { chats: result.rows });
        }
        if (url.pathname === '/api/admin/channel-check') {
          if (!process.env.TARGET_CHANNEL_ID) throw new InputError('TARGET_CHANNEL_ID не настроен');
          const bot = await tg('getMe', {});
          const member = await tg('getChatMember', { chat_id: process.env.TARGET_CHANNEL_ID, user_id: bot.id });
          return json(res, 200, { channel_id: process.env.TARGET_CHANNEL_ID, bot_status: member.status, can_post_messages: member.can_post_messages === true });
        }
        if (url.pathname === '/api/admin/editor-chat-check') {
          const chatId = url.searchParams.get('chat_id') ?? process.env.EDITOR_CHAT_ID;
          if (!/^-?\d{1,20}$/.test(chatId ?? '')) throw new InputError('Нужен числовой chat_id');
          const bot = await tg('getMe', {});
          const member = await tg('getChatMember', { chat_id: chatId, user_id: bot.id });
          const chat = await tg('getChat', { chat_id: chatId });
          return json(res, 200, { chat_id: chatId, chat_type: chat.type, title: chat.title ?? null, is_forum: chat.is_forum === true, bot_status: member.status, privacy_disabled: bot.can_read_all_group_messages === true });
        }
      }
      if (url.pathname === '/api/telegram/webhook' && req.method === 'POST') {
        if (!process.env.TELEGRAM_WEBHOOK_SECRET || !safeEqual(req.headers['x-telegram-bot-api-secret-token'], process.env.TELEGRAM_WEBHOOK_SECRET)) return json(res, 401, { error: 'Unauthorized' });
        const update = await bodyJson(req);
        if (!Number.isSafeInteger(update.update_id)) throw new InputError('Некорректный update_id');
        const claimed = await db.query("INSERT INTO telegram_updates(update_id) VALUES ($1) ON CONFLICT (update_id) DO UPDATE SET status='processing',lease_until=now()+interval '2 minutes' WHERE telegram_updates.status='processing' AND telegram_updates.lease_until<now() RETURNING update_id", [update.update_id]);
        if (!claimed.rowCount) return json(res, 200, { ok: true, duplicate: true });
        try {
          const chat = update.channel_post?.chat ?? update.my_chat_member?.chat;
          if (chat?.type === 'channel') {
            await db.query('INSERT INTO discovered_chats(chat_id,chat_type,title,username,bot_status) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (chat_id) DO UPDATE SET chat_type=$2,title=$3,username=$4,bot_status=coalesce($5,discovered_chats.bot_status),last_seen_at=now()', [chat.id, chat.type, chat.title ?? null, chat.username ?? null, update.my_chat_member?.new_chat_member?.status ?? null]);
          }
            if (!await handleWorkspaceInline(db, update) && !await handleWorkspaceTelegram(db, update) && !await handleDotTelegram(db, update)) await handleTelegramUpdate(db, update);
          await db.query("UPDATE telegram_updates SET status='done' WHERE update_id=$1", [update.update_id]);
          return json(res, 200, { ok: true });
        } catch (error) {
          await db.query("DELETE FROM telegram_updates WHERE update_id=$1 AND status='processing'", [update.update_id]);
          throw error;
        }
      }
      if (url.pathname === '/api/jobs/run' && req.method === 'POST') {
        if (!process.env.INTERNAL_JOB_KEY || !safeEqual(req.headers.authorization, `Bearer ${process.env.INTERNAL_JOB_KEY}`)) return json(res, 401, { error: 'Unauthorized' });
        const { job_id: jobId } = await bodyJson(req);
        if (typeof jobId !== 'string' || !/^[0-9a-f-]{36}$/.test(jobId)) throw new InputError('Нужен job_id');
        return json(res, 200, await processRenderJob(db, jobId));
      }
      if (url.pathname === '/api/drafts' || /^\/api\/drafts\/[0-9a-f-]{36}$/.test(url.pathname)) {
        const expected = process.env.DOT_INGEST_API_KEY;
        if (!expected || !safeEqual(req.headers.authorization, `Bearer ${expected}`)) return json(res, 401, { error: 'Unauthorized' });
        if (url.pathname === '/api/drafts' && req.method === 'POST') {
          if (await countIngestRequest(db, expected) > 60) return json(res, 429, { error: 'Лимит: 60 запросов в час' }, { 'Retry-After': String(3600 - Math.floor(Date.now() / 1000) % 3600) });
          const key = validateIdempotencyKey(req.headers['idempotency-key']);
          const payload = validateDraft(await bodyJson(req));
          const result = await insertDraft(db, key, payload);
          if (result.conflict) return json(res, 409, { error: 'Idempotency-Key уже использован для другого содержания' });
          if (result.created) await onDraftCreated(result.row.id);
          else await onDraftChecked(result.row.id);
          return json(res, result.created ? 201 : 200, { id: result.row.id, status: result.row.status, render_status: result.row.render_status, revision: result.row.revision, deduplicated: !result.created });
        }
        if (req.method === 'GET') {
          const id = url.pathname.split('/').at(-1);
          const row = await getDraft(db, id);
          return row ? json(res, 200, { id: row.id, status: row.status, render_status: row.render_status, revision: row.revision, last_error: row.last_error }) : json(res, 404, { error: 'Не найдено' });
        }
        return json(res, 405, { error: 'Method Not Allowed' });
      }
      return json(res, 404, { error: 'Not Found' });
    } catch (error) {
      if (error instanceof InputError) return json(res, error.status, { error: error.message });
      console.error('HTTP error', error);
      return json(res, 503, { error: 'Сервис временно недоступен' });
    }
  };
}
