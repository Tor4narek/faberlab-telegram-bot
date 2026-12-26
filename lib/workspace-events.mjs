import { getPost, hydrateCover } from './workspace-posts.mjs';
import { notifyWorkspacePost } from './workspace-telegram.mjs';
import { recoverStaleDeliveries, deliverApproved } from './publishing.mjs';
import { prepareWorkspaceCover } from './workspace-cover.mjs';
import { randomUUID } from 'node:crypto';

export async function requestPostReview(db,postId) {
  // The post ID is the stable idempotency key for the initial review notification.
  await db.query("INSERT INTO workspace_events(id,type,payload) VALUES ($1,'post.review_requested',$2) ON CONFLICT(id) DO NOTHING",
    [postId,JSON.stringify({postId})]);
}
async function runWorkspaceAutomation(db,event) {
  if(event.type==='delivery.approved') {
    await deliverApproved(db,event.payload.deliveryId);
    const post=await getPost(db,event.payload.postId);
    const existing=(await db.query('SELECT status FROM workspace_notifications WHERE post_id=$1',[post.id])).rows[0];
    if(existing?.status==='ready')await notifyWorkspacePost(db,post,{force:true});
  }
  if(event.type==='cover.requested') {
    await prepareWorkspaceCover(db,event.payload.postId,event.payload.sourceRevision);
    const post=await getPost(db,event.payload.postId);
    if(post.document.cover.assetId&&await hasReviewRequest(db,post.id))await notifyWorkspacePost(db,post);
  }
  if(['post.review_requested','post.changed','cover.ready','cover.failed','delivery.succeeded','delivery.unknown','delivery.rejected'].includes(event.type)) {
    const post=await getPost(db,event.payload.postId);
    const existing=(await db.query('SELECT status FROM workspace_notifications WHERE post_id=$1',[post.id])).rows[0];
    // Imported covers are prepared silently unless an editor review was requested.
    if(['cover.ready','cover.failed'].includes(event.type)&&!await hasReviewRequest(db,post.id))return;
    const waiting=event.type==='post.review_requested'&&post.origin==='dot'&&post.document.cover.mode==='faber'&&!post.document.cover.assetId;
    if(!waiting&&(['post.review_requested','cover.ready','cover.failed'].includes(event.type)||existing?.status==='ready')) {
      const hydrated=await hydrateCover(db,post);
      await notifyWorkspacePost(db,hydrated,{force:event.type.startsWith('delivery.')});
    }
  }
}
async function hasReviewRequest(db,postId) {
  return !!(await db.query("SELECT 1 FROM workspace_events WHERE id=$1 AND type='post.review_requested'",[postId])).rows[0];
}
// Register new handlers here. Each has its own durable run and idempotency key.
// Selection is trusted server-side SQL for events that need additional filtering.
export const automationHandlers = {
  workspace:{
    types:['post.review_requested','post.changed','delivery.approved','delivery.succeeded','delivery.unknown','delivery.rejected','cover.requested','cover.ready','cover.failed'],
    selection:"e.type IN ('post.review_requested','delivery.approved','cover.requested','cover.ready','cover.failed') OR EXISTS(SELECT 1 FROM workspace_notifications n WHERE n.post_id=(e.payload->>'postId')::uuid AND n.status='ready')",
    run:runWorkspaceAutomation
  }
};
export async function processWorkspaceEvent(db,eventId,handler='workspace') {
  const event=(await db.query('SELECT * FROM workspace_events WHERE id=$1',[eventId])).rows[0];
  const definition=automationHandlers[handler];
  if(!event||!definition||!definition.types.includes(event.type))return {skipped:true};
  await db.query("INSERT INTO workspace_event_runs(event_id,handler,status) VALUES ($1,$2,'pending') ON CONFLICT DO NOTHING",[eventId,handler]);
  const claim=await db.query("UPDATE workspace_event_runs SET status='working',attempts=attempts+1,lease_until=now()+interval '3 minutes' WHERE event_id=$1 AND handler=$2 AND status IN ('queued','pending') AND next_at<=now() RETURNING *",[eventId,handler]);
  if(!claim.rowCount)return {skipped:true};
  try {
    await definition.run(db,event);
    await db.query("UPDATE workspace_event_runs SET status='done',lease_until=NULL,error=NULL WHERE event_id=$1 AND handler=$2",[eventId,handler]);
    return {done:true};
  } catch(e) {
    // A handler must protect its external effects before allowing a retry.
    const retry=claim.rows[0].attempts<3;
    await db.query("UPDATE workspace_event_runs SET status=$1,lease_until=NULL,next_at=now()+interval '1 minute',error=$2 WHERE event_id=$3 AND handler=$4",
      [retry?'pending':'failed',String(e.message).slice(0,500),eventId,handler]);
    if(!retry&&handler==='workspace'&&event.type==='cover.requested'){
      await db.query("INSERT INTO workspace_events(id,type,payload) VALUES ($1,'cover.failed',$2)",
        [randomUUID(),JSON.stringify({postId:event.payload.postId})]);
      if(await hasReviewRequest(db,event.payload.postId))
        await notifyWorkspacePost(db,await getPost(db,event.payload.postId)).catch(()=>{});
    }
    return {retry,error:String(e.message).slice(0,500)};
  }
}
export async function pendingWorkspaceJobs(db,limit=20) {
  await db.query("UPDATE workspace_event_runs SET status='pending',lease_until=NULL WHERE status='queued' AND lease_until<now()");
  await db.query("UPDATE workspace_event_runs r SET status='pending',lease_until=NULL,next_at=now() FROM workspace_events e WHERE r.event_id=e.id AND r.handler='workspace' AND r.status='working' AND r.lease_until<now() AND r.attempts<3 AND e.type='cover.requested'");
  await db.query("UPDATE workspace_event_runs r SET status='pending',lease_until=NULL,next_at=now() FROM workspace_events e WHERE r.event_id=e.id AND r.handler='workspace' AND r.status='working' AND r.lease_until<now() AND e.type='delivery.approved' AND EXISTS (SELECT 1 FROM workspace_deliveries d WHERE d.id=(e.payload->>'deliveryId')::uuid AND d.status='sending' AND d.started_at IS NULL)");
  await db.query("UPDATE workspace_event_runs SET status='failed',error='Обработка прервана, требуется проверка' WHERE status='working' AND lease_until<now()");
  await recoverStaleDeliveries(db);
  const jobs=[];
  for(const [handler,definition] of Object.entries(automationHandlers)){
    const sql="SELECT e.id,e.created_at FROM workspace_events e LEFT JOIN workspace_event_runs r ON r.event_id=e.id AND r.handler=$1 WHERE e.type=ANY($2::text[]) AND ("+(definition.selection||'true')+") AND (r.event_id IS NULL OR (r.status='pending' AND r.next_at<=now())) ORDER BY e.created_at LIMIT $3";
    const rows=(await db.query(sql,[handler,definition.types,limit])).rows;
    jobs.push(...rows.map(r=>({...r,handler})));
  }
  return jobs.sort((a,b)=>new Date(a.created_at)-new Date(b.created_at)).slice(0,limit).map(({id,handler})=>({id,handler}));
}
export async function pendingWorkspaceEvents(db,limit=20) {
  return (await pendingWorkspaceJobs(db,limit)).map(job=>job.id);
}
