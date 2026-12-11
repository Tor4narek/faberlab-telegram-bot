export const HASHTAG = '#faber_технологии';
export const SIGNOFF = 'ой, да куда мы лезем…';
export const CHANNEL_URL = 'https://t.me/faberlabteam';
export const SITE_URL = 'https://faberlab.tech/';
export const CONTACT_EMAIL = 'faberlab@inbox.ru';

export function escapeHtml(value) {
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

export function postPlain(draft) {
  return [
    draft.title,
    '',
    ...draft.paragraphs.flatMap((p) => [p, '']),
    `${draft.action_label} → ${draft.action_url}`,
    '',
    HASHTAG,
    '',
    SIGNOFF,
    `tg | ${CONTACT_EMAIL}`,
    'faberlab.tech',
  ].join('\n');
}

export function postHtml(draft) {
  const paragraphs = draft.paragraphs.map(escapeHtml).join('\n\n');
  return `<b>${escapeHtml(draft.title)}</b>\n\n${paragraphs}\n\n<a href="${escapeHtml(draft.action_url)}">${escapeHtml(draft.action_label)} →</a>\n\n${HASHTAG}\n\n${SIGNOFF}\n<a href="${CHANNEL_URL}">tg</a> | ${CONTACT_EMAIL}\n<a href="${SITE_URL}">faberlab.tech</a>`;
}

// Count text displayed by Telegram, including the fixed signoff. URLs in HTML links
// do not count as caption text; using UTF-16 length is conservative for emojis.
export function captionLength(draft) {
  const visible = [draft.title, ...draft.paragraphs, `${draft.action_label} →`, HASHTAG, SIGNOFF, `tg | ${CONTACT_EMAIL}`, 'faberlab.tech'].join('\n\n');
  return visible.length;
}
