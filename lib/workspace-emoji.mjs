import { tg } from './telegram.mjs';
import { DocumentError } from './post-document.mjs';
import { inTransaction } from './db.mjs';
const fail=(m,s=400)=>{throw new DocumentError(m,s);};
export function emojiPackName(value){
  const m=/^(?:https:\/\/t\.me\/addemoji\/)?([A-Za-z][A-Za-z0-9_]{0,63})\/?$/.exec(String(value||'').trim());
  if(!m)fail('Укажите ссылку t.me/addemoji или имя пака');return m[1];
}
export async function emojiPacks(db,includeHidden=false){
  return (await db.query('SELECT * FROM workspace_emoji_packs WHERE ($1::boolean OR NOT hidden) ORDER BY position,name',[includeHidden])).rows;
}
export async function importEmojiPack(db,value){
  const name=emojiPackName(value),set=await tg('getStickerSet',{name});
  if(set.sticker_type!=='custom_emoji')fail('Это не пак пользовательских эмодзи');
  const items=set.stickers.filter(s=>/^\d+$/.test(s.custom_emoji_id||'')).map(s=>({id:s.custom_emoji_id,
    text:s.emoji||'▫️',preview:s.thumbnail?.file_id||(!s.is_animated&&!s.is_video?s.file_id:null),animated:!!(s.is_animated||s.is_video)}));
  if(!items.length)fail('В паке нет эмодзи');
  await db.query(`INSERT INTO workspace_emoji_packs(name,title,items,position) VALUES ($1,$2,$3,COALESCE((SELECT max(position)+1 FROM workspace_emoji_packs),0))
    ON CONFLICT(name) DO UPDATE SET title=$2,items=$3,hidden=false,updated_at=now()`,[name,set.title,JSON.stringify(items)]);
  return {name,title:set.title,items};
}
export async function updateEmojiPack(db,name,{hidden,position}){
  name=emojiPackName(name);
  if(hidden!==undefined&&typeof hidden!=='boolean'||position!==undefined&&(!Number.isInteger(position)||position<0||position>10000))fail('Проверьте настройки пака');
  return inTransaction(db,async c=>{
    const packs=(await c.query('SELECT * FROM workspace_emoji_packs ORDER BY position,name FOR UPDATE')).rows;
    const index=packs.findIndex(p=>p.name===name);if(index<0)fail('Пак не найден',404);
    if(position!==undefined){const p=packs.splice(index,1)[0];packs.splice(Math.min(position,packs.length),0,p);
      for(let i=0;i<packs.length;i++)await c.query('UPDATE workspace_emoji_packs SET position=$1 WHERE name=$2',[i,packs[i].name]);}
    if(hidden!==undefined)await c.query('UPDATE workspace_emoji_packs SET hidden=$1,updated_at=now() WHERE name=$2',[hidden,name]);
    return (await c.query('SELECT * FROM workspace_emoji_packs WHERE name=$1',[name])).rows[0];
  });
}
export async function emojiPreview(db,id){
  if(!/^\d+$/.test(id))fail('Некорректный эмодзи');
  const row=(await db.query("SELECT item FROM workspace_emoji_packs p CROSS JOIN LATERAL jsonb_array_elements(p.items) item WHERE item->>'id'=$1 AND NOT p.hidden LIMIT 1",[id])).rows[0];
  if(!row?.item?.preview)fail('Превью недоступно',404);
  const file=await tg('getFile',{file_id:row.item.preview});
  if(!file.file_path||file.file_size>5_000_000||file.file_path.includes('..'))fail('Превью недоступно',404);
  const base=(process.env.TELEGRAM_BOT_API_BASE||'https://api.telegram.org').replace(/\/$/,'');
  const r=await fetch(base+'/file/bot'+process.env.TELEGRAM_BOT_TOKEN+'/'+file.file_path,{signal:AbortSignal.timeout(15000)});
  if(!r.ok||!r.headers.get('content-type')?.startsWith('image/'))fail('Превью недоступно',404);
  return new Response(r.body,{headers:{'Content-Type':r.headers.get('content-type'),'Cache-Control':'private, max-age=3600','X-Content-Type-Options':'nosniff'}});
}
