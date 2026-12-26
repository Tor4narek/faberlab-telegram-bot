import {createHmac,timingSafeEqual} from 'node:crypto';

export class DotError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
const fail = (message, status) => { throw new DotError(message, status); };
export function equal(a, b) {
  const x = Buffer.from(a ?? ''), y = Buffer.from(b ?? '');
  return x.length === y.length && timingSafeEqual(x, y);
}
const secret = () => process.env.DOT_SESSION_SECRET || '';
export function sessionFor(password) {
  if (!secret()) fail('Вход не настроен', 503);
  const role = process.env.DOT_BOARD_PASSWORD && equal(password, process.env.DOT_BOARD_PASSWORD) ? 'dot' :
    process.env.EDITOR_BOARD_PASSWORD && equal(password, process.env.EDITOR_BOARD_PASSWORD) ? 'editor' : null;
  if (!role) fail('Неверный пароль', 401);
  const payload = Buffer.from(JSON.stringify({ role, exp: Date.now() + (role === 'dot' ? 30 * 24 : 8) * 3600000 })).toString('base64url');
  return payload + '.' + createHmac('sha256', secret()).update(payload).digest('base64url');
}
export function readSession(token) {
  if (!secret() || !token) return null;
  const [payload, sig] = token.split('.');
  if (!payload || !equal(sig, createHmac('sha256', secret()).update(payload).digest('base64url'))) return null;
  try { const s = JSON.parse(Buffer.from(payload, 'base64url')); return s.exp > Date.now() && ['dot','editor','workspace'].includes(s.role) ? s.role : null; } catch { return null; }
}
