'use client';
import {useEffect,useRef,useState} from 'react';
import {WorkspaceDialog,WorkspaceField,DialogActions,WorkspaceLoading} from './workspace-ui';

export function DotTaskDialog({onClose,onLeads,onCreated,createTask}){
 const [templates,setTemplates]=useState([]),[loading,setLoading]=useState(true),[template,setTemplate]=useState(''),[topic,setTopic]=useState(''),[extra,setExtra]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const requestId=useRef(null);
 useEffect(()=>{const abort=new AbortController();fetch('/api/workspace/v1/post-templates',{signal:abort.signal,cache:'no-store'}).then(async r=>{
  if(!r.ok)throw Error('Не удалось загрузить шаблоны. Можно создать задачу без шаблона.');
  const data=await r.json();setTemplates(data.rows||[]);
 }).catch(e=>{if(e.name!=='AbortError')setError(e.message);}).finally(()=>{if(!abort.signal.aborted)setLoading(false);});
 return ()=>abort.abort();},[]);
 async function submit(e){
  e.preventDefault();if(busy)return;setBusy(true);setError('');
  try{
   requestId.current??=crypto.randomUUID();
   const {id}=await createTask({request_id:requestId.current,kind:'post',inputs:{...(topic.trim()?{topic:topic.trim()}:{}),...(template?{post_template_id:template}:{}),...(extra.trim()?{additional_prompt:extra.trim()}:{})}});
   onCreated(id);
  }catch(e){setError(e.message);}finally{setBusy(false);}
 }
 return <WorkspaceDialog title="Задача для Dot" onClose={()=>{if(!busy)onClose();}} size="wide">
  <div className="lead-tabs"><button type="button" className="primary" aria-current="true">Подготовить пост</button><button type="button" disabled={busy} onClick={onLeads}>Найти лидов</button></div>
  <form onSubmit={submit}>
   <WorkspaceField label="Тема или ссылка на источник" value={topic} onChange={setTopic} placeholder="Пустое поле — выбрать ИИ-инструмент самостоятельно" maxLength={2000}/>
   {loading?<WorkspaceLoading>Загружаем шаблоны постов…</WorkspaceLoading>:<WorkspaceField label="Шаблон поста" value={template} onChange={setTemplate} options={ [['','Стандартный'],...templates.map(t=>[t.id,t.name])] }/>}
   <WorkspaceField label="Дополнительные пожелания" value={extra} onChange={setExtra} multiline maxLength={4000}/>
   <p className="lead-muted">Готовый черновик появится в «Постах». Публикацию подтвердит редактор.</p>
   {error&&<p role="alert" className="lead-error">{error}</p>}
   <DialogActions><button type="button" onClick={onClose} disabled={busy}>Отмена</button><button className="primary" disabled={busy||loading}>{busy?'Создаём…':'Поставить задачу'}</button></DialogActions>
  </form>
 </WorkspaceDialog>;
}

export function DotHandoffDialog({id,onClose}){
 const [notification,setNotification]=useState(null);
 const [error,setError]=useState('');
 const endpoint='/api/dot/handoff/'+encodeURIComponent(id);
 async function refresh(signal){
  try{
   const response=await fetch(endpoint,{cache:'no-store',signal});
   if(!response.ok)throw Error('Не удалось получить статус уведомления');
   setNotification(await response.json());
   setError('');
  }catch(error){if(error.name!=='AbortError')setError(error.message);}
 }
 useEffect(()=>{
  const controller=new AbortController();
  refresh(controller.signal);
  return ()=>controller.abort();
 },[id]);
 const labels={
  sent:'SMTP-сервер принял уведомление. Канбан покажет начало работы, когда Dot возьмёт карточку.',
  pending:'Уведомление в очереди.',
  sending:'Уведомление отправляется.',
  failed:'SMTP-сервер отклонил отправку. Карточка сохранена.',
  unknown:'Результат отправки неизвестен. Карточка сохранена.',
 };
 return <WorkspaceDialog title="Уведомление Dot" onClose={onClose}>
  {error?<p role="alert">{error}</p>:notification
   ?<p role="status">{labels[notification.status]||(notification.configured?'Для этой карточки уведомление не зарегистрировано.':'Почтовые уведомления выключены.')}</p>
   :<WorkspaceLoading>Проверяем статус уведомления…</WorkspaceLoading>}
  <DialogActions><button type="button" onClick={()=>refresh()}>Обновить статус</button></DialogActions>
 </WorkspaceDialog>;
}
