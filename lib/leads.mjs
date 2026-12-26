import { randomUUID, createHash } from 'node:crypto';
import { inTransaction } from './db.mjs';
import { leadStatuses,actionTypes } from './lead-labels.mjs';
export { leadStatuses,actionTypes };

export class LeadError extends Error {
  constructor(message,status=400){super(message);this.status=status;}
}
const fail=(message,status)=>{throw new LeadError(message,status);};
const text=(v,max=4000)=>typeof v==='string'?v.trim().slice(0,max):'';
const required=(v,label,max=4000)=>text(v,max)||fail('Заполните '+label);
export const emptyProfile={
 name:'Faber Lab',website:'https://faberlab.tech/',description:'Команда разработки для бизнеса',
 services:'Сайты и интернет-магазины\nВеб-приложения и личные кабинеты\nВнутренние системы и интеграции\nИИ-агенты и чат-боты',
 segments:'',signals:'',exclusions:'',claims:'',cases:'',roles:'',style:'Коротко, по делу. Одно наблюдение и один вопрос.',
 signature:'Команда Faber Lab\nfaberlab.tech',timezone:'Europe/Moscow',budget:''
};
const profileKeys=Object.keys(emptyProfile);
export async function getLeadProfile(db){
 const row=(await db.query("SELECT * FROM lead_profile WHERE id='studio'")).rows[0];
 return row?{document:{...emptyProfile,...row.document},revision:row.revision}:{document:emptyProfile,revision:0};
}
export async function makeLeadTemplate(db,inputs={},owner='Редактор'){
 const profile=await getLeadProfile(db);
 const segment=required(inputs.segment,'сегмент',1000),signal=required(inputs.signal,'признак для проверки',2000);
 const target=inputs.target_domain?normalizeSite('https://'+inputs.target_domain).domain:'';
 const service=required(inputs.service,'услугу',1000),count=target?1:Number(inputs.count||5);
 if(!Number.isInteger(count)||count<1||count>10)fail('Количество должно быть от 1 до 10');
 const exclusions=profile.document.exclusions.split(/[\s,;]+/).filter(Boolean).map(x=>{
  try{return normalizeSite(x.includes('://')?x:'https://'+x).domain;}catch{fail('В исключениях укажите домены по одному на строку');}
 });
 const blocked=(await db.query("SELECT d.domain FROM lead_domains d JOIN leads l ON l.id=d.lead_id WHERE l.blocked=true OR l.status='closed' OR l.deleted_at IS NOT NULL")).rows.map(r=>r.domain);
 const {name,website,description,services,segments,signals,claims,cases,roles,style,signature,timezone}=profile.document;
 return {name:'Найти клиентов',process:'leads',fields:[],leadOwner:owner,
  leadProfile:{revision:profile.revision,document:{name,website,description,services,segments,signals,claims,cases,roles,style,signature,timezone}},
  leadSearch:{segment,signal,service,count,target_domain:target,region:text(inputs.region,500),extra:text(inputs.additional_prompt,4000),excluded_domains:[...new Set([...exclusions,...blocked])].filter(d=>d!==target)},
  instruction:[
   'Найди подходящие компании по условиям leadSearch. Если указан target_domain, проверь только эту компанию. Исключи указанные домены.',
   'Для каждого наблюдения заполни observations[].fact, прямую ссылку observations[].url, дату проверки observations[].checked_at в формате YYYY-MM-DD и ограничения проверки. Отделяй факты от гипотез.',
   'Для каждого контакта обязательно укажи contacts[].email, прямую ссылку contacts[].source_url и фактическую дату проверки контакта contacts[].checked_at в формате YYYY-MM-DD. Дата в observations не заменяет дату контакта. Если адрес или дату проверки подтвердить нельзя, пропусти этот контакт. Если подтверждённых контактов нет, верни contacts: [].',
   'Изучи, чем компания занимается и как клиент совершает нужное действие на доступных страницах. Выбери одно конкретное наблюдение, которое связано с предложением Faber Lab. Непроверенные внутренние процессы, существование закрытого кабинета и готовность купить не представляй как факты. Если веского повода нет, честно укажи это в fit и не придумывай проблему.',
   'Подготовь одно первое письмо на русском по профилю студии. Укажи понятную короткую тему. Пиши уважительно и естественно: конкретный повод, одна уместная идея и один простой вопрос. Привязывай идею к проверенному наблюдению, предполагаемую пользу формулируй как возможность. Для общего адреса сделай контекст понятным сотруднику, который может переслать письмо ответственному.',
   'Используй только подтверждённые в профиле студии услуги, кейсы и условия. Не выдумывай имена, проблемы, метрики, сроки и результаты. Не обещай бесплатные работы. Убирай шаблонные комплименты, рекламный канцелярит и лишнее самопредставление. Подпись бери из профиля. Перед сдачей перечитай письмо: понятны ли повод и предложение, нет ли необоснованных утверждений и легко ли ответить на вопрос.',
   'Не отправляй письма и не заполняй формы.',
   'Перед сдачей проверь checked_at в каждом контакте и наблюдении. Верни JSON по структуре примера, до указанного числа компаний. Если подходящих компаний нет, верни companies: [].'
  ].join('\n\n')
 };
}
export function normalizeSite(value){
 let u;try{u=new URL(value);}catch{fail('Укажите полный адрес сайта');}
 if(!['https:','http:'].includes(u.protocol)||u.username||u.password||!u.hostname.includes('.')||u.hostname==='localhost'||/^[\d.]+$/.test(u.hostname)||u.port)fail('Нужен публичный домен сайта');
 const domain=u.hostname.toLowerCase().replace(/^www\./,'').replace(/\.$/,'');
 return {domain,website:u.origin+'/'};
}
export function sourceUrl(value){
 let u;try{u=new URL(value);}catch{fail('Проверьте ссылку на источник');}
 if(!['http:','https:'].includes(u.protocol)||u.username||u.password||!u.hostname.includes('.'))fail('Проверьте ссылку на источник');
 return u.href;
}
export async function saveLeadProfile(db,document,revision){
 const clean=Object.fromEntries(profileKeys.map(k=>[k,text(document?.[k],12000)]));
 required(clean.name,'название');normalizeSite(clean.website);required(clean.services,'услуги');
 try{new Intl.DateTimeFormat('ru',{timeZone:clean.timezone}).format();}catch{fail('Проверьте часовой пояс');}
 if(revision===0){
  const r=await db.query("INSERT INTO lead_profile(id,document) VALUES ('studio',$1) ON CONFLICT DO NOTHING RETURNING revision",[JSON.stringify(clean)]);
  if(!r.rowCount)fail('Профиль изменился. Обновите страницу',409);
  return {document:clean,revision:1};
 }
 const r=await db.query("UPDATE lead_profile SET document=$1,revision=revision+1,updated_at=now() WHERE id='studio' AND revision=$2 RETURNING revision",[JSON.stringify(clean),revision]);
 if(!r.rowCount)fail('Профиль изменился. Обновите страницу',409);
 return {document:clean,revision:r.rows[0].revision};
}
function day(value){
 if(!value)return null;
 if(!/^\d{4}-\d{2}-\d{2}$/.test(value)||Number.isNaN(Date.parse(value))||new Date(value).toISOString().slice(0,10)!==value)fail('Проверьте дату');
 return value;
}
export function todayInZone(zone='Europe/Moscow'){
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
 const get=k=>parts.find(p=>p.type===k).value;
 return get('year')+'-'+get('month')+'-'+get('day');
}
async function event(db,id,kind,actor,document={}){
 await db.query('INSERT INTO lead_events(id,lead_id,kind,actor,document) VALUES ($1,$2,$3,$4,$5)',[randomUUID(),id,kind,actor,JSON.stringify(document)]);
}
export function validateResearch(raw,{legacy=false}={}){
 const {domain,website}=normalizeSite(required(raw?.website,'сайт',2048));
 const name=required(raw?.company_name,'компанию',240);
 const observations=Array.isArray(raw.observations)?raw.observations.slice(0,20).map(o=>({
  fact:required(o.fact,'наблюдение'),url:sourceUrl(o.url),checked_at:day(o.checked_at)||(legacy?null:fail('Укажите дату проверки наблюдения')),
  limitation:text(o.limitation,2000)
 })):[];
 if(!observations.length)fail('Нужно хотя бы одно наблюдение со ссылкой');
 const contacts=Array.isArray(raw.contacts)?raw.contacts.slice(0,10).map(c=>{
  const email=required(c.email,'адрес',254).toLowerCase();
  if(!validEmail(email))fail('Некорректный адрес');
  return {email,name:text(c.name,200),role:text(c.role,200),source_url:sourceUrl(c.source_url),checked_at:day(c.checked_at)||(legacy?null:fail('Укажите дату проверки контакта'))};
 }):[];
 return {domain,website,name,summary:required(raw.summary,'описание'),fit:required(raw.fit,'почему подходит'),
  proposal:required(raw.proposal,'предложение'),observations,contacts,
  subject:text(raw.email_subject,300),body:text(raw.email_body,20000)};
}
export function validEmail(email){return typeof email==='string'&&email.length<=254&&/^[^\s@<>\r\n]+@[^\s@<>\r\n]+\.[^\s@<>\r\n]+$/.test(email);}
function fingerprint(value){return createHash('sha256').update(JSON.stringify(value)).digest('hex');}
async function ingestOne(db,taskId,raw,actor,zone,allowSeparate=false,owner='Редактор',legacy=false){
 const v=validateResearch(raw,{legacy});
 // Serialize imports and manual domain matching in the same transaction.
 await db.query("SELECT pg_advisory_xact_lock(781245019)");
 // Domain mapping is shared with the unique index on leads. The insert also serializes concurrent imports.
 const existing=(await db.query('SELECT lead_id FROM lead_domains WHERE domain=$1',[v.domain])).rows[0];
 let id=existing?.lead_id,created=false;
 if(id&&(await db.query('SELECT id FROM leads WHERE id=$1 AND deleted_at IS NOT NULL',[id])).rowCount)return {skipped:true};
 if(!id){
  const similar=(await db.query('SELECT id,name,domain FROM leads WHERE deleted_at IS NULL AND lower(trim(name))=lower(trim($1)) AND domain<>$2',[v.name,v.domain])).rows;
  if(similar.length&&!allowSeparate){
   const key=fingerprint(v);
   await db.query('INSERT INTO lead_pending_matches(id,task_id,result_key,document) VALUES ($1,$2,$3,$4) ON CONFLICT(task_id,result_key) DO NOTHING',
    [randomUUID(),taskId,key,JSON.stringify({kind:'match',research:raw,candidates:similar,legacy})]);
   return {pending:true};
  }
  const ins=await db.query("INSERT INTO leads(id,domain,name,website,summary,fit,proposal,next_type,next_date,owner) VALUES ($1,$2,$3,$4,$5,$6,$7,'review',$8,$9) ON CONFLICT(domain) DO NOTHING RETURNING id",
   [randomUUID(),v.domain,v.name,v.website,v.summary,v.fit,v.proposal,todayInZone(zone),owner]);
  created=!!ins.rowCount;
  id=ins.rows[0]?.id||(await db.query('SELECT id FROM leads WHERE domain=$1',[v.domain])).rows[0].id;
  await db.query('INSERT INTO lead_domains(domain,lead_id) VALUES ($1,$2) ON CONFLICT DO NOTHING',[v.domain,id]);
 }
 const key=fingerprint(v);
 const record=await db.query('INSERT INTO lead_research(id,lead_id,task_id,result_key,document) VALUES ($1,$2,$3,$4,$5) ON CONFLICT(task_id,result_key) DO NOTHING RETURNING id',
  [randomUUID(),id,taskId,key,JSON.stringify(v)]);
 if(!record.rowCount)return {id,created:false,duplicate:true};
 for(const c of v.contacts){
  await db.query('INSERT INTO lead_contacts(id,lead_id,email,name,role,source_url,checked_at) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(lead_id,email) DO NOTHING',
   [randomUUID(),id,c.email,c.name,c.role,c.source_url,c.checked_at]);
 }
 if(validEmail(raw.legacy_contact_email)){
  await db.query('INSERT INTO lead_contacts(id,lead_id,email,source_note) VALUES ($1,$2,$3,$4) ON CONFLICT(lead_id,email) DO NOTHING',
   [randomUUID(),id,raw.legacy_contact_email.toLowerCase(),'Старая задача. Источник адреса не сохранён.']);
 }
 if(created&&v.subject&&v.body){
  const contact=v.contacts[0]?(await db.query('SELECT id FROM lead_contacts WHERE lead_id=$1 AND email=$2',[id,v.contacts[0].email])).rows[0]:null;
  await db.query('INSERT INTO lead_messages(id,lead_id,contact_id,subject,body) VALUES ($1,$2,$3,$4,$5)',[randomUUID(),id,contact?.id||null,v.subject,v.body]);
 }
 await event(db,id,created?'created':'research',actor,{task_id:taskId,research_id:record.rows[0].id});
 return {id,created};
}
export async function addLeadByWebsite(db, url, owner, actor) {
 const {domain,website}=normalizeSite(url);
 const {document}=await getLeadProfile(db);
 return inTransaction(db,async client=>{
  await client.query('SELECT pg_advisory_xact_lock(781245019)');
  const mapped=(await client.query('SELECT lead_id FROM lead_domains WHERE domain=$1',[domain])).rows[0];
  if(mapped){
   if((await client.query('SELECT id FROM leads WHERE id=$1 AND deleted_at IS NOT NULL',[mapped.lead_id])).rowCount)fail('Компания ранее удалена',409);
   return {id:mapped.lead_id,domain,created:false};
  }
  const inserted=(await client.query(
   "INSERT INTO leads(id,domain,name,website,next_type,next_date,owner) VALUES ($1,$2,$2,$3,'review',$4,$5) ON CONFLICT(domain) DO NOTHING RETURNING id",
   [randomUUID(),domain,website,todayInZone(document.timezone),owner])).rows[0];
  const id=inserted?.id||(await client.query('SELECT id FROM leads WHERE domain=$1',[domain])).rows[0].id;
  await client.query('INSERT INTO lead_domains(domain,lead_id) VALUES ($1,$2) ON CONFLICT DO NOTHING',[domain,id]);
  if(inserted)await event(client,id,'created',actor,{source:'telegram',website});
  return {id,domain,created:!!inserted};
 });
}
export async function ingestLeadResult(db,task,result){
 const items=task.snapshot.process==='email'?[legacyResearch(result)]:result.companies;
 if(!Array.isArray(items)||items.length>10)fail('Нужен список до 10 компаний');
 const report={new:0,updated:0,duplicate:0,invalid:0,lead_ids:[],errors:[]};
 await db.query("UPDATE lead_pending_matches SET dismissed_at=now() WHERE task_id=$1 AND document->>'kind'='invalid' AND dismissed_at IS NULL",[task.id]);
 // Validate first so one incomplete entry cannot discard the rest.
 for(let i=0;i<items.length;i++){
  if(task.snapshot.process==='leads'){
   let domain;try{domain=normalizeSite(items[i]?.website).domain;}catch{}
   const search=task.snapshot.leadSearch||{};
   if(domain&&((search.target_domain&&domain!==search.target_domain)||(search.excluded_domains||[]).includes(domain))){
    report.skipped=(report.skipped||0)+1;continue;
   }
  }
  try{validateResearch(items[i],{legacy:task.snapshot.process==='email'});}catch(e){
   const key=fingerprint(items[i]);
   await db.query('INSERT INTO lead_pending_matches(id,task_id,result_key,document) VALUES ($1,$2,$3,$4) ON CONFLICT(task_id,result_key) DO UPDATE SET dismissed_at=NULL',
    [randomUUID(),task.id,key,JSON.stringify({kind:'invalid',index:i,reason:e.message})]);
   report.invalid++;report.errors.push({index:i,reason:e.message});continue;
  }
  const r=await ingestOne(db,task.id,items[i],'Dot',task.snapshot.leadProfile?.document?.timezone||'Europe/Moscow',false,task.snapshot.leadOwner||'Редактор',task.snapshot.process==='email');
  if(r.skipped){report.skipped=(report.skipped||0)+1;continue;}
  if(r.pending){report.pending=(report.pending||0)+1;continue;}
  report.lead_ids.push(r.id);if(r.duplicate)report.duplicate++;else if(r.created)report.new++;else report.updated++;
 }
 return report;
}
export { ingestOne };
export function legacyResearch(r){
 const urls=Array.isArray(r?.source_urls)?r.source_urls.filter(u=>{try{sourceUrl(u);return true;}catch{return false;}}):[];
 let contact=[];
 if(validEmail(r?.contact_email)&&r?.contact_source_url){try{sourceUrl(r.contact_source_url);contact=[{email:r.contact_email,source_url:r.contact_source_url}];}catch{}}
 return {company_name:r?.company_name,website:r?.website,summary:r?.analysis,fit:'Требует проверки редактором',
  proposal:r?.service_proposal,observations:urls.slice(0,1).map(url=>({fact:r?.analysis,url,limitation:'Из старой задачи. Привязка факта к странице требует проверки.'})),
  contacts:contact,legacy_contact_email:!contact.length&&validEmail(r?.contact_email)?r.contact_email:'',email_subject:r?.email_subject,email_body:r?.email_body};
}
export async function listLeads(db,params=new URLSearchParams()){
 const profile=await getLeadProfile(db);
 const today=todayInZone(profile.document.timezone||'Europe/Moscow');
 const page=Math.min(100000,Math.max(0,parseInt(params.get('page'),10)||0));
 const size=50;
 const filters={
  all:'true',today:"status<>'closed' AND next_date<=$1",overdue:"status<>'closed' AND next_date<$1",
  contact:"status<>'closed' AND NOT has_contact",noaction:"status<>'closed' AND coalesce(next_type,'')=''",
  write:"status<>'closed' AND next_date<=$1 AND next_type IN ('write','followup')",
  reply:"status<>'closed' AND next_date<=$1 AND next_type='reply'"
 };
 const filter=params.get('filter');
 const where=Object.hasOwn(filters,filter)?filters[filter]:filters.all;
 const counts=Object.entries(filters).map(([key,expr])=>`'${key}',count(*) FILTER(WHERE ${expr})`).join(',');
 const {rows:[data]}=await db.query(`WITH base AS (
  SELECT id,name,website,domain,status,owner,last_contact_at,next_type,next_date,updated_at,
   EXISTS(SELECT 1 FROM lead_contacts c WHERE c.lead_id=l.id AND NOT c.blocked) AS has_contact
  FROM leads l WHERE deleted_at IS NULL
 ),page AS (
  SELECT * FROM base WHERE (${where}) AND ($2='' OR status=$2) AND ($3='' OR owner=$3)
  AND ($4='' OR strpos(lower(concat_ws(' ',name,domain)),lower($4))>0)
  ORDER BY next_date NULLS LAST,updated_at DESC,id LIMIT $5 OFFSET $6
 )
 SELECT json_build_object(${counts}) AS counts,array_remove(array_agg(DISTINCT owner),NULL) AS owners,
 (SELECT json_agg(page) FROM page) AS items FROM base`,
 [today,params.get('status')||'',params.get('owner')||'',params.get('q')?.trim()||'',size+1,page*size]);
 const items=data.items||[];
 return {today,counts:data.counts,owners:data.owners||[],rows:items.slice(0,size),page,more:items.length>size};
}
export async function getLead(db,id){
 if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id||''))fail('Лид не найден',404);
 const lead=(await db.query('SELECT * FROM leads WHERE id=$1 AND deleted_at IS NULL',[id])).rows[0];if(!lead)fail('Лид не найден',404);
 const contacts=(await db.query('SELECT * FROM lead_contacts WHERE lead_id=$1 ORDER BY checked_at DESC NULLS LAST',[id])).rows;
 const messages=(await db.query('SELECT * FROM lead_messages WHERE lead_id=$1 ORDER BY created_at DESC',[id])).rows;
 const research=(await db.query('SELECT * FROM lead_research WHERE lead_id=$1 ORDER BY checked_at DESC',[id])).rows;
 const events=(await db.query('SELECT * FROM lead_events WHERE lead_id=$1 ORDER BY created_at DESC',[id])).rows;
 return {lead,contacts,messages,research,events};
}
export async function updateLead(db,id,revision,data,actor){
 return inTransaction(db,async c=>{
  const row=(await c.query('SELECT * FROM leads WHERE id=$1 AND deleted_at IS NULL FOR UPDATE',[id])).rows[0];
  if(!row||row.revision!==revision)fail('Карточка изменилась. Обновите страницу',409);
  const status=data.status??row.status;if(!Object.hasOwn(leadStatuses,status))fail('Неизвестный статус');
  const next=data.next_type||null;if(next&&!Object.hasOwn(actionTypes,next))fail('Неизвестное действие');
  const date=next?day(data.next_date):null;if(next&&!date)fail('Укажите дату действия');
  const blocked=!!data.blocked,reason=text(data.close_reason,500);
  if(status==='closed'&&!reason)fail('Укажите причину закрытия');
  const r=await c.query('UPDATE leads SET name=$1,summary=$2,fit=$3,proposal=$4,status=$5,owner=$6,next_type=$7,next_date=$8,next_note=$9,blocked=$10,close_reason=$11,revision=revision+1,updated_at=now() WHERE id=$12 RETURNING *',
   [required(data.name??row.name,'название',240),text(data.summary??row.summary),text(data.fit??row.fit),text(data.proposal??row.proposal),status,text(data.owner??row.owner,200),status==='closed'?null:next,status==='closed'?null:date,text(data.next_note,1000),blocked,reason,id]);
  await event(c,id,'updated',actor,{status,next_type:status==='closed'?null:next,next_date:date,blocked,reason});return r.rows[0];
 });
}
