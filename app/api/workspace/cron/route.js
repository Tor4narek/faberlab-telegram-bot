import { getPool } from '../../../../lib/db.mjs';
import { equal, recoverDotTasks } from '../../../../lib/dot.mjs';
import { workspaceReady, syncAllSources } from '../../../../lib/workspace-posts.mjs';
import { dispatchWorkspaceEvents } from '../../../../lib/workspace-dispatch.mjs';
export const runtime='nodejs';
export const maxDuration=60;
export async function GET(req) {
  const secret=process.env.CRON_SECRET;
  if(!secret || !equal(req.headers.get('authorization')||'','Bearer '+secret))
    return Response.json({error:'Unauthorized'},{status:401});
  const db=getPool();
  if(!await workspaceReady(db)) return Response.json({error:'Migration required'},{status:503});
  await recoverDotTasks(db);
  await syncAllSources(db);
  return Response.json({started:await dispatchWorkspaceEvents(db)});
}
