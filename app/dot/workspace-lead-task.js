'use client';
import {useEffect,useRef,useState} from 'react';
import {WorkspaceDialog,WorkspaceField,DialogActions,WorkspaceLoading} from './workspace-ui';
export async function leadApi(path='',body){
 const res=await fetch('/api/workspace/leads'+(path.startsWith('?')?path:path?'/'+path:''),{method:body===undefined?'GET':'POST',cache:'no-store',
  headers:body===undefined?{}:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
 const data=await res.json();if(!res.ok)throw Error(data.error||'Ошибка запроса');return data;
}
export function LeadTaskDialog({onClose,onCreated,lead,onPost,createTask=v=>leadApi('task',{...v.inputs,request_id:v.request_id})}){
 const [form,setForm]=useState({segment:'',signal:'',service:'',region:'',count:5,additional_prompt:'',target_domain:lead?.domain||''});
 const [ready,setReady]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const requestId=useRef(null);
 const set=(k,v)=>setForm(f=>({...f,[k]:v}));
 useEffect(()=>{let active=true;leadApi('profile').then(({document:p})=>{
  if(!active)return;
  setForm(f=>({...f,segment:lead?lead.name:(p.segments||''),signal:lead?'Перепроверь факты и контакты по сохранённым страницам':(p.signals||''),
   service:lead?(lead.proposal||'Уточнить актуальность предложения'):(p.services||'').split('\n')[0]}));setReady(true);
 }).catch(e=>{if(active){setError(e.message);setReady(true);}});return()=>{active=false;};},[]);
 async function submit(e){
  e.preventDefault();setBusy(true);setError('');
  requestId.current??=crypto.randomUUID();
  try{const r=await createTask({kind:'leads',inputs:form,request_id:requestId.current});await onCreated?.(r);onClose();}catch(e){setError(e.message);}finally{setBusy(false);}
 }
 return <WorkspaceDialog title={lead?'Перепроверить компанию':'Найти клиентов'} onClose={onClose} size="wide">
  {onPost&&<div className="lead-tabs"><button type="button" disabled={busy} onClick={onPost}>Подготовить пост</button><button type="button" className="primary" aria-current="true">Найти лидов</button></div>}
  {!ready?<WorkspaceLoading>Загружаем профиль студии…</WorkspaceLoading>:<form onSubmit={submit}>
   <p className="lead-muted">Dot изучит сайты и подготовит черновики писем. Отправка останется за редактором.</p>
   {lead&&<p><b>{lead.name}</b> · {lead.domain}</p>}
   <WorkspaceField label="Кого ищем" value={form.segment} onChange={v=>set('segment',v)} required/>
   <WorkspaceField label="Что проверить на сайте" value={form.signal} onChange={v=>set('signal',v)} multiline required/>
   <WorkspaceField label="Что можем предложить" value={form.service} onChange={v=>set('service',v)} required/>
   {!lead&&<div className="lead-fields"><WorkspaceField label="Регион" value={form.region} onChange={v=>set('region',v)} placeholder="Например, Россия"/>
    <WorkspaceField label="Сколько компаний" type="number" min={1} max={10} value={form.count} onChange={v=>set('count',v)} required/></div>}
   <WorkspaceField label="Дополнительные пожелания" value={form.additional_prompt} onChange={v=>set('additional_prompt',v)} multiline/>
   {error&&<p role="alert" className="lead-error">{error}</p>}
   <DialogActions><button type="button" onClick={onClose}>Отмена</button><button className="primary" disabled={busy}>{busy?'Создаём…':'Поставить задачу'}</button></DialogActions>
  </form>}
 </WorkspaceDialog>;
}
