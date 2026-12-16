import { start } from 'workflow/api';
import { workspaceEventWorkflow } from '../workflows/workspace.mjs';
import { pendingWorkspaceEvents } from './workspace-events.mjs';
export async function dispatchWorkspaceEvents(db) {
  const ids=await pendingWorkspaceEvents(db,10);
  for(const id of ids) await start(workspaceEventWorkflow,[id]);
  return ids.length;
}
