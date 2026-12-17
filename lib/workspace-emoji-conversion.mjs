import { randomBytes } from 'node:crypto';
import { DocumentError } from './post-document.mjs';
import { tg, TelegramError } from './telegram.mjs';
import { partnerBotToken } from './workspace-partners.mjs';
import { requireId } from './workspace-posts.mjs';

const fail=(m,s=400)=>{throw new DocumentError(m,s);};
export const emojiConversionVerified=()=>process.env.WORKSPACE_EMOJI_CONVERSION_VERIFIED==='1';
export async function managedEmojiSets(db,workspaceId){
  return (await db.query('SELECT name,title,owner_telegram_id,items FROM workspace_emoji_sets WHERE workspace_id IS NOT DISTINCT FROM $1::uuid ORDER BY created_at DESC',[workspaceId||null])).rows;
}
export async function convertMediaEmoji(db,form,workspaceId){
  const requestId=String(form.get('requestId')||''),owner=String(form.get('owner')||''),title=String(form.get('title')||'').trim();
  const setName=String(form.get('setName')||''),fallback=String(form.get('fallback')||'✨'),file=form.get('file');
  const test=form.get('test')==='true',format=String(form.get('format')||'');
  requireId(requestId);
  if(!emojiConversionVerified()&&!test)fail('Сначала проверьте транспорт эмодзи на тестовом паке',409);
  if(!/^\d{1,15}$/.test(owner)||!title||title.length>64||![...fallback].length||[...fallback].length>8||
    !file||typeof file==='string'||!['static','video'].includes(format)||file.size>256000||!file.size)
    fail('Проверьте владельца, название и файл эмодзи');
  const bytes=Buffer.from(await file.arrayBuffer());
  if(format==='static'&&!((bytes[0]===0x89&&bytes[1]===0x50)||(bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP'))||
    format==='video'&&!bytes.subarray(0,4).equals(Buffer.from([0x1a,0x45,0xdf,0xa3])))fail('Некорректный формат файла');
  const botToken=await partnerBotToken(db,workspaceId);
  const prior=(await db.query('SELECT c.*,s.workspace_id,s.owner_telegram_id FROM workspace_emoji_conversions c LEFT JOIN workspace_emoji_sets s ON s.name=c.set_name WHERE c.id=$1',[requestId])).rows[0];
  if(prior){
    if(prior.status==='done'&&(prior.workspace_id||null)===(workspaceId||null)&&String(prior.owner_telegram_id)===owner)return prior.result;
    fail('Предыдущая попытка требует проверки в Telegram',409);
  }
  let name=setName,old;
  if(name){
    old=(await db.query('SELECT * FROM workspace_emoji_sets WHERE name=$1 AND workspace_id IS NOT DISTINCT FROM $2::uuid',[name,workspaceId||null])).rows[0];
    if(!old||String(old.owner_telegram_id)!==owner)fail('Пак не принадлежит указанному владельцу',403);
  }else{
    const me=await tg('getMe',{},{botToken});
    if(!/^[A-Za-z0-9_]+$/.test(me.username||''))fail('У бота нет имени');
    name='fl_'+randomBytes(6).toString('hex')+'_by_'+me.username;
    if(name.length>64)fail('Имя бота слишком длинное для пака');
  }
  const claim=await db.query("INSERT INTO workspace_emoji_conversions(id,set_name,status) VALUES ($1,$2,'working') ON CONFLICT DO NOTHING RETURNING id",[requestId,name]);
  if(!claim.rowCount){
    const prior=(await db.query('SELECT * FROM workspace_emoji_conversions WHERE id=$1',[requestId])).rows[0];
    if(prior?.status==='done'&&prior.set_name===name)return prior.result;
    fail('Предыдущая попытка требует проверки в Telegram',409);
  }
  const png=bytes[0]===0x89;
  const data=new FormData();data.set('user_id',owner);data.set('file',new Blob([bytes],{type:format==='static'?(png?'image/png':'image/webp'):'video/webm'}),format==='static'?(png?'emoji.png':'emoji.webp'):'emoji.webm');
  const sticker={sticker:'attach://file',format,emoji_list:[fallback]};
  if(old){data.set('name',name);data.set('sticker',JSON.stringify(sticker));}
  else{data.set('name',name);data.set('title',title);data.set('sticker_type','custom_emoji');data.set('stickers',JSON.stringify([sticker]));}
  try{
    await tg(old?'addStickerToSet':'createNewStickerSet',data,{multipart:true,botToken});
    const set=await tg('getStickerSet',{name},{botToken});
    const known=new Set((old?.items||[]).map(x=>x.id));
    const stickerResult=set.stickers.find(s=>s.custom_emoji_id&&!known.has(s.custom_emoji_id));
    if(!stickerResult)fail('Не удалось определить ID эмодзи. Проверьте пак в Telegram',502);
    const item={id:stickerResult.custom_emoji_id,text:stickerResult.emoji||fallback,animated:!!(stickerResult.is_animated||stickerResult.is_video)};
    const result={name,title:old?.title||title,item};
    if(old)await db.query('UPDATE workspace_emoji_sets SET items=items || $1::jsonb WHERE name=$2',[JSON.stringify([item]),name]);
    else await db.query('INSERT INTO workspace_emoji_sets(name,workspace_id,owner_telegram_id,title,items) VALUES ($1,$2,$3,$4,$5)',[name,workspaceId||null,owner,title,JSON.stringify([item])]);
    await db.query("UPDATE workspace_emoji_conversions SET status='done',result=$1 WHERE id=$2",[JSON.stringify(result),requestId]);
    return result;
  }catch(e){
    await db.query('UPDATE workspace_emoji_conversions SET status=$1 WHERE id=$2',[e instanceof TelegramError&&[400,403,429].includes(e.errorCode)?'rejected':'unknown',requestId]);
    if(e instanceof TelegramError)fail(e.message);
    fail('Результат неизвестен. Проверьте пак в Telegram перед повтором',502);
  }
}
