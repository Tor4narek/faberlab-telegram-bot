import { isSecureRequest } from './request-origin.mjs';
import { createHmac, createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { readSession } from './board-session.mjs';
import { DocumentError } from './post-document.mjs';
const fail=(m='Недостаточно прав',s=403)=>{throw new DocumentError(m,s);};
const secret=()=>process.env.DOT_SESSION_SECRET||'';
const sign=s=>createHmac('sha256',secret()).update(s).digest('base64url');
function equal(a,b){const x=Buffer.from(a||''),y=Buffer.from(b||'');return x.length===y.length&&timingSafeEqual(x,y);}
export const cookieValue=(req,name)=>req.headers.get('cookie')?.split('; ').find(x=>x.startsWith(name+'='))?.slice(name.length+1)||'';
function signed(data){if(!secret())fail('Вход не настроен',503);const p=Buffer.from(JSON.stringify(data)).toString('base64url');return p+'.'+sign(p);}
function verified(token){const [p,s]=String(token).split('.');if(!p||!secret()||!equal(s,sign(p)))return null;
  try{const data=JSON.parse(Buffer.from(p,'base64url'));return data.exp>Date.now()?data:null;}catch{return null;}}
export function workspaceSession(id){return signed({role:'workspace',uid:String(id),exp:Date.now()+8*3600000});}
export async function workspaceActor(db,req){
  const token=cookieValue(req,'dot_session'),role=readSession(token);
  if(role==='editor')return {owner:true,role:'editor',id:null,targets:null};
  if(role!=='workspace')fail('Требуется вход редактора',role?403:401);
  const data=verified(token);if(!/^\d+$/.test(data?.uid||''))fail();
  const actor=await telegramActor(db,data.uid);if(!actor)fail();return actor;
}
export async function boardRole(db,req,role){
  if(role!=='workspace')return role;
  return (await workspaceActor(db,req)).owner?'editor':'workspace';
}
export async function telegramActor(db,id,{legacy=false}={}){
  if(!/^\d+$/.test(String(id)))return null;
  const member=(await db.query('SELECT * FROM workspace_members WHERE telegram_id=$1',[id])).rows[0];
  if(member&&!member.active)return null;
  if(!member){
    if(legacy&&(process.env.ALLOWED_USER_IDS||'').split(',').map(x=>x.trim()).includes(String(id)))return {owner:true,role:'legacy',id:String(id),targets:null};
    return null;
  }
  const targets=member.role==='owner'?null:(await db.query('SELECT target FROM workspace_channel_grants WHERE telegram_id=$1',[id])).rows.map(r=>r.target);
  return {owner:member.role==='owner',role:'workspace',id:String(id),targets};
}
export const actorKey=actor=>actor?.id?'telegram:'+actor.id:actor?'password-editor':null;
export async function recheckActor(db,key,post,target){
  if(!key||key==='password-editor')return;
  if(!/^telegram:\d+$/.test(key))fail();
  const actor=await telegramActor(db,key.slice(9),{legacy:true});if(!actor)fail('Доступ редактора отозван');
  await assertPost(db,actor,post);assertTarget(actor,target);
}
export function assertTarget(actor,target){
  if(!actor.owner&&(!target||!actor.targets.includes(target)))fail('Нет доступа к каналу');
}
export function assertDocument(actor,doc){
  if(actor.owner)return;
  assertTarget(actor,doc?.target);
  for(const key of Object.keys(doc?.variants||{}))if(key.includes(':'))assertTarget(actor,key);
}
export async function assertPost(db,actor,post){
  if(post.removed_at)fail('Пост не найден',404);
  assertDocument(actor,post.document);
  if(!actor.owner){
    const targets=(await db.query('SELECT target FROM workspace_deliveries WHERE post_id=$1 UNION SELECT target FROM workspace_schedules WHERE post_id=$1',[post.id])).rows;
    targets.forEach(x=>assertTarget(actor,x.target));
  }
}
export async function assertMedia(db,actor,id){
  if(actor.owner)return;
  if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id||''))fail('Некорректный файл');
  const own=(await db.query('SELECT asset_id FROM workspace_asset_owners WHERE asset_id=$1 AND telegram_id=$2',[id,actor.id])).rows[0];
  if(own)return;
  const linked=(await db.query("SELECT id,document,removed_at FROM workspace_posts WHERE workspace_document_refs(document) @> ARRAY[lower($1)]",[id])).rows;
  for(const post of linked){if(!documentMediaIds(post.document).has(id.toLowerCase()))continue;try{await assertPost(db,actor,post);return;}catch{}}
  fail('Нет доступа к файлу');
}
export async function recordAssetOwner(db,id,actorId){
  if(actorId)await db.query('INSERT INTO workspace_asset_owners(asset_id,telegram_id) VALUES ($1,$2) ON CONFLICT DO NOTHING',[id,actorId]);
}
function documentMediaIds(doc){
  const ids=new Set();
  const walk=(v,key='')=>{if(typeof v==='string'){
    if(['assetId','screenshotId','originalAssetId','convertedAssetId','coverAssetId'].includes(key)&&/^[0-9a-f-]{36}$/i.test(v))ids.add(v);
    for(const m of v.matchAll(/asset:([0-9a-f-]{36})/gi))ids.add(m[1]);
  }else if(Array.isArray(v))v.forEach(x=>walk(x));else if(v&&typeof v==='object')Object.entries(v).forEach(([k,x])=>walk(x,k));};
  walk(doc);
  return new Set([...ids].map(id=>id.toLowerCase()));
}
export async function assertDocumentMedia(db,actor,doc){
  if(actor.owner)return;
  for(const id of documentMediaIds(doc))await assertMedia(db,actor,id);
}
export async function allowTelegramUser(db,id,name=''){
  if(!/^\d+$/.test(String(id)))fail('Некорректный ID');
  const owners=(process.env.WORKSPACE_OWNER_TELEGRAM_IDS||'').split(',').map(x=>x.trim());
  if(owners.includes(String(id)))await db.query("INSERT INTO workspace_members(telegram_id,display_name,role) VALUES ($1,$2,'owner') ON CONFLICT(telegram_id) DO NOTHING",[id,name]);
  const member=(await db.query('SELECT * FROM workspace_members WHERE telegram_id=$1 AND active=true',[id])).rows[0];
  if(!member)fail('Владелец ещё не выдал вам доступ');
  return workspaceSession(id);
}
export function validateMiniApp(data){
  if(!process.env.TELEGRAM_BOT_TOKEN||typeof data!=='string'||data.length>12000)fail('Нет данных Mini App');
  const params=new URLSearchParams(data),hash=params.get('hash');params.delete('hash');
  if(!hash||new Set(params.keys()).size!==[...params.keys()].length)fail('Некорректная подпись');
  const check=[...params.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>k+'='+v).join('\n');
  const key=createHmac('sha256','WebAppData').update(process.env.TELEGRAM_BOT_TOKEN).digest();
  if(!equal(hash,createHmac('sha256',key).update(check).digest('hex')))fail('Некорректная подпись');
  const date=Number(params.get('auth_date'));if(!date||Math.abs(Date.now()/1000-date)>86400)fail('Данные входа устарели');
  try{const user=JSON.parse(params.get('user'));if(!Number.isSafeInteger(user.id)||user.is_bot)throw Error();return user;}
  catch{fail('Некорректный пользователь');}
}
export function oauthConfig(){
  const id=process.env.TELEGRAM_LOGIN_CLIENT_ID,secret=process.env.TELEGRAM_LOGIN_CLIENT_SECRET,base=process.env.PUBLIC_BASE_URL?.replace(/\/$/,'');
  return id&&secret&&base?{id,secret,callback:base+'/api/workspace/auth/callback'}:null;
}
export function beginOAuth(){
  const config=oauthConfig();if(!config)fail('Вход Telegram не настроен',503);
  const state=randomBytes(32).toString('base64url'),verifier=randomBytes(48).toString('base64url'),nonce=randomBytes(32).toString('base64url');
  const challenge=createHash('sha256').update(verifier).digest('base64url');
  const url=new URL('https://oauth.telegram.org/auth');url.search=new URLSearchParams({client_id:config.id,redirect_uri:config.callback,
    response_type:'code',scope:'openid profile',state,nonce,code_challenge:challenge,code_challenge_method:'S256'}).toString();
  return {url:url.href,cookie:signed({state,verifier,nonce,exp:Date.now()+600000})};
}
const jwks=createRemoteJWKSet(new URL('https://oauth.telegram.org/.well-known/jwks.json'));
export function telegramIdentityFromClaims(payload,nonce){
  if(typeof payload.nonce!=='string'||!nonce||!equal(payload.nonce,nonce))fail('Не удалось подтвердить сессию Telegram. Начните вход заново.');
  const id=typeof payload.id==='number'&&Number.isSafeInteger(payload.id)?String(payload.id):typeof payload.id==='string'?payload.id:'';
  if(!/^[1-9]\d{0,15}$/.test(id)||!Number.isSafeInteger(Number(id)))fail('Telegram не передал корректный ID пользователя.');
  return id;
}
export async function finishOAuth(db,req){
  const config=oauthConfig(),saved=verified(cookieValue(req,'workspace_oauth')),url=new URL(req.url);
  if(!config||!saved||!equal(saved.state,url.searchParams.get('state'))||!url.searchParams.get('code'))fail('Проверка входа не пройдена');
  const r=await fetch('https://oauth.telegram.org/token',{method:'POST',headers:{Authorization:'Basic '+Buffer.from(config.id+':'+config.secret).toString('base64'),
    'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'authorization_code',code:url.searchParams.get('code'),
      client_id:config.id,redirect_uri:config.callback,code_verifier:saved.verifier}),signal:AbortSignal.timeout(15000)});
  if(!r.ok)fail('Telegram отклонил вход',401);
  const result=await r.json(),{payload}=await jwtVerify(result.id_token,jwks,{issuer:'https://oauth.telegram.org',audience:config.id,algorithms:['RS256']});
  let id;
  try{id=telegramIdentityFromClaims(payload,saved.nonce);}
  catch(error){
    console.warn('Telegram identity claims rejected',{noncePresent:typeof payload.nonce==='string',nonceMatches:typeof payload.nonce==='string'&&equal(payload.nonce,saved.nonce),idType:typeof payload.id});
    throw error;
  }
  return allowTelegramUser(db,id,String(payload.name||'').slice(0,200));
}
export function sessionCookie(token,req){
  return 'dot_session='+token+'; HttpOnly; Path=/; Max-Age=28800; SameSite='+
    (isSecureRequest(req)?'None; Secure':'Lax');
}
