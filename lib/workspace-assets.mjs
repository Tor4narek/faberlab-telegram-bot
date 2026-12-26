import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { head, get } from '@vercel/blob';
import { DocumentError } from './post-document.mjs';
import { assetId } from './post-blocks.mjs';
import { recordAssetOwner } from './workspace-identity.mjs';
import {localMediaEnabled,localMediaSize,readLocalMedia} from './local-media.mjs';

export const MAX_ASSET_BYTES=2_000_000_000;
export const allowedMedia=/^(?:image\/(?:png|jpeg|webp|gif|heic|heif)|video\/(?:mp4|quicktime|webm)|audio\/(?:mpeg|mp4|wav|x-wav|ogg|flac|x-flac|aac)|application\/(?:pdf|zip|octet-stream|vnd\.openxmlformats-officedocument\.[a-z.]+)|text\/plain)$/i;
const fail=(m,s=400)=>{throw new DocumentError(m,s);};
export const blobEnabled=()=>localMediaEnabled()||!!process.env.BLOB_READ_WRITE_TOKEN;
export function validPath(path){
  return typeof path==='string'&&/^workspace\/[0-9a-f-]{36}\/[a-zA-Z0-9_.-]{1,160}$/.test(path)&&assetId(path.split('/')[1]);
}
export const uploadActor=actor=>actor.id?'telegram:'+actor.id:'password-editor';
export async function reserveUpload(db,path,actor,metadata){
  if(!validPath(path))fail('Некорректный путь');
  const result=await db.query('INSERT INTO workspace_uploads(pathname,actor,metadata) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING pathname',
    [path,uploadActor(actor),JSON.stringify(metadata)]);
  if(!result.rows.length)fail('Путь загрузки уже занят',409);
}
export async function uploadReservation(db,path,actor=null){
  if(!validPath(path))fail('Некорректный путь');
  const row=(await db.query('SELECT * FROM workspace_uploads WHERE pathname=$1',[path])).rows[0];
  if(!row||(actor&&row.actor!==uploadActor(actor)))fail('Нет разрешения на загрузку',403);
  return {...row.metadata,ownerId:row.actor.startsWith('telegram:')?row.actor.slice(9):null};
}
export async function registerAsset(db,path,{filename,originalId,ownerId,localMime}={}) {
  if(!blobEnabled()||!validPath(path))fail('Хранилище недоступно');
  const meta=localMediaEnabled()&&localMime
    ?{pathname:path,contentType:localMime,size:await localMediaSize(path),etag:path}
    :await head(path);
  if(meta.pathname!==path||!allowedMedia.test(meta.contentType)||meta.size>MAX_ASSET_BYTES||!meta.size)
    fail('Неподдерживаемый файл');
  const id=path.split('/')[1];
  if(originalId&&!assetId(originalId))fail('Некорректный исходник');
  const inserted=await db.query(`INSERT INTO workspace_assets(id,pathname,mime,filename,size,digest,status,original_id)
    VALUES ($1,$2,$3,$4,$5,$6,'processing',$7) ON CONFLICT(id) DO NOTHING RETURNING id`,
    [id,path,meta.contentType,String(filename||path.split('/').at(-1)).slice(0,200),meta.size,meta.etag||path,originalId||null]);
  if(inserted.rows.length)await recordAssetOwner(db,id,ownerId);
  else if(localMime)fail('Файл с этим ID уже существует',409);
  return (await db.query('SELECT id,mime,filename,size,digest,status FROM workspace_assets WHERE id=$1',[id])).rows[0];
}
export async function processAsset(db,id) {
  if(!assetId(id))fail('Некорректный файл');
  const row=(await db.query('SELECT * FROM workspace_assets WHERE id=$1',[id])).rows[0];
  if(!row||row.status==='ready')return;
  const result=localMediaEnabled()?{statusCode:200,stream:readLocalMedia(row.pathname)}:await get(row.pathname,{access:'private',useCache:false});
  if(!result||result.statusCode!==200)fail('Не удалось открыть файл');
  const hash=createHash('sha256');let size=0;
  for await (const chunk of result.stream){hash.update(chunk);size+=chunk.length;}
  if(size!==Number(row.size))fail('Размер файла изменился');
  await db.query("UPDATE workspace_assets SET digest=$1,status='ready' WHERE id=$2",[hash.digest('hex'),id]);
}
export async function assetStream(row) {
  if(!row.pathname)return new Blob([row.content],{type:row.mime}).stream();
  const result=localMediaEnabled()?{statusCode:200,stream:readLocalMedia(row.pathname)}:await get(row.pathname,{access:'private'});
  if(!result||result.statusCode!==200)fail('Файл недоступен',404);
  return result.stream;
}
export async function assetRange(row,start,end) {
  if(row.pathname && localMediaEnabled()) return readLocalMedia(row.pathname,{start,end});
  if(!row.pathname) return new Blob([row.content.subarray(start,end+1)]).stream();
  return rangeStream(await assetStream(row),start,end);
}
export function rangeStream(stream,start,end) {
  const reader=stream.getReader();let offset=0;
  return new ReadableStream({
    async pull(controller){
      while(true){
        const {done,value}=await reader.read();
        if(done){controller.close();return;}
        const from=Math.max(0,start-offset),to=Math.min(value.length,end+1-offset);offset+=value.length;
        if(to>from)controller.enqueue(value.subarray(from,to));
        if(offset>end){await reader.cancel();controller.close();return;}
        if(to>from)return;
      }
    },cancel(){return reader.cancel();}
  });
}
function signingSecret(){return process.env.WORKSPACE_MEDIA_SIGNING_SECRET||process.env.CRON_SECRET||'';}
export function signedAssetUrl(id) {
  const base=process.env.PUBLIC_BASE_URL,secret=signingSecret();
  if(!assetId(id)||!secret||!base||!/^https:\/\//.test(base))fail('Настройте PUBLIC_BASE_URL и WORKSPACE_MEDIA_SIGNING_SECRET для отправки файлов');
  const exp=Math.floor(Date.now()/1000)+3600,body=id+'.'+exp;
  const sig=createHmac('sha256',secret).update(body).digest('base64url');
  return base.replace(/\/$/,'')+'/api/workspace/file/'+id+'/'+exp+'.'+sig;
}
export function verifyAssetSignature(id,token) {
  if(!assetId(id)||!signingSecret())return false;
  const [exp,sig]=String(token).split('.');
  if(!/^\d+$/.test(exp)||Number(exp)<Date.now()/1000||Number(exp)>Date.now()/1000+3700||!sig)return false;
  const want=Buffer.from(createHmac('sha256',signingSecret()).update(id+'.'+exp).digest('base64url')),got=Buffer.from(sig);
  return want.length===got.length&&timingSafeEqual(want,got);
}
