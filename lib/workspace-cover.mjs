import { randomUUID } from 'node:crypto';
import { inTransaction } from './db.mjs';
import { getPost, storeMedia } from './workspace-posts.mjs';
import { renderCover } from './cover.mjs';

export async function requestPostCover(db,post) {
  if(post.removed_at||post.origin!=='dot'||post.document.cover.mode!=='faber'||post.document.cover.assetId)return;
  await db.query("INSERT INTO workspace_events(id,type,payload) VALUES ($1,'cover.requested',$2) ON CONFLICT DO NOTHING",
    [randomUUID(),JSON.stringify({postId:post.id,sourceRevision:post.source_revision})]);
}
export async function retryPostCover(db,post) {
  if(post.removed_at||post.origin!=='dot'||post.document.cover.mode!=='faber'||post.document.cover.assetId)return;
  await requestPostCover(db,post);
  await db.query("UPDATE workspace_event_runs r SET status='pending',attempts=0,next_at=now(),lease_until=NULL,error=NULL FROM workspace_events e WHERE r.event_id=e.id AND e.type='cover.requested' AND e.payload->>'postId'=$1 AND e.payload->>'sourceRevision'=$2 AND r.status IN ('failed','done')",
    [post.id,String(post.source_revision)]);
}
export async function dotCoverSource(db,post){
  if(post.removed_at||post.origin!=='dot'||post.document.cover.mode!=='faber')return null;
  return (await db.query(`SELECT s.image FROM dot_screenshots s JOIN dot_tasks t ON t.id=s.task_id
    WHERE t.id=$1 AND (t.attempt=s.attempt OR (t.attempt IS NULL AND t.result IS NOT NULL AND t.status IN ('review','done','closed')))`,
    [post.source_id])).rows[0]?.image||null;
}
export async function prepareWorkspaceCover(db,postId,sourceRevision,{render=renderCover}={}) {
  const post=await getPost(db,postId);
  if(post.removed_at||post.origin!=='dot'||post.source_revision!==sourceRevision||post.document.cover.mode!=='faber'||post.document.cover.assetId)return;
  const task=(await db.query('SELECT result FROM dot_tasks WHERE id=$1',[post.source_id])).rows[0];
  const screenshot=await dotCoverSource(db,post);
  const {png}=await render({title:post.document.cover.title||'Faber Lab',toolName:post.document.cover.toolName||'',toolUrl:task?.result?.tool_url||'',screenshot});
  const media=await storeMedia(db,png);
  await inTransaction(db,async c=>{
    const current=(await c.query('SELECT * FROM workspace_posts WHERE id=$1 FOR UPDATE',[postId])).rows[0];
    if(current.removed_at||current.source_revision!==sourceRevision||current.document.cover.mode!=='faber'||current.document.cover.assetId||
      current.document.cover.title!==post.document.cover.title||current.document.cover.toolName!==post.document.cover.toolName)return;
    const document={...current.document,cover:{...current.document.cover,assetId:media.id}}, revision=current.revision+1;
    await c.query('UPDATE workspace_posts SET document=$1,revision=$2,updated_at=now() WHERE id=$3',[JSON.stringify(document),revision,postId]);
    await c.query('INSERT INTO workspace_post_versions(post_id,revision,document) VALUES ($1,$2,$3)',[postId,revision,JSON.stringify(document)]);
    await c.query('INSERT INTO dot_assets(task_id,revision,image) VALUES ($1,$2,$3) ON CONFLICT(task_id) DO UPDATE SET revision=$2,image=$3 WHERE dot_assets.revision<=$2',
      [current.source_id,sourceRevision,png]);
    await c.query("INSERT INTO workspace_events(id,type,payload) VALUES ($1,'cover.ready',$2)",
      [randomUUID(),JSON.stringify({postId,revision})]);
  });
}
