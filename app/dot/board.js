'use client';
import { useEffect, useState } from 'react';
import WorkspaceSettings from './workspace-settings';
import TaskScreenshot from './task-screenshot';
import ResultDetail from './result-detail';
import { taskStatusNames as names } from '../../lib/task-status.mjs';
import WorkspacePosts from './workspace-posts';
import WorkspaceLeads from './workspace-leads';
import {LeadTaskDialog,leadApi} from './workspace-lead-task';
import { resultExample } from '../../lib/dot-example';
import { useWorkspaceTheme } from './workspace-theme';
import './board.css';
import './workspace-ui.css';
export default function Board() {
  const themeControl=useWorkspaceTheme();
  const [role,setRole] = useState(null), [password,setPassword] = useState(''), [rows,setRows] = useState([]), [channels,setChannels] = useState([]);
  const [selected,select] = useState(null), [mode,setMode] = useState('board'), [input,setInput] = useState('{}'), [error,setError] = useState(''), [busy,setBusy] = useState(false), [question,setQuestion] = useState(''), [channel,setChannel] = useState('');
  const [settings,setSettings] = useState('{}');
  const [telegramLogin,setTelegramLogin]=useState(false);
  const [legacy,setLegacy]=useState([]);
  const [leadAccess,setLeadAccess]=useState(false),[leadTask,setLeadTask]=useState(false);
  const [origin,setOrigin]=useState('board'), [search,setSearch]=useState(''), [filter,setFilter]=useState('all'), [preview,setPreview]=useState(null), [notice,setNotice]=useState('');
  async function api(path, body) {
    const r = await fetch('/api/dot/' + path, { method: body === undefined ? 'GET' : 'POST', headers: body === undefined ? {} : { 'Content-Type':'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const j = await r.json(); if (!r.ok) throw Error(j.error || 'Ошибка'); return j;
  }
  async function refresh() {
    const me = await api('me'); setRole(me.role);
    if(me.role==='workspace'){
      const owner=await leadApi('profile').then(()=>true).catch(()=>false);setLeadAccess(owner);
      const u=new URL(location.href);setMode(owner&&u.searchParams.get('workspace')==='leads'?'leads':'posts');
      return;
    }
    setLeadAccess(me.role==='editor');
    setRows((await api('tasks')).rows);
    if (me.role === 'editor') {setChannels((await api('channels')).rows);setLegacy((await api('posts')).rows);}
  }
  useEffect(() => {
    const url=new URL(location.href);
    if(url.pathname.startsWith('/dot/posts/')||url.searchParams.has('post')||url.searchParams.get('workspace')==='posts'||url.searchParams.get('new')==='1')setMode('posts');
    else if(url.searchParams.get('workspace')==='leads')setMode('leads');
    if(url.searchParams.has('task'))api('tasks/'+encodeURIComponent(url.searchParams.get('task'))).then(({row})=>{
      setOrigin('board');select(row);setInput(JSON.stringify(row.result||{},null,2));setSettings(JSON.stringify({...row.snapshot,...row.settings},null,2));setMode('detail');
    }).catch(e=>setError(e.message));
    fetch('/api/workspace/auth/config').then(r=>r.json()).then(x=>setTelegramLogin(!!x.telegramLogin)).catch(()=>{});
    const init=new URLSearchParams(location.hash.slice(1)).get('tgWebAppData');
    if(init){
      fetch('/api/workspace/auth/miniapp',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({initData:init})})
        .then(async r=>{if(!r.ok)throw Error((await r.json()).error);await refresh();})
        .catch(e=>{setError(e.message);setRole('guest');});
    }else refresh().catch(() => setRole('guest'));
  }, []);
  async function run(fn) { setBusy(true); setError(''); try { await fn(); } catch(e) { setError(e.message); } finally { setBusy(false); } }
  async function navigate(key) {
    const pending=[];
    window.dispatchEvent(new CustomEvent('workspace-flush',{detail:pending}));
    await Promise.all(pending);
    {const u=new URL(location.href);
      if(key!=='posts'){u.pathname='/dot';u.searchParams.delete('post');u.searchParams.delete('new');u.searchParams.delete('lead');u.searchParams.delete('task');u.searchParams.delete('workspace');if(key==='leads')u.searchParams.set('workspace','leads');}
      else if(!u.pathname.startsWith('/dot/posts/'))u.searchParams.set('workspace','posts');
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
  const open = r => { setOrigin(mode); setPreview(null); setNotice(''); select(r); setInput(JSON.stringify(r.result || [...(r.history||[])].reverse().find(h=>h.result)?.result || {}, null, 2)); setSettings(JSON.stringify({...r.snapshot,...r.settings},null,2)); setQuestion(''); setMode('detail'); };
  const button = (label, fn) => <button disabled={busy} onClick={() => run(fn)}>{label}</button>;
  return <main className="dot-board">
    <header><div><small>FABER LAB</small><h1>Workspace<span className="brand-dot">.</span></h1></div><div className="workspace-header-actions">{themeControl}{role && role !== 'guest' && button('Выйти', async () => { await api('logout', {}); setRole('guest'); setMode('board'); })}</div></header>
    {error && <p role="alert" className="error">{error}</p>}
    {(!role || role === 'guest') ? <form onSubmit={e => { e.preventDefault(); run(async () => { await api('login',{password}); setPassword(''); await refresh(); }); }}>
      <div className="login-mark">F / L</div><h2>Ваше рабочее<br/>пространство.</h2><p>Контент, исследования и задачи Dot в одном месте.</p>{telegramLogin&&<a href="/api/workspace/auth/telegram">Войти через Telegram ↗</a>}<input type="password" placeholder="Пароль Dot или редактора" value={password} onChange={e => setPassword(e.target.value)} /><button disabled={busy}>Войти</button>
    </form> : <>
      <nav aria-label="Разделы Workspace">{[['board','Канбан','01'],['posts','Посты','02'],['leads','Лиды','03'],['settings','Настройки','04']].filter(([key])=>role==='editor'||(role==='workspace'?key==='posts'||key==='leads'&&leadAccess:key==='board')).map(([key,label,num])=><button key={key} className={mode===key?'active':''} onClick={()=>run(()=>navigate(key))}><span>{num}</span>{label}</button>)}<div className="nav-foot">Faber Lab team<br/><small>Идеи переходят в работу.</small></div></nav>
      <div className="workspace-content">
      {notice && <p role="status" className="notice">{notice}</p>}
      {['board','companies'].includes(mode) && <div className="section-head"><div><small>FABER LAB / {mode==='board'?'ЗАДАЧИ':mode==='posts'?'КОНТЕНТ':'ИССЛЕДОВАНИЯ'}</small><h2>{mode==='board'?'В работе.':mode==='posts'?'Посты.':'Компании.'}</h2><p>{mode==='board'?'От идеи до результата — вместе с Dot.':mode==='posts'?'Текст, обложка и публикация в Telegram.':'Сайты, наблюдения и персональные письма.'}</p></div><span className="sticker">{rows.filter(r=>r.status==='review').length} на проверке ↗</span></div>}
      {['board','companies'].includes(mode) && <div className="filters"><input aria-label="Поиск" placeholder="Поиск по названию или содержанию…" value={search} onChange={e=>setSearch(e.target.value)}/>{mode!=='posts'&&<select aria-label="Статус" value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">Все статусы</option>{Object.entries(names).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select>}</div>}
      {mode==='posts' && ['editor','workspace'].includes(role) && <WorkspacePosts themeControl={themeControl} onExit={()=>setMode(role==='workspace'?'posts':'board')}/>}
      {mode==='leads'&&leadAccess&&<WorkspaceLeads onTaskCreated={()=>role==='editor'?refresh():undefined}/>}
      {mode==='companies' && <div className="result-grid">{[...rows,...legacy].sort((a,b)=>new Date(b.created_at)-new Date(a.created_at)).filter(r=>r.snapshot.process===(mode==='posts'?'post':'email')&&(r.result||r.history?.some(h=>h.result))&&(filter==='all'||r.status===filter)&&JSON.stringify([r.inputs,r.result,r.snapshot.name]).toLowerCase().includes(search.toLowerCase())).map(r=><button className="result-card" key={(r.source||'dot')+r.id} onClick={()=>open(r)}>{r.image_ready&&<img className='post-thumbnail' loading='lazy' alt='Обложка' src={'/api/dot/posts/'+r.id+'/image'}/>}<span className={'status '+r.status}>{mode==='posts'?(r.status==='done'&&!!(r.external_id||r.publication_message_id)?'Опубликовано':'Черновик'):names[r.status]}</span><h3>{r.result?.title||r.result?.company_name||r.snapshot.name}</h3><p>{r.result?.analysis||r.result?.paragraphs?.[0]||'Открыть сохранённый результат'}</p><small>{new Date(r.created_at).toLocaleDateString('ru-RU')} <span>Открыть ↗</span></small></button>)}<div className="empty-card"><h3>Результаты по компаниям</h3><p>Здесь доступны сохранённые исследования и письма.</p></div></div>}
      {mode==='settings' && <WorkspaceSettings api={api} run={run} channels={channels} refresh={refresh} notice={setNotice}/>}
      {mode === 'board' && <><div className="toolbar">{button('Обновить', refresh)}{role === 'editor' && button('+ Добавить задачу', async () => { setInput('{}'); setMode('create'); })}</div>
        <section className="columns">{Object.entries(names).map(([status,label]) => <article key={status}><h3><i className={'status-dot '+status}/>{label} <small>{rows.filter(r=>r.status===status).length}</small></h3>{rows.filter(r => r.status === status && (filter==='all'||r.status===filter) && JSON.stringify([r.inputs,r.result,r.snapshot.name]).toLowerCase().includes(search.toLowerCase())).map(r => <button className="card" key={r.id} onClick={() => open(r)}>{r.snapshot.name}<small>{Object.values(r.inputs).join(' · ')}</small></button>)}</article>)}</section></>}
      {mode === 'detail' && selected && <ResultDetail {...{selected,role,input,setInput,question,setQuestion,settings,setSettings,channels,preview,setPreview,setMode,origin,refresh,run,act,button,api}}/>}
      {mode === 'create' && <section>
        <div className="lead-tabs"><button className="active">Подготовить пост</button><button onClick={()=>setLeadTask(true)}>Найти клиентов</button></div>
        <h2>Пост для Dot</h2>
        <p>Dot найдёт полезный ИИ-инструмент для бизнеса и подготовит черновик поста.</p>
        <label>Дополнительные пожелания<textarea rows={4} value={JSON.parse(input).additional_prompt||''}
          onChange={event=>setInput(JSON.stringify({additional_prompt:event.target.value}))}/></label>
        {button('Поставить задачу',async()=>{await api('tasks',{inputs:JSON.parse(input)});setMode('board');await refresh();})}
        {button('Назад',()=>setMode('board'))}
      </section>}
      {leadTask&&<LeadTaskDialog onClose={()=>setLeadTask(false)} onCreated={async()=>{setMode('board');await refresh();}}/>}
      {mode === 'channels' && <section><h2>Telegram-каналы</h2>{channels.map(c => <p key={c.id}>{c.label}</p>)}<input value={channel} onChange={e => setChannel(e.target.value)} placeholder="@channel или ID" />{button('Подключить', async () => { await api('channels',{id:channel}); await refresh(); setChannel(''); })}</section>}
    </div></>}
  </main>;
}
