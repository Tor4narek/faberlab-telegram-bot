'use client';
import { useEffect, useState } from 'react';
import TemplateEditor from './template-editor';
import TaskInputs from './task-inputs';
import WorkspaceSettings from './workspace-settings';
import ResultEditor from './result-editor';
import { resultExample } from '../../lib/dot-example';
import './board.css';
const names = { new:'Новые', working:'В работе', blocked:'Нужны данные', review:'На проверке', sending:'Отправляется', unknown:'Проверьте отправку', done:'Готово', closed:'Закрыто' };
export default function Board() {
  const [role,setRole] = useState(null), [password,setPassword] = useState(''), [rows,setRows] = useState([]), [templates,setTemplates] = useState([]), [channels,setChannels] = useState([]);
  const [selected,select] = useState(null), [mode,setMode] = useState('board'), [input,setInput] = useState('{}'), [error,setError] = useState(''), [busy,setBusy] = useState(false), [question,setQuestion] = useState(''), [tid,setTid] = useState(''), [channel,setChannel] = useState('');
  const [settings,setSettings] = useState('{}');
  const [origin,setOrigin]=useState('board'), [search,setSearch]=useState(''), [filter,setFilter]=useState('all'), [preview,setPreview]=useState(null), [notice,setNotice]=useState('');
  async function api(path, body) {
    const r = await fetch('/api/dot/' + path, { method: body === undefined ? 'GET' : 'POST', headers: body === undefined ? {} : { 'Content-Type':'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const j = await r.json(); if (!r.ok) throw Error(j.error || 'Ошибка'); return j;
  }
  async function refresh() {
    const me = await api('me'); setRole(me.role);
    setRows((await api('tasks')).rows); setTemplates((await api('templates')).rows);
    if (me.role === 'editor') setChannels((await api('channels')).rows);
  }
  useEffect(() => { refresh().catch(() => setRole('guest')); }, []);
  async function run(fn) { setBusy(true); setError(''); try { await fn(); } catch(e) { setError(e.message); } finally { setBusy(false); } }
  async function act(action, extra = {}) {
    const r = await api('tasks/' + selected.id + '/' + action, { attempt:selected.attempt, revision:selected.revision, ...extra });
    if (r.row) { select(r.row); setInput(JSON.stringify(r.row.result || {}, null, 2)); setSettings(JSON.stringify({...r.row.snapshot,...r.row.settings},null,2)); } else { const fresh=await api('tasks/'+selected.id); select(fresh.row); }
    setPreview(null); setNotice('Сохранено');
    await refresh();
  }
  const open = r => { setOrigin(mode); setPreview(null); setNotice(''); select(r); setInput(JSON.stringify(r.result || [...(r.history||[])].reverse().find(h=>h.result)?.result || {}, null, 2)); setSettings(JSON.stringify({...r.snapshot,...r.settings},null,2)); setQuestion(''); setMode('detail'); };
  const button = (label, fn) => <button disabled={busy} onClick={() => run(fn)}>{label}</button>;
  return <main className="dot-board">
    <header><div><small>FABER LAB</small><h1>Workspace<span className="brand-dot">.</span></h1></div>{role && role !== 'guest' && button('Выйти', async () => { await api('logout', {}); setRole('guest'); setMode('board'); })}</header>
    {error && <p role="alert" className="error">{error}</p>}
    {(!role || role === 'guest') ? <form onSubmit={e => { e.preventDefault(); run(async () => { await api('login',{password}); setPassword(''); await refresh(); }); }}>
      <div className="login-mark">F / L</div><h2>Ваше рабочее<br/>пространство.</h2><p>Контент, исследования и задачи Dot в одном месте.</p><input type="password" placeholder="Пароль Dot или редактора" value={password} onChange={e => setPassword(e.target.value)} /><button disabled={busy}>Войти</button>
    </form> : <>
      <nav aria-label="Разделы Workspace">{[['board','Канбан','01'],['templates','Шаблоны','02'],['posts','Посты','03'],['companies','Компании','04'],['settings','Настройки','05']].filter(([key])=>role==='editor'||key==='board').map(([key,label,num])=><button key={key} className={mode===key?'active':''} onClick={()=>{setMode(key);setSearch('');setFilter('all');setNotice('');}}><span>{num}</span>{label}</button>)}<div className="nav-foot">Faber Lab team<br/><small>Идеи переходят в работу.</small></div></nav>
      <div className="workspace-content">
      {notice && <p role="status" className="notice">{notice}</p>}
      {['board','posts','companies'].includes(mode) && <div className="section-head"><div><small>FABER LAB / {mode==='board'?'ЗАДАЧИ':mode==='posts'?'КОНТЕНТ':'ИССЛЕДОВАНИЯ'}</small><h2>{mode==='board'?'В работе.':mode==='posts'?'Посты.':'Компании.'}</h2><p>{mode==='board'?'От идеи до результата — вместе с Dot.':mode==='posts'?'Текст, обложка и публикация в Telegram.':'Сайты, наблюдения и персональные письма.'}</p></div><span className="sticker">{rows.filter(r=>r.status==='review').length} на проверке ↗</span></div>}
      {['board','posts','companies'].includes(mode) && <div className="filters"><input aria-label="Поиск" placeholder="Поиск по названию или содержанию…" value={search} onChange={e=>setSearch(e.target.value)}/><select aria-label="Статус" value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">Все статусы</option>{Object.entries(names).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></div>}
      {['posts','companies'].includes(mode) && <div className="result-grid">{rows.filter(r=>r.snapshot.process===(mode==='posts'?'post':'email')&&(r.result||r.history?.some(h=>h.result))&&(filter==='all'||r.status===filter)&&JSON.stringify([r.inputs,r.result,r.snapshot.name]).toLowerCase().includes(search.toLowerCase())).map(r=><button className="result-card" key={r.id} onClick={()=>open(r)}><span className={'status '+r.status}>{names[r.status]}</span><h3>{r.result?.title||r.result?.company_name||r.snapshot.name}</h3><p>{r.result?.analysis||r.result?.paragraphs?.[0]||'Открыть сохранённый результат'}</p><small>{new Date(r.created_at).toLocaleDateString('ru-RU')} <span>Открыть ↗</span></small></button>)}<div className="empty-card"><span>＋</span><h3>{mode==='posts'?'Следующий пост начинается с задачи':'Найдите следующего клиента'}</h3><p>Выберите шаблон и передайте исследование Dot.</p>{button('Создать задачу ↗',async()=>{setTid(templates.find(t=>t.data.process===(mode==='posts'?'post':'email'))?.id||'');setInput('{}');setMode('create');})}</div></div>}
      {mode==='settings' && <WorkspaceSettings api={api} run={run} channels={channels} refresh={refresh} notice={setNotice}/>}
      {mode === 'board' && <><div className="toolbar">{button('Обновить', refresh)}{role === 'editor' && button('+ Задача', async () => { setTid(templates[0]?.id || ''); setInput('{}'); setMode('create'); })}</div>
        <section className="columns">{Object.entries(names).map(([status,label]) => <article key={status}><h3><i className={'status-dot '+status}/>{label} <small>{rows.filter(r=>r.status===status).length}</small></h3>{rows.filter(r => r.status === status && (filter==='all'||r.status===filter) && JSON.stringify([r.inputs,r.result,r.snapshot.name]).toLowerCase().includes(search.toLowerCase())).map(r => <button className="card" key={r.id} onClick={() => open(r)}>{r.snapshot.name}<small>{Object.values(r.inputs).join(' · ')}</small></button>)}</article>)}</section></>}
      {mode === 'detail' && selected && <section><h2>{selected.snapshot.name}</h2><p>{names[selected.status]}</p><pre>{JSON.stringify(selected.inputs,null,2)}</pre><h3>Инструкция</h3><p>{selected.snapshot.instruction}</p>{selected.question && <p>Комментарий · {selected.question}</p>}
        {role === 'dot' && selected.status === 'new' && button('Взять', () => act('claim'))}
        {role === 'dot' && selected.status === 'working' && <><h3>Ответ по шаблону</h3>{button('Заполнить структуру', async () => setInput(JSON.stringify(resultExample(selected.snapshot),null,2)))}<textarea value={input} onChange={e => setInput(e.target.value)} /><p>{button('Сдать JSON', () => act('result',{result:JSON.parse(input)}))}{button('Продлить', () => act('heartbeat'))}{button('Вернуть', () => act('release'))}</p><input placeholder="Что нужно уточнить" value={question} onChange={e => setQuestion(e.target.value)} />{button('Нужны данные', () => act('block',{question}))}</>}
        {role === 'editor' && selected.status === 'blocked' && <><input value={question} onChange={e => setQuestion(e.target.value)} placeholder="Ответ Dot" />{button('Вернуть в очередь', () => act('answer',{comment:question}))}</>}
        {(selected.result||selected.history?.some(h=>h.result)) && <><h3>Результат</h3><ResultEditor value={JSON.parse(input)} onChange={v=>setInput(JSON.stringify(v))} readOnly={role!=='editor'||selected.status!=='review'}/>{role === 'editor' && selected.status === 'review' && button('Сохранить ответ', () => act('review',{result:JSON.parse(input),settings:selected.settings}))}</>}
        {role === 'editor' && selected.status === 'review' && <><h3>Настройки результата</h3><ResultEditor settings channels={channels} process={selected.snapshot.process} value={JSON.parse(settings)} onChange={v=>{setSettings(JSON.stringify(v));setPreview(null);}}/>{button('Сохранить настройки', () => act('review',{result:selected.result,settings:JSON.parse(settings)}))}
          <p>{button('Предпросмотр', async () => { const r = await api('tasks/' + selected.id + '/preview',{}); setPreview({...r.output,revision:selected.revision}); })}</p>
          {selected.snapshot.process === 'post' && button('Собрать обложку', () => act('cover'))}
          {selected.snapshot.process === 'post' && <label>Загрузить обложку<input type="file" accept="image/png,image/jpeg" onChange={e => {
            const file = e.target.files[0]; if (!file) return;
            run(async () => { const data = await new Promise((resolve,reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result.split(',')[1]); reader.onerror = reject; reader.readAsDataURL(file); }); await act('cover',{image:data}); });
          }} /></label>}
          {button('Сохранить оформление в шаблон',()=>act('save-template'))}{(selected.snapshot.process==='post'?['telegram','threads']:['email']).map(platform=>button(platform==='telegram'?'Опубликовать в Telegram':platform==='threads'?'Опубликовать в Threads':'Отправить письмо',async()=>{const r=await api('tasks/'+selected.id+'/preview',{});setPreview({...r.output,revision:selected.revision});const body=platform==='threads'?(selected.settings.threads_text||r.output.body):r.output.body;if(window.confirm('Площадка — '+platform+'\n'+(platform==='telegram'?(channels.find(c=>c.id===r.output.channel)?.label||r.output.channel):platform==='email'?(selected.settings.recipient||selected.result.contact_email):'Подключённый аккаунт Threads')+'\n\n'+body)) await act('send',{platform:platform==='email'?'telegram':platform});}))}
          <input placeholder="Комментарий" value={question} onChange={e => setQuestion(e.target.value)} />{button('На доработку', () => act('revise',{comment:question}))}{button('Закрыть без отправки', () => act('close'))}{button('Отклонить', () => act('reject'))}</>}
        {role==='editor'&&selected.status==='done'&&selected.snapshot.process==='post'&&['telegram','threads'].map(platform=>button(platform==='telegram'?'Опубликовать в Telegram':'Опубликовать в Threads',async()=>{if(window.confirm('Опубликовать в '+platform+'?\n\n'+(platform==='threads'?(selected.settings.threads_text||selected.result.title):selected.result.title))) await act('send',{platform});}))}
        {role === 'editor' && selected.status === 'unknown' && <><p>Проверьте канал или почту перед решением.</p><input placeholder="Ссылка или ID" value={question} onChange={e => setQuestion(e.target.value)} />
          {button('Отправлено', () => act('resolve',{sent:true,reference:question}))}{button('Не отправлено, разрешить повтор', () => act('resolve',{sent:false}))}</>}
        {preview && <aside className='preview-panel'><small>ПРЕДПРОСМОТР · {channels.find(c=>c.id===preview.channel)?.label||preview.channel||selected.settings.recipient||selected.result?.contact_email}</small>{selected.snapshot.process==='post'&&preview.cover!=='none'&&<img alt='Обложка поста' src={'/api/dot/tasks/'+selected.id+'/image?rev='+selected.revision} onError={e=>e.currentTarget.style.display='none'}/>}<h3>{preview.subject}</h3><div className='preview-text'>{preview.body}</div></aside>}{button('← Назад', async () => { setMode(origin); await refresh(); })}</section>}
      {mode === 'templates' && <section><h2>Шаблоны</h2>{templates.map(t => <article className="panel" key={t.id}><h3>{t.data.name}</h3><p>{t.data.instruction}</p>{button('Поставить задачу ↗',async()=>{await api('tasks',{template_id:t.id,inputs:{}});setNotice('Задача поставлена Dot');await refresh();})}{button('Дополнительный промпт',async()=>{setTid(t.id);setInput('{}');setMode('create');})}{button('Изменить шаблон',async()=>{setTid(t.id);setInput(JSON.stringify(t.data,null,2));setMode('template');})}</article>)}{['post','email'].map(p => button('+ ' + (p === 'post' ? 'Пост' : 'Письмо'), async () => { const t = templates.find(x => x.data.process === p); setTid(''); setInput(JSON.stringify({...t.data,name:'Новый шаблон'},null,2)); setMode('template'); }))}</section>}
      {mode === 'template' && <TemplateEditor key={tid || input} initial={JSON.parse(input)} channels={channels}
        onBack={() => setMode('templates')} onSave={data => run(async () => { await api('templates' + (tid ? '/' + tid : ''),data); await refresh(); setMode('templates'); })} />}
      {mode === 'create' && <section><h2>Новая задача</h2><select value={tid} onChange={e => { setTid(e.target.value); setInput('{}'); }}>{templates.map(t => <option key={t.id} value={t.id}>{t.data.name}</option>)}</select><TaskInputs template={templates.find(t => t.id === tid)?.data} values={JSON.parse(input)} onChange={v => setInput(JSON.stringify(v))} />{button('Создать', async () => { await api('tasks',{template_id:tid,inputs:JSON.parse(input)}); setMode('board'); await refresh(); })}</section>}
      {mode === 'channels' && <section><h2>Telegram-каналы</h2>{channels.map(c => <p key={c.id}>{c.label}</p>)}<input value={channel} onChange={e => setChannel(e.target.value)} placeholder="@channel или ID" />{button('Подключить', async () => { await api('channels',{id:channel}); await refresh(); setChannel(''); })}</section>}
    </div></>}
  </main>;
}
