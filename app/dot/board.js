'use client';
import { useEffect, useState } from 'react';
import TemplateEditor from './template-editor';
import TaskInputs from './task-inputs';
import { resultExample } from '../../lib/dot-example';
import './board.css';
const names = { new:'Новые', working:'В работе', blocked:'Нужны данные', review:'На проверке', sending:'Отправляется', unknown:'Проверьте отправку', done:'Готово', closed:'Закрыто' };
export default function Board() {
  const [role,setRole] = useState(null), [password,setPassword] = useState(''), [rows,setRows] = useState([]), [templates,setTemplates] = useState([]), [channels,setChannels] = useState([]);
  const [selected,select] = useState(null), [mode,setMode] = useState('board'), [input,setInput] = useState('{}'), [error,setError] = useState(''), [busy,setBusy] = useState(false), [question,setQuestion] = useState(''), [tid,setTid] = useState(''), [channel,setChannel] = useState('');
  const [settings,setSettings] = useState('{}');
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
    if (r.row) { select(r.row); setInput(JSON.stringify(r.row.result || {}, null, 2)); }
    await refresh();
  }
  const open = r => { select(r); setInput(JSON.stringify(r.result || {}, null, 2)); setSettings(JSON.stringify({...r.snapshot,...r.settings},null,2)); setQuestion(''); setMode('detail'); };
  const button = (label, fn) => <button disabled={busy} onClick={() => run(fn)}>{label}</button>;
  return <main className="dot-board">
    <header><div><small>FABER LAB</small><h1>Dot · задачи</h1></div>{role && role !== 'guest' && button('Выйти', async () => { await api('logout', {}); setRole('guest'); setMode('board'); })}</header>
    {error && <p role="alert" className="error">{error}</p>}
    {(!role || role === 'guest') ? <form onSubmit={e => { e.preventDefault(); run(async () => { await api('login',{password}); setPassword(''); await refresh(); }); }}>
      <h2>Вход на доску</h2><input type="password" placeholder="Пароль Dot или редактора" value={password} onChange={e => setPassword(e.target.value)} /><button disabled={busy}>Войти</button>
    </form> : <>
      <nav>{button('Канбан', async () => { setMode('board'); await refresh(); })}{role === 'editor' && button('Шаблоны', async () => setMode('templates'))}{role === 'editor' && button('Каналы', async () => setMode('channels'))}</nav>
      {mode === 'board' && <><div className="toolbar">{button('Обновить', refresh)}{role === 'editor' && button('+ Задача', async () => { setTid(templates[0]?.id || ''); setInput('{}'); setMode('create'); })}</div>
        <section className="columns">{Object.entries(names).map(([status,label]) => <article key={status}><h3>{label}</h3>{rows.filter(r => r.status === status).map(r => <button className="card" key={r.id} onClick={() => open(r)}>{r.snapshot.name}<small>{Object.values(r.inputs).join(' · ')}</small></button>)}</article>)}</section></>}
      {mode === 'detail' && selected && <section><h2>{selected.snapshot.name}</h2><p>{names[selected.status]}</p><pre>{JSON.stringify(selected.inputs,null,2)}</pre><h3>Инструкция</h3><p>{selected.snapshot.instruction}</p>{selected.question && <p>Комментарий · {selected.question}</p>}
        {role === 'dot' && selected.status === 'new' && button('Взять', () => act('claim'))}
        {role === 'dot' && selected.status === 'working' && <><h3>Ответ по шаблону</h3>{button('Заполнить структуру', async () => setInput(JSON.stringify(resultExample(selected.snapshot),null,2)))}<textarea value={input} onChange={e => setInput(e.target.value)} /><p>{button('Сдать JSON', () => act('result',{result:JSON.parse(input)}))}{button('Продлить', () => act('heartbeat'))}{button('Вернуть', () => act('release'))}</p><input placeholder="Что нужно уточнить" value={question} onChange={e => setQuestion(e.target.value)} />{button('Нужны данные', () => act('block',{question}))}</>}
        {role === 'editor' && selected.status === 'blocked' && <><input value={question} onChange={e => setQuestion(e.target.value)} placeholder="Ответ Dot" />{button('Вернуть в очередь', () => act('answer',{comment:question}))}</>}
        {selected.result && <><h3>Ответ</h3><textarea value={input} readOnly={role !== 'editor' || selected.status !== 'review'} onChange={e => setInput(e.target.value)} />{role === 'editor' && selected.status === 'review' && button('Сохранить ответ', () => act('review',{result:JSON.parse(input),settings:selected.settings}))}</>}
        {role === 'editor' && selected.status === 'review' && <><h3>Настройки результата</h3><textarea value={settings} onChange={e => setSettings(e.target.value)} />{button('Сохранить настройки', () => act('review',{result:selected.result,settings:JSON.parse(settings)}))}
          <p>{button('Предпросмотр', async () => { const r = await api('tasks/' + selected.id + '/preview',{}); setQuestion(JSON.stringify(r.output,null,2)); })}</p>
          {selected.snapshot.process === 'post' && button('Собрать обложку', () => act('cover'))}
          {selected.snapshot.process === 'post' && <label>Загрузить обложку<input type="file" accept="image/png,image/jpeg" onChange={e => {
            const file = e.target.files[0]; if (!file) return;
            run(async () => { const data = await new Promise((resolve,reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result.split(',')[1]); reader.onerror = reject; reader.readAsDataURL(file); }); await act('cover',{image:data}); });
          }} /></label>}
          {button('Проверить отправку', async () => { if (!question) throw Error('Сначала откройте предпросмотр'); if (window.confirm('Отправить показанный результат?')) await act('send'); })}
          <input placeholder="Комментарий" value={question} onChange={e => setQuestion(e.target.value)} />{button('На доработку', () => act('revise',{comment:question}))}{button('Закрыть без отправки', () => act('close'))}{button('Отклонить', () => act('reject'))}</>}
        {role === 'editor' && selected.status === 'unknown' && <><p>Проверьте канал или почту перед решением.</p><input placeholder="Ссылка или ID" value={question} onChange={e => setQuestion(e.target.value)} />
          {button('Отправлено', () => act('resolve',{sent:true,reference:question}))}{button('Не отправлено, разрешить повтор', () => act('resolve',{sent:false}))}</>}
        {question && <pre>{question}</pre>}{button('← К доске', async () => { setMode('board'); await refresh(); })}</section>}
      {mode === 'templates' && <section><h2>Шаблоны</h2>{templates.map(t => <button className="card" key={t.id} onClick={() => { setTid(t.id); setInput(JSON.stringify(t.data,null,2)); setMode('template'); }}>{t.data.name}</button>)}{['post','email'].map(p => button('+ ' + (p === 'post' ? 'Пост' : 'Письмо'), async () => { const t = templates.find(x => x.data.process === p); setTid(''); setInput(JSON.stringify({...t.data,name:'Новый шаблон'},null,2)); setMode('template'); }))}</section>}
      {mode === 'template' && <TemplateEditor key={tid || input} initial={JSON.parse(input)} channels={channels}
        onBack={() => setMode('templates')} onSave={data => run(async () => { await api('templates' + (tid ? '/' + tid : ''),data); await refresh(); setMode('templates'); })} />}
      {mode === 'create' && <section><h2>Новая задача</h2><select value={tid} onChange={e => { setTid(e.target.value); setInput('{}'); }}>{templates.map(t => <option key={t.id} value={t.id}>{t.data.name}</option>)}</select><TaskInputs template={templates.find(t => t.id === tid)?.data} values={JSON.parse(input)} onChange={v => setInput(JSON.stringify(v))} />{button('Создать', async () => { await api('tasks',{template_id:tid,inputs:JSON.parse(input)}); setMode('board'); await refresh(); })}</section>}
      {mode === 'channels' && <section><h2>Telegram-каналы</h2>{channels.map(c => <p key={c.id}>{c.label}</p>)}<input value={channel} onChange={e => setChannel(e.target.value)} placeholder="@channel или ID" />{button('Подключить', async () => { await api('channels',{id:channel}); await refresh(); setChannel(''); })}</section>}
    </>}
  </main>;
}
