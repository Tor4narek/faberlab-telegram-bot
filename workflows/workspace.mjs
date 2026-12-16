import { sleep } from 'workflow';
import { getPool } from '../lib/db.mjs';
import { processWorkspaceEvent } from '../lib/workspace-events.mjs';
export async function workspaceEventWorkflow(id) {
  'use workflow';
  for(let i=0;i<3;i++){
    const result=await runEvent(id);
    if(!result.retry)return result;
    await sleep('1 minute');
  }
  return {failed:true};
}
async function runEvent(id) {
  'use step';
  return processWorkspaceEvent(getPool(),id);
}
