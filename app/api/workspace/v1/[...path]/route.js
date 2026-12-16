import { getPool } from '../../../../../lib/db.mjs';
import { readSession } from '../../../../../lib/dot.mjs';
import { DocumentError, emptyDocument } from '../../../../../lib/post-document.mjs';
import { createPost, updatePost, getPost, listPosts, syncAllSources, syncSource, hydrateCover, storeMedia, mediaById, postWithDeliveries } from '../../../../../lib/workspace-posts.mjs';
import { previewPost, approvePost, resolvePostDelivery, listDestinations, testPost, publicationSettings, savePublicationSettings } from '../../../../../lib/publishing.mjs';
import { renderCover } from '../../../../../lib/cover.mjs';
import { dispatchWorkspaceEvents } from '../../../../../lib/workspace-dispatch.mjs';
import { randomUUID } from 'node:crypto';
import { retryPostCover } from '../../../../../lib/workspace-cover.mjs';

export const runtime = 'nodejs';
export const maxDuration = 60;
const json = (body,status=200,headers={}) => Response.json(body,{status,headers:{'Cache-Control':'no-store',...headers}});
async function handle(req,context) {
  const requestId=randomUUID();
  try {
    const role = readSession(req.headers.get('cookie')?.split('; ').find(x=>x.startsWith('dot_session='))?.slice(12));
    if (role !== 'editor') return json({error:'Требуется вход редактора'},role?403:401);
    if(req.method!=='GET'){
      let sameOrigin=false;
      try{sameOrigin=new URL(req.headers.get('origin')).host===new URL(req.url).host;}catch{}
      if(!sameOrigin)return json({error:'Forbidden',code:'origin',requestId},403);
    }
    const db = getPool(), {path} = await context.params, [resource,id,action,deliveryId] = path;
    if (resource === 'destinations' && req.method === 'GET') {
      return json({rows:await listDestinations(db)});
    }
    if(resource==='deliveries'&&id&&req.method==='GET'){
      const {requireId}=await import('../../../../../lib/workspace-posts.mjs');
      requireId(id);
      const row=(await db.query('SELECT id,post_id,target,status,external_id,error FROM workspace_deliveries WHERE id=$1',[id])).rows[0];
      return row?json({row}):json({error:'Отправка не найдена'},404);
    }
    if(resource==='publication-settings') {
      if(req.method==='GET')return json(await publicationSettings(db));
      if(req.method==='POST')return json(await savePublicationSettings(db,await req.json()));
    }
    if (resource === 'media' && id && req.method === 'GET') {
      const media = await mediaById(db,id);
      return new Response(media.content,{headers:{'Content-Type':media.mime,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
    }
    if (resource === 'media' && req.method === 'POST') {
      if (Number(req.headers.get('content-length')||0)>4_000_000) throw new DocumentError('Файл слишком большой',413);
      const form = await req.formData(), file = form.get('file');
      if (!file || typeof file === 'string' || file.size > 3_000_000) throw new DocumentError('Нужен файл до 3 МБ',413);
      return json(await storeMedia(db,Buffer.from(await file.arrayBuffer())),201);
    }
    if (resource === 'cover' && req.method === 'POST') {
      const body = await req.json();
      if (typeof body.title !== 'string' || !body.title.trim() || body.title.length>120 || typeof body.toolName!=='string' || body.toolName.length>100)
        throw new DocumentError('Проверьте заголовок обложки');
      const screenshot = body.assetId ? (await mediaById(db,body.assetId)).content : null;
      const {png} = await renderCover({title:body.title,toolName:body.toolName,toolUrl:'',screenshot,screenshotEnabled:false});
      return json(await storeMedia(db,png));
    }
    if (resource === 'posts' && !id && req.method === 'GET') {
      const q = new URL(req.url).searchParams;
      return json(await listPosts(db,{cursor:q.get('cursor'),search:q.get('search')||'',status:['all','draft','published'].includes(q.get('status'))?q.get('status'):'all',limit:q.get('limit')||30}));
    }
    if (resource === 'posts' && !id && req.method === 'POST') {
      const body = await req.json();
      return json({row:await createPost(db,body.document||emptyDocument(),body.requestKey||'')},201);
    }
    if (resource === 'posts' && id) {
      let post = await getPost(db,id);
      if (post.origin !== 'manual') post = await syncSource(db,post.origin,post.source_id) || post;
      if (req.method === 'GET' && action === 'thumbnail') {
        post=await hydrateCover(db,post);
        if(!post.document.cover?.assetId) return json({error:'Обложка не готова'},404);
        const media=await mediaById(db,post.document.cover.assetId);
        const {default:sharp}=await import('sharp');
        const thumb=await sharp(media.content).resize({width:480,withoutEnlargement:true}).png().toBuffer();
        return new Response(thumb,{headers:{'Content-Type':'image/png','Cache-Control':'private, max-age=60'}});
      }
      if (req.method === 'GET' && !action) {
        const row=await postWithDeliveries(db,await hydrateCover(db,post));
        return json({row},200,{'ETag':'"'+row.revision+'"'});
      }
      if (req.method === 'PATCH' && !action) {
        const body = await req.json();
        const match=req.headers.get('if-match');
        const revision=match?Number(/^"(\d+)"$/.exec(match)?.[1]):body.revision;
        if(!Number.isInteger(revision)|| (match&&body.revision!==undefined&&body.revision!==revision))
          throw new DocumentError('Проверьте версию поста');
        let row;
        try{row=await updatePost(db,id,revision,body.document);}
        catch(e){
          if(e instanceof DocumentError&&e.status===409){
            const current=await postWithDeliveries(db,await getPost(db,id));
            return json({error:e.message,message:e.message,code:'version_conflict',requestId,current},409);
          }
          throw e;
        }
        await dispatchWorkspaceEvents(db).catch(e=>console.error('Очередь Workspace',e.message));
        return json({row},200,{'ETag':'"'+row.revision+'"'});
      }
      if (req.method === 'POST' && action === 'preview') {
        const body = await req.json();
        return json(await previewPost(db,id,body.revision,body.target));
      }
      if(req.method==='POST'&&action==='cover-retry'){
        await retryPostCover(db,post);
        await dispatchWorkspaceEvents(db).catch(e=>console.error('Очередь Workspace',e.message));
        return json({ok:true},202);
      }
      if (req.method === 'POST' && action === 'publish') {
        const body = await req.json();
        const result=await approvePost(db,id,body.revision,body.target,body.planHash,req.headers.get('idempotency-key')||'');
        await dispatchWorkspaceEvents(db).catch(e=>console.error('Очередь Workspace',e.message));
        return json({...result,delivery_id:result.id},202);
      }
      if (req.method === 'POST' && action === 'test') {
        const body=await req.json();
        return json(await testPost(db,id,body.revision,body.target,body.planHash));
      }
      if (req.method === 'POST' && action === 'deliveries' && deliveryId) {
        const body=await req.json();
        return json(await resolvePostDelivery(db,id,deliveryId,body.sent,body.reference||''));
      }
      if (req.method === 'POST' && action === 'suggestion') {
        const body = await req.json();
        if (!post.suggested) throw new DocumentError('Предложения нет',409);
        const row = body.accept ? await updatePost(db,id,body.revision,{...post.document,...post.suggested,
          cover:post.document.cover,buttons:post.document.buttons,target:post.document.target,options:post.document.options}) : post;
        await db.query('UPDATE workspace_posts SET suggested=NULL WHERE id=$1 AND revision=$2',[id,row.revision]);
        return json({row:await getPost(db,id)});
      }
    }
    if (resource === 'sources' && id && action && req.method === 'POST') {
      const row = await syncSource(db,id,action);
      if (!row) throw new DocumentError('Источник не найден',404);
      return json({row:await hydrateCover(db,row)});
    }
    return json({error:'Действие недоступно'},404);
  } catch (e) {
    const message=e instanceof DocumentError?e.message:'Ошибка обработки запроса';
    const status=e instanceof DocumentError?e.status:500;
    return json({error:message,message,code:status===409?'conflict':status===400?'invalid_request':'request_failed',requestId},status);
  }
}
export { handle as GET, handle as POST, handle as PATCH };
