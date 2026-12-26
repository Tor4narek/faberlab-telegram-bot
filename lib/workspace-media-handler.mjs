import {assertMedia} from './workspace-identity.mjs';
import {DocumentError} from './post-document.mjs';
import {mediaById,storeMedia} from './workspace-posts.mjs';
import { assetStream, assetRange, blobEnabled, registerAsset, uploadReservation, MAX_ASSET_BYTES } from './workspace-assets.mjs';
import { start } from 'workflow/api';
import { assetWorkflow } from '../workflows/assets.mjs';

export async function handleMedia({db,actor,req,id,action,json}){
    if(id==='capabilities'&&req.method==='GET')
      return json({localUpload:!!process.env.WORKSPACE_MEDIA_DIR,directUpload:blobEnabled()&&!process.env.WORKSPACE_MEDIA_DIR,maxBytes:blobEnabled()?MAX_ASSET_BYTES:3000000});
    if(id==='complete'&&req.method==='POST'){
      const body=await req.json(),metadata=await uploadReservation(db,body.pathname,actor),row=await registerAsset(db,body.pathname,metadata);
      if(row.status!=='ready')await start(assetWorkflow,[row.id]);
      return json(row,201);
    }
    if(action==='retry'&&req.method==='POST'){
      await assertMedia(db,actor,id);
      const row=await mediaById(db,id);if(!row.pathname)throw new DocumentError('Повтор не требуется');
      await start(assetWorkflow,[id]);return json({ok:true},202);
    }
    if (id && req.method === 'GET') {
      await assertMedia(db,actor,id);
      const media = await mediaById(db,id);
      const size=Number(media.size||media.content?.length),headers={'Content-Type':media.mime,'Cache-Control':'private, no-store',
        'X-Content-Type-Options':'nosniff','Accept-Ranges':'bytes','Content-Length':String(size)};
      const range=req.headers.get('range'),match=range&&/^bytes=(\d+)-(\d*)$/.exec(range);
      if(range){
        if(!match||Number(match[1])>=size)return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+size}});
        const from=Number(match[1]),to=Math.min(match[2]?Number(match[2]):size-1,size-1);
        if(to<from)return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+size}});
        return new Response(await assetRange(media,from,to),{status:206,headers:{...headers,'Content-Length':String(to-from+1),'Content-Range':'bytes '+from+'-'+to+'/'+size}});
      }
      return new Response(await assetStream(media),{headers});
    }
    if (req.method === 'POST') {
      if (Number(req.headers.get('content-length')||0)>4_000_000) throw new DocumentError('Файл слишком большой',413);
      const form = await req.formData(), file = form.get('file');
      if (!file || typeof file === 'string' || file.size > 3_000_000) throw new DocumentError('Нужен файл до 3 МБ',413);
      return json(await storeMedia(db,Buffer.from(await file.arrayBuffer()),actor.id),201);
    }
    return json({error:'Маршрут не найден'},404);
}
