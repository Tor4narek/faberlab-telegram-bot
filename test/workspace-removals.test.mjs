import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {createTask,claimTask,taskById,submitTask} from '../lib/dot.mjs';
import {addLeadByWebsite,getLead,listLeads} from '../lib/leads.mjs';
import {saveContact} from '../lib/lead-actions.mjs';
import {removeTask,removeLead} from '../lib/workspace-removals.mjs';

test('Owner removal hides cards, invalidates leases and preserves lead history',async()=>{
 const engine=new PGlite();
 const query=async(sql,args)=>{const r=await engine.query(sql,args);return {...r,rowCount:r.rows.length||r.affectedRows||0};};
 const db={query,connect:async()=>({query,release(){}})};
 try{
  for(const file of ['dot.sql','workspace-leads.sql','workspace-removals.sql'])
   await engine.exec(await readFile(new URL('../db/'+file,import.meta.url),'utf8'));
  const task=await createTask(db,null,{additional_prompt:'Тест'},'post');
  const claim=await claimTask(db,task,'mcp:dot');
  await removeTask(db,task,'owner');
  await removeTask(db,task,'owner');
  await assert.rejects(taskById(db,task),{status:404});
  await assert.rejects(claimTask(db,task,'mcp:other'));
  await assert.rejects(submitTask(db,task,'mcp:dot',claim.attempt,{}));
  const lead=await addLeadByWebsite(db,'https://example.com','Редактор','owner');
  await saveContact(db,lead.id,{email:'info@example.com',source_url:'https://example.com/contact'},'owner');
  await removeLead(db,lead.id,'owner');
  assert.equal((await listLeads(db)).rows.length,0);
  await assert.rejects(getLead(db,lead.id),{status:404});
  await assert.rejects(addLeadByWebsite(db,'https://example.com','Редактор','owner'),{status:409});
  await assert.rejects(saveContact(db,lead.id,{email:'other@example.com',source_url:'https://example.com'},'owner'));
  assert.equal((await query('SELECT * FROM lead_contacts WHERE lead_id=$1',[lead.id])).rowCount,1);
  assert.equal((await query('SELECT deleted_by FROM leads WHERE id=$1',[lead.id])).rows[0].deleted_by,'owner');
 }finally{await engine.close();}
});
