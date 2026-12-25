'use client';
import { useEffect, useState } from 'react';
import { WorkspaceDialog, WorkspaceField } from './workspace-ui';

export default function WorkspaceAccess({request,onClose,onChanged}) {
  const [data,setData]=useState(null),[channel,setChannel]=useState(''),[id,setId]=useState(''),[name,setName]=useState('');
  const [detected,setDetected]=useState('');
  const [targets,setTargets]=useState([]),[active,setActive]=useState(true),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const [role,setRole]=useState('editor');
  useEffect(()=>{
    request('access').then(setData).catch(e=>setError(e.message));
  },[]);
  async function save(input){
    setBusy(true);setError('');try{setData(await request('access','POST',input));setChannel('');setDetected('');await onChanged?.();}
    catch(e){setError(e.message);}finally{setBusy(false);}
  }
  async function reload(){
    setBusy(true);setError('');try{setData(await request('access'));}
    catch(e){setError(e.message);}finally{setBusy(false);}
  }
  function edit(member){setId(String(member.telegram_id));setName(member.display_name||'');setTargets(member.targets||[]);setActive(member.active);setRole(member.role);}
  return <WorkspaceDialog title="Доступ к Workspace" onClose={onClose} size="wide" className="workspace-access">
    {error&&<p role="alert">{error}</p>}
    <h3>Подключить канал</h3>
    <p>Добавьте бота администратором канала с правом публикации.</p>
    {!!data?.discovered?.length&&<form onSubmit={e=>{e.preventDefault();save({channel:detected});}}>
      <label>Обнаруженные каналы<select value={detected} onChange={e=>setDetected(e.target.value)} required>
        <option value="">Выберите канал</option>
        {data.discovered.map(c=><option key={c.id} value={c.id}>{c.title||c.id}</option>)}
      </select></label>
      <button disabled={busy||!detected}>Подключить выбранный</button>
    </form>}
    <button type="button" disabled={busy} onClick={reload}>Обновить список каналов</button>
    <form onSubmit={e=>{e.preventDefault();save({channel});}}>
      <WorkspaceField label="Имя или ID канала" required value={channel} onChange={setChannel} placeholder="@channel или -100…"/>
      <button disabled={busy}>Подключить</button></form>
    <form onSubmit={e=>{e.preventDefault();save({telegramId:id,name,targets,active,role});}}><h3>Пользователь Telegram</h3>
      <WorkspaceField label="Telegram ID" required inputMode="numeric" value={id} onChange={setId}/>
      <WorkspaceField label="Имя" value={name} onChange={setName}/>
      <label>Права<select value={role} onChange={e=>{setRole(e.target.value);if(e.target.value==='owner')setActive(true);}}><option value="editor">Редактор каналов</option><option value="owner">Администратор Workspace</option></select></label>
      {role==='owner'&&<p>Полный доступ к постам, лидам, канбану и настройкам.</p>}
      <fieldset><legend>Каналы</legend>{data?.channels.map(c=>{const target='telegram:'+c.id;return <label key={c.id}>
        <input type="checkbox" checked={targets.includes(target)} onChange={e=>setTargets(a=>e.target.checked?[...a,target]:a.filter(t=>t!==target))}/> {c.label}</label>;})}</fieldset>
      <label><input type="checkbox" checked={active} onChange={e=>setActive(e.target.checked)}/> Доступ включён</label>
      <button disabled={busy}>Сохранить доступ</button></form>
    <h3>Участники</h3>{data?.members.map(m=><p key={m.telegram_id}>{m.display_name||m.telegram_id} · {m.role==='owner'?'администратор':m.active?'редактор':'отключён'}
      <button onClick={()=>edit(m)}>Изменить</button></p>)}
  </WorkspaceDialog>;
}
