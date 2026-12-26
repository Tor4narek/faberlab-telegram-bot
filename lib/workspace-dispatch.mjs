import { start } from 'workflow/api';
import { workspaceEventWorkflow } from '../workflows/workspace.mjs';
import { pendingWorkspaceJobs } from './workspace-events.mjs';
export async function dispatchWorkspaceEvents(db) {
  const jobs=await pendingWorkspaceJobs(db,10);
  let started=0;
  for(const {id,handler} of jobs) {
    const reserved=await db.query(`INSERT INTO workspace_event_runs(event_id,handler,status,lease_until)
      VALUES ($1,$2,'queued',now()+interval '3 minutes')
      ON CONFLICT(event_id,handler) DO UPDATE SET status='queued',lease_until=EXCLUDED.lease_until
      WHERE workspace_event_runs.status='pending' AND workspace_event_runs.next_at<=now()
      RETURNING event_id`,[id,handler]);
    if(!reserved.rowCount) continue;
    await start(workspaceEventWorkflow,[id,handler]);
    started++;
  }
  return started;
}
