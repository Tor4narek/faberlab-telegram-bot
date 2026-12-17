import { createHash, randomUUID } from 'node:crypto';
import { inTransaction } from './db.mjs';
import { documentText, DocumentError } from './post-document.mjs';
import { getPost, mediaById, hydrateCover, syncSource, lockSource } from './workspace-posts.mjs';
import { tg, TelegramError } from './telegram.mjs';
import { adapters, platformOf } from './publish-adapters.mjs';
import { signedAssetUrl } from './workspace-assets.mjs';
import { recheckActor } from './workspace-identity.mjs';
import { workspaceForTarget, partnerToken } from './workspace-partners.mjs';
import { parseTelegramPostReference } from './telegram-post-link.mjs';
export { adapters, platformOf, listDestinations } from './publish-adapters.mjs';
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const error = (message,status=400) => { throw new DocumentError(message,status); };
export async function publicationSettings(db,workspaceId=null) {
  if(workspaceId){
    const row=(await db.query('SELECT test_channel,tested_at,rich_enabled FROM workspace_bots WHERE id=$1',[workspaceId])).rows[0];
    if(!row)error('Пространство не найдено',404);
    return {testChannel:row.test_channel||'',testedAt:row.tested_at||null,richEnabled:!!row.rich_enabled};
  }
  const row=(await db.query("SELECT * FROM workspace_publication_settings WHERE id='telegram'")).rows[0];
  return {testChannel:row?.test_channel||process.env.TELEGRAM_TEST_CHANNEL_ID||'',
    testedAt:row?.tested_at||null,richEnabled:row?.rich_enabled||process.env.TELEGRAM_RICH_ENABLED==='1'};
}
export async function savePublicationSettings(db,input,workspaceId=null) {
  const old=await publicationSettings(db,workspaceId);
  const channel=String(input.testChannel||'');
  if(channel && channel!==old.testChannel) {
    const connected=(await db.query('SELECT id FROM dot_channels WHERE id=$1',[channel])).rows[0];
    if(!connected || channel===process.env.TARGET_CHANNEL_ID)error('Выберите отдельный подключённый тестовый канал');
    if((await workspaceForTarget(db,'telegram:'+channel))!==workspaceId)error('Выберите канал этого пространства');
    const chat=await tg('getChat',{chat_id:channel},{botToken:await partnerToken(db,'telegram:'+channel)});
    if(chat.type!=='channel'||chat.username||chat.active_usernames?.length)error('Тестовый канал должен быть приватным');
    await adapters.telegram.checkAccess(db,'telegram:'+channel);
  }
  const unchanged=channel===old.testChannel;
  if(input.richEnabled && (!unchanged||!old.testedAt))error('Сначала отправьте и проверьте тестовую копию');
  if(workspaceId)await db.query('UPDATE workspace_bots SET test_channel=$1,tested_at=$2,rich_enabled=$3 WHERE id=$4',
    [channel||null,unchanged?old.testedAt:null,!!input.richEnabled&&unchanged,workspaceId]);
  else await db.query("INSERT INTO workspace_publication_settings(id,test_channel,tested_at,rich_enabled) VALUES ('telegram',$1,$2,$3) ON CONFLICT(id) DO UPDATE SET test_channel=$1,tested_at=$2,rich_enabled=$3",
    [channel||null,unchanged?old.testedAt:null,!!input.richEnabled&&unchanged]);
  return publicationSettings(db,workspaceId);
}
async function documentAtRevision(db,post,revision,allowPrevious=false){
  if(post.revision===revision)return post.document;
  if(!allowPrevious)error('Пост изменился',409);
  const saved=(await db.query('SELECT document FROM workspace_post_versions WHERE post_id=$1 AND revision=$2',[post.id,revision])).rows[0];
  if(!saved)error('Запланированная версия поста недоступна',409);
  return saved.document;
}
export async function previewPost(db,id,revision,target,{existingDelivery,allowPrevious=false}={}) {
  const post = await getPost(db,id);
  if((await workspaceForTarget(db,target))!==(post.workspace_id||null))error('Канал относится к другому пространству',403);
  const platform = platformOf(target), doc = await documentAtRevision(db,post,revision,allowPrevious);
  const adapter = adapters[platform];
  const {assetBlocks={},...plan}=adapter.prepare(doc,target);
  const ids = [...new Set([...(plan.assetIds||[]),...(plan.coverId ? [plan.coverId] : [])])].sort();
  const assets = [];
  function assetError(id,message){
    const text=plan.coverId===id?'Обложка. '+message:message;
    if(!plan.errors.includes(text))plan.errors.push(text);
    for(const blockId of assetBlocks[id]||[]){
      if(!plan.blockErrors.some(issue=>issue.blockId===blockId&&issue.message===text))plan.blockErrors.push({blockId,message:text});
    }
  }
  for (const assetId of ids) {
    try { const asset = await mediaById(db,assetId); assets.push({id:asset.id,digest:asset.digest});
      if(asset.status&&asset.status!=='ready')assetError(assetId,'Файл ещё обрабатывается');
      if(platform==='telegram'&&asset.pathname){
        try{signedAssetUrl(assetId);}catch(e){plan.errors.push(e.message);}
        const limit=process.env.TELEGRAM_LOCAL_BOT_API==='1'&&process.env.TELEGRAM_BOT_API_BASE?2000000000:(asset.mime.startsWith('image/')?5000000:20000000);
        if(Number(asset.size)>limit)assetError(assetId,'Размер файла превышает лимит транспорта Telegram');
      }
    }
    catch(e) {
      if(e instanceof DocumentError&&e.status===404)assetError(assetId,'Файл не найден. Загрузите его снова.');
      else throw e;
    }
  }
  const planHash = digest({version:1,id,revision,target,doc,plan,assets});
  const config=platform==='telegram'?await publicationSettings(db,post.workspace_id):null;
  const richLocked=platform==='telegram'&&plan.method==='sendRichMessage'&&!config.richEnabled;
  if(richLocked)plan.errors.push('Rich Messages требуют проверки в тестовом канале и включения в настройках сервера');
  const deliveries = (await db.query('SELECT id,target,status,external_id,revision,deleted_at FROM workspace_deliveries WHERE post_id=$1 ORDER BY created_at DESC',[id])).rows;
  const existing=existingDelivery&&deliveries.find(d=>d.id===existingDelivery&&d.target===target&&d.status==='sent'&&!d.deleted_at);
  if(existingDelivery&&!existing)error('Публикация не найдена',404);
  if (!existing&&(deliveries.some(d=>d.target === target && ['sent','sending','unknown'].includes(d.status)) ||
      deliveries.some(d=>d.target === platform+':unknown' && ['sent','sending','unknown'].includes(d.status)))
    ) plan.errors.push('Для этого адреса уже есть отправка. Проверьте её результат');
  return {id,revision,target,platform,plan,planHash,deliveries,richLocked,
    testAvailable:platform==='telegram'&&!!config.testChannel&&target!=='telegram:'+config.testChannel,
    markdown:documentText(doc,target)};
}
export async function testPost(db,id,revision,target,planHash) {
  const view=await previewPost(db,id,revision,target);
  const post=await getPost(db,id),workspaceId=post.workspace_id;
  const testId=(await publicationSettings(db,workspaceId)).testChannel;
  if(view.platform!=='telegram'||!testId||target==='telegram:'+testId)error('Настройте отдельный тестовый канал');
  if(view.planHash!==planHash)error('Предпросмотр устарел',409);
  const errors=view.plan.errors.filter(e=>!(view.richLocked&&e.startsWith('Rich Messages требуют')));
  if(errors.length)error(errors.join('. '));
  const testTarget='telegram:'+testId;
  if((await workspaceForTarget(db,testTarget))!==(await workspaceForTarget(db,target)))error('Для пространства нужен отдельный тестовый канал');
  const chat=await tg('getChat',{chat_id:testId},{botToken:await partnerToken(db,testTarget)});
  if(chat.type!=='channel'||chat.username||chat.active_usernames?.length)error('Для проверки нужен отдельный приватный канал Telegram');
  await adapters.telegram.checkAccess(db,testTarget);
  // A test is sent only after an explicit editor action. Never retry an uncertain call.
  try {
    const external=await adapters.telegram.publish(db,view.plan,testTarget,async()=>{});
    await db.query('INSERT INTO workspace_events(id,type,payload) VALUES ($1,$2,$3)',
      [randomUUID(),'test.sent',JSON.stringify({postId:id,revision,target:testTarget,external})]);
    if(view.plan.method==='sendRichMessage'){
      if(workspaceId)await db.query('UPDATE workspace_bots SET tested_at=now() WHERE id=$1 AND test_channel=$2',[workspaceId,testId]);
      else await db.query("INSERT INTO workspace_publication_settings(id,test_channel,tested_at,rich_enabled) VALUES ('telegram',$1,now(),false) ON CONFLICT(id) DO UPDATE SET tested_at=now() WHERE workspace_publication_settings.test_channel=$1",
        [testId]);
    }
    return {external};
  } catch(e) { error('Результат тестовой отправки неясен. Проверьте тестовый канал перед повтором',502); }
}
async function claimSource(c,post) {
  if (post.origin === 'manual') return;
  const sql = post.origin === 'dot'
    ? "UPDATE dot_tasks SET status='sending',updated_at=now() WHERE id=$1 AND revision=$2 AND status IN ('review','done') RETURNING id"
    : "UPDATE drafts SET status='publishing',updated_at=now(),publication_started_at=now() WHERE id=$1 AND revision=$2 AND status IN ('draft','published') RETURNING id";
  const r = await c.query(sql,[post.source_id,post.source_revision]);
  if (!r.rowCount) error('Исходная карточка изменилась или отправляется',409);
}
async function sourceOutcome(c,post,platform,status,external) {
  if (post.origin === 'manual') return;
  const sent=!!(await c.query("SELECT id FROM workspace_deliveries WHERE post_id=$1 AND status='sent' LIMIT 1",[post.id])).rows[0];
  if (post.origin === 'dot') {
    const state = status === 'sent' ? 'done' : status === 'unknown' ? 'unknown' : sent ? 'done' : 'review';
    await c.query('UPDATE dot_tasks SET status=$1,delivery=$2,external_id=CASE WHEN $3::text IS NULL THEN external_id ELSE $3 END,updated_at=now() WHERE id=$4',
      [state,status,external || null,post.source_id]);
    if(['sent','unknown'].includes(status))
      await c.query("INSERT INTO dot_publications(task_id,platform,revision,status,external_id) VALUES ($1,$2,$3,$4,$5) ON CONFLICT(task_id,platform) DO NOTHING",
        [post.source_id,platform,post.source_revision,status,external||null]);
    await c.query("UPDATE dot_publications SET status=$1,external_id=$2 WHERE task_id=$3 AND platform=$4 AND status IN ('unknown','sending','rejected')",
      [status,external||null,post.source_id,platform]);
  } else {
    const state = status === 'sent' ? 'published' : status === 'unknown' ? 'publication_unknown' : sent ? 'published' : 'draft';
    await c.query('UPDATE drafts SET status=$1,publication_message_id=CASE WHEN $2::text IS NULL THEN publication_message_id ELSE $2::bigint END,updated_at=now() WHERE id=$3',
      [state,platform==='telegram' && external && /^\d+$/.test(external) ? external : null,post.source_id]);
  }
}
export async function approvePost(db,id,revision,target,planHash,requestKey='',approvedBy=null,schedule=null) {
  if(typeof requestKey!=='string'||requestKey.length>200)error('Некорректный ключ запроса');
  const requestHash=digest({id,revision,target,planHash});
  if(requestKey){
    const saved=(await db.query('SELECT r.request_hash,d.id,d.status FROM workspace_publish_requests r JOIN workspace_deliveries d ON d.id=r.delivery_id WHERE r.key=$1',[requestKey])).rows[0];
    if(saved){if(saved.request_hash!==requestHash)error('Ключ уже использован для другой отправки',409);return {id:saved.id,status:saved.status};}
  }
  const view = await previewPost(db,id,revision,target,{allowPrevious:!!schedule});
  if (view.planHash !== planHash) error('Предпросмотр устарел',409);
  const prior=(await db.query("SELECT id,revision,plan_hash,status FROM workspace_deliveries WHERE post_id=$1 AND target=$2 AND status IN ('sending','sent','unknown')",[id,target])).rows[0];
  if(prior && prior.revision===revision && prior.plan_hash===planHash){
    if(requestKey)await inTransaction(db,async c=>{
      await c.query('SELECT pg_advisory_xact_lock(hashtext($1))',['workspace-publish:'+requestKey]);
      const saved=(await c.query('SELECT request_hash FROM workspace_publish_requests WHERE key=$1',[requestKey])).rows[0];
      if(saved&&saved.request_hash!==requestHash)error('Ключ уже использован для другой отправки',409);
      if(!saved)await c.query('INSERT INTO workspace_publish_requests(key,request_hash,delivery_id) VALUES ($1,$2,$3)',[requestKey,requestHash,prior.id]);
    });
    return {id:prior.id,status:prior.status};
  }
  if (view.plan.errors.length) error(view.plan.errors.join('. '),409);
  const adapter = adapters[view.platform];
  await adapter.checkAccess(db,target);
  const deliveryId = randomUUID();
  const identity=await getPost(db,id);
  return inTransaction(db,async c => {
    if(requestKey){
      await c.query('SELECT pg_advisory_xact_lock(hashtext($1))',['workspace-publish:'+requestKey]);
      const saved=(await c.query('SELECT r.request_hash,d.id,d.status FROM workspace_publish_requests r JOIN workspace_deliveries d ON d.id=r.delivery_id WHERE r.key=$1',[requestKey])).rows[0];
      if(saved){if(saved.request_hash!==requestHash)error('Ключ уже использован для другой отправки',409);return {id:saved.id,status:saved.status};}
    }
    await lockSource(c,identity.origin,identity.source_id);
    const row = (await c.query('SELECT * FROM workspace_posts WHERE id=$1 FOR UPDATE',[id])).rows[0];
    if(!row)error('Пост не найден',404);
    if((await workspaceForTarget(c,target))!==(row.workspace_id||null))error('Канал относится к другому пространству',403);
    if(schedule){
      const current=(await c.query("SELECT source_revision FROM workspace_schedules WHERE id=$1 AND generation=$2 AND post_id=$3 AND revision=$4 AND target=$5 AND plan_hash=$6 AND status='running' FOR UPDATE",
        [schedule.id,schedule.generation,id,revision,target,planHash])).rows[0];
      if(!current)error('Расписание изменилось',409);
      if(row.origin!=='manual'&&(current.source_revision===null?row.revision!==revision:current.source_revision!==row.source_revision))
        error('Исходная карточка обновилась после планирования. Запланируйте актуальную версию.',409);
    }
    const document=await documentAtRevision(c,row,revision,!!schedule);
    const exists = (await c.query("SELECT id,revision,plan_hash,status FROM workspace_deliveries WHERE post_id=$1 AND target IN ($2,$3) AND status IN ('sending','sent','unknown')",[id,target,view.platform+':unknown'])).rows[0];
    if (exists) {
      if(exists.revision===revision&&exists.plan_hash===planHash)return {id:exists.id,status:exists.status};
      error('Отправка уже выполнена или требует проверки',409);
    }
    await claimSource(c,row);
    await c.query("INSERT INTO workspace_deliveries(id,post_id,revision,target,platform,plan_hash,snapshot,status,approved_by) VALUES ($1,$2,$3,$4,$5,$6,$7,'sending',$8)",
      [deliveryId,id,revision,target,view.platform,planHash,JSON.stringify({...view.plan,document}),approvedBy]);
    if(schedule)await c.query('UPDATE workspace_schedules SET delivery_id=$1 WHERE id=$2 AND generation=$3',
      [deliveryId,schedule.id,schedule.generation]);
    await c.query('INSERT INTO workspace_events(id,type,payload) VALUES ($1,$2,$3)',
      [randomUUID(),'delivery.approved',JSON.stringify({postId:id,deliveryId,target})]);
    if(requestKey)await c.query('INSERT INTO workspace_publish_requests(key,request_hash,delivery_id) VALUES ($1,$2,$3)',[requestKey,requestHash,deliveryId]);
    return {id:deliveryId,status:'sending'};
  });
}
export async function deliverApproved(db,deliveryId) {
  const delivery=(await db.query("UPDATE workspace_deliveries SET started_at=now(),updated_at=now() WHERE id=$1 AND status='sending' AND started_at IS NULL RETURNING *",[deliveryId])).rows[0];
  if(!delivery) return {skipped:true};
  const post=await getPost(db,delivery.post_id);
  const adapter=adapters[delivery.platform];
  const checkpoint = async data => {
    await db.query("UPDATE workspace_deliveries SET snapshot=snapshot || $1::jsonb,updated_at=now() WHERE id=$2",[JSON.stringify({checkpoint:data}),deliveryId]);
  };
  let external;
  let sending=false;
  try {
    await recheckActor(db,delivery.approved_by,post,delivery.target);
    if((await workspaceForTarget(db,delivery.target))!==(post.workspace_id||null))error('Канал относится к другому пространству',403);
    await adapter.checkAccess(db,delivery.target);
    sending=true;
    external = await adapter.publish(db,delivery.snapshot,delivery.target,checkpoint);
  } catch (e) {
    const rejected = !sending || (e instanceof TelegramError && [400,403,429].includes(e.errorCode));
    const status = rejected ? 'rejected' : 'unknown';
    await inTransaction(db,async c => {
      await c.query('UPDATE workspace_deliveries SET status=$1,error=$2,updated_at=now() WHERE id=$3',[status,String(e.message).slice(0,500),deliveryId]);
      await sourceOutcome(c,post,delivery.platform,status,null);
      await c.query('INSERT INTO workspace_events(id,type,payload) VALUES ($1,$2,$3)',
        [randomUUID(),'delivery.'+status,JSON.stringify({postId:post.id,deliveryId,target:delivery.target})]);
    });
    return {id:deliveryId,status};
  }
  // If persistence fails after sending, the reserved delivery remains blocked for reconciliation.
  await inTransaction(db,async c => {
    await c.query("UPDATE workspace_deliveries SET status='sent',external_id=$1,updated_at=now() WHERE id=$2",[external,deliveryId]);
    await sourceOutcome(c,post,delivery.platform,'sent',external);
    await c.query('INSERT INTO workspace_events(id,type,payload) VALUES ($1,$2,$3)',[randomUUID(),'delivery.succeeded',JSON.stringify({postId:post.id,deliveryId,target:delivery.target})]);
  });
  return {id:deliveryId,external,status:'sent'};
}
// Legacy callers still receive the final result synchronously.
export async function publishPost(db,id,revision,target,planHash) {
  const approved=await approvePost(db,id,revision,target,planHash);
  if(approved.status!=='sending')error('Отправка уже выполнена или требует проверки',409);
  const result=await deliverApproved(db,approved.id);
  if(result.status!=='sent')error(result.status==='rejected'?'Площадка отклонила отправку':'Результат неизвестен. Проверьте канал перед повтором',result.status==='rejected'?400:502);
  return result;
}
export async function publishSource(db,origin,id,platform='telegram',expectedRevision) {
  const post = await syncSource(db,origin,id);
  if (!post) return null;
  if(expectedRevision!==undefined&&post.source_revision!==expectedRevision) error('Исходная карточка изменилась',409);
  if (post.modified) error('Пост изменён в Workspace. Проверьте актуальную версию там',409);
  const hydrated = await hydrateCover(db,post);
  const target = platform === 'telegram' ? hydrated.document.target : 'threads:default';
  const view = await previewPost(db,hydrated.id,hydrated.revision,target);
  return (await publishPost(db,hydrated.id,hydrated.revision,target,view.planHash)).external;
}
export async function resolvePostDelivery(db,postId,deliveryId,sent,reference='') {
  if(typeof sent!=='boolean'||typeof reference!=='string'||reference.length>300) error('Проверьте результат отправки');
  const identity=await getPost(db,postId);
  let external=sent?reference.trim()||null:null;
  const pending=(await db.query("SELECT target,platform FROM workspace_deliveries WHERE id=$1 AND post_id=$2 AND status='unknown'",
    [deliveryId,postId])).rows[0];
  if(!pending)error('Отправка уже обработана',409);
  if(sent&&pending.platform==='telegram'){
    const parsed=parseTelegramPostReference(reference);
    if(!parsed)error('Укажите ссылку на сообщение Telegram или его числовой ID');
    const channel=pending.target.slice(9).toLowerCase();
    if(parsed.channel&&parsed.channel!==channel){
      const needsLookup=(parsed.channel.startsWith('@')&&channel.startsWith('-100'))||
        (parsed.channel.startsWith('-100')&&channel.startsWith('@'));
      if(!needsLookup)error('Ссылка указывает на другой канал');
      const botToken=await partnerToken(db,pending.target);
      let actual;
      try {actual=await tg('getChat',{chat_id:channel},{botToken});}
      catch {error('Не удалось проверить канал ссылки. Укажите числовой ID сообщения.');}
      const names=[actual.username,...(actual.active_usernames||[])].filter(Boolean).map(name=>'@'+name.toLowerCase());
      if(parsed.channel!==String(actual.id)&&!names.includes(parsed.channel))error('Ссылка указывает на другой канал');
    }
    external=parsed.messageId;
  }
  return inTransaction(db,async c=>{
    await lockSource(c,identity.origin,identity.source_id);
    const post=(await c.query('SELECT * FROM workspace_posts WHERE id=$1 FOR UPDATE',[postId])).rows[0];
    const delivery=(await c.query('SELECT * FROM workspace_deliveries WHERE id=$1 AND post_id=$2 FOR UPDATE',[deliveryId,postId])).rows[0];
    if(!post||!delivery||delivery.status!=='unknown') error('Отправка уже обработана',409);
    await c.query('UPDATE workspace_deliveries SET status=$1,external_id=$2,error=NULL,updated_at=now() WHERE id=$3',
      [sent?'sent':'rejected',external,deliveryId]);
    await c.query("UPDATE workspace_schedules SET status=$1,error=$2,updated_at=now() WHERE delivery_id=$3 AND status IN ('running','unknown')",
      [sent?'sent':'failed',sent?null:'Редактор подтвердил, что отправка не состоялась',deliveryId]);
    await sourceOutcome(c,post,delivery.platform,sent?'sent':'rejected',external);
    await c.query('INSERT INTO workspace_events(id,type,payload) VALUES ($1,$2,$3)',
      [randomUUID(),'delivery.resolved',JSON.stringify({postId,deliveryId,sent})]);
    return {ok:true};
  });
}
export async function recoverStaleDeliveries(db) {
  const rows=(await db.query("SELECT id,post_id,platform FROM workspace_deliveries WHERE status='sending' AND started_at IS NOT NULL AND updated_at<now()-interval '5 minutes'")).rows;
  for(const d of rows) {
    const identity=await getPost(db,d.post_id);
    await inTransaction(db,async c=>{
    await lockSource(c,identity.origin,identity.source_id);
    const post=(await c.query('SELECT * FROM workspace_posts WHERE id=$1 FOR UPDATE',[d.post_id])).rows[0];
    const claimed=await c.query("UPDATE workspace_deliveries SET status='unknown',error='Отправка прервана, проверьте площадку',updated_at=now() WHERE id=$1 AND status='sending' AND started_at IS NOT NULL AND updated_at<now()-interval '5 minutes' RETURNING id",[d.id]);
    if(claimed.rowCount) {
      await sourceOutcome(c,post,d.platform,'unknown',null);
      await c.query('INSERT INTO workspace_events(id,type,payload) VALUES ($1,$2,$3)',
        [randomUUID(),'delivery.unknown',JSON.stringify({postId:post.id,deliveryId:d.id})]);
    }
    });
  }
}
