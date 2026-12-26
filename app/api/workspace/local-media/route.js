import { isSameOrigin } from '../../../../lib/request-origin.mjs';
import {getPool} from '../../../../lib/db.mjs';
import {workspaceActor,assertMedia} from '../../../../lib/workspace-identity.mjs';
import {localMediaEnabled,writeLocalMedia,discardUnregistered} from '../../../../lib/local-media.mjs';
import {allowedMedia,MAX_ASSET_BYTES,registerAsset} from '../../../../lib/workspace-assets.mjs';
import {start} from 'workflow/api';
import {assetWorkflow} from '../../../../workflows/assets.mjs';
export const runtime='nodejs';
export async function PUT(req){
 try{
  if(!localMediaEnabled())return Response.json({error:'Хранилище недоступно'},{status:404});

  if(!isSameOrigin(req))return Response.json({error:'Forbidden'},{status:403});
  const db=getPool(),actor=await workspaceActor(db,req),q=new URL(req.url).searchParams;
  const path=q.get('path'),mime=req.headers.get('content-type'),size=Number(req.headers.get('content-length'));
  const {validPath}=await import('../../../../lib/workspace-assets.mjs');
  if(!validPath(path)||!allowedMedia.test(mime||'')||!Number.isSafeInteger(size)||size<1||size>MAX_ASSET_BYTES||!req.body)
   return Response.json({error:'Некорректный файл'},{status:400});
  const originalId=q.get('originalId');if(originalId)await assertMedia(db,actor,originalId);
  await writeLocalMedia(path,req.body,size,MAX_ASSET_BYTES);
  let row;
  try{
    row=await registerAsset(db,path,{filename:q.get('name'),originalId,localMime:mime,ownerId:actor.id});
  }catch(error){
    await discardUnregistered(db,path).catch(()=>console.warn('Unconfirmed upload retained'));
    throw error;
  }
  await start(assetWorkflow,[row.id]);
  return Response.json(row,{status:201});
 }catch(e){return Response.json({error:e.status?e.message:'Не удалось загрузить файл'},{status:e.status||400});}
}
