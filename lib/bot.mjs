import { randomUUID } from 'node:crypto';
import { getDraft, listDrafts, listLibrary, inTransaction } from './db.mjs';
import { postHtml, captionLength, escapeHtml } from './post.mjs';
import { tg, downloadBotFile, sendPhotoBytes, deleteMessage } from './telegram.mjs';
import { TelegramError } from './telegram.mjs';
import { validateDraft } from './validation.mjs';
import { topicId, topicOptions, setDefaultTopic } from './topics.mjs';

const editorChatId = () => String(process.env.EDITOR_CHAT_ID ?? '');
const editorTarget = (threadId) => ({ chat_id: editorChatId(), ...topicOptions(threadId) });
const targetChannelId = () => {
  if (!process.env.TARGET_CHANNEL_ID) throw new Error('TARGET_CHANNEL_ID не настроен');
  return process.env.TARGET_CHANNEL_ID;
};
const channelLinkBase = () => {
  if (process.env.TARGET_CHANNEL_PUBLIC_URL) return process.env.TARGET_CHANNEL_PUBLIC_URL.replace(/\/$/, '');
  const channelId = process.env.TARGET_CHANNEL_ID ?? '';
  if (/^-100\d+$/.test(channelId)) return `https://t.me/c/${channelId.slice(4)}`;
  if (/^@[A-Za-z0-9_]+$/.test(channelId)) return `https://t.me/${channelId.slice(1)}`;
  return null;
};
const publicationLink = (messageId) => channelLinkBase() ? `${channelLinkBase()}/${messageId}` : `ID сообщения: ${messageId}`;
const authorized = (update) => {
  const message = update.message ?? update.callback_query?.message;
  const actor = update.message?.from ?? update.callback_query?.from;
  return String(message?.chat?.id) === editorChatId() && !!actor &&
    (process.env.ALLOWED_USER_IDS ?? '').split(',').map((x) => x.trim()).includes(String(actor.id));
};
const keys = (rows, prefix, offset) => ({ inline_keyboard: rows.map((row) => {
  const date = new Date(row.created_at).toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow', day: '2-digit', month: '2-digit' });
  const cover = row.render_status === 'ready' ? 'готова' : row.render_status === 'fallback' ? 'без скрина' : row.render_status === 'failed' ? 'ошибка' : 'собирается';
  const buttons = [{ text: `${row.payload.tool_name.slice(0, 23)} · ${date} · ${cover}`, callback_data: `open:${row.id}:${row.revision}` }];
  if (prefix === 'published' && row.publication_message_id && channelLinkBase()) buttons.push({ text: '↗ Пост', url: publicationLink(row.publication_message_id) });
  return buttons;
}).concat(offset > 0 || rows.length === 5 ? [[...(offset > 0 ? [{ text: '← Назад', callback_data: `list:${prefix}:${Math.max(0, offset - 5)}` }] : []), ...(rows.length === 5 ? [{ text: 'Следующие →', callback_data: `list:${prefix}:${offset + 5}` }] : [])]] : []) });
const buttons = (draft) => ({ inline_keyboard: draft.status === 'draft' ? [
  [{ text: 'Изменить текст', callback_data: `edit:${draft.id}:${draft.revision}` }, { text: 'Заголовок обложки', callback_data: `title:${draft.id}:${draft.revision}` }],
  [{ text: 'Изменить ссылку', callback_data: `link:${draft.id}:${draft.revision}` }, { text: 'Страница для скрина', callback_data: `screen:${draft.id}:${draft.revision}` }],
  [{ text: 'Заменить картинку', callback_data: `image:${draft.id}:${draft.revision}` }, { text: 'Пересобрать', callback_data: `render:${draft.id}:${draft.revision}` }],
  ...(draft.render_status === 'ready' || draft.render_status === 'fallback' ? [[{ text: 'Опубликовать', callback_data: `publish:${draft.id}:${draft.revision}` }]] : []),

] : draft.status === 'archived' ? [] : draft.status === 'publication_unknown' ? [
  [{ text: 'Указать опубликованное сообщение', callback_data: `linkpub:${draft.id}:${draft.revision}` }],
  [{ text: 'Разрешить повторную попытку', callback_data: `retry:${draft.id}:${draft.revision}` }],
] : [] });

const filters = { a: 'Все посты', d: 'Черновики', p: 'Опубликованные', u: 'Проверить публикацию' };
const filterCode = (value) => ({ draft: 'd', archived: 'r', published: 'p', publication_unknown: 'u' }[value] ?? (filters[value] ? value : 'a'));
const navData = (filter, offset) => `nav:${filterCode(filter)}:${Math.max(0, Number(offset) || 0)}`;
const statusLabel = { draft: 'Черновик', archived: 'В архиве', published: 'Опубликован', publication_unknown: 'Нужно проверить', publishing: 'Публикуется' };

async function removePanel(messageId) {
  if (!messageId) return;
  const deleted = await deleteMessage(editorChatId(), messageId);
  if (!deleted) {
    try { await tg('editMessageReplyMarkup', { chat_id: editorChatId(), message_id: Number(messageId), reply_markup: { inline_keyboard: [] } }); }
    catch { /* The message may already be gone or no longer editable. */ }
  }
}

export async function showList(db, status = 'a', offset = 0, threadId, previousId) {
  const filter = filterCode(status)==='r'?'a':filterCode(status);
  offset = Math.max(0, Math.min(100000, Math.floor(Number(offset) || 0)));
  const rows = await listLibrary(db, filter, offset);
  if (!rows.length && offset > 0) return showList(db, filter, Math.max(0, offset - 5), threadId, previousId);
  const tabs = ['a','d','p','u'].map((key) => ({ text: (key === filter ? '• ' : '') + filters[key], callback_data: navData(key, 0) }));
  const items = rows.slice(0, 5).map((row) => [{
    text: `${row.payload.title.slice(0, 42)} · ${statusLabel[row.status]}`,
    callback_data: `v:${row.id}:${row.revision}:${filter}:${offset}`,
  }]);
  const pages = [];
  if (offset > 0) pages.push({ text: '← Ранее', callback_data: navData(filter, offset - 5) });
  if (rows.length > 5) pages.push({ text: 'Дальше →', callback_data: navData(filter, offset + 5) });
  const keyboard = [[...tabs.slice(0, 3)], [...tabs.slice(3)], ...items, ...(pages.length ? [pages] : [])];
  const sent = await tg('sendMessage', { ...editorTarget(threadId), text: `<b>Посты · ${filters[filter]}</b>\n${items.length ? 'Выберите пост.' : 'Постов пока нет.'}`, parse_mode: 'HTML', reply_markup: { inline_keyboard: keyboard } });
  if (previousId !== sent.message_id) await removePanel(previousId);
  return sent;
}

function panelButtons(row, filter, offset, confirm = false, settings = false) {
  if (confirm) return { inline_keyboard: [
    [{ text: 'Да, опубликовать', callback_data: `sendpub:${row.id}:${row.revision}:${filter}:${offset}` }],
    [{ text: '← К посту', callback_data: `v:${row.id}:${row.revision}:${filter}:${offset}` }],
  ] };
  const action = (text, name) => ({ text, callback_data: `${name}:${row.id}:${row.revision}:${filter}:${offset}` });
  let keyboard;
  if (settings && row.status === 'draft') {
    keyboard = [
      [action('Заголовок обложки', 'title'), action('Заменить картинку', 'image')],
      [action('Страница для скрина', 'screen'), action('Пересобрать', 'render')],
      [action('Изменить ссылку', 'link')],
      [ { text: '↗ Источник', url: row.payload.source_url } ],
      [action('← К посту', 'v')],
    ];
  } else if (row.status === 'draft') {
    keyboard = [
      [action('Изменить текст', 'edit'), action('Настройки', 'more')],
      ...(['ready', 'fallback'].includes(row.render_status) ? [[action('Опубликовать', 'askpub')]] : []),

    ];
  } else {
    keyboard = buttons(row).inline_keyboard.map((line) => line.map((button) => button.callback_data
      ? { ...button, callback_data: `${button.callback_data}:${filter}:${offset}` } : button));
  }
  if (row.status === 'published' && row.publication_message_id && channelLinkBase()) {
    keyboard.push([{ text: '↗ Открыть в канале', url: publicationLink(row.publication_message_id) }]);
  }
  keyboard.push([{ text: '← К списку', callback_data: navData(filter, offset) }]);
  return { inline_keyboard: keyboard };
}

async function showPanel(db, id, { threadId, filter = 'a', offset = 0, previousId, confirm = false, settings = false, saved = false } = {}) {
  const row = await getDraft(db, id);
  if (!row) return showList(db, filter, offset, threadId, previousId);
  const cover = { pending: 'обложка готовится', running: 'обложка готовится', failed: 'ошибка обложки', fallback: 'без скрина' }[row.render_status];
  const label = `\n\n<i>${statusLabel[row.status] ?? row.status} · рев. ${row.revision}${cover ? ' · ' + cover : ''}${saved ? ' · Сохранено' : ''}</i>`;
  const content = confirm ? '<b>Опубликовать этот пост в канал?</b>\n\n' + escapeHtml(row.payload.title) : postHtml(row.payload) + label;
  const markup = panelButtons(row, filterCode(filter), Number(offset) || 0, confirm, settings);
  let sent;
  if (!confirm && row.image_file_id) {
    sent = await tg('sendPhoto', { ...editorTarget(threadId), photo: row.image_file_id, caption: content, parse_mode: 'HTML', reply_markup: markup });
  } else {
    sent = await tg('sendMessage', { ...editorTarget(threadId), text: content, parse_mode: 'HTML', reply_markup: markup, disable_web_page_preview: true });
  }
  if (previousId !== sent.message_id) await removePanel(previousId);
  if (previousId && Number(previousId) === Number(row.editor_message_id)) {
    await removePanel(row.preview_message_id);
    await db.query('UPDATE drafts SET editor_message_id=NULL,preview_message_id=NULL WHERE id=$1 AND editor_message_id=$2', [id, previousId]);
  }
  if (saved && ['pending', 'running'].includes(row.render_status)) {
    await db.query('UPDATE drafts SET editor_message_id=$1 WHERE id=$2 AND revision=$3', [sent.message_id, id, row.revision]);
  }
  return sent;
}

export async function finishPreview(db, id, threadId) {
  const row = await getDraft(db, id);
  if (!row?.preview_message_id) return;
  await tg('editMessageCaption', {
    chat_id: editorChatId(), message_id: Number(row.preview_message_id),
    caption: postHtml(row.payload), parse_mode: 'HTML', reply_markup: panelButtons(row, 'a', 0),
  });
  if (row.editor_message_id && String(row.editor_message_id) !== String(row.preview_message_id)) await removePanel(row.editor_message_id);
  await db.query('UPDATE drafts SET editor_message_id=$1 WHERE id=$2 AND revision=$3', [row.preview_message_id, id, row.revision]);
}

export async function showDraft(db, id, { skipPhoto = false, threadId } = {}) {
  const row = await getDraft(db, id);
  if (!row) return;
  const caption = postHtml(row.payload);
  if (row.image_file_id && !skipPhoto) {
    const sentPhoto = await tg('sendPhoto', { ...editorTarget(threadId), photo: row.image_file_id, caption, parse_mode: 'HTML' });
    const oldPreview = row.preview_message_id;
    await db.query('UPDATE drafts SET preview_message_id=$1 WHERE id=$2 AND revision=$3', [sentPhoto.message_id, id, row.revision]);
    if (oldPreview && oldPreview !== sentPhoto.message_id) await deleteMessage(editorChatId(), oldPreview);
  }
  const text = `<b>${escapeHtml(row.payload.tool_name)}</b> · ревизия ${row.revision}\n` +
    `Статус: ${row.status}; обложка: ${row.render_status}\n` +
    `Источник: ${escapeHtml(row.payload.source_url)}\n` +
    `Проверено: ${escapeHtml(row.payload.checked_at)}\n` +
    (row.payload.editor_note ? `Заметка: ${escapeHtml(row.payload.editor_note)}\n` : '') +
    (row.last_error ? `Ошибка: ${escapeHtml(row.last_error.slice(0, 250))}\n` : '') +
    (row.publication_message_id ? `Публикация: ${escapeHtml(publicationLink(row.publication_message_id))}` : '');
  const serviceMessage = await tg('sendMessage', { ...editorTarget(threadId), text, parse_mode: 'HTML', reply_markup: panelButtons(row, 'a', 0), disable_web_page_preview: true });
  const previous = await db.query('UPDATE drafts SET editor_message_id=$1 WHERE id=$2 AND revision=$3 RETURNING editor_message_id', [serviceMessage.message_id, id, row.revision]);
  if (row.editor_message_id && row.editor_message_id !== serviceMessage.message_id && previous.rowCount) await deleteMessage(editorChatId(), row.editor_message_id);
}

async function startEdit(db, actor, row, kind, threadId, panel = {}) {
  const prompts = { edit: 'Пришлите весь текст поста: заголовок первой строкой, затем 2–3 абзаца через пустую строку. Подпись добавится автоматически.', title: 'Пришлите новый заголовок обложки.', image: 'Пришлите новую готовую обложку как фото или файл PNG/JPG.', link: 'Пришлите HTTPS-ссылку действия.', screen: 'Пришлите публичную HTTPS-ссылку страницы для скриншота. Обложка пересоберётся.', linkpub: `Проверьте канал и пришлите ссылку на опубликованное сообщение вида ${channelLinkBase()}/123. Если поста нет, используйте кнопку повторной попытки.` };
  const prompt = await tg('sendMessage', { ...editorTarget(threadId), text: `<a href="tg://user?id=${actor.id}">${escapeHtml(actor.first_name ?? 'Редактор')}</a>, ответьте именно на это сообщение бота через «Ответить».\n${escapeHtml(prompts[kind])}\nОтмена — /cancel.`, parse_mode: 'HTML', reply_markup: { force_reply: true, selective: true } });
  await db.query('INSERT INTO edit_sessions(user_id,chat_id,prompt_message_id,draft_id,base_revision,kind,expires_at) VALUES ($1,$2,$3,$4,$5,$6,now()+interval \'15 minutes\') ON CONFLICT (user_id) DO UPDATE SET chat_id=$2,prompt_message_id=$3,draft_id=$4,base_revision=$5,kind=$6,expires_at=now()+interval \'15 minutes\'', [actor.id, editorChatId(), prompt.message_id, row.id, row.revision, kind]);
  if (panel.messageId) await db.query('UPDATE edit_sessions SET panel_message_id=$1,panel_filter=$2,panel_offset=$3 WHERE user_id=$4', [panel.messageId, panel.filter ?? 'a', panel.offset ?? 0, actor.id]);
}

async function applyEdit(db, message) {
  const threadId = topicId(message);
  const session = (await db.query('SELECT * FROM edit_sessions WHERE user_id=$1 AND chat_id=$2 AND prompt_message_id=$3 AND expires_at>now()', [message.from.id, message.chat.id, message.reply_to_message?.message_id ?? 0])).rows[0];
  if (!session) return false;
  const row = await getDraft(db, session.draft_id);
  if (!row || row.revision !== session.base_revision || (session.kind === 'linkpub' ? row.status !== 'publication_unknown' : row.status !== 'draft')) {
    await tg('sendMessage', { ...editorTarget(threadId), text: 'Пост уже изменился. Откройте актуальную версию и повторите правку.' });
    await db.query('DELETE FROM edit_sessions WHERE user_id=$1', [message.from.id]);
    return true;
  }
  if (session.kind === 'linkpub') {
    const base = channelLinkBase();
    const supplied = (message.text ?? '').trim().replace(/\/$/, '');
    const messageId = base && supplied.startsWith(`${base}/`) ? supplied.slice(base.length + 1) : '';
    if (!/^\d+$/.test(messageId)) throw new Error('Нужна ссылка на сообщение именно в канале публикации.');
    await inTransaction(db, async (client) => {
      const result = await client.query("UPDATE drafts SET status='published',publication_message_id=$1,published_at=now(),revision=revision+1,updated_at=now() WHERE id=$2 AND revision=$3 AND status='publication_unknown' RETURNING id", [Number(messageId), row.id, row.revision]);
      if (!result.rowCount) throw new Error('Пост уже изменился.');
      if (row.publication_attempt_id) await client.query("UPDATE publications SET status='published',message_id=$1,updated_at=now() WHERE id=$2", [Number(messageId), row.publication_attempt_id]);
      await client.query('DELETE FROM edit_sessions WHERE user_id=$1', [message.from.id]);
      await client.query('INSERT INTO audit_events(id,draft_id,actor_id,action,revision,detail) VALUES ($1,$2,$3,$4,$5,$6)', [randomUUID(), row.id, message.from.id, 'publication_reconciled', row.revision + 1, supplied]);
    });
    if (session.panel_message_id) {
      await removePanel(session.prompt_message_id);
      await showPanel(db, row.id, { threadId, filter: session.panel_filter, offset: session.panel_offset, previousId: Number(session.panel_message_id), saved: true });
    } else {
      await tg('sendMessage', { ...editorTarget(threadId), text: 'Публикация привязана к черновику.' });
      await showDraft(db, row.id, { threadId });
    }
    return true;
  }
  let payload = { ...row.payload };
  let fileId = null, rerender = false, imageAlreadyShown = false;
  if (session.kind === 'edit') {
    const blocks = (message.text ?? '').trim().split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean);
    const [title, ...paragraphs] = blocks;
    if (!title || paragraphs.length < 2 || paragraphs.length > 3) throw new Error('Нужны заголовок и 2–3 абзаца, разделённые пустой строкой.');
    payload.title = title; payload.paragraphs = paragraphs;
    if ([title, ...paragraphs].some((value) => /#faber_технологии|ой, да куда мы лезем|faberlab@inbox\.ru|faberlab\.tech/i.test(value))) throw new Error('Хэштег и подпись добавятся автоматически. Уберите их из текста.');
    if (captionLength(payload) > 950) throw new Error('Подпись с постоянным блоком превышает 950 символов. Сократите текст.');
  } else if (session.kind === 'title') { payload.cover_title = (message.text ?? '').trim(); rerender = true; if (!payload.cover_title || payload.cover_title.length > 90) throw new Error('Заголовок обложки: от 1 до 90 символов.'); }
  else if (session.kind === 'link') { const link = new URL((message.text ?? '').trim()); if (link.protocol !== 'https:' || link.username || link.password) throw new Error('Нужна публичная HTTPS-ссылка.'); payload.action_url = link.href; }
  else if (session.kind === 'screen') { const link = new URL((message.text ?? '').trim()); if (link.protocol !== 'https:' || link.username || link.password) throw new Error('Нужна публичная HTTPS-ссылка.'); payload.tool_url = link.href; rerender = true; }
  else if (session.kind === 'image') {
    fileId = message.photo?.at(-1)?.file_id ?? null;
    if (!fileId && ['image/png','image/jpeg'].includes(message.document?.mime_type)) {
      const bytes = await downloadBotFile(message.document.file_id);
      const uploaded = await sendPhotoBytes(editorChatId(), bytes, undefined, undefined, threadId);
      fileId = uploaded.photo?.at(-1)?.file_id;
      imageAlreadyShown = true;
    }
    if (!fileId) throw new Error('Пришлите PNG или JPG как фото или файл.');
  }
  payload = validateDraft(payload);
  await inTransaction(db, async (client) => {
    const result = await client.query(`UPDATE drafts SET payload=$1,revision=revision+1,render_status=CASE WHEN $2 THEN 'pending' WHEN $3::text IS NOT NULL THEN 'ready' ELSE render_status END,image_file_id=CASE WHEN $2 THEN NULL ELSE coalesce($3,image_file_id) END,cover_revision=CASE WHEN $3::text IS NOT NULL THEN revision+1 ELSE cover_revision END,updated_at=now() WHERE id=$4 AND revision=$5 AND status='draft' RETURNING *`, [JSON.stringify(payload), rerender, fileId, row.id, row.revision]);
    if (!result.rowCount) throw new Error('Пост уже изменился. Откройте актуальную версию.');
    if (rerender) await client.query('INSERT INTO jobs(id,type,draft_id,input_revision,editor_thread_id) VALUES ($1,$2,$3,$4,$5)', [randomUUID(), 'render', row.id, row.revision + 1, threadId ?? 1]);
    await client.query('DELETE FROM edit_sessions WHERE user_id=$1', [message.from.id]);
    await client.query('INSERT INTO audit_events(id,draft_id,actor_id,action,revision) VALUES ($1,$2,$3,$4,$5)', [randomUUID(), row.id, message.from.id, session.kind, row.revision + 1]);
  });
  const {syncLegacyIfReady}=await import('./workspace-posts.mjs');
  await syncLegacyIfReady(db,row.id);
  if (session.panel_message_id) {
    await removePanel(session.prompt_message_id);
    await showPanel(db, row.id, { threadId, filter: session.panel_filter, offset: session.panel_offset, previousId: Number(session.panel_message_id), saved: true });
  } else {
    await tg('sendMessage', { ...editorTarget(threadId), text: 'Сохранено.' });
    await showDraft(db, row.id, { skipPhoto: imageAlreadyShown, threadId });
  }
  return true;
}

export async function publish(db, row, actor, threadId, quiet = false) {
  if (!row.image_file_id || !['ready','fallback'].includes(row.render_status)) throw new Error('Обложка ещё не готова.');
  const { workspaceReady } = await import('./workspace-posts.mjs');
  if (await workspaceReady(db)) {
    const { publishSource } = await import('./publishing.mjs');
    const external = await publishSource(db,'legacy',row.id,'telegram',row.revision);
    if (!quiet) await tg('sendMessage',{...editorTarget(threadId),text:'Опубликовано · ID '+external});
    return;
  }
  const channelId = targetChannelId();
  const attemptId = randomUUID();
  await inTransaction(db, async (client) => {
    const claimed = await client.query("UPDATE drafts SET status='publishing',publication_actor=$1,publication_attempt_id=$2,publication_started_at=now(),updated_at=now() WHERE id=$3 AND revision=$4 AND status='draft' RETURNING id", [actor.id, attemptId, row.id, row.revision]);
    if (!claimed.rowCount) throw new Error('Пост уже изменился или публикуется.');
    await client.query('INSERT INTO publications(id,draft_id,revision,status,channel_id,actor_id) VALUES ($1,$2,$3,$4,$5,$6)', [attemptId, row.id, row.revision, 'sending', String(channelId), actor.id]);
  });
  let sent;
  try {
    sent = await tg('sendPhoto', { chat_id: channelId, photo: row.image_file_id, caption: postHtml(row.payload), parse_mode: 'HTML' });
  } catch (error) {
    if (error instanceof TelegramError && [400, 403, 429].includes(error.errorCode)) {
      await inTransaction(db, async (client) => {
        await client.query("UPDATE drafts SET status='draft',last_error=$1,updated_at=now() WHERE id=$2 AND status='publishing'", [String(error.message).slice(0, 500), row.id]);
        await client.query("UPDATE publications SET status='rejected',error=$1,updated_at=now() WHERE id=$2", [String(error.message).slice(0, 500), attemptId]);
      });
      await tg('sendMessage', { ...editorTarget(threadId), text: `Telegram отклонил публикацию: ${error.message}` });
      return;
    }
    await inTransaction(db, async (client) => {
      await client.query("UPDATE drafts SET status='publication_unknown',last_error=$1,updated_at=now() WHERE id=$2 AND status='publishing'", [String(error.message).slice(0, 500), row.id]);
      await client.query("UPDATE publications SET status='unknown',error=$1,updated_at=now() WHERE id=$2", [String(error.message).slice(0, 500), attemptId]);
    });
    await tg('sendMessage', { ...editorTarget(threadId), text: 'Результат публикации неясен. Проверьте канал перед повторной попыткой.' });
    return;
  }
  try {
    await inTransaction(db, async (client) => {
      await client.query("UPDATE drafts SET status='published',publication_message_id=$1,published_at=now(),updated_at=now() WHERE id=$2 AND status='publishing'", [sent.message_id, row.id]);
      await client.query("UPDATE publications SET status='published',message_id=$1,updated_at=now() WHERE id=$2", [sent.message_id, attemptId]);
      await client.query('INSERT INTO audit_events(id,draft_id,actor_id,action,revision,detail) VALUES ($1,$2,$3,$4,$5,$6)', [randomUUID(), row.id, actor.id, 'published', row.revision, String(sent.message_id)]);
    });
  } catch (error) {
    // The channel send succeeded but persistence may have failed; never retry the send.
    await inTransaction(db, async (client) => {
      await client.query("UPDATE drafts SET status='publication_unknown',last_error=$1,updated_at=now() WHERE id=$2 AND status='publishing'", [String(error.message).slice(0, 500), row.id]);
      await client.query("UPDATE publications SET status='unknown',error=$1,updated_at=now() WHERE id=$2", [String(error.message).slice(0, 500), attemptId]);
    });
    await tg('sendMessage', { ...editorTarget(threadId), text: 'Результат публикации неясен. Проверьте канал перед повторной попыткой.' });
    return;
  }
  if (!quiet) await tg('sendMessage', { ...editorTarget(threadId), text: `Опубликовано: ${publicationLink(sent.message_id)}` });
}

export async function handleTelegramUpdate(db, update) {
  const threadId = topicId(update.message ?? update.callback_query?.message);
  if (update.message?.text?.startsWith('/')) {
    console.info('bot command routing', {
      command: update.message.text.split(' ')[0].split('@')[0],
      chatId: update.message.chat?.id,
      actorId: update.message.from?.id,
      editorChatId: editorChatId(),
      authorized: authorized(update),
    });
  }
  if (update.message?.text?.split(' ')[0]?.split('@')[0] === '/id') {
    await tg('sendMessage', { chat_id: update.message.chat.id, ...topicOptions(threadId), text: `Ваш Telegram ID: ${update.message.from?.id}\nID этого чата: ${update.message.chat.id}\nID темы: ${threadId ?? 'Общая'}` });
    return;
  }
  if (!authorized(update)) return;
  if (update.message) {
    const message = update.message;
    const command = message.text?.split(' ')[0]?.split('@')[0];
    if (command === '/settopic') {
      await setDefaultTopic(db, editorChatId(), threadId ?? 1);
      await tg('sendMessage', { ...editorTarget(threadId), text: 'Эта тема выбрана для новых карточек.' });
      return;
    }
    if (command === '/cancel') {
      const session = (await db.query('DELETE FROM edit_sessions WHERE user_id=$1 RETURNING prompt_message_id,chat_id', [message.from.id])).rows[0];
      if (session) await deleteMessage(session.chat_id, session.prompt_message_id);
      await tg('sendMessage', { ...editorTarget(threadId), text: session ? 'Редактирование отменено.' : 'Нет активного редактирования.' });
      return;
    }
    if (command === '/start') { await showList(db, 'a', 0, threadId); return; }
    if (command === '/drafts') return showList(db, 'a', 0, threadId);
    if (command === '/published') return showList(db, 'published', 0, threadId);
    if (command === '/archive') return showList(db, 'archived', 0, threadId);
    if (command === '/uncertain') return showList(db, 'publication_unknown', 0, threadId);
    try { await applyEdit(db, message); } catch (error) { await tg('sendMessage', { ...editorTarget(threadId), text: error.message }); }
    return;
  }
  const callback = update.callback_query;
  if (!callback) return;
  try { await tg('answerCallbackQuery', { callback_query_id: callback.id }); }
  catch (error) { console.warn('Could not acknowledge callback', String(error.message)); }
  const [action, id, revisionText, rawFilter, rawOffset] = (callback.data ?? '').split(':');
  const panel = rawFilter && filters[rawFilter] ? { filter: rawFilter, offset: Math.max(0, Math.min(100000, Number(rawOffset) || 0)), messageId: callback.message?.message_id } : null;
  if (action === 'nav') return showList(db, id, Number(revisionText) || 0, threadId, callback.message?.message_id);
  if (action === 'v') {
    const row = await getDraft(db, id);
    if (!row) return showList(db, panel?.filter ?? 'a', panel?.offset ?? 0, threadId, callback.message?.message_id);
    return showPanel(db, id, { threadId, ...panel, previousId: callback.message?.message_id });
  }
  if (action === 'list') return showList(db, id, Number(revisionText) || 0, threadId);
  const row = await getDraft(db, id);
  if (!row) return;
  if (Number(revisionText) !== row.revision) {
    if (panel) return showPanel(db, id, { threadId, ...panel, previousId: panel.messageId });
    await tg('sendMessage', { ...editorTarget(threadId), text: 'Кнопка устарела. Откройте актуальную версию.' }); return;
  }
  if (action === 'open') return showDraft(db, id, { threadId });
  if (action === 'archive' || action === 'restore') { await tg('sendMessage', { ...editorTarget(threadId), text: 'Архив убран. Пост доступен в общем списке.' }); return; }
  try {
    if (['edit','title','image','link','screen','linkpub'].includes(action)) return await startEdit(db, callback.from, row, action, threadId, panel ?? {});
    if (action === 'more' && row.status === 'draft') return showPanel(db, id, { threadId, ...panel, previousId: callback.message?.message_id, settings: true });
    if (['askpub', 'publish'].includes(action) && row.status === 'draft') return showPanel(db, id, { threadId, ...panel, previousId: callback.message?.message_id, confirm: true });
    if (action === 'sendpub') {
      await publish(db, row, callback.from, threadId, !!panel);
      if (panel) return showPanel(db, id, { threadId, ...panel, previousId: panel.messageId });
      return;
    }
    if (action === 'archive' || action === 'restore') {
      const source = action === 'archive' ? 'draft' : 'archived', target = action === 'archive' ? 'archived' : 'draft';
      await inTransaction(db, async (client) => {
        const result = await client.query('UPDATE drafts SET status=$1,revision=revision+1,updated_at=now() WHERE id=$2 AND revision=$3 AND status=$4 RETURNING id', [target, id, row.revision, source]);
        if (!result.rowCount) throw new Error('Пост уже изменился.');
        await client.query('INSERT INTO audit_events(id,draft_id,actor_id,action,revision) VALUES ($1,$2,$3,$4,$5)', [randomUUID(), id, callback.from.id, action, row.revision + 1]);
      });
      if (panel) return showPanel(db, id, { threadId, ...panel, previousId: panel.messageId });
      return showDraft(db, id, { threadId });
    }
    if (action === 'retry' && row.status === 'publication_unknown') {
      await inTransaction(db, async (client) => {
        const result = await client.query("UPDATE drafts SET status='draft',revision=revision+1,publication_started_at=NULL,last_error=NULL,updated_at=now() WHERE id=$1 AND revision=$2 AND status='publication_unknown' RETURNING id", [id, row.revision]);
        if (!result.rowCount) throw new Error('Пост уже изменился.');
        await client.query('INSERT INTO audit_events(id,draft_id,actor_id,action,revision) VALUES ($1,$2,$3,$4,$5)', [randomUUID(), id, callback.from.id, 'publication_retry_authorized', row.revision + 1]);
      });
      await tg('sendMessage', { ...editorTarget(threadId), text: 'Повтор разрешён. Проверьте текущую версию и нажмите «Опубликовать».' });
      if (panel) return showPanel(db, id, { threadId, ...panel, previousId: panel.messageId });
      return await showDraft(db, id, { threadId });
    }
    if (action === 'render' && row.status === 'draft') {
      await inTransaction(db, async (client) => {
        const result = await client.query("UPDATE drafts SET render_status='pending',image_file_id=NULL,revision=revision+1,updated_at=now() WHERE id=$1 AND revision=$2 AND status='draft' RETURNING id", [id, row.revision]);
        if (!result.rowCount) throw new Error('Пост уже изменился.');
        await client.query('INSERT INTO jobs(id,type,draft_id,input_revision,editor_thread_id) VALUES ($1,$2,$3,$4,$5)', [randomUUID(), 'render', id, row.revision + 1, threadId ?? 1]);
      });
      if (panel) return showPanel(db, id, { threadId, ...panel, previousId: panel.messageId, saved: true });
      await tg('sendMessage', { ...editorTarget(threadId), text: 'Обложка поставлена в очередь.' });
    }
  } catch (error) { await tg('sendMessage', { ...editorTarget(threadId), text: error.message }); }
}
