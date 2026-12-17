'use client';
import { useEffect, useRef, useState } from 'react';

export default function WorkspaceAccess({request,onClose}) {
  const [data,setData]=useState(null),[channel,setChannel]=useState(''),[id,setId]=useState(''),[name,setName]=useState('');
  const [targets,setTargets]=useState([]),[active,setActive]=useState(true),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const root=useRef(null);
  useEffect(()=>{
    const previous=document.activeElement;root.current?.querySelector('button')?.focus();
    const key=e=>{if(e.key==='Escape')onClose();};window.addEventListener('keydown',key);
    request('access').then(setData).catch(e=>setError(e.message));
    return ()=>{window.removeEventListener('keydown',key);previous?.focus?.();};
  },[]);
  async function save(input){
    setBusy(true);setError('');try{setData(await request('access','POST',input));setChannel('');}
    catch(e){setError(e.message);}finally{setBusy(false);}
  }
  function edit(member){setId(String(member.telegram_id));setName(member.display_name||'');setTargets(member.targets||[]);setActive(member.active);}
  return <div className="publish-dialog"><section className="panel workspace-access" ref={root} role="dialog" aria-modal="true" aria-label="Доступ к каналам">
    <div className="post-drawer-head"><h2>Доступ к каналам</h2><button onClick={onClose}>Закрыть</button></div>
    {error&&<p role="alert">{error}</p>}
    <form onSubmit={e=>{e.preventDefault();save({channel});}}><h3>Подключить канал</h3>
      <label>Имя или ID канала<input required value={channel} onChange={e=>setChannel(e.target.value)} placeholder="@channel или -100…"/></label>
      <button disabled={busy}>Подключить</button></form>
    <form onSubmit={e=>{e.preventDefault();save({telegramId:id,name,targets,active});}}><h3>Редактор</h3>
      <label>Telegram ID<input required inputMode="numeric" value={id} onChange={e=>setId(e.target.value)}/></label>
      <label>Имя<input value={name} onChange={e=>setName(e.target.value)}/></label>
      <fieldset><legend>Каналы</legend>{data?.channels.map(c=>{const target='telegram:'+c.id;return <label key={c.id}>
        <input type="checkbox" checked={targets.includes(target)} onChange={e=>setTargets(a=>e.target.checked?[...a,target]:a.filter(t=>t!==target))}/> {c.label}</label>;})}</fieldset>
      <label><input type="checkbox" checked={active} onChange={e=>setActive(e.target.checked)}/> Доступ включён</label>
      <button disabled={busy}>Сохранить доступ</button></form>
    <h3>Участники</h3>{data?.members.map(m=><p key={m.telegram_id}>{m.display_name||m.telegram_id} · {m.role==='owner'?'владелец':m.active?'редактор':'отключён'}
      {m.role!=='owner'&&<button onClick={()=>edit(m)}>Изменить</button>}</p>)}
  </section></div>;
}
