import { captionLength } from './post.mjs';

export class InputError extends Error {
  constructor(message, status = 422) { super(message); this.status = status; }
}

const text = (value, label, max) => {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw new InputError(`${label}: ожидается непустая строка до ${max} символов`);
  return value.trim();
};

const httpsUrl = (value, label) => {
  const input = text(value, label, 2048);
  let url;
  try { url = new URL(input); } catch { throw new InputError(`${label}: некорректный URL`); }
  if (url.protocol !== 'https:' || url.username || url.password) throw new InputError(`${label}: нужен публичный HTTPS URL`);
  return url.href;
};

export function validateDraft(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new InputError('Ожидается JSON-объект');
  if (input.schema_version !== 1) throw new InputError('Неподдерживаемая версия схемы');
  if (!Array.isArray(input.paragraphs) || input.paragraphs.length < 2 || input.paragraphs.length > 3) throw new InputError('Нужно 2–3 абзаца');
  const checkedAt = new Date(input.checked_at);
  if (typeof input.checked_at !== 'string' || Number.isNaN(checkedAt.getTime())) throw new InputError('checked_at: нужна дата ISO 8601');
  const draft = {
    schema_version: 1,
    tool_name: text(input.tool_name, 'tool_name', 70),
    title: text(input.title, 'title', 120),
    paragraphs: input.paragraphs.map((p, i) => text(p, `paragraphs[${i}]`, 600)),
    source_url: httpsUrl(input.source_url, 'source_url'),
    action_url: httpsUrl(input.action_url, 'action_url'),
    action_label: text(input.action_label, 'action_label', 40),
    tool_url: httpsUrl(input.tool_url, 'tool_url'),
    cover_title: text(input.cover_title, 'cover_title', 90),
    checked_at: checkedAt.toISOString(),
    editor_note: input.editor_note == null || input.editor_note === '' ? '' : text(input.editor_note, 'editor_note', 1000),
  };
  if ([draft.title, ...draft.paragraphs].some((value) => /#faber_технологии|ой, да куда мы лезем|faberlab@inbox\.ru|faberlab\.tech/i.test(value))) throw new InputError('Хэштег и подпись добавляются автоматически');
  if (captionLength(draft) > 950) throw new InputError(`Подпись с хэштегом и подписью студии длиннее 950 символов (${captionLength(draft)})`);
  return draft;
}

export function validateIdempotencyKey(value) {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9._:-]{12,200}$/.test(value)) throw new InputError('Нужен заголовок Idempotency-Key: 12–200 безопасных символов');
  return value;
}
