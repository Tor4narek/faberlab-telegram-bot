'use client';
import DeleteButton from './delete-button';
import {useEffect,useState} from 'react';
import {WorkspaceDialog,WorkspaceField,DialogActions,WorkspaceLoading} from './workspace-ui';
import {LeadTaskDialog,leadApi} from './workspace-lead-task';
import {leadStatuses,actionTypes} from '../../lib/lead-labels.mjs';
import './workspace-leads.css';
import RemoveCardDialog from './remove-card-dialog';
const statuses=Object.entries(leadStatuses),actions=Object.entries(actionTypes);
const day=v=>v?String(v).slice(0,10):'';
const date=v=>v?new Date(v).toLocaleDateString('ru-RU'):'—';
const label=(map,key)=>map[key]||'—';
const blankContact={email:'',name:'',role:'',source_url:'',source_note:'',verified:false,blocked:false};
const profileFields=[
 ['name','Название'],['website','Сайт'],['description','Как представляемся'],['services','Услуги и результаты'],
 ['segments','Целевые компании'],['signals','Признаки подходящей компании'],['exclusions','Исключённые домены, по одному на строку'],
 ['claims','Что можно обещать и ограничения'],['cases','Публичные кейсы и подтверждённые результаты'],
 ['roles','Кому писать'],['style','Стиль письма'],['signature','Подпись'],['timezone','Часовой пояс'],['budget','Ориентир бюджета, для команды']
];
function External({url,children}){
 if(!/^https?:\/\//i.test(url||''))return <span>{children||'—'}</span>;
 return <a href={url} target="_blank" rel="noopener noreferrer">{children||url} ↗</a>;
}
function Notice({error}){return error?<p className="lead-error" role="alert">{error}</p>:null;}
function Profile({onBack}){
 const [p,setP]=useState(null),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
 useEffect(()=>{leadApi('profile').then(setP).catch(e=>setError(e.message));},[]);
 async function save(e){e.preventDefault();setBusy(true);setError('');try{const next=await leadApi('profile',p);setP({...p,...next});setNotice('Профиль сохранён');}catch(e){setError(e.message);}finally{setBusy(false);}}
 return <section className="lead-profile"><button onClick={onBack}>← К лидам</button><h2>Профиль студии</h2>
  <p className="lead-muted">Эти сведения помогают Dot выбирать компании и готовить письма. Почта подключается в настройках Workspace.</p>
  <Notice error={error}/>{notice&&<p role="status">{notice}</p>}
  {!p?<WorkspaceLoading>Загружаем профиль…</WorkspaceLoading>:<form onSubmit={save} className="lead-panel">
   <div className="lead-fields">{profileFields.map(([k,l])=><WorkspaceField key={k} label={l} value={p.document[k]} onChange={v=>{setP({...p,document:{...p.document,[k]:v}});setNotice('');}} multiline={['services','segments','signals','exclusions','claims','cases','roles','style','signature'].includes(k)}/>)}</div>
   <button className="primary" disabled={busy}>Сохранить профиль</button>
  </form>}
 </section>;
}
function ContactDialog({contact,onClose,onSave}){
 const [v,setV]=useState({...blankContact,...contact}),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const set=(k,x)=>setV({...v,[k]:x,...(['email','source_url','source_note'].includes(k)?{verified:false}:{})});
 async function save(e){e.preventDefault();setBusy(true);try{await onSave(v);onClose();}catch(e){setError(e.message);}finally{setBusy(false);}}
 return <WorkspaceDialog title={contact?'Контакт компании':'Добавить контакт'} onClose={onClose}>
  <form onSubmit={save}>{[['email','Email'],['name','Имя'],['role','Роль или отдел'],['source_url','Ссылка на источник'],['source_note','Другой источник или пояснение']].map(([k,l])=>
   <WorkspaceField key={k} label={l} value={v[k]} onChange={x=>set(k,x)} type={k==='email'?'email':k==='source_url'?'url':'text'} required={k==='email'}/>)}
   <label className="lead-check"><input type="checkbox" checked={v.verified} onChange={e=>set('verified',e.target.checked)}/> Сверил адрес с источником</label>
   <label className="lead-check"><input type="checkbox" checked={v.blocked} onChange={e=>set('blocked',e.target.checked)}/> Не писать на этот адрес</label>
   <Notice error={error}/><DialogActions><button type="button" onClick={onClose}>Отмена</button><button className="primary" disabled={busy}>Сохранить</button></DialogActions>
  </form>
 </WorkspaceDialog>;
}
function NoteDialog({onClose,onSave,today,contacts,messages}){
 const [v,setV]=useState({kind:'note',text:'',date:today,needs_reply:true,no_contact:false}),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const set=(k,x)=>setV({...v,[k]:x});
 async function save(e){e.preventDefault();setBusy(true);try{await onSave(v);onClose();}catch(e){setError(e.message);}finally{setBusy(false);}}
 return <WorkspaceDialog title="Записать в историю" onClose={onClose}><form onSubmit={save}>
  <WorkspaceField label="Тип записи" value={v.kind} onChange={x=>set('kind',x)} options={[['note','Заметка'],['reply','Ответ компании'],['call','Разговор']]}/>
  <WorkspaceField label="Дата" type="date" value={v.date} onChange={x=>set('date',x)} required/>
  {v.kind!=='note'&&<WorkspaceField label="Контакт" value={v.contact_id||''} onChange={x=>set('contact_id',x)} options={[['','Не выбран'],...contacts.map(c=>[c.id,c.email])]}/>}
  {v.kind==='reply'&&<WorkspaceField label="На какое письмо ответили" value={v.message_id||''} onChange={x=>set('message_id',x)} options={[['','Не указано'],...messages.filter(m=>m.status==='sent').map(m=>[m.id,m.subject])]}/>}
  <WorkspaceField label="Что произошло" value={v.text} onChange={x=>set('text',x)} multiline required/>
  {v.kind==='reply'&&<label className="lead-check"><input type="checkbox" checked={v.needs_reply} onChange={e=>set('needs_reply',e.target.checked)}/> Нужно ответить сегодня</label>}
  {v.kind!=='note'&&<label className="lead-check"><input type="checkbox" checked={v.no_contact} onChange={e=>set('no_contact',e.target.checked)}/> Попросили больше не писать</label>}
  <Notice error={error}/><DialogActions><button type="button" onClick={onClose}>Отмена</button><button className="primary" disabled={busy}>Сохранить запись</button></DialogActions>
 </form></WorkspaceDialog>;
}
function LeadDetail({id,today,onBack,onRecheck}){
 const [removing,setRemoving]=useState(false);
 const [data,setData]=useState(null),[form,setForm]=useState(null),[mail,setMail]=useState(null),[tab,setTab]=useState('overview');
 const [dialog,setDialog]=useState(null),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[profile,setProfile]=useState(null);
 async function load(preferred,keepForm=false,keepMail=false){
  const [d,p]=await Promise.all([leadApi(id),leadApi('profile')]);setData(d);if(!keepForm)setForm({...d.lead,next_date:day(d.lead.next_date)||today});setProfile(p);
  const m=d.messages.find(x=>x.id===preferred)||d.messages.find(x=>['draft','failed','unknown','sending'].includes(x.status));
  if(!keepMail)setMail(m?{...m}:{subject:'',body:'',contact_id:d.contacts.find(c=>c.verified&&!c.blocked)?.id||''});
 }
 useEffect(()=>{load().catch(e=>setError(e.message));},[id]);
 async function perform(fn,message){setBusy(true);setError('');setNotice('');try{await fn();if(message)setNotice(message);}catch(e){setError(e.message);}finally{setBusy(false);}}
 const set=(k,v)=>setForm(f=>({...f,[k]:v})),setM=(k,v)=>setMail(m=>({...m,[k]:v}));
 const saveOverview=e=>{e.preventDefault();perform(async()=>{await leadApi(id+'/update',{revision:form.revision,document:form});await load(mail?.id,false,true);},'Карточка сохранена');};
 async function saveContact(v){await leadApi(id+'/contact',v);await load(mail?.id,true,true);setNotice('Контакт сохранён');}
 async function saveNote(v){await leadApi(id+'/note',v);await load(mail?.id,false,true);setNotice('Запись добавлена');}
 async function saveMail(){
  const m=await leadApi(id+'/message',{...mail,revision:mail.revision});await load(m.id,true);setNotice('Черновик сохранён');return m;
 }
 const current=mail?.id?data?.messages.find(m=>m.id===mail.id):null;
 const dirty=!current||mail?.subject!==current.subject||mail?.body!==current.body||(mail?.contact_id||'')!==(current.contact_id||'');
 const selectedContact=data?.contacts.find(c=>c.id===mail?.contact_id);
 const overviewDirty=!!form&&!!data&&['name','summary','fit','proposal','status','owner','next_type','next_note','blocked','close_reason'].some(k=>(form[k]??'')!==(data.lead[k]??''))||
   !!form?.next_type&&day(form.next_date)!==day(data?.lead.next_date);
 const canSend=current&&['draft','failed'].includes(current.status)&&!dirty&&!overviewDirty&&selectedContact?.verified&&!selectedContact.blocked&&!data?.lead.blocked&&data?.lead.status!=='closed'&&profile?.mail?.configured;
 function useSuggestedMail(doc){
  if(dirty&&(mail.subject||mail.body)&&!window.confirm('Заменить несохранённый текст письма?'))return;
  const c=data.contacts.find(x=>x.email===doc.contacts?.[0]?.email);
  setMail({subject:doc.subject||'',body:doc.body||'',contact_id:c?.id||''});setTab('mail');setNotice('Предложение открыто как новое письмо. Сохраните черновик.');
 }
 if(!data||!form||!mail)return <><button onClick={onBack}>← К лидам</button><Notice error={error}/>{!error&&<WorkspaceLoading>Загружаем карточку…</WorkspaceLoading>}</>;
 const lead=data.lead;
 const chooseTab=t=>{setTab(t);setError('');setNotice('');};
 const eventLabels={created:'Лид создан',research:'Новое исследование',updated:'Карточка обновлена',contact:'Контакт обновлён',note:'Заметка',reply:'Получен ответ',call:'Разговор',sent:'Письмо отправлено',resolved:'Отправка проверена',legacy_sent:'Отправка из старой задачи'};
 return <section className="lead-detail">
  <button onClick={onBack}>← К лидам</button>
  <div className="lead-detail-head"><div><h2>{lead.name}</h2><External url={lead.website}>{lead.domain}</External></div>
   <div className="lead-actions"><button onClick={()=>setDialog('recheck')}>Перепроверить</button><button onClick={()=>setDialog('note')}>Записать событие</button>
    <DeleteButton label="Удалить лида" onClick={()=>setRemoving(true)}/></div></div>
  {removing&&<RemoveCardDialog kind="lead" name={lead.name} onClose={()=>setRemoving(false)} onRemove={async()=>{
   if(dirty||overviewDirty){if(!window.confirm('Удалить карточку с несохранёнными изменениями?'))throw Error('Удаление отменено');}
   await leadApi(id+'/delete',{});onBack();
  }}/>}
  <div className="lead-tabs" role="tablist">{[['overview','Обзор'],['mail','Письмо'],['history','История']].map(([k,l])=><button key={k} role="tab" aria-selected={tab===k} className={tab===k?'active':''} onClick={()=>chooseTab(k)}>{l}</button>)}</div>
  <Notice error={error}/>{notice&&<p className="lead-notice" role="status">{notice}</p>}
  {tab==='overview'&&<div className="lead-detail-grid">
   <form onSubmit={saveOverview} className="lead-panel"><h3>Карточка компании</h3>
    <div className="lead-fields"><WorkspaceField label="Название" value={form.name} onChange={v=>set('name',v)} required/>
    <WorkspaceField label="Статус" value={form.status} onChange={v=>set('status',v)} options={statuses}/></div>
    {[['summary','Чем занимается'],['fit','Почему подходит'],['proposal','Что предложить']].map(([k,l])=><WorkspaceField key={k} label={l} value={form[k]} onChange={v=>set(k,v)} multiline/>)}
    <WorkspaceField label="Ответственный" value={form.owner} onChange={v=>set('owner',v)}/>
    <div className="lead-fields"><WorkspaceField label="Следующее действие" value={form.next_type||''} onChange={v=>set('next_type',v)} options={[['','Без действия'],...actions]}/>
    <WorkspaceField label="Дата" type="date" value={form.next_date} onChange={v=>set('next_date',v)} disabled={!form.next_type} required={!!form.next_type}/></div>
    <WorkspaceField label="Комментарий к действию" value={form.next_note} onChange={v=>set('next_note',v)}/>
    <label className="lead-check"><input type="checkbox" checked={form.blocked} onChange={e=>set('blocked',e.target.checked)}/> Не писать компании</label>
    {form.status==='closed'&&<WorkspaceField label="Причина закрытия" value={form.close_reason} onChange={v=>set('close_reason',v)} required/>}
    <button className="primary" disabled={busy}>Сохранить карточку</button>
   </form>
   <div className="lead-stack"><section className="lead-panel"><h3>Наблюдения и источники</h3>
    {data.research.map(r=><article className="lead-research" key={r.id}>
     <small>{date(r.checked_at)} · <a href={'/dot?task='+r.task_id}>Задача Dot</a></small>
     {(r.document.observations||[]).map((o,i)=><div key={i}><p>{o.fact}</p><External url={o.url}>Источник · {date(o.checked_at)}</External>{o.limitation&&<p className="lead-muted">{o.limitation}</p>}</div>)}
     <details className="lead-suggestions"><summary>Предложения Dot</summary>
      {[['summary','Описание'],['fit','Почему подходит'],['proposal','Что предложить']].map(([k,l])=>r.document[k]&&<div key={k}>
       <h4>{l}</h4><small>В карточке</small><p>{form[k]||'—'}</p><small>Из исследования</small><p>{r.document[k]}</p>
       <button type="button" onClick={()=>{set(k,r.document[k]);setNotice('Изменение внесено в форму. Сохраните карточку.');}}>Применить к карточке</button>
      </div>)}
      {r.document.subject&&r.document.body&&<button type="button" onClick={()=>useSuggestedMail(r.document)}>Подготовить письмо из предложения</button>}
     </details>
    </article>)}
   </section>
   <section className="lead-panel"><div className="lead-row"><h3>Контакты</h3><button onClick={()=>setDialog('contact')}>+ Контакт</button></div>
    {!data.contacts.length&&<p className="lead-muted">Контакт не найден. Добавьте адрес с источником.</p>}
    {data.contacts.map(c=><article className="lead-research" key={c.id}><b>{c.email}</b><p>{[c.name,c.role].filter(Boolean).join(' · ')}</p>
     <small>{c.blocked?'Не писать':c.verified?'Проверен редактором':'Нужно проверить'} · {date(c.checked_at)}</small>
     <p>{c.source_url?<External url={c.source_url}>Источник</External>:c.source_note}</p>
     <button onClick={()=>setDialog(c)}>Изменить</button></article>)}
   </section></div>
  </div>}
  {tab==='mail'&&<section className="lead-panel lead-mail"><h3>Письмо компании</h3>
   <p className="lead-muted">Отправитель · {profile?.mail?.from||'Подключите почту в настройках'}</p>
   <div className="lead-row"><WorkspaceField label="Сохранённые письма" value={mail.id||''} onChange={v=>{
    const m=data.messages.find(x=>x.id===v);setMail(m?{...m}:{subject:'',body:'',contact_id:''});
   }} options={[['','Новое письмо'],...data.messages.map(m=>[m.id,(m.subject||'Без темы')+' · '+({draft:'Черновик',sent:'Отправлено',sending:'Отправляется',unknown:'Проверить отправку',failed:'Повтор доступен'}[m.status])])]}/>
   <button onClick={()=>setMail({subject:'',body:'',contact_id:''})}>+ Новое письмо</button></div>
   {!!current&&!['draft','failed'].includes(current.status)?<p>Получатель · {current.recipient||selectedContact?.email||'—'}</p>:
    <WorkspaceField label="Получатель" value={mail.contact_id||''} onChange={v=>setM('contact_id',v)}
     options={[['','Выберите контакт'],...data.contacts.map(c=>[c.id,c.email+(c.verified?'':' · не проверен')+(c.blocked?' · не писать':'')])]}/>}
   {selectedContact&&<p className="lead-muted">{selectedContact.source_url?<External url={selectedContact.source_url}>Источник контакта</External>:selectedContact.source_note}</p>}
   <WorkspaceField label="Тема" value={mail.subject} onChange={v=>setM('subject',v)} readOnly={!!current&&!['draft','failed'].includes(current.status)}/>
   <WorkspaceField label="Текст письма" value={mail.body} onChange={v=>setM('body',v)} multiline readOnly={!!current&&!['draft','failed'].includes(current.status)}/>
   {(!current||['draft','failed'].includes(current.status))&&<div className="lead-actions">
    <button disabled={busy||!dirty} onClick={()=>perform(saveMail,'Черновик сохранён')}>Сохранить черновик</button>
    <button className="primary" disabled={busy||!canSend} onClick={()=>setDialog('send')}>Проверить и отправить</button>
   </div>}
   {(!selectedContact?.verified||!profile?.mail?.configured||lead.blocked||lead.status==='closed')&&<p className="lead-muted">Для отправки нужны подключённая почта, проверенный контакт и открытая карточка без запрета.</p>}
   {overviewDirty&&<p className="lead-warning">Сначала сохраните изменения во вкладке «Обзор».</p>}
   {current?.status==='sent'&&<p className="lead-notice">Принято почтовым сервером · {date(current.sent_at)}</p>}
   {['unknown','sending'].includes(current?.status)&&<div className="lead-warning"><p>Результат требует проверки в почтовом ящике. Повторная отправка заблокирована.</p>
    {[true,false].map(sent=><button key={String(sent)} onClick={()=>setDialog(sent?'resolvedYes':'resolvedNo')}>{sent?'Подтвердить отправку':'Подтвердить отсутствие отправки'}</button>)}</div>}
  </section>}
  {tab==='history'&&<section className="lead-panel"><div className="lead-row"><h3>История компании</h3><button onClick={()=>setDialog('note')}>+ Запись</button></div>
   {!data.events.length&&<p className="lead-muted">Записей пока нет.</p>}
   {data.events.map(ev=><article className="lead-research" key={ev.id}><small>{date(ev.created_at)} · {ev.actor}</small><h4>{label(eventLabels,ev.kind)}</h4>
    {ev.document.text&&<p>{ev.document.text}</p>}{ev.document.subject&&<><b>{ev.document.subject}</b><p className="lead-pre">{ev.document.body}</p><small>{ev.document.from} → {ev.document.to}</small></>}
    {ev.kind==='legacy_sent'&&<p>Точная версия отправленного письма не сохранена.</p>}
    {ev.document.task_id&&<a href={'/dot?task='+ev.document.task_id}>Открыть задачу Dot</a>}
   </article>)}
  </section>}
  {dialog==='contact'||(dialog&&typeof dialog==='object')?<ContactDialog contact={typeof dialog==='object'?dialog:null} onClose={()=>setDialog(null)} onSave={saveContact}/>:null}
  {dialog==='note'&&<NoteDialog today={today} contacts={data.contacts} messages={data.messages} onClose={()=>setDialog(null)} onSave={saveNote}/>}
  {dialog==='recheck'&&<LeadTaskDialog lead={lead} onClose={()=>setDialog(null)} onCreated={()=>setNotice('Задача создана на Канбане')}/>}
  {['send','resolvedYes','resolvedNo'].includes(dialog)&&<WorkspaceDialog title={dialog==='send'?'Проверить отправку':'Подтвердить результат'} onClose={()=>setDialog(null)} size="wide">
   {dialog==='send'?<><p>{profile?.mail?.from} → {selectedContact?.email}</p><h3>{mail.subject}</h3><p className="lead-pre">{mail.body}</p></>:<p>Вы проверили почтовый ящик? {dialog==='resolvedYes'?'Отметить письмо отправленным.':'Разрешить повторную отправку.'}</p>}
   <DialogActions><button onClick={()=>setDialog(null)}>Отмена</button><button className="primary" disabled={busy} onClick={()=>perform(async()=>{
    try{
     if(dialog==='send')await leadApi(id+'/send',{id:mail.id,revision:mail.revision,from:profile.mail.from,to:selectedContact.email});
     else await leadApi(id+'/resolve',{id:mail.id,sent:dialog==='resolvedYes'});
    }finally{setDialog(null);await load(mail.id);}
   },'Результат сохранён')}>{dialog==='send'?'Отправить':'Подтвердить'}</button></DialogActions>
  </WorkspaceDialog>}
 </section>;
}
function MatchDialog({onClose,onChanged}){
 const [rows,setRows]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const load=()=>leadApi('matches').then(x=>setRows(x.rows));
 useEffect(()=>{load().catch(e=>setError(e.message));},[]);
 async function resolve(id,lead){setBusy(true);try{await leadApi('matches/'+id+'/resolve',{lead_id:lead});await load();onChanged();}catch(e){setError(e.message);}finally{setBusy(false);}}
 return <WorkspaceDialog title="Проверка совпадений" onClose={onClose} size="wide"><Notice error={error}/>
  {!rows?<WorkspaceLoading>Загружаем совпадения…</WorkspaceLoading>:!rows.length?<p>Нет записей для проверки.</p>:rows.map(r=><article className="lead-research" key={r.id}>
   <h3>{r.document.research?.company_name||'Неполный результат'}</h3>
   {r.document.kind==='match'?<><p>{r.document.research.website}</p><p>Похожее название у существующей компании.</p>
    <div className="lead-actions">{r.document.candidates.map(c=><button disabled={busy} key={c.id} onClick={()=>resolve(r.id,c.id)}>Связать с {c.name} · {c.domain}</button>)}
    <button disabled={busy} onClick={()=>resolve(r.id,'separate')}>Отдельная компания</button></div></>:<><p>{r.document.reason} · <a href={'/dot?task='+r.task_id}>Открыть задачу</a></p>
    <button disabled={busy} onClick={async()=>{setBusy(true);try{await leadApi('matches/'+r.id+'/dismiss',{});await load();onChanged();}catch(e){setError(e.message);}finally{setBusy(false);}}}>Скрыть замечание</button></>}
  </article>)}
  <DialogActions><button onClick={onClose}>Закрыть</button></DialogActions>
 </WorkspaceDialog>;
}
export default function WorkspaceLeads({onTaskCreated}){
 const readId=()=>new URL(location.href).searchParams.get('lead')||'';
 const [id,setId]=useState(''),[view,setView]=useState('list'),[data,setData]=useState(null),[error,setError]=useState('');
 const [filter,setFilter]=useState('today'),[status,setStatus]=useState(''),[search,setSearch]=useState(''),[dialog,setDialog]=useState(''),[owner,setOwner]=useState('');
 async function load(){setError('');try{setData(await leadApi());}catch(e){setError(e.message);}}
 useEffect(()=>{
  setId(readId());load();
  function pop(){setId(readId());setView('list');}
  window.addEventListener('popstate',pop);return()=>window.removeEventListener('popstate',pop);
 },[]);
 function open(next){const url=new URL(location.href);if(next)url.searchParams.set('lead',next);else url.searchParams.delete('lead');
  history.pushState({},'',url);setId(next);setView('list');if(!next)load();}
 if(id)return <div className="workspace-ui lead-workspace"><LeadDetail key={id} id={id} today={data?.today||new Date().toISOString().slice(0,10)} onBack={()=>open('')}/></div>;
 if(view==='profile')return <div className="workspace-ui lead-workspace"><Profile onBack={()=>setView('list')}/></div>;
 const rows=data?.rows||[],today=data?.today||'';
 const isOpen=r=>r.status!=='closed',next=r=>day(r.next_date);
 const counts={
  today:rows.filter(r=>isOpen(r)&&next(r)&&next(r)<=today).length,
  overdue:rows.filter(r=>isOpen(r)&&next(r)&&next(r)<today).length,
  all:rows.length,contact:rows.filter(r=>isOpen(r)&&!r.has_contact).length,
  noaction:rows.filter(r=>isOpen(r)&&!r.next_type).length
 };
 const filtered=rows.filter(r=>{
  if(status&&r.status!==status)return false;
  if(owner&&r.owner!==owner)return false;
  if(search&&!([r.name,r.domain].join(' ').toLowerCase().includes(search.toLowerCase().trim())))return false;
  if(filter==='today')return isOpen(r)&&next(r)&&next(r)<=today;
  if(filter==='overdue')return isOpen(r)&&next(r)&&next(r)<today;
  if(filter==='write')return isOpen(r)&&next(r)&&next(r)<=today&&['write','followup'].includes(r.next_type);
  if(filter==='reply')return isOpen(r)&&next(r)&&next(r)<=today&&r.next_type==='reply';
  if(filter==='contact')return isOpen(r)&&!r.has_contact;
  if(filter==='noaction')return isOpen(r)&&!r.next_type;
  return true;
 }).sort((a,b)=>(next(a)||'9999').localeCompare(next(b)||'9999'));
 return <div className="workspace-ui lead-workspace">
  <div className="section-head workspace-section-head"><h1>Лиды</h1>
   <div className="lead-actions"><button onClick={()=>setView('profile')}>Профиль студии</button><button onClick={()=>setDialog('matches')}>Совпадения</button><button className="primary" onClick={()=>setDialog('task')}>+ Найти клиентов</button></div></div>
  <Notice error={error}/>{error&&<button onClick={load}>Повторить</button>}
  <div className="lead-tabs">{[['today','Сегодня'],['overdue','Просрочено'],['all','Все'],['contact','Найти контакт'],['noaction','Без действия']].map(([k,l])=>
   <button key={k} className={filter===k?'active':''} onClick={()=>setFilter(k)}>{l} · {counts[k]}</button>)}</div>
  <div className="lead-filters"><WorkspaceField label="Поиск" value={search} onChange={setSearch} placeholder="Компания или домен"/>
   <WorkspaceField label="Статус" value={status} onChange={setStatus} options={[['','Все статусы'],...statuses]}/>
   <WorkspaceField label="Ответственный" value={owner} onChange={setOwner} options={[['','Все'],...[...new Set([data?.currentOwner,...rows.map(r=>r.owner)].filter(Boolean))].map(x=>[x,x===data?.currentOwner?'Мои · '+x:x])]}/>
   {filter==='today'&&<WorkspaceField label="Действие" value="" onChange={v=>setFilter(v||'today')} options={[['','Все действия'],['write','Написать'],['reply','Ответить']]}/>}
   {['write','reply'].includes(filter)&&<WorkspaceField label="Действие" value={filter} onChange={v=>setFilter(v||'today')} options={[['','Все действия'],['write','Написать'],['reply','Ответить']]}/>}
  </div>
  {!data&&!error?<WorkspaceLoading>Загружаем лиды…</WorkspaceLoading>:data&&<div className="lead-table-wrap"><table className="lead-table"><thead><tr>
   {['Компания','Сайт','Статус','Последний контакт','Следующее действие'].map(l=><th key={l}>{l}</th>)}</tr></thead>
   <tbody>{filtered.map(r=><tr key={r.id} onClick={e=>{if(!e.target.closest('a,button'))open(r.id);}}><td data-label="Компания"><button className="lead-name" onClick={()=>open(r.id)}>{r.name}</button></td>
    <td data-label="Сайт"><External url={r.website}>{r.domain}</External></td><td data-label="Статус"><span className="lead-badge">{label(leadStatuses,r.status)}</span></td>
    <td data-label="Последний контакт">{date(r.last_contact_at)}</td><td data-label="Следующее действие">{r.next_type?<><b>{label(actionTypes,r.next_type)}</b><small>{next(r)===today?'Сегодня':next(r)&&next(r)<today?'Просрочено · '+next(r).split('-').reverse().join('.'):next(r)?.split('-').reverse().join('.')}</small></>:'—'}</td>
   </tr>)}</tbody></table>
   {!filtered.length&&<div className="lead-empty"><h3>{rows.length?'По фильтрам ничего нет':'Пока нет лидов'}</h3>
    <p>{rows.length?'Выберите другой фильтр.':'Поставьте Dot задачу найти компании.'}</p>
    {rows.length?<button onClick={()=>{setFilter('all');setStatus('');setSearch('');setOwner('');}}>Показать все</button>:<button className="primary" onClick={()=>setDialog('task')}>Найти клиентов</button>}</div>}
  </div>}
  {dialog==='task'&&<LeadTaskDialog onClose={()=>setDialog('')} onCreated={({id})=>{onTaskCreated?.(id);}}/>}
  {dialog==='matches'&&<MatchDialog onClose={()=>setDialog('')} onChanged={load}/>}
 </div>;
}
