'use client';
import { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { emptyDocument, useMainPostText } from '../../lib/post-document.mjs';
import { importMarkdown, exportMarkdown, plainInline } from '../../lib/post-blocks.mjs';
import { materializePostSignature } from '../../lib/post-inline-signature.mjs';
import { uploadMedia } from './media-client';
import { canonicalTimeZone, zonedDateTime, localDateTime } from '../../lib/time-zone.mjs';
import { telegramPostLink } from '../../lib/telegram-post-link.mjs';
import PostPreview from './post-preview';
import WorkspaceAccess from './workspace-access';
import WorkspacePartners from './workspace-partners';
import WorkspacePublicationSettings from './workspace-publication-settings';
import PostCover from './post-cover-editor';
import EditorIcon from './editor-icon';
import EditorPopover from './editor-popover';
import { WorkspaceDialog, DialogActions, WorkspaceLoading, WorkspaceField } from './workspace-ui';
import './workspace-posts.css';
import './workspace-editor-layout.css';
const RichEditor=dynamic(()=>import('./block-editor'),{ssr:false,loading:()=> <WorkspaceLoading>Загружаем редактор…</WorkspaceLoading>});
const MarkdownEditor=dynamic(()=>import('./post-markdown-source'),{ssr:false,loading:()=> <WorkspaceLoading>Загружаем Markdown…</WorkspaceLoading>});
const apiRoot='/api/workspace/v1/';
async function request(path,method='GET',body,headers={}) {
  const r=await fetch(apiRoot+path,{method,headers:{...(body&&!(body instanceof FormData)?{'Content-Type':'application/json'}:{}),...headers},
    body:body?(body instanceof FormData?body:JSON.stringify(body)):undefined,cache:'no-store'});
  const data=await r.json();
  if (!r.ok) {const e=Error(data.error||'Ошибка запроса');e.status=r.status;throw e;}
  return data;
}
const upload=(file,options)=>uploadMedia(file,options);
const title=doc=>doc.title||((doc.blockDocument?.blocks||[]).map(b=>plainInline(b.text||b.summary)).find(x=>x.trim())||
  (doc.markdown||'').split('\n').find(x=>x.trim()&&!x.startsWith('<!--'))?.replace(/^[#*\s]+/,'')||'Без названия').slice(0,100);
function DeletePostDialog({post,onClose,onConfirm}){
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  async function confirm(){
    setBusy(true);setError('');
    try{await onConfirm(post);}
    catch(error){setError(error.message);setBusy(false);}
  }
  return <WorkspaceDialog title="Удалить пост?" onClose={()=>{if(!busy)onClose();}}>
    <p>«{post.title||title(post.document)}» исчезнет из Workspace.</p>
    {post.published&&<p>Опубликованное сообщение останется в канале.</p>}
    {post.scheduled&&<p>Отложенная публикация будет отменена.</p>}
    {error&&<p role="alert" className="error">{error}</p>}
    <DialogActions>
      <button type="button" disabled={busy} onClick={onClose}>Отмена</button>
      <button type="button" className="danger-action" disabled={busy} onClick={confirm}>{busy?'Удаляем…':'Удалить пост'}</button>
    </DialogActions>
  </WorkspaceDialog>;
}

function setUrl(id,replace=false) {
  const url=new URL(location.href);
  url.pathname=id?'/dot/posts/'+encodeURIComponent(id):'/dot';
  url.searchParams.delete('post');url.searchParams.delete('new');
  if(!id)url.searchParams.set('workspace','posts');
  history[replace?'replaceState':'pushState']({},'',url);
}
function setNewUrl() {
  const url=new URL(location.href);
  url.pathname='/dot';url.searchParams.delete('post');url.searchParams.set('workspace','posts');url.searchParams.set('new','1');
  history.pushState({},'',url);
}
function currentPost() {
  const url=new URL(location.href);
  return /^\/dot\/posts\/([^/]+)\/?$/.exec(url.pathname)?.[1]||url.searchParams.get('post');
}
export default function WorkspacePosts({onExit,themeControl}) {
  const [id,setId]=useState(null),[creating,setCreating]=useState(false),[loaded,setLoaded]=useState(false),[editorKey,setEditorKey]=useState(0);
  const [canManage,setCanManage]=useState(false),[accessOpen,setAccessOpen]=useState(false);
  const [canPartners,setCanPartners]=useState(false),[partnersOpen,setPartnersOpen]=useState(false);
  const [deliverySettings,setDeliverySettings]=useState(false);
  const [section,setSection]=useState('posts'),[templates,setTemplates]=useState([]);
  const [removal,setRemoval]=useState(null),[removedCount,setRemovedCount]=useState(0),[notice,setNotice]=useState('');
  const [canManageTemplates,setCanManageTemplates]=useState(false),[templateBusy,setTemplateBusy]=useState(false);
  async function refreshTemplates(){
    const data=await request('post-templates');
    setTemplates(data.rows||[]);setCanManageTemplates(!!data.canManage);
  }
  async function createFromTemplate(template){
    setTemplateBusy(true);setError('');
    try {
      const {row}=await request('posts','POST',{document:template.document,requestKey:crypto.randomUUID()});
      setId(row.id);setEditorKey(k=>k+1);setUrl(row.id);
    } catch(e){setError(e.message);}
    finally{setTemplateBusy(false);}
  }

  const [rows,setRows]=useState([]),[cursor,setCursor]=useState(null),[search,setSearch]=useState(''),[filter,setFilter]=useState('all');
  const [destinations,setDestinations]=useState([]),[error,setError]=useState(''),[loading,setLoading]=useState(false);
  async function refreshDestinations(){
    const data=await request('destinations');setDestinations(data.rows);
  }
  useEffect(()=>{
    const sync=()=>{setId(currentPost());setCreating(new URL(location.href).searchParams.get('new')==='1');setEditorKey(k=>k+1);};
    sync();setLoaded(true);window.addEventListener('popstate',sync);
    refreshDestinations().catch(e=>setError(e.message));
    refreshTemplates().catch(e=>setError(e.message));
    request('access').then(()=>setCanManage(true)).catch(()=>{});
    request('partners').then(()=>setCanPartners(true)).catch(()=>{});
    return ()=>window.removeEventListener('popstate',sync);
  },[]);
  useEffect(()=>{
    if(!loaded||id||creating)return;
    let cancelled=false;
    const timer=setTimeout(()=>{
      setLoading(true);
      request('posts?'+new URLSearchParams({search,status:filter})).then(x=>{if(!cancelled){setRows(x.rows);setCursor(x.next);setError('');}})
      .catch(e=>{if(!cancelled)setError(e.message);}).finally(()=>{if(!cancelled)setLoading(false);});
    },250);
    return ()=>{cancelled=true;clearTimeout(timer);};
  },[loaded,id,creating,search,filter]);
  function back(){setId(null);setCreating(false);setEditorKey(k=>k+1);setUrl(null);}
  async function deletePost(post){
    try{
      const revision=post.prepare?await post.prepare():post.revision;
      await request('posts/'+post.id,'DELETE',{revision});
    }catch(error){post.resume?.();throw error;}
    try {localStorage.removeItem('faber-workspace-recovery:'+post.id);}catch{}
    setRows(list=>list.filter(row=>row.id!==post.id));
    setRemovedCount(count=>count+1);setRemoval(null);setNotice('Пост удалён');
    if(post.id===id)back();
  }
  const deleteDialog=removal&&<DeletePostDialog key={removal.id} post={removal} onClose={()=>setRemoval(null)} onConfirm={deletePost}/>;
  if(id||creating) return <><PostEditor key={editorKey} id={id} destinations={destinations}
    onDelete={setRemoval} removedCount={removedCount}
    templates={templates} canManageTemplates={canManageTemplates} onTemplateSaved={row=>setTemplates(list=>[...list.filter(item=>item.id!==row.id),row].sort((a,b)=>a.name.localeCompare(b.name,'ru')))} themeControl={themeControl} canManage={canManage} onManage={()=>setAccessOpen(true)} canPartners={canPartners} onPartners={()=>setPartnersOpen(true)}
    accessPanel={<>{accessOpen&&<WorkspaceAccess request={request} onClose={()=>setAccessOpen(false)} onChanged={refreshDestinations}/>}
      {partnersOpen&&<WorkspacePartners request={request} destinations={destinations} onClose={()=>setPartnersOpen(false)} onChanged={()=>refreshDestinations().catch(e=>setError(e.message))}/>}
      {deliverySettings&&<WorkspaceDialog title="Настройки публикации" onClose={()=>setDeliverySettings(false)} size="wide">
        <WorkspacePublicationSettings request={request} destinations={destinations}/></WorkspaceDialog>}</>}
    onDeliverySettings={()=>setDeliverySettings(true)}
    onBack={back} onCreated={newId=>{setId(newId);setCreating(false);setUrl(newId,true);}}
    onNew={()=>{setId(null);setCreating(true);setEditorKey(k=>k+1);setNewUrl();}}
    onOpen={newId=>{setId(newId);setCreating(false);setEditorKey(k=>k+1);setUrl(newId);}}/>{deleteDialog}</>;
  return <section className="workspace-posts">
    {notice&&<p role="status" className="notice">{notice}</p>}
    {deleteDialog}
    <div className="section-head"><div><small>FABER LAB / КОНТЕНТ</small><h2>Посты.</h2><p>Редактор, обложки и публикации.</p></div>
      <div className="post-list-actions">{canManage&&<button onClick={()=>setDeliverySettings(true)}>Настройки публикации</button>}
        {canManage&&<button onClick={()=>setAccessOpen(true)}>Доступ</button>}{canPartners&&<button onClick={()=>setPartnersOpen(true)}>Боты</button>}
        <button className="primary-action" onClick={()=>{setEditorKey(k=>k+1);setCreating(true);setNewUrl();}}>＋ Новый пост</button></div></div>
    {accessOpen&&<WorkspaceAccess request={request} onClose={()=>setAccessOpen(false)} onChanged={refreshDestinations}/>}
    {partnersOpen&&<WorkspacePartners request={request} destinations={destinations} onClose={()=>setPartnersOpen(false)} onChanged={()=>refreshDestinations().catch(e=>setError(e.message))}/>}
    {deliverySettings&&<WorkspaceDialog title="Настройки публикации" onClose={()=>setDeliverySettings(false)} size="wide">
      <WorkspacePublicationSettings request={request} destinations={destinations}/></WorkspaceDialog>}
    {error&&<p role="alert" className="error">{error}</p>}
    {canManageTemplates&&<div className="post-list-actions post-subsections" role="group" aria-label="Подразделы постов">
      <button type="button" aria-pressed={section==='posts'} onClick={()=>setSection('posts')}>Все посты</button>
      <button type="button" aria-pressed={section==='templates'} onClick={()=>setSection('templates')}>Шаблоны постов</button>
    </div>}
    {section==='templates'&&canManageTemplates?<section aria-labelledby="post-templates-title">
      <h3 id="post-templates-title">Шаблоны постов</h3>
      {templates.length?<div className="result-grid">{templates.map(template=><article className="panel" key={template.id}>
        <h3>{template.name}</h3>
        <button type="button" disabled={templateBusy} onClick={()=>createFromTemplate(template)}>Создать черновик</button>
      </article>)}</div>:<p>Откройте пост и нажмите «Сохранить как шаблон» в настройках редактора.</p>}
    </section>:<>
    <div className="filters"><input aria-label="Поиск постов" placeholder="Поиск по тексту…" value={search} onChange={e=>setSearch(e.target.value)}/>
      <select aria-label="Статус поста" value={filter} onChange={e=>setFilter(e.target.value)}>
        <option value="all">Все</option><option value="draft">Черновики</option><option value="published">Опубликованные</option>
      </select></div>
    <div className="result-grid">{rows.map(r=><article className="post-list-card" key={r.id}><button className="result-card" onClick={()=>{setId(r.id);setCreating(false);setEditorKey(k=>k+1);setUrl(r.id);}}>
      {r.document.cover&&r.document.cover.mode!=='none'&&<img className="post-thumbnail" loading="lazy"
        src={r.document.cover.assetId?apiRoot+'media/'+r.document.cover.assetId:apiRoot+'posts/'+r.id+'/thumbnail'}
        onError={e=>{e.currentTarget.style.display='none';}} alt=""/>}
      <span className={'status '+(r.published?'done':'review')}>{r.published?'Опубликовано':'Черновик'}</span>
      <h3>{title(r.document)}</h3><small>{r.origin==='dot'?'Dot · ':''}{new Date(r.updated_at).toLocaleDateString('ru-RU')} · Открыть ↗</small>
    </button><button type="button" className="post-card-delete" title="Удалить пост"
      aria-label={'Удалить пост «'+title(r.document)+'»'} onClick={()=>setRemoval(r)}><EditorIcon name="trash"/></button></article>)}</div>
    {!loading&&!rows.length&&<p>Постов пока нет. Создайте первый пост или поставьте задачу Dot.</p>}
    {cursor&&<button onClick={async()=>{try{const x=await request('posts?'+new URLSearchParams({search,status:filter,cursor}));setRows(old=>[...old,...x.rows]);setCursor(x.next);}catch(e){setError(e.message);}}}>Показать ещё</button>}
    </>}
  </section>;
}
function PostLibrary({active,onOpen,onNew,refresh,onClose,onDelete}) {
  const [rows,setRows]=useState([]),[search,setSearch]=useState(''),[filter,setFilter]=useState('all');
  const [next,setNext]=useState(null),[error,setError]=useState('');
  const [archiveEnabled,setArchiveEnabled]=useState(false);
  useEffect(()=>{
    let live=true;const timer=setTimeout(()=>request('posts?'+new URLSearchParams({search,status:filter})).then(x=>{
      if(live){setRows(x.rows);setNext(x.next);setArchiveEnabled(!!x.archiveEnabled);setError('');}
    }).catch(e=>{if(live)setError(e.message);}),180);
    return ()=>{live=false;clearTimeout(timer);};
  },[search,filter,refresh]);
  const group=r=>r.pinned?'Закреплённые':new Date(r.updated_at).toDateString()===new Date().toDateString()?'Сегодня':'Ранее';
  return <aside className="post-library" aria-label="Библиотека постов">
    <div className="library-head"><strong>Мои посты</strong><button title="Свернуть библиотеку" onClick={onClose}>‹</button></div>
    <button className="library-new" onClick={onNew}>＋ Новый пост</button>
    <input placeholder="Поиск по тексту" aria-label="Поиск по тексту постов" value={search} onChange={e=>setSearch(e.target.value)}/>
    <div className="library-filters">{[['all','Все'],['draft','Черновики'],['scheduled','Отложены'],['published','Опубликованы'],['edited','Изменены'],['error','Ошибки'],...(archiveEnabled?[['archive','Архив']]:[])].map(([k,l])=>
      <button key={k} className={filter===k?'active':''} onClick={()=>setFilter(k)}>{l}</button>)}</div>
    {error&&<p role="alert">{error}</p>}
    {['Закреплённые','Сегодня','Ранее'].map(g=>rows.some(r=>group(r)===g)&&<div key={g} className="library-group"><small>{g}</small>
      {rows.filter(r=>group(r)===g).map(r=><div key={r.id} className={'library-entry '+(active===r.id?'active':'')}>
        <button className="library-card" onClick={()=>onOpen(r.id)}>
          <strong>{r.pinned?'★ ':''}{title(r.document)}</strong><span>{r.scheduled?'Отложен':r.has_error?'Ошибка':r.edited?'Изменён':r.published?'Опубликован':'Черновик'} · {new Date(r.updated_at).toLocaleDateString('ru-RU')}</span>
        </button>
        <details><summary aria-label="Действия с постом">⋯</summary>
          <button onClick={async()=>{try{const {row}=await request('posts/'+r.id+'/library','POST',{pinned:!r.pinned});setRows(a=>a.map(x=>x.id===r.id?{...x,...row}:x));}catch(e){setError(e.message);}}}>
            {r.pinned?'Открепить':'Закрепить'}</button>
          <button type="button" className="danger-action" onClick={()=>onDelete(r)}>Удалить пост</button>
          {archiveEnabled&&<button onClick={async()=>{try{await request('posts/'+r.id+'/library','POST',{archived:!r.archived});setRows(a=>a.filter(x=>x.id!==r.id));}catch(e){setError(e.message);}}}>
            {r.archived?'Восстановить':'В архив'}</button>}
        </details>
      </div>)}</div>)}
    {!rows.length&&!error&&<small>Постов не найдено</small>}
    {next&&<button onClick={async()=>{try{const x=await request('posts?'+new URLSearchParams({search,status:filter,cursor:next}));setRows(a=>[...a,...x.rows]);setNext(x.next);}catch(e){setError(e.message);}}}>Ещё</button>}
  </aside>;
}
function PostEditor({id:initialId,destinations,templates,canManageTemplates,onTemplateSaved,onDelete,removedCount,themeControl,canManage,onManage,canPartners,onPartners,onDeliverySettings,accessPanel,onBack,onCreated,onOpen,onNew}) {
  const [doc,setDoc]=useState(emptyDocument),[ready,setReady]=useState(!initialId),[saveState,setSaveState]=useState(''),[error,setError]=useState('');
  const [mode,setMode]=useState('visual'),[preview,setPreview]=useState(null),[busy,setBusy]=useState(false),[suggested,setSuggested]=useState(null);
  const [published,setPublished]=useState(false),[deliveries,setDeliveries]=useState([]);
  const [schedules,setSchedules]=useState([]),[operations,setOperations]=useState([]),[scheduleEdit,setScheduleEdit]=useState(null);
  const [scheduleForm,setScheduleForm]=useState(null);
  const [deliveryConfirmation,setDeliveryConfirmation]=useState(null);
  const [recovery,setRecovery]=useState(null);
  const [conflict,setConflict]=useState(null),[viewTarget,setViewTarget]=useState('');
  const [pendingDelivery,setPendingDelivery]=useState(null);
  const [blockIssues,setBlockIssues]=useState([]);
  const [blockFocus,setBlockFocus]=useState(null);
  const [settingsOpen,setSettingsOpen]=useState(false);
  const [templateForm,setTemplateForm]=useState(null),[templateError,setTemplateError]=useState('');
  const [actionAnchor,setActionAnchor]=useState(null);
  const [canvasView,setCanvasView]=useState('edit');
  const [libraryOpen,setLibraryOpen]=useState(false),[sourceDraft,setSourceDraft]=useState(''),[sourceDirty,setSourceDirty]=useState(false);
  const [editorVersion,setEditorVersion]=useState(0);
  const sourceState=useRef({dirty:false,text:''});
  const recoveryKey=id=>'faber-workspace-recovery:'+ (id||'new');
  function persistLocal(document=state.current.doc){
    const s=state.current;
    const source=sourceState.current;
    try{localStorage.setItem(recoveryKey(s.id),JSON.stringify({revision:s.revision,document,source:source.dirty?source.text:null,
      at:Date.now()}));}
    catch{}
  }
  useEffect(()=>{
    if(!ready)return;
    try{const item=JSON.parse(localStorage.getItem(recoveryKey(initialId))||'null');
      if(item&&JSON.stringify(item.document)!==JSON.stringify(state.current.doc))setRecovery(item);
      else if(item?.source)setRecovery(item);
    }catch{}
  },[ready,initialId]);
  const [origin,setOrigin]=useState('manual');
  const state=useRef({id:initialId,revision:0,doc:emptyDocument(),saved:'',key:crypto.randomUUID(),queue:null});
  const callbacks=useRef({onCreated,onBack});callbacks.current={onCreated,onBack};
  const timer=useRef(null);
  useEffect(()=>{
    const key=e=>{if(e.key==='Escape'&&!e.defaultPrevented)setSettingsOpen(false);};
    window.addEventListener('keydown',key);
    return ()=>window.removeEventListener('keydown',key);
  },[]);
  useEffect(()=>{
    if(!preview&&!scheduleForm&&!deliveryConfirmation)return;
    const close=e=>{
      if(e.key!=='Escape'||e.defaultPrevented)return;
      if(deliveryConfirmation)setDeliveryConfirmation(null);
      else if(scheduleForm){setScheduleForm(null);setScheduleEdit(null);}
      else setPreview(null);
    };
    window.addEventListener('keydown',close);
    return ()=>window.removeEventListener('keydown',close);
  },[preview,scheduleForm,deliveryConfirmation]);
  useEffect(()=>{
    if(!settingsOpen)return;
    const previous=document.activeElement,drawer=document.getElementById('post-settings-drawer');
    drawer?.querySelector('button')?.focus();
    return ()=>previous?.focus?.();
  },[settingsOpen]);
  useEffect(()=>{
    if(!initialId)return;
    let live=true;
    request('posts/'+initialId).then(({row})=>{
      if(!live)return;
      const document=materializePostSignature(row.document);
      state.current.revision=row.revision;state.current.workspaceId=row.workspace_id||null;state.current.doc=document;state.current.saved=JSON.stringify(document);
      setDoc(document);setOrigin(row.origin);setSuggested(row.suggested);setPublished(!!row.published);setDeliveries(row.deliveries||[]);
      setSchedules(row.schedules||[]);setOperations(row.operations||[]);
      setViewTarget(row.deliveries?.find(d=>d.status==='sent')?.target||row.document.target);
      setReady(true);setSaveState('Сохранено');
    }).catch(e=>{if(live)setError(e.message);});
    return ()=>{live=false;};
  },[]);
  async function save(force=false) {
    if(sourceState.current.dirty){
      try {setMarkdown(sourceState.current.text);sourceState.current.dirty=false;setSourceDirty(false);}
      catch(e){setError('Проверьте Markdown. '+e.message);throw e;}
    }
    const s=state.current;
    if(s.conflict)throw Error('Сначала разрешите конфликт версий');
    if(s.queue)return s.queue;
    if(!force&&!s.id&&JSON.stringify(s.doc)===JSON.stringify(emptyDocument()))return null;
    if(force||JSON.stringify(s.doc)!==s.saved){
      const document=useMainPostText(s.doc);
      if(document!==s.doc){s.doc=document;setDoc(document);}
    }
    const run=async()=>{
      while(force||JSON.stringify(s.doc)!==s.saved){
        force=false;
        const snapshot=JSON.stringify(s.doc);
        if(snapshot===s.saved&&s.id)break;
        setSaveState('Сохраняем…');
        try {
          const result=s.id?await request('posts/'+s.id,'PATCH',{revision:s.revision,document:JSON.parse(snapshot)},{'If-Match':'"'+s.revision+'"'}):
            await request('posts','POST',{document:JSON.parse(snapshot),requestKey:s.key});
          const row=result.row, created=!s.id;
          const previousId=s.id;s.id=row.id;s.revision=row.revision;s.workspaceId=row.workspace_id||null;s.saved=snapshot;
          try{if(!previousId)localStorage.removeItem(recoveryKey(null));
            if(JSON.stringify(s.doc)===snapshot&&!sourceState.current.dirty)localStorage.removeItem(recoveryKey(s.id));
            else persistLocal();}catch{}
          if(created)callbacks.current.onCreated(row.id);
          setSaveState('Сохранено');setError('');
        } catch(e){
          if(e.status===409&&s.id){
            clearTimeout(timer.current);
            const {row}=await request('posts/'+s.id);
            s.conflict=row;setConflict(row);
          }
          setSaveState(e.status===409?'Конфликт версий':'Не сохранено');setError(e.message);throw e;
        }
      }
      return {id:s.id,revision:s.revision};
    };
    s.queue=run().finally(()=>{s.queue=null;});
    return s.queue;
  }
  function change(next) {
    if(!next.target&&destinations.length)next={...next,target:destinations[0].id};
    state.current.doc=next;setDoc(next);setPreview(null);setSaveState('Изменено');
    setBlockIssues([]);setBlockFocus(null);
    persistLocal(next);
    clearTimeout(timer.current);if(!state.current.conflict)timer.current=setTimeout(()=>save().catch(()=>{}),800);
  }
  useEffect(()=>{
    const warn=e=>{const s=state.current;if(JSON.stringify(s.doc)!==s.saved&&(s.id||s.saved||JSON.stringify(s.doc)!==JSON.stringify(emptyDocument()))){e.preventDefault();e.returnValue='';}};
    window.addEventListener('beforeunload',warn);
    return ()=>{window.removeEventListener('beforeunload',warn);clearTimeout(timer.current);};
  },[]);
  useEffect(()=>{
    if(!ready)return;
    const flush=e=>{clearTimeout(timer.current);e.detail.push(save());};
    window.addEventListener('workspace-flush',flush);
    return ()=>window.removeEventListener('workspace-flush',flush);
  },[ready]);
  useEffect(()=>{
    if(!pendingDelivery)return;
    let live=true,timer;
    const poll=async()=>{
      try{
        const {row}=await request('deliveries/'+pendingDelivery.id);
        if(!live)return;
        if(row.status==='sent'){
          setDeliveries(old=>[row,...old.filter(d=>d.id!==row.id)]);
          setViewTarget(row.target);setPublished(true);
          setSaveState('Опубликовано');setPendingDelivery(null);return;
        }
        if(row.status==='unknown'||row.status==='rejected'){
          setSaveState('Отправка остановлена');
          setError(row.status==='unknown'?'Результат неизвестен. Проверьте канал перед повтором.':'Площадка отклонила отправку.');
          setPendingDelivery(null);return;
        }
      }catch{if(live)setSaveState('Проверяем статус отправки…');}
      if(live)timer=setTimeout(poll,2000);
    };
    poll();return ()=>{live=false;clearTimeout(timer);};
  },[pendingDelivery]);
  useEffect(()=>{
    if(origin!=='dot'||doc.cover.mode!=='faber'||doc.cover.assetId)return;
    let live=true;
    const timer=setInterval(async()=>{
      const s=state.current;
      if(!s.id||s.queue||s.conflict)return;
      try{
        const {row}=await request('posts/'+s.id);
        if(!live||row.revision===s.revision||s.queue)return;
        if(JSON.stringify(s.doc)!==s.saved){s.conflict=row;setConflict(row);return;}
        const document=materializePostSignature(row.document);
        s.revision=row.revision;s.doc=document;s.saved=JSON.stringify(document);setDoc(document);
      }catch{}
    },4000);
    return ()=>{live=false;clearInterval(timer);};
  },[origin,doc.cover.mode,doc.cover.assetId]);
  async function leave(){try{await save();callbacks.current.onBack();}catch{}}
  function removeCurrent(){
    const s=state.current;
    if(!s.id)return;
    setSettingsOpen(false);setActionAnchor(null);
    onDelete({
      id:s.id,title:title(s.doc),published,
      scheduled:schedules.some(schedule=>schedule.status==='scheduled'),
      prepare:async()=>{
        clearTimeout(timer.current);
        if(s.queue)await s.queue;
        return s.revision;
      },
      resume:()=>{
        if(!s.conflict&&(sourceState.current.dirty||JSON.stringify(s.doc)!==s.saved))
          timer.current=setTimeout(()=>save().catch(()=>{}),800);
      }
    });
  }

  function field(key,value){change({...state.current.doc,[key]:value});}
  async function selectTarget(target){
    const s=state.current,workspace=destinations.find(d=>d.id===target)?.workspaceId||null;
    if(s.id&&workspace!==(s.workspaceId||null)){
      if(!target||!window.confirm('Создать копию поста в другом пространстве?'))return;
      await save();
      const {row}=await request('posts','POST',{document:{...s.doc,target,variants:{}},requestKey:crypto.randomUUID()});
      onOpen(row.id);return;
    }
    if(mode==='source'&&!applySource())return;
    field('target',target);
  }
  function applyTemplate(id) {
    const template=templates.find(item=>item.id===id);
    if(!template)return;
    const current=state.current.doc;
    if((current.markdown.trim()||current.cover.assetId||sourceState.current.dirty)&&
      !window.confirm('Заменить содержимое и оформление поста выбранным шаблоном?'))return;
    if(mode==='source'&&!applySource())return;
    change({...template.document,target:current.target});
    loadSource();setEditorVersion(k=>k+1);setMode('visual');setCanvasView('edit');
  }
  function openTemplateForm(){
    setTemplateError('');
    setTemplateForm({id:'',name:title(state.current.doc)});
  }
  async function submitTemplate(event){
    event.preventDefault();
    if(mode==='source'&&!applySource()){
      setTemplateError('Исправьте Markdown перед сохранением шаблона.');
      return;
    }
    setBusy(true);setTemplateError('');
    const {id,name}=templateForm;
    try{
      const {row}=await request('post-templates'+(id?'/'+id:''),id?'PATCH':'POST',
        {name,document:state.current.doc});
      onTemplateSaved(row);setTemplateForm(null);setSaveState('Шаблон сохранён');
    }catch(e){setTemplateError(e.message);}
    finally{setBusy(false);}
  }
  const markdown=doc.markdown;
  const publicationDisabled=busy||!!pendingDelivery||
    (!markdown.trim()&&doc.cover.mode==='none'&&!(sourceDirty&&sourceDraft.trim()));
  function setMarkdown(value) {
    const parsed=importMarkdown(value);
    change({...state.current.doc,markdown:exportMarkdown(parsed),blockDocument:parsed});
  }
  function setBlocks(blockDocument) {
    change({...state.current.doc,blockDocument,markdown:exportMarkdown(blockDocument)});
  }
  function loadSource(){
    const body=state.current.doc;
    const text=body.blockDocument?exportMarkdown(body.blockDocument):body.markdown;
    sourceState.current={dirty:false,text};setSourceDraft(text);setSourceDirty(false);
  }
  function enterSource(){
    loadSource();setMode('source');setCanvasView('edit');
  }
  function applySource(){
    try {
      const source=sourceState.current;
      if(source.dirty){setMarkdown(source.text);source.dirty=false;setSourceDirty(false);setEditorVersion(k=>k+1);}
      setError('');return true;
    }
    catch(e){setError('Проверьте Markdown. '+e.message);return false;}
  }
  function showVisual(){
    if(mode==='source'&&!applySource())return;
    try{if(mode!=='source'&&!doc.blockDocument)importMarkdown(markdown);setError('');setMode('visual');}
    catch(e){setError('Исправьте разметку перед переходом в визуальный режим. '+e.message);}
  }
  async function act(fn){setBusy(true);setError('');try{await fn();}catch(e){setError(e.message);}finally{setBusy(false);}}
  async function check(selectedTarget){
    const saved=await save(true); if(!saved?.id)throw Error('Сначала сохраните пост');
    const target=selectedTarget||state.current.doc.target||(published?viewTarget:'');
    if(!target)throw Error('Выберите канал публикации');
    const existing=deliveries.find(d=>d.target===target&&d.status==='sent'&&!d.deleted_at);
    const view=await request('posts/'+saved.id+'/preview','POST',{revision:saved.revision,target,existingDelivery:existing?.id});
    setBlockIssues([]);setBlockFocus(null);
    setPreview({...view,existingDelivery:existing?.id});
    return {...view,existingDelivery:existing?.id};
  }
  function openBlockIssue(blockId){
    setBlockIssues(preview.plan.blockErrors||[]);
    setBlockFocus(blockId);
    setMode('visual');
    setCanvasView('edit');
    setPreview(null);
  }
  async function publish(){
    if(!preview)return;
    const saved=await save(true);
    if(saved.revision!==preview.revision)throw Error('Пост изменился. Откройте предпросмотр снова');
    if(preview.existingDelivery){
      await request('posts/'+saved.id+'/messages/'+preview.existingDelivery,'POST',{action:'update',revision:saved.revision,planHash:preview.planHash});
      setPreview(null);await refreshMeta();setSaveState('Публикация обновлена');return;
    }
    const result=await request('posts/'+saved.id+'/publish','POST',{revision:saved.revision,target:preview.target,planHash:preview.planHash},
      {'Idempotency-Key':crypto.randomUUID()});
    setPendingDelivery({id:result.delivery_id||result.id});setPreview(null);setSaveState('Публикация в очереди');
  }
  async function refreshMeta(){
    if(!state.current.id)return;
    const {row}=await request('posts/'+state.current.id);
    setDeliveries(row.deliveries||[]);setSchedules(row.schedules||[]);setOperations(row.operations||[]);
    setPublished(!!row.published);setViewTarget(row.deliveries?.find(d=>d.status==='sent'&&!d.deleted_at)?.target||row.document.target);
  }
  async function deleteMessage(delivery){
    if(!window.confirm('Удалить сообщение из Telegram?'))return;
    await request('posts/'+state.current.id+'/messages/'+delivery.id,'POST',{action:'delete'});
    await refreshMeta();setSaveState('Сообщение удалено');
  }
  async function resolveOperation(op,applied){
    if(!window.confirm('Вы проверили сообщение в Telegram?'))return;
    await request('posts/'+state.current.id+'/messages/'+op.delivery_id,'POST',{action:'resolve',applied});
    await refreshMeta();
  }
  function openSchedule(id=null){
    const previous=schedules.find(s=>s.id===id);
    const zone=previous?.time_zone||Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC';
    setScheduleEdit(id);setScheduleForm({date:localDateTime(previous?new Date(previous.run_at):new Date(Date.now()+3600000),zone),zone});
  }
  async function saveSchedule(){
    const s=state.current,zone=canonicalTimeZone(scheduleForm.zone),at=zonedDateTime(scheduleForm.date,zone);
    if(!preview||preview.existingDelivery)throw Error('Откройте проверку новой публикации');
    if(s.revision!==preview.revision)throw Error('Пост изменился. Откройте предпросмотр снова');
    const suffix=scheduleEdit?'/'+scheduleEdit:'';
    await request('posts/'+s.id+'/schedule'+suffix,'POST',{revision:preview.revision,target:preview.target,planHash:preview.planHash,runAt:at,zone});
    setScheduleForm(null);setScheduleEdit(null);setPreview(null);await refreshMeta();setSaveState('Запланировано');
  }
  async function cancelSchedule(id){
    if(!window.confirm('Отменить расписание?'))return;
    await request('posts/'+state.current.id+'/schedule/'+id,'POST',{cancel:true});await refreshMeta();
  }
  async function copyPost(){
    const {row}=await request('posts','POST',{document:state.current.doc,requestKey:crypto.randomUUID()});
    onOpen(row.id);
  }
  function resolveConflict(useServer){
    const s=state.current, remote=s.conflict;
    if(!remote)return;
    const document=materializePostSignature(remote.document);
    s.revision=remote.revision;s.saved=JSON.stringify(document);s.conflict=null;
    setConflict(null);setError('');
    if(useServer){
      s.doc=document;setDoc(document);setSaveState('Сохранено');setEditorVersion(k=>k+1);
      loadSource();
      try {localStorage.removeItem(recoveryKey(s.id));} catch {}
    }
    else {setSaveState('Изменено');save(true).catch(()=>{});}
  }
  async function resolveDelivery(delivery,sent,reference='') {
    const s=state.current;
    await request('posts/'+s.id+'/deliveries/'+delivery.id,'POST',{sent,reference});
    setDeliveryConfirmation(null);setPreview(null);await refreshMeta();
    setSaveState(sent?'Публикация подтверждена':'Отправка отмечена как несостоявшаяся');
  }
  function scheduleTime(s){
    const options={dateStyle:'short',timeStyle:'short',...(s.time_zone?{timeZone:s.time_zone}:{})};
    try {return new Intl.DateTimeFormat('ru-RU',options).format(new Date(s.run_at))+(s.time_zone?' · '+s.time_zone:'');}
    catch {return new Date(s.run_at).toLocaleString('ru-RU');}
  }
  function button(label,fn){return <button type="button" disabled={busy} onClick={()=>act(fn)}>{label}</button>;}
  const coverPanel=<PostCover cover={doc.cover} origin={origin} postId={state.current.id} upload={upload} request={request}
    fallbackTitle={title(doc)==='Без названия'?'':title(doc)} onChange={value=>field('cover',value)}
    retry={()=>act(async()=>{
      await request('posts/'+state.current.id+'/cover-retry','POST',{});
      setSaveState('Подготовка обложки запущена');
    })}/>;
  if(!ready)return <section>{error?<p role="alert">{error}</p>:'Открываем пост…'} <button onClick={onBack}>← Посты</button></section>;
  return <section className="post-editor post-editor-fullscreen workspace-editor-shell">
    {libraryOpen&&<PostLibrary active={state.current.id} refresh={saveState+':'+removedCount} onClose={()=>setLibraryOpen(false)}
      onDelete={row=>row.id===state.current.id?removeCurrent():onDelete(row)}
      onOpen={id=>{if(id!==state.current.id)act(async()=>{await save();onOpen(id);});}}
      onNew={()=>act(async()=>{await save();onNew();})}/>}
    <main className="workspace-editor-main">
    <div className="post-editor-head"><button type="button" className="editor-head-icon" title="К списку постов" aria-label="К списку постов" onClick={()=>act(leave)}><EditorIcon name="back"/></button>
      <button type="button" className="editor-head-icon" title={libraryOpen?'Свернуть библиотеку':'Открыть библиотеку'} aria-label="Библиотека постов" aria-expanded={libraryOpen} onClick={()=>setLibraryOpen(!libraryOpen)}><EditorIcon name="panel"/></button>
      <div className="editor-title"><strong>{title(doc)}</strong><small role="status">{saveState||'Новый черновик'}</small></div>
      <div className="post-head-actions desktop-editor-actions">{themeControl}{canManage&&<><button type="button" onClick={onManage}>Доступ</button><button type="button" onClick={onDeliverySettings}>Доставка</button></>}{canPartners&&<button type="button" onClick={onPartners}>Боты</button>}<button type="button" aria-expanded={settingsOpen} aria-controls="post-settings-drawer" onClick={()=>setSettingsOpen(true)}><EditorIcon name="settings"/> Настройки поста</button>
      {button('Сохранить',()=>save(true))}<button className="primary-action" disabled={publicationDisabled} onClick={()=>act(check)}>Публикация</button></div>
      <button type="button" className="mobile-editor-actions editor-head-icon" aria-label="Действия с постом" aria-expanded={!!actionAnchor}
        onClick={e=>setActionAnchor(actionAnchor?null:e.currentTarget)}><EditorIcon name="more"/></button>
      {actionAnchor&&<EditorPopover anchor={actionAnchor} label="Действия с постом" onClose={()=>setActionAnchor(null)}>
        <div className="editor-tool-options">
          {themeControl}
          <button type="button" onClick={()=>{setActionAnchor(null);setSettingsOpen(true);}}>Настройки поста</button>
          <button type="button" disabled={busy} onClick={()=>{setActionAnchor(null);act(()=>save(true));}}>Сохранить</button>
          <button type="button" disabled={publicationDisabled} onClick={()=>{setActionAnchor(null);act(check);}}>Публикация</button>
          {canManage&&<><button type="button" onClick={()=>{setActionAnchor(null);onManage();}}>Доступ</button><button type="button" onClick={()=>{setActionAnchor(null);onDeliverySettings();}}>Доставка</button></>}
          {canPartners&&<button type="button" onClick={()=>{setActionAnchor(null);onPartners();}}>Боты</button>}
          {state.current.id&&<button type="button" className="danger-action" disabled={busy} onClick={removeCurrent}>Удалить пост</button>}
        </div>
      </EditorPopover>}
    </div>
    {error&&!preview&&!scheduleForm&&!deliveryConfirmation&&<p role="alert" className="error">{error}</p>}
    {recovery&&<div className="panel" role="alert"><h3>Найдена локальная копия</h3>
      <p>Изменения от {new Date(recovery.at).toLocaleString('ru-RU')}.</p>
      <button onClick={()=>{
        const s=state.current;s.doc=materializePostSignature(recovery.document);setDoc(s.doc);
        if(typeof recovery.source==='string'){
          sourceState.current={dirty:true,text:recovery.source};
          setSourceDraft(recovery.source);setSourceDirty(true);setMode('source');
        }
        if(recovery.revision!==s.revision&&initialId){setConflict({document:JSON.parse(s.saved),revision:s.revision});s.conflict={document:JSON.parse(s.saved),revision:s.revision};}
        setRecovery(null);setEditorVersion(k=>k+1);setSaveState('Восстановлено');
      }}>Восстановить</button>
      <button onClick={()=>{localStorage.removeItem(recoveryKey(state.current.id));setRecovery(null);}}>Удалить копию</button>
    </div>}
    {pendingDelivery&&<p role="status">Публикация в очереди. Можно закрыть страницу.</p>}
    {(published||schedules.some(s=>['scheduled','running','failed','unknown'].includes(s.status))||deliveries.some(d=>d.status==='unknown')||operations.length>0)&&<details className="post-activity">
      <summary>Публикации и расписание</summary>
      {deliveries.filter(d=>d.status==='sent'&&!d.deleted_at).map(d=><div key={d.id}>
        <span>{destinations.find(x=>x.id===d.target)?.label||d.target} · {d.external_id}</span>
        {telegramPostLink(d.target,d.external_id)&&<a href={telegramPostLink(d.target,d.external_id)} target="_blank" rel="noreferrer">Открыть в Telegram ↗</a>}
        {button('Проверить обновление',()=>check(d.target))}
        {button('Удалить в Telegram',()=>deleteMessage(d))}
      </div>)}
      {deliveries.filter(d=>d.status==='unknown').map(d=><div key={d.id}>
        <span>{destinations.find(x=>x.id===d.target)?.label||d.target} · Нужна проверка отправки</span>
        {button('Уже опубликовано',()=>setDeliveryConfirmation({delivery:d,sent:true,reference:''}))}
        {button('Проверил, не отправлено',()=>setDeliveryConfirmation({delivery:d,sent:false,reference:''}))}
      </div>)}
      {button('Создать копию',copyPost)}
      {schedules.filter(s=>['scheduled','running','failed','unknown','sent','cancelled'].includes(s.status)).map(s=><div key={s.id}>
        <span>{destinations.find(x=>x.id===s.target)?.label||s.target} · {scheduleTime(s)} · версия {s.revision} · {{scheduled:'Отложен',running:'Отправляется',unknown:'Нужна проверка',failed:'Ошибка',sent:'Отправлен',cancelled:'Отменён'}[s.status]}</span>
        {s.error&&<small>{s.error}</small>}
        {s.status==='scheduled'&&<>{button('Перенести',async()=>{const view=await check(s.target);if(!view.existingDelivery&&!view.plan.errors.length)openSchedule(s.id);})}
          {button('Отменить расписание',()=>cancelSchedule(s.id))}</>}
      </div>)}
      {operations.map(op=><div key={op.id}><span>{op.action==='delete'?'Удаление':'Обновление'} · требуется проверка</span>
        {button('Применено',()=>resolveOperation(op,true))}{button('Не применено',()=>resolveOperation(op,false))}</div>)}
    </details>}
    {conflict&&<div className="panel" role="alert"><h3>Пост изменил другой редактор</h3>
      <details open><summary>Версия на сервере</summary><pre>{conflict.document.markdown}</pre></details>
      <details><summary>Ваш текст</summary><pre>{doc.markdown}</pre></details>
      <button onClick={()=>resolveConflict(true)}>Загрузить версию сервера</button>
      <button onClick={()=>resolveConflict(false)}>Сохранить мой текст поверх</button>
      {button('Сохранить мой текст копией',copyPost)}
    </div>}
    {suggested&&<div className="panel"><p>Dot предложил новую версию. Ваш текст сохранён.</p>
      <details><summary>Посмотреть предложение</summary><pre>{suggested.markdown}</pre></details>
      {['accept','keep'].map(a=>button(a==='accept'?'Применить':'Оставить мой текст',async()=>{
        const s=await save(true);const {row}=await request('posts/'+s.id+'/suggestion','POST',{revision:s.revision,accept:a==='accept'});
        const document=materializePostSignature(row.document);
        state.current.doc=document;state.current.saved=JSON.stringify(document);state.current.revision=row.revision;
        setDoc(document);setSuggested(null);setEditorVersion(k=>k+1);
        if(mode==='source')loadSource();
      }))}</div>}
    <div className="post-editor-grid"><div className="post-writing">
      <div className="post-editor-tools">
        {canManageTemplates&&templates.length>0&&<div className="editor-tool-group editor-document-options">
          <select aria-label="Применить шаблон" value="" onChange={e=>applyTemplate(e.target.value)}>
            <option value="">Шаблон</option>{templates.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </div>}
        <div className="editor-tool-group editor-view-options" role="group" aria-label="Режим редактора">
          <button className={mode==='visual'&&canvasView==='edit'?'active':''} aria-pressed={mode==='visual'&&canvasView==='edit'} onClick={()=>{setCanvasView('edit');showVisual();}}>Визуально</button>
          <button className={mode==='source'&&canvasView==='edit'?'active':''} aria-pressed={mode==='source'&&canvasView==='edit'} onClick={()=>{if(mode!=='source')enterSource();else setCanvasView('edit');}}>Markdown</button>
          <button className={canvasView==='preview'?'active':''} aria-pressed={canvasView==='preview'} onClick={()=>{if(mode==='source'&&!applySource())return;setCanvasView('preview');}}>Вид в Telegram</button>
        </div>
      </div>
      {canvasView==='edit'&&<div className="post-canvas">
      {mode==='visual'?<RichEditor key={editorVersion} markdown={markdown}
        blockDocument={doc.blockDocument}
        onChange={setBlocks} upload={upload} workspaceId={destinations.find(d=>d.id===doc.target)?.workspaceId||null}
        canConvert={canManage||canPartners} onSettings={()=>setSettingsOpen(true)}
        blockIssues={blockIssues} focusedBlock={blockFocus} beforeContent={coverPanel}/>:
        <>{coverPanel}<MarkdownEditor key={editorVersion} value={sourceDraft} onChange={text=>{
          sourceState.current={dirty:true,text};setSourceDraft(text);setSourceDirty(true);setSaveState('Изменено');persistLocal();
          clearTimeout(timer.current);if(!state.current.conflict)timer.current=setTimeout(()=>save().catch(()=>{}),800);
        }}/>{sourceDirty&&<button onClick={applySource}>Применить Markdown</button>}</>}
      {doc.buttons.length>0&&<div className="canvas-buttons">{doc.buttons.map((b,i)=><button type="button" key={i} onClick={()=>setSettingsOpen(true)}>{b.text||'Кнопка'} ↗</button>)}</div>}
      </div>}
      {canvasView==='preview'&&!preview&&<PostPreview document={useMainPostText(doc)} target={doc.target} channelLabel={destinations.find(d=>d.id===doc.target)?.label}/>}
    </div></div>
    </main>
    <div className={'post-drawer-layer '+(settingsOpen?'is-open':'')} aria-hidden={!settingsOpen} inert={!settingsOpen}>
      <button className="post-drawer-backdrop" aria-label="Закрыть настройки" onClick={()=>setSettingsOpen(false)}/>
      <aside id="post-settings-drawer" className="post-drawer" aria-label="Настройки поста">
        <div className="post-drawer-head"><div><small>FABER LAB / ПОСТ</small><h2>Настройки</h2></div><button type="button" aria-label="Закрыть панель" onClick={()=>setSettingsOpen(false)}>✕</button></div>
      <div className="post-options">
        {canManageTemplates&&<button type="button" onClick={()=>{setSettingsOpen(false);openTemplateForm();}}>Сохранить как шаблон</button>}

        <label>Канал<select aria-label="Канал" value={doc.target} onChange={e=>{const target=e.target.value;act(()=>selectTarget(target));}}><option value="">Выберите площадку</option>
          {destinations.map(d=><option key={d.id} value={d.id}>{d.label}</option>)}</select></label>
        {doc.cover.mode!=='none'&&<>
          <h3>Обложка</h3>
          <label className="check"><input type="checkbox" checked={!!doc.cover.spoiler} onChange={e=>field('cover',{...doc.cover,spoiler:e.target.checked})}/>Спойлер для фото</label>
          <label className="check"><input type="checkbox" checked={!!doc.cover.below} onChange={e=>field('cover',{...doc.cover,below:e.target.checked})}/>Обложка под текстом</label>
          <button type="button" onClick={()=>field('cover',{mode:'none'})}>Убрать обложку</button>
        </>}
        <h3>Кнопки под постом</h3>
        {doc.buttons.map((b,i)=><div className="button-fields" key={i}>
          {['text','url','row'].map(k=><label key={k}>{k==='text'?'Текст':k==='url'?'HTTPS-ссылка':'Ряд'}<input type={k==='row'?'number':'text'} value={b[k]} onChange={e=>{
            const buttons=doc.buttons.map((v,j)=>j===i?{...v,[k]:k==='row'?Number(e.target.value):e.target.value}:v);field('buttons',buttons);
          }}/></label>)}
          <button onClick={()=>field('buttons',doc.buttons.filter((_,j)=>i!==j))}>Удалить</button>
        </div>)}
        <button onClick={()=>field('buttons',[...doc.buttons,{text:'Кнопка',url:'https://',row:doc.buttons.length}])}>＋ Кнопка</button>
        {['silent','protect','linkPreview'].map(k=><label className="check" key={k}><input type="checkbox" checked={!!doc.options[k]} onChange={e=>field('options',{...doc.options,[k]:e.target.checked})}/>{k==='silent'?'Без звука':k==='protect'?'Защитить от пересылки':'Карточка ссылки'}</label>)}
        {state.current.id&&<div className="post-removal">
          <button type="button" className="danger-action" disabled={busy} onClick={removeCurrent}><EditorIcon name="trash"/> Удалить пост</button>
        </div>}

      </div></aside></div>
    {preview&&<WorkspaceDialog title="Проверка публикации" onClose={()=>setPreview(null)} size="wide" className="publication-review">
      <PostPreview document={doc} target={preview.target}
        channelLabel={destinations.find(d=>d.id===preview.target)?.label||preview.target}
        publicationPlan={preview.plan} showFeed/>
      {(preview.plan.blockErrors||[]).map(({blockId,message})=><div className="error publication-issue" key={blockId+':'+message}>
        <span>{message}</span>
        <button type="button" onClick={()=>openBlockIssue(blockId)}>Перейти к блоку</button>
      </div>)}
      {preview.plan.errors.filter(message=>!preview.plan.blockErrors?.some(issue=>issue.message===message))
        .map((message,index)=><p className="error" key={index}>{message}</p>)}
      {preview.plan.warnings.map((message,index)=><p className="help" key={index}>{message}</p>)}
      {error&&!scheduleForm&&!deliveryConfirmation&&<p role="alert" className="error">{error}</p>}
      {(preview.deliveries||[]).map(d=><div className="connection" key={d.id}>
        <small>{d.target} · {d.status==='sent'?'Опубликовано':d.status==='unknown'?'Нужна проверка':d.status==='sending'?'Отправляется':'Отклонено'}</small>
        {d.external_id&&<p>{telegramPostLink(d.target,d.external_id)?<a href={telegramPostLink(d.target,d.external_id)} target="_blank" rel="noreferrer">Открыть в Telegram ↗</a>:'ID '+d.external_id}</p>}
        {d.status==='unknown'&&<>{button('Уже опубликовано',()=>setDeliveryConfirmation({delivery:d,sent:true,reference:''}))}
          {button('Проверил, не отправлено',()=>setDeliveryConfirmation({delivery:d,sent:false,reference:''}))}</>}
      </div>)}
      <DialogActions><button onClick={()=>setPreview(null)}>← Назад</button>
      {preview.testAvailable&&button('Проверить в Telegram',async()=>{
        if(!window.confirm('Отправить копию в настроенный тестовый канал?'))return;
        const s=state.current;
        await request('posts/'+s.id+'/test','POST',{revision:s.revision,target:preview.target,planHash:preview.planHash});
        setSaveState('Тестовая копия отправлена');
      })}
      {!preview.existingDelivery&&<button disabled={busy||!!preview.plan.errors.length} onClick={()=>openSchedule()}>Запланировать</button>}
      <button className="primary" disabled={busy||!!preview.plan.errors.length} onClick={()=>act(publish)}>{preview.existingDelivery?'Обновить публикацию':'Подтвердить публикацию'}</button></DialogActions>
    </WorkspaceDialog>}
    {scheduleForm&&<WorkspaceDialog title="Расписание публикации" onClose={()=>{setScheduleForm(null);setScheduleEdit(null);}}>
      <h3>{scheduleEdit?'Перенести публикацию':'Запланировать публикацию'}</h3>
      <WorkspaceField label="Дата и время" type="datetime-local" value={scheduleForm.date} onChange={date=>setScheduleForm({...scheduleForm,date})}/>
      <WorkspaceField label="Часовой пояс" value={scheduleForm.zone} onChange={zone=>setScheduleForm({...scheduleForm,zone})}/>
      <p>Будет отправлена сохранённая версия {state.current.revision}.</p>
      {error&&<p role="alert" className="error">{error}</p>}
      <DialogActions><button onClick={()=>{setScheduleForm(null);setScheduleEdit(null);}}>Отмена</button><button className="primary" disabled={busy} onClick={()=>act(saveSchedule)}>Сохранить расписание</button></DialogActions>
    </WorkspaceDialog>}
    {deliveryConfirmation&&<WorkspaceDialog title="Проверка отправки" onClose={()=>{setDeliveryConfirmation(null);setError('');}}>
      <p>{deliveryConfirmation.sent?'Откройте канал и укажите ссылку на сообщение или его ID.':'Убедитесь, что сообщения нет в канале. После подтверждения можно будет отправить пост снова.'}</p>
      {deliveryConfirmation.sent&&<WorkspaceField label="Ссылка или ID сообщения" data-autofocus value={deliveryConfirmation.reference}
        placeholder="https://t.me/…" onChange={reference=>setDeliveryConfirmation({...deliveryConfirmation,reference})}/>}
      {error&&<p role="alert" className="error">{error}</p>}
      <DialogActions>
        <button onClick={()=>{setDeliveryConfirmation(null);setError('');}}>Отмена</button>
        <button className="primary" disabled={busy} onClick={()=>act(()=>resolveDelivery(deliveryConfirmation.delivery,deliveryConfirmation.sent,deliveryConfirmation.reference))}>Подтвердить</button>
      </DialogActions>
    </WorkspaceDialog>}
    {templateForm&&<WorkspaceDialog title="Сохранить шаблон поста" onClose={()=>{if(!busy)setTemplateForm(null);}}>
      <form onSubmit={submitTemplate}>
        <WorkspaceField label="Шаблон" value={templateForm.id} options={[['','Создать новый'],...templates.map(({id,name})=>[id,name])]}
          onChange={id=>setTemplateForm({id,name:templates.find(row=>row.id===id)?.name||title(state.current.doc)})}/>
        <WorkspaceField label="Название шаблона" data-autofocus value={templateForm.name} maxLength={100} required
          onChange={name=>setTemplateForm({...templateForm,name})}/>
        <p>Сохранятся текст, медиа и оформление. Канал выбирается в черновике.</p>
        {templateError&&<p role="alert" className="error">{templateError}</p>}
        <DialogActions><button type="button" disabled={busy} onClick={()=>setTemplateForm(null)}>Отмена</button>
          <button type="submit" className="primary" disabled={busy||!templateForm.name.trim()}>{templateForm.id?'Обновить шаблон':'Сохранить шаблон'}</button>
        </DialogActions>
      </form>
    </WorkspaceDialog>}
    {accessPanel}
  </section>;
}
