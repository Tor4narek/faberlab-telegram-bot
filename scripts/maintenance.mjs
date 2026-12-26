import { getPool } from '../lib/db.mjs';
import { notifyDotOfNewTask, dotNotificationsEnabled } from '../lib/dot-handoff.mjs';
import { setTimeout as delay } from 'node:timers/promises';
import { writeFile } from 'node:fs/promises';

const db = getPool();
let nextSweep = Date.now() + 900000;
let nextQueue = Date.now() + 30000;

async function recover(full) {
  const path = full ? '' : '?mode=queue';
  const response = await fetch('http://web:3000/api/workspace/cron' + path, {
    headers:{authorization:'Bearer ' + process.env.CRON_SECRET},
    signal:AbortSignal.timeout(60000)
  });
  if(!response.ok) throw Error('Recovery failed');
  await response.json();
  await writeFile('/tmp/heartbeat',String(Date.now()));
}

for (;;) {
  try {
    if(dotNotificationsEnabled()){
      const {rows}=await db.query(`SELECT h.task_id FROM dot_handoffs h JOIN dot_tasks t ON t.id=h.task_id
        WHERE h.status='pending' AND t.deleted_at IS NULL AND t.status='new'
        ORDER BY h.updated_at LIMIT 5`);
      for(const row of rows) await notifyDotOfNewTask(db,row.task_id);
    }
    if(Date.now()>=nextQueue){
      const full = Date.now()>=nextSweep;
      await recover(full);
      nextQueue = Date.now()+60000;
      if(full) nextSweep = Date.now()+900000;
    }
  } catch(error) {
    console.error('Maintenance failed',error.code || error.name);
  }
  await delay(10000);
}
