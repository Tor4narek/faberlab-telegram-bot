import { inTransaction } from './db.mjs';
import { DotError } from './dot.mjs';
import { LeadError } from './leads.mjs';

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export async function removeTask(db,id,actor) {
  if (!uuid.test(id||'')) throw new DotError('Задача не найдена',404);
  return inTransaction(db,async c=>{
    const row=(await c.query('SELECT * FROM dot_tasks WHERE id=$1 FOR UPDATE',[id])).rows[0];
    if (!row) throw new DotError('Задача не найдена',404);
    if (row.deleted_at) return {ok:true};
    if (['sending','unknown'].includes(row.status)) throw new DotError('Сначала проверьте результат отправки',409);
    await c.query("UPDATE dot_tasks SET deleted_at=now(),deleted_by=$1,status='closed',owner=NULL,attempt=NULL,lease_until=NULL,revision=revision+1,updated_at=now() WHERE id=$2",[actor,id]);
    return {ok:true};
  });
}
export async function removeLead(db,id,actor) {
  if (!uuid.test(id||'')) throw new LeadError('Лид не найден',404);
  return inTransaction(db,async c=>{
    await c.query('SELECT pg_advisory_xact_lock(781245019)');
    const row=(await c.query('SELECT * FROM leads WHERE id=$1 FOR UPDATE',[id])).rows[0];
    if (!row) throw new LeadError('Лид не найден',404);
    if (row.deleted_at) return {ok:true};
    const pending=await c.query("SELECT id FROM lead_messages WHERE lead_id=$1 AND status IN ('sending','unknown')",[id]);
    if (pending.rowCount) throw new LeadError('Сначала проверьте результат отправки письма',409);
    await c.query('UPDATE leads SET deleted_at=now(),deleted_by=$1,revision=revision+1,updated_at=now() WHERE id=$2',[actor,id]);
    return {ok:true};
  });
}
