import { randomUUID } from 'node:crypto';
import { inTransaction } from './db.mjs';
import { LeadError, validEmail, sourceUrl, validateResearch, getLeadProfile, todayInZone, ingestOne } from './leads.mjs';
import { mailTransport } from './connections.mjs';
const fail=(m,s=400)=>{throw new LeadError(m,s);};
const str=(v,max=4000)=>typeof v==='string'?v.trim().slice(0,max):'';
const need=(v,label,max)=>str(v,max)||fail('Заполните '+label);
async function event(db,id,kind,actor,doc){
 await db.query('INSERT INTO lead_events(id,lead_id,kind,actor,document) VALUES ($1,$2,$3,$4,$5)',[randomUUID(),id,kind,actor,JSON.stringify(doc)]);
}
async function lock(db,id){
 const r=(await db.query('SELECT * FROM leads WHERE id=$1 AND deleted_at IS NULL FOR UPDATE',[id])).rows[0];return r||fail('Лид не найден',404);
}
export async function saveContact(db,id,data,actor){
 const email=need(data.email,'адрес',254).toLowerCase();if(!validEmail(email))fail('Проверьте email');
 const source=data.source_url?sourceUrl(data.source_url):'',note=str(data.source_note,1000);
 if(!source&&!note)fail('Укажите страницу или откуда получен адрес');
 if(data.verified&&!source&&(!note||note.startsWith('Старая задача. Источник адреса не сохранён.')))fail('Укажите подтверждённый источник');
 return inTransaction(db,async c=>{
  await lock(c,id);
  const old=data.id?(await c.query('SELECT * FROM lead_contacts WHERE id=$1 AND lead_id=$2',[data.id,id])).rows[0]:null;
  if(data.id&&!old)fail('Контакт не найден',404);
  const verified=!!data.verified,blocked=!!data.blocked;
  let r;
  if(old){
   r=await c.query('UPDATE lead_contacts SET checked_at=CASE WHEN $6::boolean AND (NOT verified OR email<>$1 OR source_url<>$4 OR source_note<>$5) THEN now() WHEN email<>$1 OR source_url<>$4 OR source_note<>$5 THEN NULL ELSE checked_at END,email=$1,name=$2,role=$3,source_url=$4,source_note=$5,verified=$6,blocked=$7 WHERE id=$8 RETURNING *',
    [email,str(data.name,200),str(data.role,200),source,note,verified,blocked,old.id]);
  }else{
   r=await c.query('INSERT INTO lead_contacts(id,lead_id,email,name,role,source_url,source_note,verified,blocked,checked_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,CASE WHEN $8::boolean THEN now() ELSE NULL END) ON CONFLICT(lead_id,email) DO NOTHING RETURNING *',
    [randomUUID(),id,email,str(data.name,200),str(data.role,200),source,note,verified,blocked]);
   if(!r.rowCount)fail('Такой адрес уже есть',409);
  }
  await event(c,id,'contact',actor,{email,verified,blocked});return r.rows[0];
 });
}
export async function saveMessage(db,id,data,actor){
 const subject=str(data.subject,300),body=str(data.body,30000);
 if(/[\r\n]/.test(subject))fail('Тема содержит перенос строки');
 return inTransaction(db,async c=>{
  await lock(c,id);
  if(data.contact_id&&!(await c.query('SELECT id FROM lead_contacts WHERE id=$1 AND lead_id=$2',[data.contact_id,id])).rowCount)fail('Контакт не найден');
  let r;
  if(data.id){
   r=await c.query("UPDATE lead_messages SET contact_id=$1,subject=$2,body=$3,revision=revision+1,updated_at=now() WHERE id=$4 AND lead_id=$5 AND revision=$6 AND status IN ('draft','failed') RETURNING *",
    [data.contact_id||null,subject,body,data.id,id,data.revision]);
   if(!r.rowCount)fail('Письмо изменилось. Обновите карточку',409);
  }else{
   r=await c.query('INSERT INTO lead_messages(id,lead_id,contact_id,subject,body) VALUES ($1,$2,$3,$4,$5) RETURNING *',
    [randomUUID(),id,data.contact_id||null,subject,body]);
  }
  return r.rows[0];
 });
}
export async function sendLeadMessage(db,id,messageId,revision,actor,{getTransport=mailTransport,expectedFrom,expectedTo}={}){
 // Resolve configuration before reserving a send. No automatic retry after SMTP is contacted.
 const {transport,from}=await getTransport(db);
 if(!expectedFrom||!expectedTo||from!==expectedFrom){transport.close?.();fail('Отправитель изменился. Проверьте письмо ещё раз',409);}
 let snapshot;
 try{
  snapshot=await inTransaction(db,async c=>{
   const lead=await lock(c,id);
   if(lead.blocked||lead.status==='closed')fail('Отправка для компании запрещена',409);
   const msg=(await c.query('SELECT * FROM lead_messages WHERE id=$1 AND lead_id=$2 FOR UPDATE',[messageId,id])).rows[0];
   if(!msg||msg.revision!==revision||!['draft','failed'].includes(msg.status))fail('Письмо изменилось или уже отправляется',409);
   const busy=(await c.query("SELECT id FROM lead_messages WHERE lead_id=$1 AND status IN ('sending','unknown')",[id])).rows;
   if(busy.length)fail('Сначала проверьте предыдущую отправку',409);
   const contact=(await c.query('SELECT * FROM lead_contacts WHERE id=$1 AND lead_id=$2',[msg.contact_id,id])).rows[0];
   if(!contact?.verified||contact.blocked||!validEmail(contact.email))fail('Выберите проверенный контакт без запрета',409);
   if(contact.email!==expectedTo)fail('Получатель изменился. Проверьте письмо ещё раз',409);
   if(!msg.subject.trim()||!msg.body.trim()||/[\r\n]/.test(msg.subject))fail('Заполните тему и текст');
   await c.query("UPDATE lead_messages SET status='sending',sender=$1,recipient=$2,revision=revision+1,updated_at=now() WHERE id=$3",[from,contact.email,messageId]);
   return {...msg,from,to:contact.email};
  });
 }catch(e){transport.close?.();throw e;}
 let info;
 try{
  info=await transport.sendMail({from:snapshot.from,to:snapshot.to,subject:snapshot.subject,text:snapshot.body});
  if(!info.accepted?.length||info.rejected?.length){
   const error=Error('SMTP отклонил получателя');error.definiteRejection=!!info.rejected?.length&&!info.accepted?.length;throw error;
  }
 }catch(error){
  if(error.definiteRejection||error.code==='EENVELOPE'||(error.responseCode>=400&&error.responseCode<600)){
   await db.query("UPDATE lead_messages SET status='failed',updated_at=now() WHERE id=$1 AND status='sending'",[messageId]);
   fail('Почтовый сервер отклонил письмо. Проверьте адрес и настройки почты',502);
  }
  await db.query("UPDATE lead_messages SET status='unknown',updated_at=now() WHERE id=$1 AND status='sending'",[messageId]);
  fail('Результат отправки неизвестен. Проверьте ящик перед повтором',502);
 }finally{transport.close?.();}
 // If persistence fails after SMTP acceptance, the reservation remains and blocks retries.
 await inTransaction(db,async c=>{
  const lead=await lock(c,id);
  const r=await c.query("UPDATE lead_messages SET status='sent',message_id=$1,sent_at=now(),updated_at=now() WHERE id=$2 AND status='sending' RETURNING id",[info.messageId||null,messageId]);
  if(!r.rowCount)fail('Проверьте результат отправки',409);
  await c.query("UPDATE leads SET status=CASE WHEN status IN ('new','review') THEN 'sent' ELSE status END,last_contact_at=now(),next_type=CASE WHEN next_type='write' THEN NULL ELSE next_type END,next_date=CASE WHEN next_type='write' THEN NULL ELSE next_date END,revision=revision+1,updated_at=now() WHERE id=$1",[id]);
  await event(c,id,'sent',actor,{message_id:messageId,from:snapshot.from,to:snapshot.to,subject:snapshot.subject,body:snapshot.body,external_id:info.messageId||null});
 });
 return {ok:true};
}
export async function resolveMessage(db,id,messageId,sent,actor){
 if(typeof sent!=='boolean')fail('Укажите результат проверки');
 return inTransaction(db,async c=>{
  await lock(c,id);
  const r=await c.query("UPDATE lead_messages SET status=$1::text,sent_at=CASE WHEN $1::text='sent' THEN now() ELSE NULL END,revision=revision+1,updated_at=now() WHERE id=$2 AND lead_id=$3 AND (status='unknown' OR (status='sending' AND updated_at<now()-interval '10 minutes')) RETURNING *",
   [sent?'sent':'failed',messageId,id]);
  if(!r.rowCount)fail('Отправка ещё выполняется или уже проверена',409);
  if(sent)await c.query("UPDATE leads SET status=CASE WHEN status IN ('new','review') THEN 'sent' ELSE status END,last_contact_at=now(),next_date=CASE WHEN next_type='write' THEN NULL ELSE next_date END,next_type=CASE WHEN next_type='write' THEN NULL ELSE next_type END,revision=revision+1,updated_at=now() WHERE id=$1",[id]);
  await event(c,id,'resolved',actor,{message_id:messageId,sent,from:r.rows[0].sender,to:r.rows[0].recipient,subject:r.rows[0].subject,body:r.rows[0].body});
  return r.rows[0];
 });
}
export async function addLeadNote(db,id,data,actor){
 if(!['note','reply','call'].includes(data.kind))fail('Неизвестный тип записи');
 const content=need(data.text,'текст',12000);
 const date=data.date?new Date(data.date):new Date();
 if(Number.isNaN(date.valueOf())||date>Date.now()+60000)fail('Проверьте дату');
 return inTransaction(db,async c=>{
  const lead=await lock(c,id);
  if(data.contact_id&&!(await c.query('SELECT id FROM lead_contacts WHERE id=$1 AND lead_id=$2',[data.contact_id,id])).rowCount)fail('Контакт не найден');
  if(data.message_id&&!(await c.query("SELECT id FROM lead_messages WHERE id=$1 AND lead_id=$2 AND status='sent'",[data.message_id,id])).rowCount)fail('Письмо не найдено');
  await event(c,id,data.kind,actor,{text:content,contact_id:data.contact_id||null,message_id:data.message_id||null,occurred_at:date.toISOString(),no_contact:!!data.no_contact});
  if(data.kind!=='note'){
   const status=data.no_contact?'closed':data.kind==='reply'&&lead.status!=='working'&&lead.status!=='closed'?'replied':lead.status;
   const next=data.no_contact?null:data.kind==='reply'&&data.needs_reply&&status!=='closed'?'reply':lead.next_type;
   const profile=await getLeadProfile(c);
   await c.query('UPDATE leads SET status=$1,blocked=blocked OR $2,close_reason=CASE WHEN $2 THEN $3 ELSE close_reason END,next_type=$4::text,next_date=CASE WHEN $4::text IS NULL THEN NULL WHEN $5 THEN $6::date ELSE next_date END,last_contact_at=GREATEST(last_contact_at,$7::timestamptz),revision=revision+1,updated_at=now() WHERE id=$8',
    [status,!!data.no_contact,'Попросили не писать',next,data.kind==='reply'&&!!data.needs_reply,todayInZone(profile.document.timezone),date.toISOString(),id]);
  }
  return {ok:true};
 });
}
export async function pendingMatches(db){
 return (await db.query('SELECT * FROM lead_pending_matches WHERE resolved_lead_id IS NULL AND dismissed_at IS NULL ORDER BY created_at DESC')).rows;
}
export async function dismissMatch(db,id){
 const r=await db.query("UPDATE lead_pending_matches SET dismissed_at=now() WHERE id=$1 AND document->>'kind'='invalid' AND dismissed_at IS NULL RETURNING id",[id]);
 if(!r.rowCount)fail('Запись уже обработана',409);return {ok:true};
}
export async function resolveMatch(db,matchId,leadId,actor){
 return inTransaction(db,async c=>{
  await c.query("SELECT pg_advisory_xact_lock(781245019)");
  const row=(await c.query('SELECT * FROM lead_pending_matches WHERE id=$1 FOR UPDATE',[matchId])).rows[0];
  if(!row||row.resolved_lead_id||row.dismissed_at)fail('Запись уже обработана',409);
  if(row.document.kind!=='match')fail('Исправьте результат в задаче');
  if(leadId==='separate'){
   const result=await ingestOne(c,row.task_id,row.document.research,actor,'Europe/Moscow',true,'Редактор',!!row.document.legacy);
   if(result.skipped)fail('Компания ранее удалена',409);
   await c.query('UPDATE lead_pending_matches SET resolved_lead_id=$1 WHERE id=$2',[result.id,matchId]);
   return {id:result.id};
  }
  const lead=await lock(c,leadId);
  const v=validateResearch(row.document.research,{legacy:!!row.document.legacy});
  const existing=(await c.query('SELECT lead_id FROM lead_domains WHERE domain=$1',[v.domain])).rows[0];
  if(existing&&existing.lead_id!==leadId)fail('Домен уже связан с другой компанией',409);
  await c.query('INSERT INTO lead_domains(domain,lead_id) VALUES ($1,$2) ON CONFLICT DO NOTHING',[v.domain,lead.id]);
  await c.query('INSERT INTO lead_research(id,lead_id,task_id,result_key,document) VALUES ($1,$2,$3,$4,$5) ON CONFLICT(task_id,result_key) DO NOTHING',
   [randomUUID(),lead.id,row.task_id,row.result_key,JSON.stringify(v)]);
  for(const x of v.contacts)await c.query('INSERT INTO lead_contacts(id,lead_id,email,name,role,source_url,checked_at) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(lead_id,email) DO NOTHING',[randomUUID(),lead.id,x.email,x.name,x.role,x.source_url,x.checked_at]);
  await c.query('UPDATE lead_pending_matches SET resolved_lead_id=$1 WHERE id=$2',[lead.id,matchId]);
  await event(c,lead.id,'research',actor,{task_id:row.task_id,matched_domain:v.domain});
  return {id:lead.id};
 });
}
