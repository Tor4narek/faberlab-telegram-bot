'use client';
import { useEffect, useRef, useState } from 'react';
import WorkspacePublicationSettings from './workspace-publication-settings';

export default function WorkspacePartners({request,destinations,onClose,onChanged}){
  const [data,setData]=useState(null),[token,setToken]=useState(''),[owner,setOwner]=useState(''),[consent,setConsent]=useState(false);
  const [bot,setBot]=useState(''),[channel,setChannel]=useState(''),[target,setTarget]=useState(''),[user,setUser]=useState('');
  const [error,setError]=useState(''),[busy,setBusy]=useState(false),root=useRef(null);
  useEffect(()=>{
    const previous=document.activeElement;root.current?.querySelector('button')?.focus();
    const key=e=>{if(e.key==='Escape')onClose();};window.addEventListener('keydown',key);
    request('partners').then(setData).catch(e=>setError(e.message));
    return ()=>{window.removeEventListener('keydown',key);previous?.focus?.();};
  },[]);
  async function submit(path,body){
    setBusy(true);setError('');try{
      const result=await request(path,'POST',body);setData(result);setToken('');setConsent(false);setChannel('');onChanged?.();
    }catch(e){setError(e.message);}finally{setBusy(false);}
  }
  const selected=data?.rows.find(x=>x.id===bot);
  return <div className="publish-dialog"><section className="panel workspace-access" ref={root} role="dialog" aria-modal="true" aria-label="Партнёрские боты">
    <div className="post-drawer-head"><h2>Партнёрские боты</h2><button onClick={onClose}>Закрыть</button></div>
    {error&&<p role="alert">{error}</p>}
    {data?.canConnect&&<form onSubmit={e=>{e.preventDefault();submit('partners',{token,owner,replaceWebhook:consent});}}>
      <h3>Подключить бота</h3><label>Токен BotFather<input type="password" autoComplete="off" required value={token} onChange={e=>setToken(e.target.value)}/></label>
      <label>Telegram ID владельца пространства<input required inputMode="numeric" value={owner} onChange={e=>setOwner(e.target.value)}/></label>
      <label><input type="checkbox" required checked={consent} onChange={e=>setConsent(e.target.checked)}/> Заменить webhook этого бота</label>
      <button disabled={busy}>Подключить</button></form>}
    <h3>Подключённые боты</h3>{data?.rows.length===0&&<p>Пока нет подключённых ботов.</p>}
    {data?.rows.map(b=><div key={b.id}><button onClick={()=>{setBot(b.id);setTarget('');}}>@{b.username} · {b.status==='active'?'Подключён':'Требует подключения'}</button></div>)}
    {selected&&<><h3>Каналы @{selected.username}</h3>{selected.channels.map(c=><p key={c.target}>{c.label} · {c.target}</p>)}
      <form onSubmit={e=>{e.preventDefault();submit('partners/'+bot+'/channel',{channel});}}>
        <label>Канал<input required value={channel} onChange={e=>setChannel(e.target.value)} placeholder="@channel или ID"/></label>
        <button disabled={busy||selected.status!=='active'}>Добавить канал</button></form>
      <form onSubmit={e=>{e.preventDefault();submit('partners/'+bot+'/grant',{telegramId:user,target,remove:e.nativeEvent.submitter?.value==='remove'});}}>
        <label>Канал<select required value={target} onChange={e=>setTarget(e.target.value)}><option value="">Выберите канал</option>
          {selected.channels.map(c=><option key={c.target} value={c.target}>{c.label}</option>)}</select></label>
        <label>Telegram ID редактора<input required inputMode="numeric" value={user} onChange={e=>setUser(e.target.value)}/></label>
        <button disabled={busy} value="grant">Выдать доступ</button> <button disabled={busy} value="remove">Отозвать</button></form>
      {data.members.filter(m=>selected.channels.some(c=>c.target===m.target)).map(m=><p key={m.telegram_id+':'+m.target}>{m.display_name||m.telegram_id} · {m.target}</p>)}
      <WorkspacePublicationSettings key={bot} request={request} destinations={destinations} workspaceId={bot}/>
    </>}
  </section></div>;
}
