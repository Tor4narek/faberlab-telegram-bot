import { handleUpload } from '@vercel/blob/client';
import { start } from 'workflow/api';
import { getPool } from '../../../../lib/db.mjs';
import { workspaceActor, assertMedia } from '../../../../lib/workspace-identity.mjs';
import { allowedMedia, MAX_ASSET_BYTES, validPath, registerAsset, reserveUpload, uploadReservation } from '../../../../lib/workspace-assets.mjs';
import { assetWorkflow } from '../../../../workflows/assets.mjs';

export const runtime='nodejs';
export async function POST(req) {
  try {
    const body=await req.json();
    let actor;
    if(body.type==='blob.generate-client-token'){
      if(new URL(req.headers.get('origin')||'https://invalid.invalid').host!==new URL(req.url).host)
        return Response.json({error:'Forbidden'},{status:403});
      actor=await workspaceActor(getPool(),req);
    }
    const result=await handleUpload({request:req,body,
      onBeforeGenerateToken:async(path,payload)=>{
        if(!validPath(path))throw Error('Некорректный путь');
        const info=JSON.parse(payload||'{}');
        if(!allowedMedia.test(info.mime)||!Number.isSafeInteger(info.size)||info.size<1||info.size>MAX_ASSET_BYTES)
          throw Error('Неподдерживаемый файл');
        if(!actor)throw Error('Требуется вход');
        if(info.originalId)await assertMedia(getPool(),actor,info.originalId);
        await reserveUpload(getPool(),path,actor,{filename:String(info.name||'').slice(0,200),originalId:info.originalId||null});
        return {allowedContentTypes:[info.mime],maximumSizeInBytes:MAX_ASSET_BYTES,addRandomSuffix:false,
          allowOverwrite:false,validUntil:Date.now()+3600000,tokenPayload:path};
      },
      onUploadCompleted:async({blob,tokenPayload})=>{
        if(tokenPayload!==blob.pathname)throw Error('Некорректная загрузка');
        const metadata=await uploadReservation(getPool(),blob.pathname);
        const row=await registerAsset(getPool(),blob.pathname,metadata);
        await start(assetWorkflow,[row.id]);
      }
    });
    return Response.json(result);
  }catch(e){return Response.json({error:String(e.message||'Ошибка загрузки')},{status:400});}
}
