import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import nodemailer from 'nodemailer';
import { DotError } from './board-session.mjs';
const key = (version) => {
  if(version==='v2'){
    const secret=process.env.WORKSPACE_CONNECTION_SECRET;
    if(!secret || secret.length<32) throw new DotError('Проверьте ключ подключений',503);
    return createHash('sha256').update(secret).digest();
  }
  if (!process.env.DOT_SESSION_SECRET) throw new DotError('Не настроен ключ подключений', 503);
  return createHash('sha256').update(process.env.DOT_SESSION_SECRET).digest();
};
export async function saveMail(db, data) {
  const { host, port, user, password, from, secure } = data;
  if (typeof host !== 'string' || !host.trim() || ![465,587,2525].includes(Number(port)) || typeof from !== 'string' || /[\r\n]/.test(from) || !from.includes('@')) throw new DotError('Проверьте SMTP-сервер, порт и отправителя');
  const old = await mailConfig(db);
  const value = { host:host.trim(), port:Number(port), secure:!!secure, user:user || '', password:password || old?.password || '', from };
  await saveConnection(db,'smtp',value);
}
export async function saveConnection(db,id,value) {
  const version=process.env.WORKSPACE_CONNECTION_SECRET?'v2':'';
  const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm',key(version),iv);
  const payload = Buffer.concat([cipher.update(JSON.stringify(value)),cipher.final()]);
  const encrypted = Buffer.concat([iv,cipher.getAuthTag(),payload]).toString('base64');
  await db.query('INSERT INTO dot_connections(id,encrypted) VALUES ($1,$2) ON CONFLICT(id) DO UPDATE SET encrypted=$2', [id,version?'v2.'+encrypted:encrypted]);
}
export async function mailConfig(db, id = 'smtp') {
  const row = (await db.query("SELECT encrypted FROM dot_connections WHERE id=$1",[id])).rows[0];
  if (!row) return null;
  const v2=row.encrypted.startsWith('v2.');
  const bytes = Buffer.from(v2?row.encrypted.slice(3):row.encrypted,'base64'), decipher = createDecipheriv('aes-256-gcm',key(v2?'v2':''),bytes.subarray(0,12));
  decipher.setAuthTag(bytes.subarray(12,28));
  return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)),decipher.final()]).toString());
}
export async function saveThreads(db, token) {
 const profile=await fetch('https://graph.threads.net/v1.0/me?fields=id,username',{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(15000)});
 const user=await profile.json();
 if(!profile.ok||!user.id) throw new DotError('Токен Threads недействителен или истёк');
 await saveConnection(db,'threads',{token,id:user.id,username:user.username});
 return {username:user.username};
}
export async function mailTransport(db) {
  const config = await mailConfig(db);
  if (config) return { from:config.from, transport:nodemailer.createTransport({host:config.host,port:config.port,secure:config.secure,auth:config.user ? {user:config.user,pass:config.password} : undefined,connectionTimeout:10000,socketTimeout:20000}) };
  if (process.env.SMTP_URL && process.env.SMTP_FROM) return {from:process.env.SMTP_FROM,transport:nodemailer.createTransport(process.env.SMTP_URL)};
  throw new DotError('Подключите почту в настройках');
}
