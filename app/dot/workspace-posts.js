'use client';
import { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { emptyDocument, compileDocument } from '../../lib/post-document.mjs';
import { importMarkdown, exportMarkdown, plainInline } from '../../lib/post-blocks.mjs';
import { uploadMedia } from './media-client';
import { canonicalTimeZone, zonedDateTime, localDateTime } from '../../lib/time-zone.mjs';
import { telegramPostLink } from '../../lib/telegram-post-link.mjs';
import PostPreview from './post-preview';
import WorkspaceAccess from './workspace-access';
import WorkspacePartners from './workspace-partners';
import WorkspacePublicationSettings from './workspace-publication-settings';
import FilePicker from './file-picker';
import EditorIcon from './editor-icon';
import EditorPopover from './editor-popover';
import './workspace-posts.css';
import './workspace-editor-layout.css';
const RichEditor=dynamic(()=>import('./block-editor'),{ssr:false,loading:()=> <p>Загружаем редактор…</p>});
const MarkdownEditor=dynamic(()=>import('./post-markdown-source'),{ssr:false,loading:()=> <p>Загружаем Markdown…</p>});
const apiRoot='/api/workspace/v1/';
async function request(path,method='GET',body,headers={}) {
  const r=await fetch(apiRoot+path,{method,headers:{...(body&&!(body instanceof FormData)?{'Content-Type':'application/json'}:{}),...headers},
    body:body?(body instanceof FormData?body:JSON.stringify(body)):undefined,cache:'no-store'});
  const data=await r.json();
  if (!r.ok) {const e=Error(data.error||'Ошибка запроса');e.status=r.status;throw e;}
  return data;
}
const upload=(file,options)=>uploadMedia(file,options);
const variantOverride=(document,key)=>document.variants[key]||document.variants[key.split(':')[0]];
const variantBody=(document,key)=>key==='base'?document:variantOverride(document,key)||document;
const title=doc=>doc.title||((doc.blockDocument?.blocks||[]).map(b=>plainInline(b.text||b.summary)).find(x=>x.trim())||
  (doc.markdown||'').split('\n').find(x=>x.trim()&&!x.startsWith('<!--'))?.replace(/^[#*\s]+/,'')||'Без названия').slice(0,100);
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
export default function WorkspacePosts({templates=[],onExit,themeControl}) {
  const [id,setId]=useState(null),[creating,setCreating]=useState(false),[loaded,setLoaded]=useState(false),[editorKey,setEditorKey]=useState(0);
  const [canManage,setCanManage]=useState(false),[accessOpen,setAccessOpen]=useState(false);
  const [canPartners,setCanPartners]=useState(false),[partnersOpen,setPartnersOpen]=useState(false);
  const [deliverySettings,setDeliverySettings]=useState(false);
  const [rows,setRows]=useState([]),[cursor,setCursor]=useState(null),[search,setSearch]=useState(''),[filter,setFilter]=useState('all');
  const [destinations,setDestinations]=useState([]),[error,setError]=useState(''),[loading,setLoading]=useState(false);
  async function refreshDestinations(){
    const data=await request('destinations');setDestinations(data.rows);
  }
  useEffect(()=>{
    const sync=()=>{setId(currentPost());setCreating(new URL(location.href).searchParams.get('new')==='1');setEditorKey(k=>k+1);};
    sync();setLoaded(true);window.addEventListener('popstate',sync);
    refreshDestinations().catch(e=>setError(e.message));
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
  if(id||creating) return <PostEditor key={editorKey} id={id} destinations={destinations}
    templates={templates} themeControl={themeControl} canManage={canManage} onManage={()=>setAccessOpen(true)} canPartners={canPartners} onPartners={()=>setPartnersOpen(true)}
    accessPanel={<>{accessOpen&&<WorkspaceAccess request={request} onClose={()=>setAccessOpen(false)} onChanged={refreshDestinations}/>}
      {partnersOpen&&<WorkspacePartners request={request} destinations={destinations} onClose={()=>setPartnersOpen(false)} onChanged={()=>refreshDestinations().catch(e=>setError(e.message))}/>}
      {deliverySettings&&<div className="publish-dialog"><section className="panel" role="dialog" aria-modal="true"><button onClick={()=>setDeliverySettings(false)}>Закрыть</button>
        <WorkspacePublicationSettings request={request} destinations={destinations}/></section></div>}</>}
    onDeliverySettings={()=>setDeliverySettings(true)}
    onBack={back} onCreated={newId=>{setId(newId);setCreating(false);setUrl(newId,true);}}
    onNew={()=>{setId(null);setCreating(true);setEditorKey(k=>k+1);setNewUrl();}}
    onOpen={newId=>{setId(newId);setCreating(false);setEditorKey(k=>k+1);setUrl(newId);}}/>;
  return <section className="workspace-posts">
    <div className="section-head"><div><small>FABER LAB / КОНТЕНТ</small><h2>Посты.</h2><p>Редактор, обложки и публикации.</p></div>
      <div className="post-list-actions">{canManage&&<button onClick={()=>setDeliverySettings(true)}>Настройки публикации</button>}
        {canManage&&<button onClick={()=>setAccessOpen(true)}>Доступ</button>}{canPartners&&<button onClick={()=>setPartnersOpen(true)}>Боты</button>}
        <button className="primary-action" onClick={()=>{setEditorKey(k=>k+1);setCreating(true);setNewUrl();}}>＋ Новый пост</button></div></div>
    {accessOpen&&<WorkspaceAccess request={request} onClose={()=>setAccessOpen(false)} onChanged={refreshDestinations}/>}
    {partnersOpen&&<WorkspacePartners request={request} destinations={destinations} onClose={()=>setPartnersOpen(false)} onChanged={()=>refreshDestinations().catch(e=>setError(e.message))}/>}
    {deliverySettings&&<div className="publish-dialog"><section className="panel" role="dialog" aria-modal="true"><button onClick={()=>setDeliverySettings(false)}>Закрыть</button>
      <WorkspacePublicationSettings request={request} destinations={destinations}/></section></div>}
    {error&&<p role="alert" className="error">{error}</p>}
    <div className="filters"><input aria-label="Поиск постов" placeholder="Поиск по тексту…" value={search} onChange={e=>setSearch(e.target.value)}/>
      <select aria-label="Статус поста" value={filter} onChange={e=>setFilter(e.target.value)}>
        <option value="all">Все</option><option value="draft">Черновики</option><option value="published">Опубликованные</option>
      </select></div>
    <div className="result-grid">{rows.map(r=><button className="result-card" key={r.id} onClick={()=>{setId(r.id);setCreating(false);setEditorKey(k=>k+1);setUrl(r.id);}}>
      {r.document.cover&&r.document.cover.mode!=='none'&&<img className="post-thumbnail" loading="lazy"
        src={r.document.cover.assetId?apiRoot+'media/'+r.document.cover.assetId:apiRoot+'posts/'+r.id+'/thumbnail'}
        onError={e=>{e.currentTarget.style.display='none';}} alt=""/>}
      <span className={'status '+(r.published?'done':'review')}>{r.published?'Опубликовано':'Черновик'}</span>
      <h3>{title(r.document)}</h3><small>{r.origin==='dot'?'Dot · ':''}{new Date(r.updated_at).toLocaleDateString('ru-RU')} · Открыть ↗</small>
    </button>)}</div>
    {!loading&&!rows.length&&<p>Постов пока нет. Создайте первый пост или поставьте задачу Dot.</p>}
    {cursor&&<button onClick={async()=>{try{const x=await request('posts?'+new URLSearchParams({search,status:filter,cursor}));setRows(old=>[...old,...x.rows]);setCursor(x.next);}catch(e){setError(e.message);}}}>Показать ещё</button>}
  </section>;
}
function PostLibrary({active,onOpen,onNew,refresh,onClose}) {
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
          {archiveEnabled&&<button onClick={async()=>{try{await request('posts/'+r.id+'/library','POST',{archived:!r.archived});setRows(a=>a.filter(x=>x.id!==r.id));}catch(e){setError(e.message);}}}>
            {r.archived?'Восстановить':'В архив'}</button>}
        </details>
      </div>)}</div>)}
    {!rows.length&&!error&&<small>Постов не найдено</small>}
    {next&&<button onClick={async()=>{try{const x=await request('posts?'+new URLSearchParams({search,status:filter,cursor:next}));setRows(a=>[...a,...x.rows]);setNext(x.next);}catch(e){setError(e.message);}}}>Ещё</button>}
  </aside>;
}
function PostEditor({id:initialId,destinations,templates,themeControl,canManage,onManage,canPartners,onPartners,onDeliverySettings,accessPanel,onBack,onCreated,onOpen,onNew}) {
  const [doc,setDoc]=useState(emptyDocument),[ready,setReady]=useState(!initialId),[saveState,setSaveState]=useState(''),[error,setError]=useState('');
  const [mode,setMode]=useState('visual'),[variant,setVariant]=useState('base'),[preview,setPreview]=useState(null),[busy,setBusy]=useState(false),[suggested,setSuggested]=useState(null);
  const [published,setPublished]=useState(false),[deliveries,setDeliveries]=useState([]),[editingPublished,setEditingPublished]=useState(false);
  const [schedules,setSchedules]=useState([]),[operations,setOperations]=useState([]),[scheduleEdit,setScheduleEdit]=useState(null);
  const [scheduleForm,setScheduleForm]=useState(null);
  const [deliveryConfirmation,setDeliveryConfirmation]=useState(null);
  const [recovery,setRecovery]=useState(null);
  const [conflict,setConflict]=useState(null),[otherTarget,setOtherTarget]=useState(''),[viewTarget,setViewTarget]=useState('');
  const [pendingDelivery,setPendingDelivery]=useState(null);
  const [blockIssues,setBlockIssues]=useState([]);
  const [blockFocus,setBlockFocus]=useState(null);
  const [settingsOpen,setSettingsOpen]=useState(false);
  const [actionAnchor,setActionAnchor]=useState(null);
  const [canvasView,setCanvasView]=useState('edit');
  const [libraryOpen,setLibraryOpen]=useState(false),[sourceDraft,setSourceDraft]=useState(''),[sourceDirty,setSourceDirty]=useState(false);
  const [editorVersion,setEditorVersion]=useState(0);
  const sourceState=useRef({dirty:false,text:'',variant:'base'});
  const recoveryKey=id=>'faber-workspace-recovery:'+ (id||'new');
  function persistLocal(document=state.current.doc){
    const s=state.current;
    const source=sourceState.current;
    try{localStorage.setItem(recoveryKey(s.id),JSON.stringify({revision:s.revision,document,source:source.dirty?source.text:null,
      sourceVariant:source.variant,at:Date.now()}));}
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
      if(!live)return;state.current.revision=row.revision;state.current.workspaceId=row.workspace_id||null;state.current.doc=row.document;state.current.saved=JSON.stringify(row.document);
      setDoc(row.document);setOrigin(row.origin);setSuggested(row.suggested);setPublished(!!row.published);setDeliveries(row.deliveries||[]);
      setSchedules(row.schedules||[]);setOperations(row.operations||[]);
      setViewTarget(row.deliveries?.find(d=>d.status==='sent')?.target||row.document.target);
      setReady(true);setSaveState('Сохранено');
    }).catch(e=>{if(live)setError(e.message);});
    return ()=>{live=false;};
  },[]);
  async function save(force=false) {
    if(sourceState.current.dirty){
      try {setMarkdown(sourceState.current.text,sourceState.current.variant);sourceState.current.dirty=false;setSourceDirty(false);}
      catch(e){setError('Проверьте Markdown. '+e.message);throw e;}
    }
    const s=state.current;
    if(s.conflict)throw Error('Сначала разрешите конфликт версий');
    if(s.queue)return s.queue;
    if(!force&&!s.id&&JSON.stringify(s.doc)===JSON.stringify(emptyDocument()))return null;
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
          setViewTarget(row.target);setPublished(true);setEditingPublished(false);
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
        s.revision=row.revision;s.doc=row.document;s.saved=JSON.stringify(row.document);setDoc(row.document);
      }catch{}
    },4000);
    return ()=>{live=false;clearInterval(timer);};
  },[origin,doc.cover.mode,doc.cover.assetId]);
  async function leave(){try{await save();callbacks.current.onBack();}catch{}}
  function field(key,value){change({...state.current.doc,[key]:value});}
  async function selectTarget(target){
    const s=state.current,workspace=destinations.find(d=>d.id===target)?.workspaceId||null;
    if(s.id&&workspace!==(s.workspaceId||null)){
      if(!target||!window.confirm('Создать копию поста в другом пространстве? Настройки вариантов будут сброшены.'))return;
      await save();
      const {row}=await request('posts','POST',{document:{...s.doc,target,variants:{}},requestKey:crypto.randomUUID()});
      onOpen(row.id);return;
    }
    if(mode==='source'&&!applySource())return;
    field('target',target);
    setVariant('base');
    if(mode==='source')loadSource('base');
  }
  function applyTemplate(id) {
    const template=templates.find(t=>t.id===id)?.data;
    if(!template)return;
    if((state.current.doc.markdown.trim()||sourceState.current.dirty)&&!window.confirm('Заменить текст и оформление выбранным шаблоном?'))return;
    const labels={title:'Заголовок',paragraphs:'Текст поста',action_label:'Подпись ссылки',action_url:'https://example.com',tool_name:'Название инструмента',
      hashtags:template.hashtags||'',signature:template.signature||''};
    let format=template.format||'{title}\n\n{paragraphs}';
    const footer=/(?:\s*\{hashtags\})?(?:\s*\{signature\})?\s*$/.exec(format)?.[0]||'';
    if(footer.includes('{hashtags}')||footer.includes('{signature}'))format=format.slice(0,-footer.length);
    const markdown=format.replace(/\{([a-z][a-z0-9_]*)\}/g,(_,k)=>labels[k]||'['+k+']');
    change({...emptyDocument(),markdown,hashtags:footer.includes('{hashtags}')?template.hashtags||'':'',
      signature:footer.includes('{signature}')?template.signature||'':'',
      target:template.channel?'telegram:'+template.channel:state.current.doc.target,
      cover:{mode:template.cover==='faber'?'faber':'none'}});
    loadSource('base');
    setVariant('base');setEditorVersion(k=>k+1);setMode('visual');setCanvasView('edit');
  }
  const activeBody=variantBody(doc,variant),markdown=activeBody.markdown;
  const publishTarget=doc.target||viewTarget||'base';
  const publishBody=variantBody(doc,publishTarget);
  const publishOverride=variantOverride(doc,publishTarget);
  const draftMatchesTarget=sourceState.current.variant===(publishOverride?(doc.variants[publishTarget]?publishTarget:publishTarget.split(':')[0]):'base');
  const publicationDisabled=busy||!!pendingDelivery||
    (!publishBody.markdown.trim()&&doc.cover.mode==='none'&&!(sourceDirty&&draftMatchesTarget&&sourceDraft.trim()));
  const platforms=[...new Set(destinations.map(d=>d.platform))];
  const platformLabels={telegram:'Telegram',threads:'Threads'};
  function chooseVariant(value){
    if(mode==='source'&&!applySource())return;
    setVariant(value);setPreview(null);
    setBlockIssues([]);setBlockFocus(null);
    if(mode==='source')loadSource(value);
    if(value==='base')return;
    const destination=destinations.find(d=>d.id===value)||destinations.find(d=>d.platform===value);
    if(destination&&doc.target!==destination.id)field('target',destination.id);
  }
  function setMarkdown(value,key) {
    const current=state.current.doc;
    const parsed=importMarkdown(value),next={markdown:exportMarkdown(parsed),blockDocument:parsed};
    change(key==='base'?{...current,...next}:{...current,variants:{...current.variants,[key]:{...variantOverride(current,key),...next}}});
  }
  function setBlocks(blockDocument) {
    const current=state.current.doc,next={blockDocument,markdown:exportMarkdown(blockDocument)};
    const stored=variantOverride(current,variant);
    change(variant==='base'?{...current,...next}:{...current,variants:{...current.variants,[variant]:{...stored,...next}}});
  }
  function loadSource(key){
    const body=variantBody(state.current.doc,key);
    const text=body.blockDocument?exportMarkdown(body.blockDocument):body.markdown;
    sourceState.current={dirty:false,text,variant:key};setSourceDraft(text);setSourceDirty(false);
  }
  function enterSource(){
    loadSource(variant);setMode('source');setCanvasView('edit');
  }
  function applySource(){
    try {
      const source=sourceState.current;
      if(source.dirty){setMarkdown(source.text,source.variant);source.dirty=false;setSourceDirty(false);setEditorVersion(k=>k+1);}
      setError('');return true;
    }
    catch(e){setError('Проверьте Markdown. '+e.message);return false;}
  }
  const footerEnabled=(activeBody.includeFooter??doc.includeFooter)!==false;
  function insertFooter(){
    if(mode==='source'&&!applySource())return;
    const current=state.current.doc,body=variantBody(current,variant);
    const parsed=body.blockDocument||importMarkdown(body.markdown);
    const next={version:2,blocks:[...parsed.blocks,{id:crypto.randomUUID(),type:'footer',
      text:importMarkdown([current.hashtags,current.signature].filter(x=>x?.trim()).join('\n\n')).blocks
        .map(b=>b.text||'').flatMap((t,i)=>i?['\n',t]:[t])}]};
    setBlocks(next);
    setEditorVersion(k=>k+1);
    if(variant==='base')change({...state.current.doc,includeFooter:false});
    else change({...state.current.doc,variants:{...state.current.doc.variants,[variant]:{...state.current.doc.variants[variant],includeFooter:false}}});
    if(mode==='source')loadSource(variant);
  }
  function showVisual(){
    if(mode==='source'&&!applySource())return;
    try{if(mode!=='source'&&!activeBody.blockDocument)importMarkdown(markdown);setError('');setMode('visual');}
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
    const target=preview.target,document=state.current.doc;
    const platform=target.split(':')[0];
    const version=document.variants[target]?target:document.variants[platform]?platform:'base';
    setBlockIssues(preview.plan.blockErrors||[]);
    setBlockFocus(blockId);
    setVariant(version);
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
    s.revision=remote.revision;s.saved=JSON.stringify(remote.document);s.conflict=null;
    setConflict(null);setError('');
    if(useServer){
      s.doc=remote.document;setDoc(remote.document);setSaveState('Сохранено');setEditorVersion(k=>k+1);
      loadSource(variant);
      try {localStorage.removeItem(recoveryKey(s.id));} catch {}
    }
    else {setSaveState('Изменено');save(true).catch(()=>{});}
  }
  function startOther(){
    if(!otherTarget)return;
    if(mode==='source'&&!applySource())return;
    const current=state.current.doc;
    change({...current,target:otherTarget,variants:{...current.variants,[otherTarget]:
      current.variants[otherTarget]||{markdown:current.variants[otherTarget.split(':')[0]]?.markdown??current.markdown,
        blockDocument:current.variants[otherTarget.split(':')[0]]?.blockDocument??current.blockDocument,includeFooter:true}}});
    setVariant(otherTarget);setEditingPublished(true);
    if(mode==='source')loadSource(otherTarget);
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
  if(!ready)return <section>{error?<p role="alert">{error}</p>:'Открываем пост…'} <button onClick={onBack}>← Посты</button></section>;
  return <section className="post-editor post-editor-fullscreen workspace-editor-shell">
    {libraryOpen&&<PostLibrary active={state.current.id} refresh={saveState} onClose={()=>setLibraryOpen(false)}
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
        </div>
      </EditorPopover>}
    </div>
    {error&&!preview&&!scheduleForm&&!deliveryConfirmation&&<p role="alert" className="error">{error}</p>}
    {recovery&&<div className="panel" role="alert"><h3>Найдена локальная копия</h3>
      <p>Изменения от {new Date(recovery.at).toLocaleString('ru-RU')}.</p>
      <button onClick={()=>{
        const s=state.current;s.doc=recovery.document;setDoc(recovery.document);
        if(typeof recovery.source==='string'){
          const recoveredVariant=recovery.sourceVariant||'base';
          sourceState.current={dirty:true,text:recovery.source,variant:recoveredVariant};
          setVariant(recoveredVariant);setSourceDraft(recovery.source);setSourceDirty(true);setMode('source');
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
        state.current.doc=row.document;state.current.saved=JSON.stringify(row.document);state.current.revision=row.revision;
        setDoc(row.document);setSuggested(null);setEditorVersion(k=>k+1);
        if(mode==='source')loadSource(variant);
      }))}</div>}
    <div className="post-editor-grid"><div className="post-writing">
      <div className="post-editor-tools">
        {!editingPublished&&<select aria-label="Применить шаблон" value="" onChange={e=>applyTemplate(e.target.value)}>
          <option value="">Шаблон ▾</option>{templates.map(t=><option key={t.id} value={t.id}>{t.data.name}</option>)}
        </select>}
        {!editingPublished&&<select aria-label="Версия текста" value={variant} onChange={e=>chooseVariant(e.target.value)}>
          <option value="base">Основной текст</option>
          {platforms.map(p=><option key={p} value={p}>Версия {platformLabels[p]||p}</option>)}
          {destinations.map(d=><option key={d.id} value={d.id}>Для канала {d.label}</option>)}</select>
        }
        <button className={mode==='visual'&&canvasView==='edit'?'active':''} onClick={()=>{setCanvasView('edit');showVisual();}}>Визуально</button>
        <button className={mode==='source'&&canvasView==='edit'?'active':''} onClick={()=>{if(mode!=='source')enterSource();else setCanvasView('edit');}}>Markdown</button>
        <button className={canvasView==='preview'?'active':''} onClick={()=>{if(mode==='source'&&!applySource())return;setCanvasView('preview');}}>Вид в Telegram</button>
      </div>
      {canvasView==='edit'&&<div className="post-canvas">
      {doc.cover.mode!=='none'&&doc.cover.assetId&&!doc.cover.below&&<button type="button" className="canvas-cover" onClick={()=>setSettingsOpen(true)} title="Настроить обложку"><img src={apiRoot+'media/'+doc.cover.assetId} alt="Обложка поста"/><span>Изменить обложку</span></button>}
      {mode==='visual'?<RichEditor key={variant+':'+editorVersion} markdown={markdown}
        blockDocument={activeBody.blockDocument}
        onChange={setBlocks} upload={upload} workspaceId={destinations.find(d=>d.id===doc.target)?.workspaceId||null}
        canConvert={canManage||canPartners} onSettings={()=>setSettingsOpen(true)}
        blockIssues={blockIssues} focusedBlock={blockFocus}/>:
        <><MarkdownEditor key={variant+':'+editorVersion} value={sourceDraft} onChange={text=>{
          sourceState.current={dirty:true,text,variant};setSourceDraft(text);setSourceDirty(true);setSaveState('Изменено');persistLocal();
          clearTimeout(timer.current);if(!state.current.conflict)timer.current=setTimeout(()=>save().catch(()=>{}),800);
        }}/>{sourceDirty&&<button onClick={applySource}>Применить Markdown</button>}</>}
      {mode==='source'&&footerEnabled&&(doc.hashtags||doc.signature)&&<div className="panel">
        <small>Автоматический подвал</small><pre>{[doc.hashtags,doc.signature].filter(Boolean).join('\n\n')}</pre>
        {button('Вставить в текст',async()=>insertFooter())}
      </div>}
      {!editingPublished&&variant!=='base'&&doc.variants[variant]&&button('Использовать основной текст',async()=>{
        if(mode==='source'&&!applySource())return;
        const variants={...state.current.doc.variants};delete variants[variant];field('variants',variants);setVariant('base');
        if(mode==='source')loadSource('base');
      })}
      {footerEnabled&&(doc.hashtags||doc.signature)&&mode==='visual'&&<div className="canvas-footer"><small>Подпись и хэштеги · <button type="button" onClick={()=>setSettingsOpen(true)}>Настроить</button></small><pre>{[doc.hashtags,doc.signature].filter(Boolean).join('\n\n')}</pre>{button('Вставить в текст',async()=>insertFooter())}</div>}
      {doc.cover.mode!=='none'&&doc.cover.assetId&&doc.cover.below&&<button type="button" className="canvas-cover" onClick={()=>setSettingsOpen(true)}><img src={apiRoot+'media/'+doc.cover.assetId} alt="Обложка поста"/><span>Изменить обложку</span></button>}
      {doc.buttons.length>0&&<div className="canvas-buttons">{doc.buttons.map((b,i)=><button type="button" key={i} onClick={()=>setSettingsOpen(true)}>{b.text||'Кнопка'} ↗</button>)}</div>}
      </div>}
      {canvasView==='preview'&&!preview&&<PostPreview document={doc} target={editingPublished?doc.target:variant==='base'?doc.target:variant} channelLabel={destinations.find(d=>d.id===doc.target)?.label}/>}
    </div></div>
    </main>
    <div className={'post-drawer-layer '+(settingsOpen?'is-open':'')} aria-hidden={!settingsOpen} inert={!settingsOpen}>
      <button className="post-drawer-backdrop" aria-label="Закрыть настройки" onClick={()=>setSettingsOpen(false)}/>
      <aside id="post-settings-drawer" className="post-drawer" aria-label="Настройки поста">
        <div className="post-drawer-head"><div><small>FABER LAB / ПОСТ</small><h2>Настройки</h2></div><button type="button" aria-label="Закрыть панель" onClick={()=>setSettingsOpen(false)}>✕</button></div>
      <div className="post-options">
        {variant==='base'&&<label className="check"><input type="checkbox" checked={doc.includeFooter!==false}
          onChange={e=>field('includeFooter',e.target.checked)}/>Добавлять подпись и хэштеги</label>}
        {variant!=='base'&&<label className="check"><input type="checkbox" checked={footerEnabled}
          onChange={e=>field('variants',{...doc.variants,[variant]:{markdown,blockDocument:activeBody.blockDocument,...variantOverride(doc,variant),includeFooter:e.target.checked}})}/>Добавлять подпись и хэштеги</label>}
        {!editingPublished&&<label>Канал<select aria-label="Канал" value={doc.target} onChange={e=>{const target=e.target.value;act(()=>selectTarget(target));}}><option value="">Выберите площадку</option>
          {destinations.map(d=><option key={d.id} value={d.id}>{d.label}</option>)}</select></label>
        }
        <label>Хэштеги<input value={doc.hashtags} onChange={e=>field('hashtags',e.target.value)}/></label>
        <label>Подпись<textarea value={doc.signature} onChange={e=>field('signature',e.target.value)}/></label>
        <label>Обложка<select aria-label="Обложка" value={doc.cover.mode} onChange={e=>field('cover',{...doc.cover,mode:e.target.value,assetId:null,screenshotId:null})}>
          <option value="none">Без обложки</option><option value="upload">Загрузить фото</option><option value="faber">Шаблон Faber Lab</option></select></label>
        {doc.cover.mode!=='none'&&<>
          <FilePicker key={doc.cover.mode} title={doc.cover.mode==='faber'?'Скриншот для шаблона':'Обложка поста'}
            action={doc.cover.mode==='faber'?'Выбрать скриншот':'Выбрать фото'} accept="image/png,image/jpeg,image/webp"
            attached={!!(doc.cover.mode==='faber'?doc.cover.screenshotId:doc.cover.assetId)} onFile={f=>act(async()=>{
            const media=await upload(f);field('cover',doc.cover.mode==='faber'?{...doc.cover,screenshotId:media.id,assetId:null}:{...doc.cover,assetId:media.id});
          })}/>
          {doc.cover.mode==='faber'&&<>
            <label>Заголовок обложки<input value={doc.cover.title||''} onChange={e=>field('cover',{...doc.cover,title:e.target.value,assetId:null})}/></label>
            <label>Название инструмента<input value={doc.cover.toolName||''} onChange={e=>field('cover',{...doc.cover,toolName:e.target.value,assetId:null})}/></label>
            {button('Собрать обложку',async()=>{const m=await request('cover','POST',{title:doc.cover.title,toolName:doc.cover.toolName||'',assetId:doc.cover.screenshotId});field('cover',{...doc.cover,assetId:m.id});})}
            {origin==='dot'&&state.current.id&&!doc.cover.assetId&&button('Повторить подготовку обложки Dot',async()=>{
              await request('posts/'+state.current.id+'/cover-retry','POST',{});setSaveState('Подготовка обложки запущена');
            })}
          </>}
          {doc.cover.assetId&&<img className="cover-thumb" src={apiRoot+'media/'+doc.cover.assetId} alt="Обложка"/>}
          <label className="check"><input type="checkbox" checked={!!doc.cover.spoiler} onChange={e=>field('cover',{...doc.cover,spoiler:e.target.checked})}/>Спойлер для фото</label>
          <label className="check"><input type="checkbox" checked={!!doc.cover.below} onChange={e=>field('cover',{...doc.cover,below:e.target.checked})}/>Обложка под текстом</label>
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
      </div></aside></div>
    {preview&&<div role="dialog" aria-modal="true" aria-label="Проверка публикации" className="publish-dialog"><div className="panel publication-review">
      <h3>Проверка публикации</h3>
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
      <button onClick={()=>setPreview(null)}>← Назад</button>
      {preview.testAvailable&&button('Проверить в Telegram',async()=>{
        if(!window.confirm('Отправить копию в настроенный тестовый канал?'))return;
        const s=state.current;
        await request('posts/'+s.id+'/test','POST',{revision:s.revision,target:preview.target,planHash:preview.planHash});
        setSaveState('Тестовая копия отправлена');
      })}
      {!preview.existingDelivery&&<button disabled={busy||!!preview.plan.errors.length} onClick={()=>openSchedule()}>Запланировать</button>}
      <button disabled={busy||!!preview.plan.errors.length} onClick={()=>act(publish)}>{preview.existingDelivery?'Обновить публикацию':'Подтвердить публикацию'}</button>
    </div></div>}
    {scheduleForm&&<div role="dialog" aria-modal="true" aria-label="Расписание публикации" className="publish-dialog"><div className="panel">
      <h3>{scheduleEdit?'Перенести публикацию':'Запланировать публикацию'}</h3>
      <label>Дата и время<input type="datetime-local" value={scheduleForm.date} onChange={e=>setScheduleForm({...scheduleForm,date:e.target.value})}/></label>
      <label>Часовой пояс<input value={scheduleForm.zone} onChange={e=>setScheduleForm({...scheduleForm,zone:e.target.value})}/></label>
      <p>Будет отправлена сохранённая версия {state.current.revision}.</p>
      {error&&<p role="alert" className="error">{error}</p>}
      {button('Сохранить расписание',saveSchedule)} <button onClick={()=>{setScheduleForm(null);setScheduleEdit(null);}}>Отмена</button>
    </div></div>}
    {deliveryConfirmation&&<div role="dialog" aria-modal="true" aria-label="Проверка отправки" className="publish-dialog"><div className="panel">
      <h3>Проверка отправки</h3>
      <p>{deliveryConfirmation.sent?'Откройте канал и укажите ссылку на сообщение или его ID.':'Убедитесь, что сообщения нет в канале. После подтверждения можно будет отправить пост снова.'}</p>
      {deliveryConfirmation.sent&&<label>Ссылка или ID сообщения<input autoFocus value={deliveryConfirmation.reference}
        placeholder="https://t.me/…" onChange={e=>setDeliveryConfirmation({...deliveryConfirmation,reference:e.target.value})}/></label>}
      {error&&<p role="alert" className="error">{error}</p>}
      {button('Подтвердить',()=>resolveDelivery(deliveryConfirmation.delivery,deliveryConfirmation.sent,deliveryConfirmation.reference))}
      <button onClick={()=>{setDeliveryConfirmation(null);setError('');}}>Отмена</button>
    </div></div>}
    {accessPanel}
  </section>;
}
