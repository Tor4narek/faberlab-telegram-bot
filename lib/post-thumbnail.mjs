import {mediaById,mediaBytes} from './workspace-posts.mjs';

const cache=new Map();
let bytes=0;
export async function postThumbnail(db,id){
  if(cache.has(id))return cache.get(id);
  const {default:sharp}=await import('sharp');
  const media=await mediaById(db,id);
  const png=await sharp(await mediaBytes(media)).resize({width:480,withoutEnlargement:true}).png().toBuffer();
  if(!cache.has(id)){
    cache.set(id,png);
    bytes+=png.length;
    while(bytes>8*1024*1024){
      const oldest=cache.keys().next().value;
      bytes-=cache.get(oldest).length;
      cache.delete(oldest);
    }
  }
  return png;
}
