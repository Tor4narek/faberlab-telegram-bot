import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { DocumentError } from './post-document.mjs';
import { inTransaction } from './db.mjs';
import { tg } from './telegram.mjs';
import { requireId } from './workspace-posts.mjs';

const fail=(message,status=400)=>{throw new DocumentError(message,status);};
const telegramId=id=>/^\d{1,15}$/.test(String(id||''));
function key(){
  if((process.env.DOT_SESSION_SECRET||'').length<32)fail('Для подключения ботов настройте DOT_SESSION_SECRET длиной от 32 символов',503);
  return createHash('sha256').update('workspace-bot-encryption:'+process.env.DOT_SESSION_SECRET).digest();
}
function seal(value){
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key(),iv);
  const data=Buffer.concat([cipher.update(JSON.stringify(value),'utf8'),cipher.final()]);
  return [iv,cipher.getAuthTag(),data].map(x=>x.toString('base64url')).join('.');
}
function unseal(value){
  try{
    const [iv,tag,data]=value.split('.').map(x=>Buffer.from(x,'base64url'));
    const cipher=createDecipheriv('aes-256-gcm',key(),iv);cipher.setAuthTag(tag);
    return JSON.parse(Buffer.concat([cipher.update(data),cipher.final()]).toString('utf8'));
  }catch{fail('Не удалось открыть ключ подключения. Переподключите бота',503);}
}
async function call(method,data,botToken){
  try{return await tg(method,data,{botToken});}
  catch{fail('Telegram не подтвердил операцию '+method+'. Проверьте токен и права бота',502);}
}
async function botRow(db,id){
  requireId(id);const row=(await db.query('SELECT * FROM workspace_bots WHERE id=$1',[id])).rows[0];
  if(!row)fail('Бот не найден',404);return row;
}
function manage(actor,bot){
  if(!actor.owner&&(!actor.id||String(actor.id)!==String(bot.owner_telegram_id)))fail('Нет доступа к боту',403);
}
export async function assertPartnerManagement(db,actor,id){const bot=await botRow(db,id);manage(actor,bot);}
export async function partnerSettings(db,actor){
  const rows=(await db.query(`SELECT b.id,b.username,b.owner_telegram_id,b.status,
    COALESCE((SELECT json_agg(json_build_object('target',c.target,'label',d.label)) FROM workspace_bot_channels c
      JOIN dot_channels d ON 'telegram:'||d.id=c.target WHERE c.bot_id=b.id),'[]'::json) AS channels
    FROM workspace_bots b WHERE $1::boolean OR b.owner_telegram_id=$2::bigint ORDER BY b.created_at`,
    [!!actor.owner,actor.id||null])).rows;
  if(!actor.owner&&!rows.length)fail('Нет доступа к подключению ботов',403);
  const members=(await db.query(`SELECT g.telegram_id,m.display_name,m.active,g.target FROM workspace_channel_grants g
    JOIN workspace_members m ON m.telegram_id=g.telegram_id JOIN workspace_bot_channels c ON c.target=g.target
    JOIN workspace_bots b ON b.id=c.bot_id WHERE $1::boolean OR b.owner_telegram_id=$2::bigint`,[!!actor.owner,actor.id||null])).rows;
  return {canConnect:!!actor.owner,rows,members};
}
export async function connectPartner(db,actor,input){
  if(!actor.owner)fail('Требуются права владельца',403);
  const token=String(input.token||'').trim(),owner=String(input.owner||'');
  if(!/^\d{6,15}:[A-Za-z0-9_-]{30,100}$/.test(token)||!telegramId(owner)||input.replaceWebhook!==true)
    fail('Проверьте токен, ID владельца и согласие на замену webhook');
  if(token===process.env.TELEGRAM_BOT_TOKEN)fail('Основной бот уже подключён');
  const base=(process.env.PUBLIC_BASE_URL||'').replace(/\/$/,'');
  if(!/^https:\/\/[^/]+/.test(base))fail('Настройте HTTPS PUBLIC_BASE_URL',503);
  const me=await call('getMe',{},token);
  const existing=(await db.query('SELECT * FROM workspace_bots WHERE telegram_bot_id=$1',[me.id])).rows[0];
  if(existing&&String(existing.owner_telegram_id)!==owner)fail('Бот уже подключён к другому пространству',409);
  const id=existing?.id||randomUUID(),secret=randomBytes(32).toString('base64url');
  const encrypted=seal({token,secret});
  await inTransaction(db,async c=>{
    await c.query(`INSERT INTO workspace_bots(id,telegram_bot_id,username,owner_telegram_id,encrypted,status)
      VALUES ($1,$2,$3,$4,$5,'pending') ON CONFLICT(telegram_bot_id) DO UPDATE SET
      encrypted=EXCLUDED.encrypted,status='pending',username=EXCLUDED.username`,[id,me.id,me.username||'',owner,encrypted]);
    await c.query(`INSERT INTO workspace_members(telegram_id,role,active) VALUES ($1,'editor',true)
      ON CONFLICT(telegram_id) DO NOTHING`,[owner]);
  });
  try{
    await call('setWebhook',{url:base+'/api/workspace/partner/'+id,secret_token:secret,
      allowed_updates:['message','callback_query','inline_query']},token);
    await db.query("UPDATE workspace_bots SET status='active' WHERE id=$1",[id]);
  }catch(e){await db.query("UPDATE workspace_bots SET status='error' WHERE id=$1",[id]);throw e;}
  return partnerSettings(db,actor);
}
export async function connectPartnerChannel(db,actor,id,channel){
  const bot=await botRow(db,id);manage(actor,bot);
  if(bot.status!=='active')fail('Сначала подключите бота');
  const {token}=unseal(bot.encrypted),me=await call('getMe',{},token);
  const chat=await call('getChat',{chat_id:String(channel||'')},token);
  const member=await call('getChatMember',{chat_id:chat.id,user_id:me.id},token);
  if(chat.type!=='channel'||!(member.can_post_messages||member.status==='creator'))fail('Боту нужны права публикации в канале');
  const target='telegram:'+chat.id;
  await inTransaction(db,async c=>{
    await c.query('SELECT pg_advisory_xact_lock(hashtext($1))',[target]);
    const old=(await c.query('SELECT bot_id FROM workspace_bot_channels WHERE target=$1',[target])).rows[0];
    const known=(await c.query('SELECT id FROM dot_channels WHERE id=$1',[String(chat.id)])).rows[0];
    if((old&&old.bot_id!==id)||(known&&!old)||String(chat.id)===process.env.TARGET_CHANNEL_ID)
      fail('Канал уже подключён к другому боту',409);
    await c.query('INSERT INTO dot_channels(id,label) VALUES ($1,$2) ON CONFLICT(id) DO UPDATE SET label=EXCLUDED.label',[String(chat.id),chat.title]);
    await c.query('INSERT INTO workspace_bot_channels(target,bot_id) VALUES ($1,$2) ON CONFLICT DO NOTHING',[target,id]);
    await c.query('INSERT INTO workspace_channel_grants(telegram_id,target) VALUES ($1,$2) ON CONFLICT DO NOTHING',[bot.owner_telegram_id,target]);
  });
  return partnerSettings(db,actor);
}
export async function grantPartnerChannel(db,actor,id,input){
  const bot=await botRow(db,id);manage(actor,bot);
  const user=String(input.telegramId||''),target=String(input.target||'');
  if(!telegramId(user))fail('Проверьте Telegram ID');
  const channel=(await db.query('SELECT target FROM workspace_bot_channels WHERE bot_id=$1 AND target=$2',[id,target])).rows[0];
  if(!channel)fail('Канал не относится к этому боту',403);
  await inTransaction(db,async c=>{
    await c.query(`INSERT INTO workspace_members(telegram_id,display_name,role) VALUES ($1,$2,'editor')
      ON CONFLICT(telegram_id) DO NOTHING`,[user,String(input.name||'').slice(0,200)]);
    if(input.remove)await c.query('DELETE FROM workspace_channel_grants WHERE telegram_id=$1 AND target=$2',[user,target]);
    else await c.query('INSERT INTO workspace_channel_grants(telegram_id,target) VALUES ($1,$2) ON CONFLICT DO NOTHING',[user,target]);
  });
  return partnerSettings(db,actor);
}
export async function workspaceForTarget(db,target){
  if(!target||!target.startsWith('telegram:'))return null;
  return (await db.query('SELECT bot_id FROM workspace_bot_channels WHERE target=$1',[target])).rows[0]?.bot_id||null;
}
export async function assertWorkspaceDocument(db,doc,workspaceId){
  const targets=[doc?.target,...Object.keys(doc?.variants||{}).filter(x=>x.includes(':'))];
  if(workspaceId&&!doc?.target)fail('Выберите канал пространства');
  for(const target of targets)if(await workspaceForTarget(db,target)!==(workspaceId||null))fail('Каналы должны принадлежать одному пространству',403);
}
export async function partnerToken(db,target){
  const id=await workspaceForTarget(db,target);if(!id)return undefined;
  const bot=await botRow(db,id);if(bot.status!=='active')fail('Партнёрский бот недоступен',503);
  return unseal(bot.encrypted).token;
}
export async function partnerBotToken(db,id){
  if(!id)return undefined;
  const bot=await botRow(db,id);if(bot.status!=='active')fail('Партнёрский бот недоступен',503);
  return unseal(bot.encrypted).token;
}
export async function partnerWebhook(db,id,header){
  const bot=await botRow(db,id);if(bot.status!=='active')fail('Бот отключён',403);
  const credentials=unseal(bot.encrypted),a=Buffer.from(header||''),b=Buffer.from(credentials.secret);
  if(a.length!==b.length||!timingSafeEqual(a,b))fail('Forbidden',403);
  const targets=(await db.query('SELECT target FROM workspace_bot_channels WHERE bot_id=$1',[id])).rows.map(r=>r.target);
  return {...bot,token:credentials.token,targets};
}
