const endpoint = (token=process.env.TELEGRAM_BOT_TOKEN) => {
  if (!token) throw new Error('TELEGRAM_BOT_TOKEN is not configured');
  return `${(process.env.TELEGRAM_BOT_API_BASE||'https://api.telegram.org').replace(/\/$/,'')}/bot${token}`;
};

export class TelegramError extends Error {
  constructor(method, result) {
    super(`${method}: ${result.description || 'Telegram API error'}`);
    this.errorCode = result.error_code;
    this.retryAfter = result.parameters?.retry_after;
  }
}

export async function tg(method, data, { signal, multipart = false, botToken } = {}) {
  const response = await fetch(`${endpoint(botToken)}/${method}`, {
    method: 'POST', headers: multipart ? undefined : { 'Content-Type': 'application/json' }, body: multipart ? data : JSON.stringify(data), signal,
  });
  const result = await response.json();
  if (!result.ok) throw new TelegramError(method, result);
  return result.result;
}

export async function sendPhotoBytes(chatId, png, caption, replyMarkup, threadId) {
  const form = new FormData();
  form.set('chat_id', String(chatId));
  if (Number.isSafeInteger(Number(threadId)) && Number(threadId) > 1) form.set('message_thread_id', String(threadId));
  const jpeg = png[0] === 0xff && png[1] === 0xd8;
  form.set('photo', new Blob([png], { type: jpeg ? 'image/jpeg' : 'image/png' }), jpeg ? 'cover.jpg' : 'cover.png');
  if (caption) { form.set('caption', caption); form.set('parse_mode', 'HTML'); }
  if (replyMarkup) form.set('reply_markup', JSON.stringify(replyMarkup));
  const response = await fetch(`${endpoint()}/sendPhoto`, { method: 'POST', body: form });
  const result = await response.json();
  if (!result.ok) throw new TelegramError('sendPhoto', result);
  return result.result;
}

export async function deleteMessage(chatId, messageId) {
  if (!messageId) return false;
  try {
    await tg('deleteMessage', { chat_id: String(chatId), message_id: Number(messageId) });
    return true;
  } catch (error) {
    // Missing/already deleted messages are harmless; preserve other failures for logs.
    if (error instanceof TelegramError && error.errorCode === 400) return false;
    console.error('Could not delete Telegram message', { chatId: String(chatId), messageId, error: String(error.message) });
    return false;
  }
}

export async function downloadBotFile(fileId) {
  const file = await tg('getFile', { file_id: fileId });
  if (!file.file_path || file.file_size > 10_000_000) throw new Error('Изображение слишком большое для фото Telegram (максимум 10 МБ).');
  const response = await fetch(`https://api.telegram.org/file/bot${process.env.TELEGRAM_BOT_TOKEN}/${file.file_path}`);
  if (!response.ok) throw new Error('Не удалось скачать изображение из Telegram.');
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > 10_000_000) throw new Error('Изображение слишком большое для фото Telegram.');
  return bytes;
}
