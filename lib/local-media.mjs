import {resolve,dirname} from 'node:path';
import {mkdir,stat,unlink} from 'node:fs/promises';
import {createReadStream,createWriteStream} from 'node:fs';
import {Readable,Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';
export const localMediaEnabled=()=>!!process.env.WORKSPACE_MEDIA_DIR;
function location(path){
 if(!localMediaEnabled()||!/^workspace\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[a-zA-Z0-9_.-]{1,160}$/i.test(path))throw Error('Invalid media path');
 return resolve(process.env.WORKSPACE_MEDIA_DIR,path);
}
export async function writeLocalMedia(path,body,size,max){
 const dest=location(path);await mkdir(dirname(dest),{recursive:true});
 let bytes=0;
 const limit=new Transform({transform(chunk,encoding,cb){bytes+=chunk.length;cb(bytes>max?Error('File too large'):null,chunk);}});
 try{
  await pipeline(Readable.fromWeb(body),limit,createWriteStream(dest,{flags:'wx',mode:0o600}));
  if(bytes!==size)throw Error('File size mismatch');
 }catch(e){if(e.code!=='EEXIST')await unlink(dest).catch(()=>{});throw e;}
}
export const localMediaSize=async path=>(await stat(location(path))).size;
export const readLocalMedia=(path,range)=>Readable.toWeb(createReadStream(location(path),range));

export async function discardUnregistered(db,path){
 const linked=await db.query('SELECT 1 FROM workspace_assets WHERE pathname=$1',[path]);
 if(!linked.rows.length)await unlink(location(path));
}
