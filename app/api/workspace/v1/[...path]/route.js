import { isSameOrigin } from '../../../../../lib/request-origin.mjs';
import { getPool } from '../../../../../lib/db.mjs';
import { workspaceActor, assertTarget, assertDocument, assertPost, assertMedia, assertDocumentMedia, actorKey } from '../../../../../lib/workspace-identity.mjs';
import { accessSettings } from '../../../../../lib/workspace-access.mjs';
import { ensureWorkspaceWebhook } from '../../../../../lib/workspace-webhook.mjs';
import { partnerSettings, connectPartner, connectPartnerChannel, grantPartnerChannel, workspaceForTarget, assertWorkspaceDocument, assertPartnerManagement } from '../../../../../lib/workspace-partners.mjs';
import { emojiPacks, importEmojiPack, updateEmojiPack, emojiPreview } from '../../../../../lib/workspace-emoji.mjs';
import { managedEmojiSets, convertMediaEmoji, emojiConversionVerified } from '../../../../../lib/workspace-emoji-conversion.mjs';
import { DocumentError, emptyDocument } from '../../../../../lib/post-document.mjs';
import { createPost, updatePost, getPost, listPosts, syncAllSources, syncSource, hydrateCover, storeMedia, mediaById, mediaBytes, postWithDeliveries, setPostFlags, removePost } from '../../../../../lib/workspace-posts.mjs';
import { assetStream, rangeStream, blobEnabled, registerAsset, uploadReservation, MAX_ASSET_BYTES } from '../../../../../lib/workspace-assets.mjs';
import { start } from 'workflow/api';
import { assetWorkflow } from '../../../../../workflows/assets.mjs';
import { scheduledPostWorkflow } from '../../../../../workflows/schedules.mjs';
import { saveSchedule, cancelSchedule } from '../../../../../lib/workspace-schedules.mjs';
import { operateMessage, resolveMessageOperation } from '../../../../../lib/workspace-messages.mjs';
import { previewPost, approvePost, resolvePostDelivery, listDestinations, testPost, publicationSettings, savePublicationSettings } from '../../../../../lib/publishing.mjs';
import { prepareImportedDocument } from '../../../../../lib/workspace-document-migration.mjs';
import { renderCover } from '../../../../../lib/cover.mjs';
import { defaultCoverTemplate, coverTemplateById, coverFrame } from '../../../../../lib/cover-templates.mjs';
import { dispatchWorkspaceEvents } from '../../../../../lib/workspace-dispatch.mjs';
import { randomUUID } from 'node:crypto';
import { listPostTemplates, savePostTemplate } from '../../../../../lib/workspace-post-templates.mjs';
import { retryPostCover, dotCoverSource } from '../../../../../lib/workspace-cover.mjs';

export const runtime = 'nodejs';
export const maxDuration = 60;
const json = (body,status=200,headers={}) => Response.json(body,{status,headers:{'Cache-Control':'no-store',...headers}});
async function handle(req,context) {
  const requestId=randomUUID();
  try {
    const db=getPool(),actor=await workspaceActor(db,req);
    if(req.method!=='GET'){
      let sameOrigin=false;
      try{sameOrigin=isSameOrigin(req);}catch{}
      if(!sameOrigin)return json({error:'Forbidden',code:'origin',requestId},403);
    }
    const {path} = await context.params, [resource,id,action,deliveryId] = path;
    if(resource==='post-templates'&&!action){
      if(req.method==='GET'&&!id)return json({rows:actor.owner?await listPostTemplates(db):[],canManage:actor.owner});
      if(!actor.owner)throw new DocumentError('Требуются права владельца',403);
      if(req.method==='POST'&&!id)return json({row:await savePostTemplate(db,null,await req.json())},201);
      if(req.method==='PATCH'&&id)return json({row:await savePostTemplate(db,id,await req.json())});
    }
    if (resource === 'destinations' && req.method === 'GET') {
      const rows=await listDestinations(db);return json({rows:actor.owner?rows:rows.filter(d=>actor.targets.includes(d.id))});
    }
    if(resource==='access'&&['GET','POST'].includes(req.method))
      return json(await accessSettings(db,actor,req.method==='POST'?await req.json():null));
    if(resource==='webhook'&&req.method==='POST'){
      if(!actor.owner)throw new DocumentError('Требуются права владельца',403);
      return json(await ensureWorkspaceWebhook());
    }
    if(resource==='partners'){
      if(req.method==='GET'&&!id)return json(await partnerSettings(db,actor));
      if(req.method==='POST'){
        const body=await req.json();
        if(!id)return json(await connectPartner(db,actor,body));
        if(action==='channel')return json(await connectPartnerChannel(db,actor,id,body.channel));
        if(action==='grant')return json(await grantPartnerChannel(db,actor,id,body));
      }
    }
    if(resource==='emoji'){
      if(id==='conversion'){
        const workspaceId=new URL(req.url).searchParams.get('workspaceId');
        if(workspaceId)await assertPartnerManagement(db,actor,workspaceId);
        else if(!actor.owner)throw new DocumentError('Требуются права владельца',403);
        if(req.method==='GET')return json({verified:emojiConversionVerified(),sets:await managedEmojiSets(db,workspaceId)});
        if(req.method==='POST'){
          if(Number(req.headers.get('content-length')||0)>300000)throw new DocumentError('Файл слишком большой',413);
          return json(await convertMediaEmoji(db,await req.formData(),workspaceId));
        }
      }
      if(id==='preview'&&action&&req.method==='GET')return await emojiPreview(db,action);
      if(!id&&req.method==='GET')return json({rows:await emojiPacks(db,actor.owner),canManage:actor.owner});
      if(!actor.owner)throw new DocumentError('Требуются права владельца',403);
      if(id==='import'&&req.method==='POST')return json(await importEmojiPack(db,(await req.json()).name));
      if(id&&req.method==='POST')return json(await updateEmojiPack(db,id,await req.json()));
    }
    if(resource==='deliveries'&&id&&req.method==='GET'){
      const {requireId}=await import('../../../../../lib/workspace-posts.mjs');
      requireId(id);
      const row=(await db.query('SELECT id,post_id,target,status,external_id,error FROM workspace_deliveries WHERE id=$1',[id])).rows[0];
      if(row)await assertPost(db,actor,await getPost(db,row.post_id));
      return row?json({row}):json({error:'Отправка не найдена'},404);
    }
    if(resource==='publication-settings') {
      const workspaceId=new URL(req.url).searchParams.get('workspaceId');
      if(workspaceId)await assertPartnerManagement(db,actor,workspaceId);
      else if(!actor.owner)throw new DocumentError('Требуются права владельца',403);
      if(req.method==='GET')return json(await publicationSettings(db,workspaceId));
      if(req.method==='POST')return json(await savePublicationSettings(db,await req.json(),workspaceId));
    }
    if(resource==='media'&&id==='capabilities'&&req.method==='GET')
      return json({localUpload:!!process.env.WORKSPACE_MEDIA_DIR,directUpload:blobEnabled()&&!process.env.WORKSPACE_MEDIA_DIR,maxBytes:blobEnabled()?MAX_ASSET_BYTES:3000000});
    if(resource==='media'&&id==='complete'&&req.method==='POST'){
      const body=await req.json(),metadata=await uploadReservation(db,body.pathname,actor),row=await registerAsset(db,body.pathname,metadata);
      if(row.status!=='ready')await start(assetWorkflow,[row.id]);
      return json(row,201);
    }
    if(resource==='media'&&action==='retry'&&req.method==='POST'){
      await assertMedia(db,actor,id);
      const row=await mediaById(db,id);if(!row.pathname)throw new DocumentError('Повтор не требуется');
      await start(assetWorkflow,[id]);return json({ok:true},202);
    }
    if (resource === 'media' && id && req.method === 'GET') {
      await assertMedia(db,actor,id);
      const media = await mediaById(db,id);
      const size=Number(media.size||media.content?.length),headers={'Content-Type':media.mime,'Cache-Control':'private, no-store',
        'X-Content-Type-Options':'nosniff','Accept-Ranges':'bytes','Content-Length':String(size)};
      const range=req.headers.get('range'),match=range&&/^bytes=(\d+)-(\d*)$/.exec(range);
      if(range){
        if(!match||Number(match[1])>=size)return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+size}});
        const from=Number(match[1]),to=Math.min(match[2]?Number(match[2]):size-1,size-1);
        if(to<from)return new Response(null,{status:416});
        return new Response(rangeStream(await assetStream(media),from,to),{status:206,headers:{...headers,'Content-Length':String(to-from+1),'Content-Range':'bytes '+from+'-'+to+'/'+size}});
      }
      return new Response(await assetStream(media),{headers});
    }
    if (resource === 'media' && req.method === 'POST') {
      if (Number(req.headers.get('content-length')||0)>4_000_000) throw new DocumentError('Файл слишком большой',413);
      const form = await req.formData(), file = form.get('file');
      if (!file || typeof file === 'string' || file.size > 3_000_000) throw new DocumentError('Нужен файл до 3 МБ',413);
      return json(await storeMedia(db,Buffer.from(await file.arrayBuffer()),actor.id),201);
    }
    if (resource === 'cover' && req.method === 'POST') {
      const body = await req.json();
      if (typeof body.title !== 'string' || !body.title.trim() || body.title.length>120 || typeof body.toolName!=='string' || body.toolName.length>100)
        throw new DocumentError('Проверьте заголовок обложки');
      const template=body.templateId?coverTemplateById(body.templateId):defaultCoverTemplate;
      if(!template)throw new DocumentError('Шаблон обложки не найден',404);
      let screenshotId=body.assetId||null,screenshot=null;
      if(screenshotId){
        await assertMedia(db,actor,screenshotId);
        screenshot=await mediaBytes(await mediaById(db,screenshotId));
      }else if(body.sourcePostId){
        const source=await getPost(db,body.sourcePostId);
        await assertPost(db,actor,source);
        screenshot=await dotCoverSource(db,source);
        if(!screenshot)throw new DocumentError('Исходный скриншот недоступен. Загрузите другой.',404);
      }
      const {png}=await renderCover({title:body.title,toolName:body.toolName,screenshot,templateId:template.id,
        frame:coverFrame(body.frame),screenshotEnabled:false});
      if(screenshot&&!screenshotId)screenshotId=(await storeMedia(db,screenshot,actor.id)).id;
      return json({...await storeMedia(db,png,actor.id),screenshotId});
    }
    if (resource === 'posts' && !id && req.method === 'GET') {
      const q = new URL(req.url).searchParams;
      return json(await listPosts(db,{cursor:q.get('cursor'),search:q.get('search')||'',status:['all','draft','published','scheduled','edited','error','archive'].includes(q.get('status'))?q.get('status'):'all',limit:q.get('limit')||30,targets:actor.targets}));
    }
    if (resource === 'posts' && !id && req.method === 'POST') {
      const body = await req.json();
      const document=body.document||emptyDocument();assertDocument(actor,document);await assertDocumentMedia(db,actor,document);
      const workspaceId=await workspaceForTarget(db,document.target);await assertWorkspaceDocument(db,document,workspaceId);
      const key=body.requestKey?(actor.id?actor.id+':':'')+body.requestKey:'';
      return json({row:await createPost(db,document,key,workspaceId)},201);
    }
    if (resource === 'posts' && id) {
      let post = await getPost(db,id);
      await assertPost(db,actor,post);
      if (post.origin !== 'manual') post = await syncSource(db,post.origin,post.source_id) || post;
      await assertPost(db,actor,post);
      if(req.method==='GET'&&action==='cover-source'){
        const source=await dotCoverSource(db,post);
        if(!source)throw new DocumentError('Исходный скриншот недоступен',404);
        const {default:sharp}=await import('sharp');
        return new Response(await sharp(source).png().toBuffer(),{headers:{'Content-Type':'image/png','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
      }
      if(req.method==='DELETE'&&!action){
        const {revision}=await req.json();
        await removePost(db,id,revision);
        return json({ok:true});
      }
      if (req.method === 'GET' && action === 'thumbnail') {
        post=await hydrateCover(db,post);
        if(!post.document.cover?.assetId) return json({error:'Обложка не готова'},404);
        const media=await mediaById(db,post.document.cover.assetId);
        const {default:sharp}=await import('sharp');
        const thumb=await sharp(await mediaBytes(media)).resize({width:480,withoutEnlargement:true}).png().toBuffer();
        return new Response(thumb,{headers:{'Content-Type':'image/png','Cache-Control':'private, max-age=60'}});
      }
      if (req.method === 'GET' && !action) {
        const row=await postWithDeliveries(db,await hydrateCover(db,post));
        return json({row},200,{'ETag':'"'+row.revision+'"'});
      }
      if (req.method === 'PATCH' && !action) {
        const body = await req.json();
        assertDocument(actor,body.document);await assertDocumentMedia(db,actor,body.document);
        const assignWorkspaceId=!post.workspace_id&&post.origin==='manual'&&!post.document.target?
          await workspaceForTarget(db,body.document.target):null;
        await assertWorkspaceDocument(db,body.document,post.workspace_id||assignWorkspaceId);
        const match=req.headers.get('if-match');
        const revision=match?Number(/^"(\d+)"$/.exec(match)?.[1]):body.revision;
        if(!Number.isInteger(revision)|| (match&&body.revision!==undefined&&body.revision!==revision))
          throw new DocumentError('Проверьте версию поста');
        let row;
        try{row=await updatePost(db,id,revision,body.document,assignWorkspaceId);}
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
        assertTarget(actor,body.target);
        return json(await previewPost(db,id,body.revision,body.target,{existingDelivery:body.existingDelivery}));
      }
      if(req.method==='POST'&&action==='messages'&&deliveryId){
        const body=await req.json();
        return json(body.action==='resolve'?await resolveMessageOperation(db,id,deliveryId,body.applied):
          await operateMessage(db,id,deliveryId,body));
      }
      if(req.method==='POST'&&action==='library')return json({row:await setPostFlags(db,id,await req.json())});
      if(req.method==='POST'&&action==='schedule'){
        const body=await req.json();
        if(deliveryId&&body.cancel)return json({row:await cancelSchedule(db,id,deliveryId)});
        assertTarget(actor,body.target);
        const row=await saveSchedule(db,id,{...body,id:deliveryId||undefined},actorKey(actor));
        try{
          const run=await start(scheduledPostWorkflow,[row.id,row.generation,row.run_at]);
          await db.query('UPDATE workspace_schedules SET workflow_id=$1 WHERE id=$2 AND generation=$3',[run.runId,row.id,row.generation]);
        }catch(e){
          await db.query("UPDATE workspace_schedules SET status='failed',error=$1 WHERE id=$2 AND generation=$3 AND status='scheduled'",['Не удалось запустить расписание',row.id,row.generation]);
          throw new DocumentError('Не удалось запустить расписание',503);
        }
        return json({row},202);
      }
      if(req.method==='POST'&&action==='cover-retry'){
        await retryPostCover(db,post);
        await dispatchWorkspaceEvents(db).catch(e=>console.error('Очередь Workspace',e.message));
        return json({ok:true},202);
      }
      if (req.method === 'POST' && action === 'publish') {
        const body = await req.json();
        assertTarget(actor,body.target);
        const result=await approvePost(db,id,body.revision,body.target,body.planHash,req.headers.get('idempotency-key')||'',actorKey(actor));
        await dispatchWorkspaceEvents(db).catch(e=>console.error('Очередь Workspace',e.message));
        return json({...result,delivery_id:result.id},202);
      }
      if (req.method === 'POST' && action === 'test') {
        if(post.workspace_id)await assertPartnerManagement(db,actor,post.workspace_id);
        else if(!actor.owner)throw new DocumentError('Требуются права владельца',403);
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
        if(body.accept){assertDocument(actor,post.suggested);await assertDocumentMedia(db,actor,post.suggested);}
        const {blockDocument:previousBlocks,...previous}=post.document;
        const suggestion=prepareImportedDocument({...previous,...post.suggested,
          cover:post.document.cover,buttons:post.document.buttons,target:post.document.target,options:post.document.options});
        const row = body.accept ? await updatePost(db,id,body.revision,suggestion) : post;
        await db.query('UPDATE workspace_posts SET suggested=NULL WHERE id=$1 AND revision=$2',[id,row.revision]);
        return json({row:await getPost(db,id)});
      }
    }
    if (resource === 'sources' && id && action && req.method === 'POST') {
      if(!actor.owner)throw new DocumentError('Требуются права владельца',403);
      const row = await syncSource(db,id,action);
      if (!row||row.removed_at) throw new DocumentError('Источник не найден',404);
      return json({row:await hydrateCover(db,row)});
    }
    return json({error:'Действие недоступно'},404);
  } catch (e) {
    const message=e instanceof DocumentError?e.message:'Ошибка обработки запроса';
    const status=e instanceof DocumentError?e.status:500;
    return json({error:message,message,code:status===409?'conflict':status===400?'invalid_request':'request_failed',requestId},status);
  }
}
export { handle as GET, handle as POST, handle as PATCH, handle as DELETE };
