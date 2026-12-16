'use client';
import { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { emptyDocument, compileDocument } from '../../lib/post-document.mjs';
import PostPreview from './post-preview';
import './workspace-posts.css';
const RichEditor=dynamic(()=>import('./post-rich-editor'),{ssr:false,loading:()=> <p>Загружаем редактор…</p>});
const apiRoot='/api/workspace/v1/';
async function request(path,method='GET',body,headers={}) {
  const r=await fetch(apiRoot+path,{method,headers:{...(body&&!(body instanceof FormData)?{'Content-Type':'application/json'}:{}),...headers},
    body:body?(body instanceof FormData?body:JSON.stringify(body)):undefined,cache:'no-store'});
  const data=await r.json();
  if (!r.ok) {const e=Error(data.error||'Ошибка запроса');e.status=r.status;throw e;}
  return data;
}
async function upload(file) {
  const form=new FormData();form.set('file',file);return request('media','POST',form);
}
const title=doc=>doc.markdown.split('\n').find(x=>x.trim())?.replace(/^[#*\s]+/,'').slice(0,100)||'Без названия';
function setUrl(id,replace=false) {
  const url=new URL(location.href);
  url.pathname=id?'/dot/posts/'+encodeURIComponent(id):'/dot';
  url.searchParams.delete('post');
  history[replace?'replaceState':'pushState']({},'',url);
}
function currentPost() {
  const url=new URL(location.href);
  return /^\/dot\/posts\/([^/]+)\/?$/.exec(url.pathname)?.[1]||url.searchParams.get('post');
}
export default function WorkspacePosts({templates=[]}) {
  const [id,setId]=useState(null),[creating,setCreating]=useState(false),[loaded,setLoaded]=useState(false),[editorKey,setEditorKey]=useState(0);
  const [rows,setRows]=useState([]),[cursor,setCursor]=useState(null),[search,setSearch]=useState(''),[filter,setFilter]=useState('all');
  const [destinations,setDestinations]=useState([]),[error,setError]=useState(''),[loading,setLoading]=useState(false);
  useEffect(()=>{
    const sync=()=>{setId(currentPost());setCreating(false);setEditorKey(k=>k+1);};
    sync();setLoaded(true);window.addEventListener('popstate',sync);
    request('destinations').then(x=>setDestinations(x.rows)).catch(e=>setError(e.message));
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
  function back(){setId(null);setCreating(false);setUrl(null);}
  if(id||creating) return <PostEditor key={editorKey} id={id} destinations={destinations}
    templates={templates} onBack={back} onCreated={newId=>{setId(newId);setCreating(false);setUrl(newId,true);}}
    onOpen={newId=>{setId(newId);setCreating(false);setEditorKey(k=>k+1);setUrl(newId);}}/>;
  return <section className="workspace-posts">
    <div className="section-head"><div><small>FABER LAB / КОНТЕНТ</small><h2>Посты.</h2><p>Редактор, обложки и публикации.</p></div>
      <button className="primary-action" onClick={()=>setCreating(true)}>＋ Новый пост</button></div>
    <PublicationSettings destinations={destinations}/>
    {error&&<p role="alert" className="error">{error}</p>}
    <div className="filters"><input aria-label="Поиск постов" placeholder="Поиск по тексту…" value={search} onChange={e=>setSearch(e.target.value)}/>
      <select aria-label="Статус поста" value={filter} onChange={e=>setFilter(e.target.value)}>
        <option value="all">Все</option><option value="draft">Черновики</option><option value="published">Опубликованные</option>
      </select></div>
    <div className="result-grid">{rows.map(r=><button className="result-card" key={r.id} onClick={()=>{setId(r.id);setUrl(r.id);}}>
      {r.document.cover?.mode!=='none'&&<img className="post-thumbnail" loading="lazy"
        src={r.document.cover.assetId?apiRoot+'media/'+r.document.cover.assetId:apiRoot+'posts/'+r.id+'/thumbnail'}
        onError={e=>{e.currentTarget.style.display='none';}} alt=""/>}
      <span className={'status '+(r.published?'done':'review')}>{r.published?'Опубликовано':'Черновик'}</span>
      <h3>{title(r.document)}</h3><small>{r.origin==='dot'?'Dot · ':''}{new Date(r.updated_at).toLocaleDateString('ru-RU')} · Открыть ↗</small>
    </button>)}</div>
    {!loading&&!rows.length&&<p>Постов пока нет. Создайте первый пост или поставьте задачу Dot.</p>}
    {cursor&&<button onClick={async()=>{try{const x=await request('posts?'+new URLSearchParams({search,status:filter,cursor}));setRows(old=>[...old,...x.rows]);setCursor(x.next);}catch(e){setError(e.message);}}}>Показать ещё</button>}
  </section>;
}
function PublicationSettings({destinations}) {
  const [config,setConfig]=useState(null),[channel,setChannel]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  useEffect(()=>{request('publication-settings').then(x=>{setConfig(x);setChannel(x.testChannel);}).catch(e=>setError(e.message));},[]);
  async function save(enabled) {
    setBusy(true);setError('');
    try {const x=await request('publication-settings','POST',{testChannel:channel,richEnabled:enabled});setConfig(x);}
    catch(e){setError(e.message);}finally{setBusy(false);}
  }
  return <details className="post-publication-settings"><summary>Настройки публикации</summary>
    {error&&<p role="alert">{error}</p>}
    <label>Приватный тестовый канал<select value={channel} onChange={e=>setChannel(e.target.value)}>
      <option value="">Не выбран</option>
      {destinations.filter(d=>d.platform==='telegram').map(d=><option key={d.id} value={d.id.slice(9)}>{d.label}</option>)}
    </select></label>
    <button disabled={busy||!config} onClick={()=>save(channel===config?.testChannel&&!!config?.richEnabled)}>Сохранить канал</button>
    <p>{config?.testedAt?'Тест Rich Messages выполнен '+new Date(config.testedAt).toLocaleString('ru-RU'):'Для Rich Messages отправьте тестовую копию из предпросмотра.'}</p>
    <button disabled={busy||!config||(!config.richEnabled&&(!config.testedAt||channel!==config.testChannel))}
      onClick={()=>{if(config.richEnabled||window.confirm('Вы проверили тестовую публикацию в Telegram?'))save(!config.richEnabled);}}>
      {config?.richEnabled?'Выключить Rich Messages':'Включить Rich Messages'}
    </button>
  </details>;
}
function PostEditor({id:initialId,destinations,templates,onBack,onCreated,onOpen}) {
  const [doc,setDoc]=useState(emptyDocument),[ready,setReady]=useState(!initialId),[saveState,setSaveState]=useState(''),[error,setError]=useState('');
  const [mode,setMode]=useState('visual'),[variant,setVariant]=useState('base'),[preview,setPreview]=useState(null),[busy,setBusy]=useState(false),[suggested,setSuggested]=useState(null);
  const [published,setPublished]=useState(false),[deliveries,setDeliveries]=useState([]),[editingPublished,setEditingPublished]=useState(false);
  const [conflict,setConflict]=useState(null),[otherTarget,setOtherTarget]=useState(''),[viewTarget,setViewTarget]=useState('');
  const [pendingDelivery,setPendingDelivery]=useState(null);
  const [settingsOpen,setSettingsOpen]=useState(false);
  const [canvasView,setCanvasView]=useState('edit');
  const [origin,setOrigin]=useState('manual');
  const state=useRef({id:initialId,revision:0,doc:emptyDocument(),saved:'',key:crypto.randomUUID(),queue:null});
  const callbacks=useRef({onCreated,onBack});callbacks.current={onCreated,onBack};
  const timer=useRef(null);
  useEffect(()=>{
    const key=e=>{if(e.key==='Escape')setSettingsOpen(false);};
    window.addEventListener('keydown',key);
    return ()=>window.removeEventListener('keydown',key);
  },[]);
  useEffect(()=>{
    if(!initialId)return;
    let live=true;
    request('posts/'+initialId).then(({row})=>{
      if(!live)return;state.current.revision=row.revision;state.current.doc=row.document;state.current.saved=JSON.stringify(row.document);
      setDoc(row.document);setOrigin(row.origin);setSuggested(row.suggested);setPublished(!!row.published);setDeliveries(row.deliveries||[]);
      setViewTarget(row.deliveries?.find(d=>d.status==='sent')?.target||row.document.target);
      setReady(true);setSaveState('Сохранено');
    }).catch(e=>{if(live)setError(e.message);});
    return ()=>{live=false;};
  },[]);
  async function save(force=false) {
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
          s.id=row.id;s.revision=row.revision;s.saved=snapshot;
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
    state.current.doc=next;setDoc(next);setPreview(null);setSaveState('Изменено');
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
  function applyTemplate(id) {
    const template=templates.find(t=>t.id===id)?.data;
    if(!template)return;
    if(state.current.doc.markdown.trim()&&!window.confirm('Заменить текст и оформление выбранным шаблоном?'))return;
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
    setVariant('base');setMode('source');
  }
  const markdown=variant==='base'?doc.markdown:doc.variants[variant]?.markdown??doc.markdown;
  const platforms=[...new Set(destinations.map(d=>d.platform))];
  const platformLabels={telegram:'Telegram',threads:'Threads'};
  function chooseVariant(value){
    setVariant(value);setPreview(null);
    if(value==='base')return;
    const destination=destinations.find(d=>d.id===value)||destinations.find(d=>d.platform===value);
    if(destination&&doc.target!==destination.id)field('target',destination.id);
  }
  function setMarkdown(value) {
    const current=state.current.doc;
    change(variant==='base'?{...current,markdown:value}:{...current,variants:{...current.variants,[variant]:{...current.variants[variant],markdown:value}}});
  }
  const footerEnabled=(variant==='base'?doc.includeFooter:doc.variants[variant]?.includeFooter??doc.includeFooter)!==false;
  function insertFooter(){
    const current=state.current.doc,body=variant==='base'?current.markdown:current.variants[variant]?.markdown??current.markdown;
    const markdown=[body,current.hashtags,current.signature].filter(x=>x?.trim()).join('\n\n');
    change(variant==='base'?{...current,markdown,includeFooter:false}:{...current,
      variants:{...current.variants,[variant]:{...current.variants[variant],markdown,includeFooter:false}}});
  }
  function showVisual(){
    try{compileDocument({...emptyDocument(),markdown});setError('');setMode('visual');}
    catch(e){setError('Исправьте разметку перед переходом в визуальный режим. '+e.message);}
  }
  async function act(fn){setBusy(true);setError('');try{await fn();}catch(e){setError(e.message);}finally{setBusy(false);}}
  async function check(){
    const saved=await save(true); if(!saved?.id)throw Error('Сначала сохраните пост');
    const target=state.current.doc.target;
    if(!target)throw Error('Выберите канал публикации');
    const view=await request('posts/'+saved.id+'/preview','POST',{revision:saved.revision,target});setPreview(view);
  }
  async function publish(){
    if(!preview)return;
    const saved=await save(true);
    if(saved.revision!==preview.revision)throw Error('Пост изменился. Откройте предпросмотр снова');
    const result=await request('posts/'+saved.id+'/publish','POST',{revision:saved.revision,target:preview.target,planHash:preview.planHash},
      {'Idempotency-Key':crypto.randomUUID()});
    setPendingDelivery({id:result.delivery_id||result.id});setPreview(null);setSaveState('Публикация в очереди');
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
    if(useServer){s.doc=remote.document;setDoc(remote.document);setSaveState('Сохранено');}
    else {setSaveState('Изменено');save(true).catch(()=>{});}
  }
  function startOther(){
    if(!otherTarget)return;
    const current=state.current.doc;
    change({...current,target:otherTarget,variants:{...current.variants,[otherTarget]:
      current.variants[otherTarget]||{markdown:current.variants[otherTarget.split(':')[0]]?.markdown??current.markdown,includeFooter:true}}});
    setVariant(otherTarget);setEditingPublished(true);
  }
  async function resolveDelivery(delivery,sent) {
    const reference=sent?window.prompt('Укажите ссылку или ID публикации',''): '';
    if(sent&&reference===null)return;
    if(!sent&&!window.confirm('Вы проверили канал и публикации там нет?'))return;
    const s=state.current;
    await request('posts/'+s.id+'/deliveries/'+delivery.id,'POST',{sent,reference});
    await check();
  }
  function button(label,fn){return <button type="button" disabled={busy} onClick={()=>act(fn)}>{label}</button>;}
  if(!ready)return <section>{error?<p role="alert">{error}</p>:'Открываем пост…'} <button onClick={onBack}>← Посты</button></section>;
  if(published&&!editingPublished)return <section className="post-editor">
    <div className="post-editor-head"><button onClick={()=>act(leave)}>← Посты</button><span>Опубликовано</span>
      {button('Создать копию',copyPost)}</div>
    <div className="panel"><h3>Публикации</h3>{deliveries.filter(d=>d.status==='sent').map(d=>
      <p key={d.id}>{destinations.find(x=>x.id===d.target)?.label||d.target} · {d.external_id||'Опубликовано'}</p>)}
      <label>Посмотреть версию <select value={viewTarget} onChange={e=>setViewTarget(e.target.value)}>
        {deliveries.filter(d=>d.status==='sent').map(d=><option key={d.id} value={d.target}>{destinations.find(x=>x.id===d.target)?.label||d.target}</option>)}
      </select></label>
      <label>Другое назначение <select value={otherTarget} onChange={e=>setOtherTarget(e.target.value)}>
        <option value="">Выберите площадку</option>
        {destinations.filter(d=>!deliveries.some(x=>x.target===d.id&&['sent','sending','unknown'].includes(x.status)))
          .map(d=><option key={d.id} value={d.id}>{d.label}</option>)}
      </select></label>
      <button disabled={!otherTarget||busy} onClick={startOther}>Подготовить вариант</button>
    </div>
    {error&&<p role="alert">{error}</p>}
    <PostPreview document={deliveries.find(d=>d.target===viewTarget&&d.status==='sent')?.document||doc} target={viewTarget} channelLabel={destinations.find(d=>d.id===viewTarget)?.label}/>
  </section>;
  return <section className="post-editor post-editor-fullscreen">
    <div className="post-editor-head"><button onClick={()=>act(leave)}>← Посты</button><span role="status">{saveState||'Новый черновик'}</span>
      <div className="post-head-actions"><button type="button" aria-expanded={settingsOpen} aria-controls="post-settings-drawer" onClick={()=>setSettingsOpen(true)}>⚙ Настройки поста</button>
      {button('Сохранить',()=>save(true))}<button className="primary-action" disabled={busy||!!pendingDelivery} onClick={()=>act(check)}>Проверить и опубликовать</button></div></div>
    {error&&<p role="alert" className="error">{error}</p>}
    {pendingDelivery&&<p role="status">Публикация в очереди. Можно закрыть страницу.</p>}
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
        state.current.doc=row.document;state.current.saved=JSON.stringify(row.document);state.current.revision=row.revision;setDoc(row.document);setSuggested(null);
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
        <button className={mode==='source'&&canvasView==='edit'?'active':''} onClick={()=>{setCanvasView('edit');setMode('source');}}>Markdown</button>
        <button className={canvasView==='preview'?'active':''} onClick={()=>setCanvasView('preview')}>Предпросмотр</button>
      </div>
      {canvasView==='edit'&&<div className="post-canvas">
      {doc.cover.mode!=='none'&&doc.cover.assetId&&!doc.cover.below&&<button type="button" className="canvas-cover" onClick={()=>setSettingsOpen(true)} title="Настроить обложку"><img src={apiRoot+'media/'+doc.cover.assetId} alt="Обложка поста"/><span>Изменить обложку</span></button>}
      {mode==='visual'?<RichEditor key={variant} markdown={markdown} onChange={setMarkdown} upload={upload}/>:
        <textarea className="markdown-source" aria-label="Markdown" value={markdown} onChange={e=>setMarkdown(e.target.value)}/>}
      {mode==='source'&&footerEnabled&&(doc.hashtags||doc.signature)&&<div className="panel">
        <small>Автоматический подвал</small><pre>{[doc.hashtags,doc.signature].filter(Boolean).join('\n\n')}</pre>
        {button('Вставить в текст',async()=>insertFooter())}
      </div>}
      {!editingPublished&&variant!=='base'&&doc.variants[variant]&&button('Использовать основной текст',async()=>{
        const variants={...doc.variants};delete variants[variant];field('variants',variants);setVariant('base');
      })}
      {footerEnabled&&(doc.hashtags||doc.signature)&&mode==='visual'&&<div className="canvas-footer"><small>Подпись и хэштеги · <button type="button" onClick={()=>setSettingsOpen(true)}>Настроить</button></small><pre>{[doc.hashtags,doc.signature].filter(Boolean).join('\n\n')}</pre></div>}
      {doc.cover.mode!=='none'&&doc.cover.assetId&&doc.cover.below&&<button type="button" className="canvas-cover" onClick={()=>setSettingsOpen(true)}><img src={apiRoot+'media/'+doc.cover.assetId} alt="Обложка поста"/><span>Изменить обложку</span></button>}
      {doc.buttons.length>0&&<div className="canvas-buttons">{doc.buttons.map((b,i)=><button type="button" key={i} onClick={()=>setSettingsOpen(true)}>{b.text||'Кнопка'} ↗</button>)}</div>}
      </div>}
      {canvasView==='preview'&&<PostPreview document={doc} target={editingPublished?doc.target:variant==='base'?doc.target:variant} channelLabel={destinations.find(d=>d.id===doc.target)?.label}/>}
    </div></div>
    <div className={'post-drawer-layer '+(settingsOpen?'is-open':'')} aria-hidden={!settingsOpen} inert={!settingsOpen}>
      <button className="post-drawer-backdrop" aria-label="Закрыть настройки" onClick={()=>setSettingsOpen(false)}/>
      <aside id="post-settings-drawer" className="post-drawer" aria-label="Настройки поста">
        <div className="post-drawer-head"><div><small>FABER LAB / ПОСТ</small><h2>Настройки</h2></div><button type="button" aria-label="Закрыть панель" onClick={()=>setSettingsOpen(false)}>✕</button></div>
      <div className="post-options">
        {variant==='base'&&<label className="check"><input type="checkbox" checked={doc.includeFooter!==false}
          onChange={e=>field('includeFooter',e.target.checked)}/>Добавлять подпись и хэштеги</label>}
        {variant!=='base'&&<label className="check"><input type="checkbox" checked={footerEnabled}
          onChange={e=>field('variants',{...doc.variants,[variant]:{markdown,...doc.variants[variant],includeFooter:e.target.checked}})}/>Добавлять подпись и хэштеги</label>}
        {!editingPublished&&<label>Канал<select aria-label="Канал" value={doc.target} onChange={e=>{field('target',e.target.value);setVariant('base');}}><option value="">Выберите площадку</option>
          {destinations.map(d=><option key={d.id} value={d.id}>{d.label}</option>)}</select></label>
        }
        <label>Хэштеги<input value={doc.hashtags} onChange={e=>field('hashtags',e.target.value)}/></label>
        <label>Подпись<textarea value={doc.signature} onChange={e=>field('signature',e.target.value)}/></label>
        <label>Обложка<select value={doc.cover.mode} onChange={e=>field('cover',{mode:e.target.value})}>
          <option value="none">Без обложки</option><option value="upload">Загрузить фото</option><option value="faber">Шаблон Faber Lab</option></select></label>
        {doc.cover.mode!=='none'&&<>
          <label>{doc.cover.mode==='faber'?'Скриншот для шаблона':'Файл обложки'}<input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>{const f=e.target.files[0];if(f)act(async()=>{
            const media=await upload(f);field('cover',doc.cover.mode==='faber'?{...doc.cover,screenshotId:media.id,assetId:null}:{...doc.cover,assetId:media.id});
          });}}/></label>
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
    {preview&&<div role="dialog" aria-modal="true" className="publish-dialog"><div className="panel"><h3>Проверка публикации</h3>
      <p>{destinations.find(d=>d.id===preview.target)?.label||preview.target} · {preview.plan.method}</p>
      <pre>{preview.plan.text||preview.markdown}</pre>
      {[...preview.plan.errors,...preview.plan.warnings].map((w,i)=><p key={i}>{w}</p>)}
      {(preview.deliveries||[]).map(d=><div className="connection" key={d.id}>
        <small>{d.target} · {d.status==='sent'?'Опубликовано':d.status==='unknown'?'Нужна проверка':d.status==='sending'?'Отправляется':'Отклонено'}</small>
        {d.external_id&&<p>ID {d.external_id}</p>}
        {d.status==='unknown'&&<>{button('Уже опубликовано',()=>resolveDelivery(d,true))}
          {button('Проверил, не отправлено',()=>resolveDelivery(d,false))}</>}
      </div>)}
      <button onClick={()=>setPreview(null)}>← Назад</button>
      {preview.testAvailable&&button('Проверить в Telegram',async()=>{
        if(!window.confirm('Отправить копию в настроенный тестовый канал?'))return;
        const s=state.current;
        await request('posts/'+s.id+'/test','POST',{revision:s.revision,target:preview.target,planHash:preview.planHash});
        setSaveState('Тестовая копия отправлена');
      })}
      <button disabled={busy||!!preview.plan.errors.length} onClick={()=>act(publish)}>Подтвердить публикацию</button>
    </div></div>}
  </section>;
}
