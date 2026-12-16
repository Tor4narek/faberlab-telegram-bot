import { sleep } from 'workflow';
import { getPool } from '../lib/db.mjs';
import { processWorkspaceEvent } from '../lib/workspace-events.mjs';
export async function workspaceEventWorkflow(id,handler='workspace') {
  'use workflow';
  for(let i=0;i<3;i++){
    const result=await runEvent(id,handler);
    if(!result.retry)return result;
    await sleep('1 minute');
  }
  return {failed:true};
}
async function runEvent(id,handler) {
  'use step';
  return processWorkspaceEvent(getPool(),id,handler);
}
