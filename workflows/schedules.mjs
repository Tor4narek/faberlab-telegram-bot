import { sleep } from 'workflow';
import { getPool } from '../lib/db.mjs';
import { runSchedule, settleSchedule } from '../lib/workspace-schedules.mjs';
export async function scheduledPostWorkflow(id,generation,runAt) {
  'use workflow';
  await sleep(new Date(runAt));
  let result=await run(id,generation);
  for(let i=0;i<5&&result.status==='running';i++){
    await sleep('1 minute');result=await settle(id);
  }
  return result;
}
async function run(id,generation){'use step';return runSchedule(getPool(),id,generation);}
async function settle(id){'use step';return settleSchedule(getPool(),id);}
