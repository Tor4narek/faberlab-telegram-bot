import { start } from 'workflow/api';
import { workspaceEventWorkflow } from '../workflows/workspace.mjs';
import { pendingWorkspaceJobs } from './workspace-events.mjs';
export async function dispatchWorkspaceEvents(db) {
  const jobs=await pendingWorkspaceJobs(db,10);
  for(const {id,handler} of jobs) await start(workspaceEventWorkflow,[id,handler]);
  return jobs.length;
}
