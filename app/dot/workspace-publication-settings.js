'use client';
import { useEffect, useState } from 'react';
import { DialogActions, WorkspaceField } from './workspace-ui';
export default function WorkspacePublicationSettings({request,destinations,workspaceId=null}){
  const [config,setConfig]=useState(null),[channel,setChannel]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const path='publication-settings'+(workspaceId?'?workspaceId='+encodeURIComponent(workspaceId):'');
  useEffect(()=>{let live=true;request(path).then(x=>{if(live){setConfig(x);setChannel(x.testChannel);}}).catch(e=>{if(live)setError(e.message);});return ()=>{live=false;};},[path]);
  async function save(){
    setBusy(true);setError('');try{const x=await request(path,'POST',{testChannel:channel});setConfig(x);}
    catch(e){setError(e.message);}finally{setBusy(false);}
  }
  const options=destinations
    .filter(d=>d.platform==='telegram'&&(d.workspaceId||null)===workspaceId)
    .map(d=>[d.id.slice(9),d.label]);
  return <section className="post-publication-settings">
    {workspaceId&&<h3>Настройки публикации</h3>}
    <WorkspaceField label="Приватный тестовый канал" value={channel} onChange={setChannel}
      options={[[ '', 'Не выбран' ],...options]}/>
    {error&&<p role="alert">{error}</p>}
    {config?.testedAt&&<p>Последняя тестовая отправка {new Date(config.testedAt).toLocaleString('ru-RU')}</p>}
    <DialogActions>
      {!workspaceId&&<button type="button" disabled={busy} onClick={async()=>{setBusy(true);setError('');try{await request('webhook','POST',{});setError('Webhook проверен');}
        catch(e){setError(e.message);}finally{setBusy(false);}}}>Проверить webhook</button>}
      <button type="button" className="primary" disabled={busy||!config} onClick={save}>Сохранить канал</button>
    </DialogActions>
  </section>;
}
