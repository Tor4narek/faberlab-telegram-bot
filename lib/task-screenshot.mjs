import sharp from 'sharp';
import {inTransaction} from './db.mjs';
import {DotError} from './dot.mjs';
export const MAX_SCREENSHOT_BYTES=3*1024*1024;
export async function uploadScreenshot(db,id,actor,attempt,bytes,name='screenshot.png') {
 if(!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>MAX_SCREENSHOT_BYTES) throw new DotError('Загрузите PNG или JPG размером до 3 МБ',413);
 let image;
 try {
  const source=sharp(bytes,{limitInputPixels:25000000,animated:false});
  const metadata=await source.metadata();
  if(!['png','jpeg'].includes(metadata.format)||!metadata.width||!metadata.height) throw Error();
  image=await source.rotate().resize({width:4096,height:4096,fit:'inside',withoutEnlargement:true}).png().toBuffer();
 } catch {throw new DotError('Не удалось прочитать изображение. Нужен PNG или JPG');}
 if(image.length>9*1024*1024) throw new DotError('Изображение слишком большое после обработки. Уменьшите размеры скриншота',413);
 return inTransaction(db,async client=>{
  const row=(await client.query('SELECT * FROM dot_tasks WHERE id=$1 FOR UPDATE',[id])).rows[0];
  if(!row||row.status!=='working'||row.owner!==actor||row.attempt!==attempt||new Date(row.lease_until)<=new Date()) throw new DotError('Захват задачи недействителен',409);
  if(row.snapshot.process!=='post') throw new DotError('Скриншот доступен для задачи подготовки поста');
  const filename=String(name).replace(/[\x00-\x1f\\/]/g,'').slice(0,160)||'screenshot.png';
  await client.query('INSERT INTO dot_screenshots(task_id,attempt,image,filename) VALUES ($1,$2,$3,$4) ON CONFLICT(task_id) DO UPDATE SET attempt=$2,image=$3,filename=$4,created_at=now()',[id,attempt,image,filename]);
  return {filename,bytes:image.length};
 });
}
