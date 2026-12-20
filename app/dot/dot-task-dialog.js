'use client';
import {useEffect,useState} from 'react';
import {WorkspaceDialog,WorkspaceField,DialogActions,WorkspaceLoading} from './workspace-ui';

export function DotTaskDialog({onClose,onLeads,onCreated,createTask}){
 const [templates,setTemplates]=useState([]),[loading,setLoading]=useState(true),[template,setTemplate]=useState(''),[topic,setTopic]=useState(''),[extra,setExtra]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 useEffect(()=>{const abort=new AbortController();fetch('/api/workspace/v1/post-templates',{signal:abort.signal,cache:'no-store'}).then(async r=>{
  if(!r.ok)throw Error('Не удалось загрузить шаблоны. Можно создать задачу без шаблона.');
  const data=await r.json();setTemplates(data.rows||[]);
 }).catch(e=>{if(e.name!=='AbortError')setError(e.message);}).finally(()=>{if(!abort.signal.aborted)setLoading(false);});
 return ()=>abort.abort();},[]);
 async function submit(e){
  e.preventDefault();if(busy)return;setBusy(true);setError('');
  try{
   const {id}=await createTask({kind:'post',inputs:{...(topic.trim()?{topic:topic.trim()}:{}),...(template?{post_template_id:template}:{}),...(extra.trim()?{additional_prompt:extra.trim()}:{})}});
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
 const [email,setEmail]=useState(''),[status,setStatus]=useState('');
 const [connection,setConnection]=useState(null),[sender,setSender]=useState(''),[password,setPassword]=useState('');
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[editing,setEditing]=useState(false);
 const endpoint='/api/dot/handoff/'+encodeURIComponent(id);
 async function request(action,body){
  const res=await fetch(endpoint+(action?'/'+action:''),body?{
   method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),
  }:{cache:'no-store'});
  const data=await res.json();
  if(!res.ok)throw Error(data.error||'Не удалось выполнить действие');
  return data;
 }
 useEffect(()=>{request().then(setConnection).catch(e=>setError(e.message));},[id]);
 async function send(){
  if(busy)return;
  setBusy(true);setError('');
  try{
   if(!connection?.configured||editing){
    setConnection(await request('connect',{sender,password,recipient:email}));
    setPassword('');setEditing(false);
    setStatus('Gmail подключён. Можно отправить поручение.');
   }else{
    await request('send',{});
    setConnection(current=>({...current,status:'sent'}));
   }
  }catch(e){
   setError(e.message);
   await request().then(setConnection).catch(()=>{});
  }finally{setBusy(false);}
 }
 const url=new URL('/dot?task='+encodeURIComponent(id),window.location.origin).href;
 const message='Открой эту задачу в своём облачном браузере и войди под аккаунтом Dot, если нужно: '+url+'\nВозьми задачу на Канбане, выполни инструкцию в карточке и сдай результат там же. Пост или письмо оставь редактору на проверку.';
 async function copy(){try{await navigator.clipboard.writeText(message);setStatus('Команда скопирована');}catch{setStatus('Выделите и скопируйте команду из поля');}}
 const locked=['sent','sending','unknown'].includes(connection?.status);
 return <WorkspaceDialog title="Передать задачу Dot" onClose={onClose} size="wide">
  <p>Канбан покажет «В работе», когда Dot возьмёт карточку.</p>
  <WorkspaceField label="Команда для Dot" value={message} onChange={()=>{}} multiline readOnly rows={5}/>
  {connection&&(!connection.configured||editing)?<>
   <WorkspaceField label="Gmail аккаунта ChatGPT" type="email" value={sender} onChange={setSender}/>
   <WorkspaceField label="Персональный почтовый адрес Dot" type="email" value={email} onChange={setEmail}/>
   <WorkspaceField label="Пароль приложения Google" type="password" value={password} onChange={setPassword} autoComplete="new-password"/>
   <p className="lead-muted">Используйте Gmail, с которым входите в ChatGPT. Пароль приложения сохранится в зашифрованном виде.</p>
  </>:connection?.configured&&<p>{connection.sender} → {connection.recipient}</p>}
  {connection?.status==='sent'&&<p role="status">Gmail принял письмо. Проверьте статус задачи в Канбане.</p>}
  {connection?.status==='sending'&&<p role="status">Письмо отправляется.</p>}
  {connection?.status==='unknown'&&<p role="status">Результат отправки неизвестен. Проверьте папку «Отправленные».</p>}
  {error&&<p role="alert" className="lead-error">{error}</p>}
  {status&&<p role="status">{status}</p>}
  <DialogActions>
   <button type="button" onClick={copy}>Копировать команду</button>
   {connection?.configured&&!editing&&<button type="button" disabled={busy} onClick={()=>{setSender(connection.sender);setEmail(connection.recipient);setEditing(true);}}>Изменить подключение</button>}
   {connection&&<button type="button" className="primary" disabled={busy||(connection.configured&&!editing?locked:!sender||!email||!password)} onClick={send}>
    {connection.configured&&!editing?'Отправить через Gmail':'Подключить Gmail'}
   </button>}
  </DialogActions>
 </WorkspaceDialog>;
}
