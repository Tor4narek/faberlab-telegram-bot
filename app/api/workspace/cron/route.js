import { processAsset } from '../../../../lib/workspace-assets.mjs';
import { getPool } from '../../../../lib/db.mjs';
import { equal, recoverDotTasks } from '../../../../lib/dot.mjs';
import { workspaceReady, syncAllSources } from '../../../../lib/workspace-posts.mjs';
import { dispatchWorkspaceEvents } from '../../../../lib/workspace-dispatch.mjs';
import { recoverSchedules } from '../../../../lib/workspace-schedules.mjs';
import { ensureWorkspaceWebhook } from '../../../../lib/workspace-webhook.mjs';
export const runtime='nodejs';
export const maxDuration=60;
export async function GET(req) {
  const secret=process.env.CRON_SECRET;
  if(!secret || !equal(req.headers.get('authorization')||'','Bearer '+secret))
    return Response.json({error:'Unauthorized'},{status:401});
  const db=getPool();
  if(!await workspaceReady(db)) return Response.json({error:'Migration required'},{status:503});
  if(new URL(req.url).searchParams.get('mode')==='queue'){
    return Response.json({started:await dispatchWorkspaceEvents(db)});
  }
  await recoverDotTasks(db);
  const stale=await db.query(`SELECT id FROM workspace_assets WHERE status='processing'
    AND created_at<now()-interval '15 minutes' ORDER BY created_at LIMIT 3`);
  for(const {id} of stale.rows){
    try{await processAsset(db,id);}
    catch{console.warn('Asset recovery failed',id);}
  }
  await syncAllSources(db);
  await recoverSchedules(db);
  if(process.env.TELEGRAM_TRANSPORT!=='polling') await ensureWorkspaceWebhook().catch(e=>console.error('Проверка webhook',e.message));
  return Response.json({started:await dispatchWorkspaceEvents(db)});
}
