import { randomUUID } from 'node:crypto';
import { inTransaction } from './db.mjs';
import { DocumentError } from './post-document.mjs';
import { requireId } from './workspace-posts.mjs';
import { previewPost, approvePost, deliverApproved, recoverStaleDeliveries, adapters } from './publishing.mjs';
import { recheckActor } from './workspace-identity.mjs';
import { getPost } from './workspace-posts.mjs';
import { canonicalTimeZone } from './time-zone.mjs';
const fail=(m,s=400)=>{throw new DocumentError(m,s);};
export async function saveSchedule(db,postId,{revision,target,planHash,runAt,zone,id},requestedBy=null) {
  const date=new Date(runAt);
  if(!Number.isFinite(date.getTime())||date.getTime()<Date.now()+10000)fail('Выберите время не раньше чем через 10 секунд');
  let timeZone=null;
  if(zone!==undefined){
    try {timeZone=canonicalTimeZone(zone);}
    catch(e){fail(e.message);}
  }
  const view=await previewPost(db,postId,revision,target);
  if(view.planHash!==planHash||view.plan.errors.length)fail('План изменился или содержит ошибки',409);
  await adapters[view.platform].checkAccess(db,target);
  return inTransaction(db,async c=>{
    const post=(await c.query('SELECT revision,source_revision,removed_at FROM workspace_posts WHERE id=$1 FOR UPDATE',[postId])).rows[0];
    if(post?.removed_at)fail('Пост не найден',404);
    if(post?.revision!==revision)fail('Пост изменился',409);
    if(id){
      requireId(id);
      const row=(await c.query("UPDATE workspace_schedules SET revision=$1,target=$2,plan_hash=$3,run_at=$4,generation=generation+1,workflow_id=NULL,error=NULL,requested_by=$7,time_zone=COALESCE($8,time_zone),source_revision=$9,updated_at=now() WHERE id=$5 AND post_id=$6 AND status='scheduled' RETURNING *",
        [revision,target,planHash,date.toISOString(),id,postId,requestedBy,timeZone,post.source_revision])).rows[0];
      if(!row)fail('Расписание уже изменилось',409);return row;
    }
    const exists=(await c.query("SELECT id FROM workspace_schedules WHERE post_id=$1 AND target=$2 AND status IN ('scheduled','running','unknown')",[postId,target])).rows[0];
    if(exists)fail('Для этого канала уже есть расписание',409);
    return (await c.query("INSERT INTO workspace_schedules(id,post_id,revision,target,plan_hash,run_at,status,requested_by,time_zone,source_revision) VALUES ($1,$2,$3,$4,$5,$6,'scheduled',$7,$8,$9) RETURNING *",
      [randomUUID(),postId,revision,target,planHash,date.toISOString(),requestedBy,timeZone,post.source_revision])).rows[0];
  });
}
export async function cancelSchedule(db,postId,id) {
  requireId(id);
  const row=(await db.query("UPDATE workspace_schedules SET status='cancelled',generation=generation+1,updated_at=now() WHERE id=$1 AND post_id=$2 AND status='scheduled' RETURNING *",[id,postId])).rows[0];
  if(!row)fail('Расписание уже выполняется или отменено',409);return row;
}
export async function runSchedule(db,id,generation) {
  const row=(await db.query("UPDATE workspace_schedules SET status='running',updated_at=now() WHERE id=$1 AND generation=$2 AND status='scheduled' AND run_at<=now() RETURNING *",[id,generation])).rows[0];
  if(!row)return {skipped:true};
  const key='schedule:'+id+':'+generation;
  let approved;
  try{
    await recheckActor(db,row.requested_by,await getPost(db,row.post_id),row.target);
    approved=await approvePost(db,row.post_id,row.revision,row.target,row.plan_hash,key,row.requested_by,{id,generation});
  }catch(e){
    const result=await db.query("UPDATE workspace_schedules SET status='failed',error=$1,updated_at=now() WHERE id=$2 AND generation=$3 AND status='running' AND delivery_id IS NULL AND NOT EXISTS (SELECT 1 FROM workspace_publish_requests WHERE key=$4)",
      [String(e.message).slice(0,500),id,generation,key]);
    if(!result.rowCount)return {status:'running'};
    return {failed:true};
  }
  await db.query('UPDATE workspace_schedules SET delivery_id=$1 WHERE id=$2 AND generation=$3',[approved.id,id,generation]);
  if(approved.status==='sending'){
    try {await deliverApproved(db,approved.id);}
    catch {return {status:'running'};}
  }
  return settleSchedule(db,id);
}
export async function recoverSchedules(db){
  await recoverStaleDeliveries(db);
  // A workflow can stop before it claims a due schedule. Claiming is atomic in runSchedule.
  const due=(await db.query("SELECT id,generation FROM workspace_schedules WHERE status='scheduled' AND run_at<=now()-interval '2 minutes' ORDER BY run_at LIMIT 10")).rows;
  for(const s of due)await runSchedule(db,s.id,s.generation);
  const stale=(await db.query("SELECT * FROM workspace_schedules WHERE status='running' AND updated_at<now()-interval '5 minutes'")).rows;
  for(const s of stale){
    const key='schedule:'+s.id+':'+s.generation;
    const request=(await db.query('SELECT delivery_id FROM workspace_publish_requests WHERE key=$1',[key])).rows[0];
    if(request){
      await db.query("UPDATE workspace_schedules SET delivery_id=$1,updated_at=now() WHERE id=$2 AND generation=$3 AND status='running'",[request.delivery_id,s.id,s.generation]);
      await deliverApproved(db,request.delivery_id);await settleSchedule(db,s.id);
    }else{
      const reset=await db.query("UPDATE workspace_schedules SET status='scheduled',updated_at=now() WHERE id=$1 AND generation=$2 AND status='running' AND updated_at<now()-interval '5 minutes'",[s.id,s.generation]);
      if(reset.rowCount)await runSchedule(db,s.id,s.generation);
    }
  }
}
export async function settleSchedule(db,id){
  const row=(await db.query('SELECT s.*,d.status AS delivery_status FROM workspace_schedules s LEFT JOIN workspace_deliveries d ON d.id=s.delivery_id WHERE s.id=$1',[id])).rows[0];
  if(!row)return {skipped:true};
  if(row.status!=='running')return {status:row.status};
  const status=row.delivery_status==='sent'?'sent':row.delivery_status==='rejected'?'failed':row.delivery_status==='unknown'?'unknown':null;
  if(status)await db.query("UPDATE workspace_schedules SET status=$1,updated_at=now() WHERE id=$2 AND status='running' AND generation=$3",[status,id,row.generation]);
  return {status:status||'running'};
}
