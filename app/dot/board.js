'use client';
import { useEffect, useState } from 'react';
import WorkspaceSettings from './workspace-settings';
import TaskScreenshot from './task-screenshot';
import ResultDetail from './result-detail';
import { taskStatusNames as names } from '../../lib/task-status.mjs';
import WorkspacePosts from './workspace-posts';
import WorkspaceLeads from './workspace-leads';
import {LeadTaskDialog,leadApi} from './workspace-lead-task';
import {DotTaskDialog,DotHandoffDialog} from './dot-task-dialog';
import { resultExample } from '../../lib/dot-example';
import { useWorkspaceTheme } from './workspace-theme';
import './board.css';
import './workspace-ui.css';
import './workspace-login.css';
import RemoveCardDialog from './remove-card-dialog';
import EditorIcon from './editor-icon';
export default function Board() {
  const themeControl=useWorkspaceTheme();
  const [role,setRole] = useState(null), [password,setPassword] = useState(''), [rows,setRows] = useState([]), [channels,setChannels] = useState([]);
  const [selected,select] = useState(null), [mode,setMode] = useState('board'), [input,setInput] = useState('{}'), [error,setError] = useState(''), [busy,setBusy] = useState(false), [question,setQuestion] = useState(''), [channel,setChannel] = useState('');
  const [settings,setSettings] = useState('{}');
  const [telegramLogin,setTelegramLogin]=useState(false);
  const [legacy,setLegacy]=useState([]);
  const [leadAccess,setLeadAccess]=useState(false),[leadTask,setLeadTask]=useState(false);
  const [handoff,setHandoff]=useState(''),[taskKind,setTaskKind]=useState('');
  const [removal,setRemoval]=useState(null);
  const [origin,setOrigin]=useState('board'), [search,setSearch]=useState(''), [filter,setFilter]=useState('all'), [preview,setPreview]=useState(null), [notice,setNotice]=useState('');
  async function api(path, body) {
    const r = await fetch('/api/dot/' + path, { method: body === undefined ? 'GET' : 'POST', headers: body === undefined ? {} : { 'Content-Type':'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const j = await r.json(); if (!r.ok) throw Error(j.error || 'Ошибка'); return j;
  }
  async function refresh() {
    const me = await api('me'); setRole(me.role);
    if(me.role==='workspace'){
      const owner=await leadApi('profile').then(()=>true).catch(()=>false);setLeadAccess(owner);
      if(owner)setRows((await api('tasks')).rows);
      const u=new URL(location.href);setMode(owner&&u.searchParams.get('workspace')==='leads'?'leads':owner&&u.searchParams.get('workspace')==='board'?'board':'posts');
      return;
    }
    setLeadAccess(me.role==='editor');
    const tasks=(await api('tasks')).rows;setRows(tasks);
    if (me.role === 'editor') {setChannels((await api('channels')).rows);setLegacy((await api('posts')).rows);}
  }
  useEffect(() => {
    const url=new URL(location.href);
    if(url.pathname.startsWith('/dot/posts/')||url.searchParams.has('post')||url.searchParams.get('workspace')==='posts'||url.searchParams.get('new')==='1')setMode('posts');
    else if(url.searchParams.get('workspace')==='leads')setMode('leads');
    fetch('/api/workspace/auth/config').then(r=>r.json()).then(x=>setTelegramLogin(!!x.telegramLogin)).catch(()=>{});
    const init=new URLSearchParams(location.hash.slice(1)).get('tgWebAppData');
    if(init){
      fetch('/api/workspace/auth/miniapp',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({initData:init})})
        .then(async r=>{if(!r.ok)throw Error((await r.json()).error);await refresh();})
        .catch(e=>{setError(e.message);setRole('guest');});
    }else refresh().catch(() => setRole('guest'));
  }, []);
  useEffect(()=>{
    const id=new URL(location.href).searchParams.get('task');
    if(!(['dot','editor'].includes(role)||role==='workspace'&&leadAccess)||!id)return;
    let active=true;
    api('tasks/'+encodeURIComponent(id)).then(({row})=>{if(active)open(row,'board');}).catch(e=>{if(active)setError(e.message);});
    return ()=>{active=false;};
  },[role,leadAccess]);
  async function run(fn) { setBusy(true); setError(''); try { await fn(); } catch(e) { setError(e.message); } finally { setBusy(false); } }
  async function navigate(key) {
    const pending=[];
    window.dispatchEvent(new CustomEvent('workspace-flush',{detail:pending}));
    await Promise.all(pending);
    {const u=new URL(location.href);
      if(key!=='posts'){u.pathname='/dot';u.searchParams.delete('post');u.searchParams.delete('new');u.searchParams.delete('lead');u.searchParams.delete('task');u.searchParams.delete('workspace');if(key==='leads')u.searchParams.set('workspace','leads');}
      else if(!u.pathname.startsWith('/dot/posts/'))u.searchParams.set('workspace','posts');
      if(key==='board'&&role==='workspace')u.searchParams.set('workspace','board');
      history.replaceState({},'',u);
    }
    setMode(key);setSearch('');setFilter('all');setNotice('');await refresh();
  }
  async function act(action, extra = {}) {
    const r = await api((selected.source==='drafts'?'posts/':'tasks/') + selected.id + '/' + action, { attempt:selected.attempt, revision:selected.revision, ...extra });
    if (r.row) { select(r.row); setInput(JSON.stringify(r.row.result || {}, null, 2)); setSettings(JSON.stringify({...r.row.snapshot,...r.row.settings},null,2)); } else { const fresh=await api((selected.source==='drafts'?'posts/':'tasks/')+selected.id); select(fresh.row); }
    setPreview(null); setNotice('Сохранено');
    await refresh();
  }
  const open = (r,from=mode) => { setOrigin(from); setPreview(null); setNotice(''); select(r); setInput(JSON.stringify(r.result || [...(r.history||[])].reverse().find(h=>h.result)?.result || {}, null, 2)); setSettings(JSON.stringify({...r.snapshot,...r.settings},null,2)); setQuestion(''); setMode('detail'); };
  const taskCreated=id=>{setLeadTask(false);setMode('board');if(id)setHandoff(id);run(refresh);};
  const button = (label, fn) => <button disabled={busy} onClick={() => run(fn)}>{label}</button>;
  if(!role||role==='guest')return <main className="workspace-login dot-board">
    <form className="workspace-login-form" aria-labelledby="workspace-login-title" onSubmit={event=>{
      event.preventDefault();
      run(async()=>{
        await api('login',{password});
        setPassword('');
        await refresh();
      });
    }}>
      <img className="workspace-login-logo" src="/workspace/faber-logo.svg" alt="Faber Lab" width={184} height={14}/>
      <h1 id="workspace-login-title">Вход в Workspace</h1>
      <div className="workspace-login-controls">
        <input type="password" aria-label="Пароль" placeholder="Пароль" name="password"
          autoComplete="current-password" required value={password}
          aria-invalid={error?true:undefined} aria-describedby={error?'workspace-login-error':undefined}
          onChange={event=>{setPassword(event.target.value);if(error)setError('');}}/>
        {error&&<p id="workspace-login-error" role="alert" className="error">{error}</p>}
        <button type="submit" className="primary-action" disabled={busy}>Войти</button>
        {telegramLogin&&<a href="/api/workspace/auth/telegram">Войти через Telegram</a>}
      </div>
    </form>
  </main>;
  return <main className="dot-board">
    <header className="workspace-account-bar"><div className="workspace-header-actions">{themeControl}{button('Выйти', async () => { await api('logout', {}); setRole('guest'); setMode('board'); })}</div></header>
    {error && <p role="alert" className="error">{error}</p>}
      <nav aria-label="Разделы Workspace">{[['board','Канбан'],['posts','Посты'],['leads','Лиды'],['settings','Настройки']].filter(([key])=>role==='editor'||(role==='workspace'?key==='posts'||['board','leads'].includes(key)&&leadAccess:key==='board')).map(([key,label])=><button key={key} className={mode===key?'active':''} onClick={()=>run(()=>navigate(key))}>{label}</button>)}</nav>
      <div className="workspace-content">
      {notice && <p role="status" className="notice">{notice}</p>}
      {mode==='board'&&<div className="section-head workspace-section-head">
        <h1>Канбан</h1>
        <div className="toolbar">
          <select aria-label="Тип задачи" value={taskKind} onChange={event=>setTaskKind(event.target.value)}>
            <option value="">Все задачи</option><option value="post">Посты</option><option value="leads">Лиды</option>
          </select>
          {button('Обновить',refresh)}
          {role==='editor'&&button('+ Добавить задачу',()=>setMode('create'))}
        </div>
      </div>}
      {mode==='companies'&&<div className="section-head workspace-section-head"><h1>Компании</h1></div>}
      {['board','companies'].includes(mode) && <div className="filters"><input aria-label="Поиск" placeholder="Поиск по названию или содержанию…" value={search} onChange={e=>setSearch(e.target.value)}/>{mode!=='posts'&&<select aria-label="Статус" value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">Все статусы</option>{Object.entries(names).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select>}</div>}
      {mode==='posts' && ['editor','workspace'].includes(role) && <WorkspacePosts themeControl={themeControl} onExit={()=>setMode(role==='workspace'?'posts':'board')}/>}
      {mode==='leads'&&leadAccess&&<WorkspaceLeads onTaskCreated={id=>{if(id)setHandoff(id);}}/>}
      {mode==='companies' && <div className="result-grid">{[...rows,...legacy].sort((a,b)=>new Date(b.created_at)-new Date(a.created_at)).filter(r=>r.snapshot.process===(mode==='posts'?'post':'email')&&(r.result||r.history?.some(h=>h.result))&&(filter==='all'||r.status===filter)&&JSON.stringify([r.inputs,r.result,r.snapshot.name]).toLowerCase().includes(search.toLowerCase())).map(r=><button className="result-card" key={(r.source||'dot')+r.id} onClick={()=>open(r)}>{r.image_ready&&<img className='post-thumbnail' loading='lazy' alt='Обложка' src={'/api/dot/posts/'+r.id+'/image'}/>}<span className={'status '+r.status}>{mode==='posts'?(r.status==='done'&&!!(r.external_id||r.publication_message_id)?'Опубликовано':'Черновик'):names[r.status]}</span><h3>{r.result?.title||r.result?.company_name||r.snapshot.name}</h3><p>{r.result?.analysis||r.result?.paragraphs?.[0]||'Открыть сохранённый результат'}</p><small>{new Date(r.created_at).toLocaleDateString('ru-RU')} <span>Открыть ↗</span></small></button>)}<div className="empty-card"><h3>Результаты по компаниям</h3><p>Здесь доступны сохранённые исследования и письма.</p></div></div>}
      {mode==='settings' && <WorkspaceSettings api={api} run={run} channels={channels} refresh={refresh} notice={setNotice}/>}
      {mode === 'board' &&
        <section className="columns">{Object.entries(names).map(([status,label]) => {
          const visible=rows.filter(r=>r.status===status&&(!taskKind||(r.snapshot.process==='post'?'post':'leads')===taskKind)&&(filter==='all'||r.status===filter)&&JSON.stringify([r.inputs,r.result,r.snapshot.name]).toLowerCase().includes(search.toLowerCase()));
          return <article key={status}><h3><i className={'status-dot '+status}/>{label} <small>{visible.length}</small></h3>{visible.map(r=><div className="board-card-wrap" key={r.id}><button className="card" onClick={()=>open(r)}>{r.snapshot.name}<small>{[r.inputs.topic||r.inputs.segment,r.inputs.additional_prompt].filter(Boolean).join(' · ')}</small></button>{(role==='editor'||role==='workspace'&&leadAccess)&&<button className="board-card-remove" aria-label={'Удалить задачу '+r.snapshot.name} title="Удалить задачу" onClick={()=>setRemoval(r)}><EditorIcon name="close"/></button>}</div>)}</article>;
        })}</section>}
      {mode==='detail'&&role==='editor'&&button('Уведомление Dot',()=>setHandoff(selected.id))}
      {mode==='detail'&&(role==='editor'||role==='workspace'&&leadAccess)&&selected.source!=='drafts'&&<button className="danger-action" onClick={()=>setRemoval(selected)}>Удалить задачу</button>}
      {mode === 'detail' && selected && <ResultDetail {...{selected,role,input,setInput,question,setQuestion,settings,setSettings,channels,preview,setPreview,setMode,origin,refresh,run,act,button,api}}/>}
      {mode==='create'&&!leadTask&&<DotTaskDialog onClose={()=>setMode('board')} onLeads={()=>setLeadTask(true)} createTask={v=>api('tasks',v)} onCreated={taskCreated}/>}
      {mode==='create'&&leadTask&&<LeadTaskDialog onPost={()=>setLeadTask(false)} onClose={()=>{setLeadTask(false);setMode('board');}} onCreated={({id})=>taskCreated(id)}/>}
      {handoff&&<DotHandoffDialog id={handoff} onClose={()=>setHandoff('')}/>}
      {removal&&<RemoveCardDialog kind="task" name={removal.snapshot.name} onClose={()=>setRemoval(null)} onRemove={async()=>{
        await api('tasks/'+removal.id+'/delete',{});if(mode==='detail')setMode(origin);setNotice('Задача удалена');await refresh();
      }}/>}
      {mode === 'channels' && <section><h2>Telegram-каналы</h2>{channels.map(c => <p key={c.id}>{c.label}</p>)}<input value={channel} onChange={e => setChannel(e.target.value)} placeholder="@channel или ID" />{button('Подключить', async () => { await api('channels',{id:channel}); await refresh(); setChannel(''); })}</section>}
    </div>
  </main>;
}
