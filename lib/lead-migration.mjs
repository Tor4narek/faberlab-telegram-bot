import { randomUUID } from 'node:crypto';
import { inTransaction } from './db.mjs';
import { ingestLeadResult } from './leads.mjs';

export async function migrateLegacyLeads(db){
 const rows=(await db.query("SELECT * FROM dot_tasks WHERE snapshot->>'process'='email' AND result IS NOT NULL AND lead_report IS NULL ORDER BY created_at")).rows;
 let migrated=0;
 for(const row of rows){
  const imported=await inTransaction(db,async c=>{
   const locked=(await c.query('SELECT lead_report FROM dot_tasks WHERE id=$1 FOR UPDATE',[row.id])).rows[0];
   if(locked.lead_report)return false;
   const report=await ingestLeadResult(c,row,row.result);
   if(row.status==='done'&&row.external_id){
    for(const id of report.lead_ids){
     await c.query("UPDATE leads SET status=CASE WHEN status='new' THEN 'sent' ELSE status END,last_contact_at=greatest(last_contact_at,$1::timestamptz),revision=revision+1 WHERE id=$2",[row.updated_at,id]);
     await c.query("INSERT INTO lead_events(id,lead_id,kind,actor,document) VALUES ($1,$2,'legacy_sent','Импорт',$3)",
      [randomUUID(),id,JSON.stringify({task_id:row.id,external_id:row.external_id,body_available:false})]);
     if(report.new)await c.query("DELETE FROM lead_messages WHERE lead_id=$1 AND status='draft' AND subject=$2 AND body=$3",[id,row.result.email_subject,row.result.email_body]);
    }
   }
   await c.query('UPDATE dot_tasks SET lead_report=$1 WHERE id=$2',[JSON.stringify(report),row.id]);
   return true;
  });
  if(imported)migrated++;
 }
 return migrated;
}
