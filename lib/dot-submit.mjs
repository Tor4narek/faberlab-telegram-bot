import { submitTask, notifyReview, prepareCover } from './dot.mjs';
import { workspaceReady, syncSource, hydrateCover } from './workspace-posts.mjs';
import { requestPostReview } from './workspace-events.mjs';
import { dispatchWorkspaceEvents } from './workspace-dispatch.mjs';
import { requestPostCover } from './workspace-cover.mjs';

export async function submitDotResult(db,id,actor,attempt,result) {
  const row=await submitTask(db,id,actor,attempt,result);
  if(!row.duplicate) {
    if(row.snapshot.process==='post' && row.snapshot.cover==='faber' && !await workspaceReady(db))
      await prepareCover(db,id,row.revision).catch(error=>console.error('Обложка Dot',error.message));
    if(['leads','email'].includes(row.snapshot.process) || (row.snapshot.process==='post' && !await workspaceReady(db)))
      await notifyReview(row,db).catch(error=>console.error('Уведомление Dot',error.message));
  }
  if(row.snapshot.process==='post' && await workspaceReady(db)) {
    const post=await hydrateCover(db,await syncSource(db,'dot',id));
    await requestPostCover(db,post);
    await requestPostReview(db,post.id);
    await dispatchWorkspaceEvents(db).catch(error=>console.error('Очередь Workspace',error.message));
    return {row,post_id:post.id,version:post.revision,cover_status:post.document.cover.mode==='none'?'none':post.document.cover.assetId?'ready':'pending'};
  }
  return {row};
}
