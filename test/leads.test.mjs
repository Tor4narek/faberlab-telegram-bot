import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {initializeDot,createTask,claimTask,submitTask,deliver} from '../lib/dot.mjs';
import {migrateLegacyLeads} from '../lib/lead-migration.mjs';
import {getLead,listLeads,saveLeadProfile,getLeadProfile,updateLead,normalizeSite} from '../lib/leads.mjs';
import {saveContact,saveMessage,sendLeadMessage,resolveMessage,addLeadNote,pendingMatches,resolveMatch} from '../lib/lead-actions.mjs';

const company={company_name:'Мебель',website:'https://www.furniture.example/catalog',summary:'Диваны на заказ',fit:'Выбор тканей',proposal:'Превью обивки',
 observations:[{fact:'При выборе ткани фото не меняется',url:'https://furniture.example/sofa',checked_at:'2026-12-10',limitation:'Одна модель'}],
 contacts:[{email:'partners@furniture.example',source_url:'https://furniture.example/contacts',checked_at:'2026-12-10'}],
 email_subject:'Выбор обивки',email_body:'Добрый день! Предлагаем обсудить выбор ткани.'};
test('Лиды сохраняют исследования, правки и отправленные версии',async()=>{
 const engine=new PGlite();
 const query=async(sql,args)=>{try{const r=await engine.query(sql,args);return {...r,rowCount:r.rows.length||r.affectedRows||0};}catch(e){e.message+=' · '+sql;throw e;}};
 const db={query,connect:async()=>({query,release(){}})};
 try{
  for(const file of ['dot.sql','workspace-leads.sql'])await engine.exec(await readFile(new URL('../db/'+file,import.meta.url),'utf8'));
  const p=await getLeadProfile(db);assert.equal(p.revision,0);
  await saveLeadProfile(db,{...p.document,segments:'Производители мебели',signals:'Выбор тканей'},0);
  await assert.rejects(saveLeadProfile(db,p.document,0));
  assert.equal(normalizeSite('https://www.furniture.example/catalog').domain,'furniture.example');
  async function submit(companies){
   const id=await createTask(db,null,{segment:'Мебель',signal:'Выбор ткани',service:'Превью',count:5},'leads');
   const claim=await claimTask(db,id,'dot');
   const row=await submitTask(db,id,'dot',claim.attempt,{companies});
   return {id,claim,row};
  }
  const first=await submit([company,{company_name:'Неполная'}]);
  assert.equal(first.row.lead_report.new,1);assert.equal(first.row.lead_report.invalid,1);
  assert.equal((await submitTask(db,first.id,'dot',first.claim.attempt,{companies:[company,{company_name:'Неполная'}]})).duplicate,true);
  const id=first.row.lead_report.lead_ids[0];
  let d=await getLead(db,id);assert.equal(d.contacts[0].verified,false);assert.equal(d.messages.length,1);
  await updateLead(db,id,d.lead.revision,{...d.lead,name:'Моё название',status:'working',next_type:'write',next_date:'2026-12-15'},'editor');
  const second=await submit([{...company,website:'https://furniture.example/'}]);
  assert.equal(second.row.lead_report.updated,1);
  d=await getLead(db,id);assert.equal(d.lead.name,'Моё название');assert.equal(d.lead.status,'working');assert.equal(d.research.length,2);
  assert.equal((await listLeads(db)).rows.length,1);
  const hidden=await listLeads(db,new URLSearchParams({q:'no-match-here'}));
  assert.equal(hidden.counts.all,1);
  assert.deepEqual(hidden.rows,[]);
  const contact=d.contacts[0],message=d.messages[0];
  let calls=0;
  const getTransport=async()=>({from:'team@faberlab.tech',transport:{sendMail:async m=>{calls++;assert.equal(m.to,contact.email);return {accepted:[m.to],messageId:'test-id'};},close(){}}});
  const expected={expectedFrom:'team@faberlab.tech',expectedTo:contact.email};
  await assert.rejects(sendLeadMessage(db,id,message.id,message.revision,'editor',{getTransport,...expected}));
  assert.equal(calls,0);
  await saveContact(db,id,{...contact,verified:true},'editor');
  await sendLeadMessage(db,id,message.id,message.revision,'editor',{getTransport,...expected});
  assert.equal(calls,1);
  await assert.rejects(sendLeadMessage(db,id,message.id,message.revision,'editor',{getTransport,...expected}));
  d=await getLead(db,id);assert.equal(d.messages[0].status,'sent');
  assert.equal(d.events.find(e=>e.kind==='sent').document.body,company.email_body);
  await addLeadNote(db,id,{kind:'reply',text:'Просит уточнить стоимость',needs_reply:true},'editor');
  d=await getLead(db,id);assert.equal(d.lead.status,'working');assert.equal(d.lead.next_type,'reply');
  const draft=await saveMessage(db,id,{contact_id:contact.id,subject:'Ответ',body:'Уточним детали'},'editor');
  await assert.rejects(sendLeadMessage(db,id,draft.id,draft.revision,'editor',{...expected,getTransport:async()=>({from:expected.expectedFrom,transport:{sendMail:async()=>{throw Error('timeout');},close(){}}})}));
  await assert.rejects(sendLeadMessage(db,id,draft.id,draft.revision,'editor',{getTransport}));
  await resolveMessage(db,id,draft.id,false,'editor');
  const third=await submit([{...company,company_name:'Моё название',website:'https://other.example/'}]);
  assert.equal(third.row.lead_report.pending,1);
  const match=(await pendingMatches(db)).find(x=>x.document.kind==='match');
  await resolveMatch(db,match.id,id,'editor');
  assert.equal((await getLead(db,id)).research.length,3);
  await assert.rejects(deliver(db,first.id,first.row.revision));
  d=await getLead(db,id);await updateLead(db,id,d.lead.revision,{...d.lead,next_date:'2026-12-15',blocked:true},'editor');
  const extra=await saveMessage(db,id,{contact_id:contact.id,subject:'Тема',body:'Текст'},'editor');
  await assert.rejects(sendLeadMessage(db,id,extra.id,extra.revision,'editor',{getTransport}));
  await initializeDot(db);
  const legacy=await createTask(db,'00000000-0000-4000-8000-000000000002',{});
  await db.query("UPDATE dot_tasks SET result=$1,status='done',external_id='old-id' WHERE id=$2",
   [JSON.stringify({company_name:'Старая компания',website:'https://old.example/',analysis:'Наблюдение',source_urls:['https://old.example/page'],service_proposal:'Сайт',email_subject:'Тема',email_body:'Текст',contact_email:'info@old.example'}),legacy]);
  assert.equal(await migrateLegacyLeads(db),1);assert.equal(await migrateLegacyLeads(db),0);
  const old=(await listLeads(db)).rows.find(x=>x.domain==='old.example');
  const oldData=await getLead(db,old.id);assert.equal(oldData.lead.status,'sent');
  assert.equal(oldData.contacts[0].verified,false);assert.equal(oldData.messages.length,0);
  assert.ok(oldData.events.some(e=>e.kind==='legacy_sent'));
 }finally{await engine.close();}
});
