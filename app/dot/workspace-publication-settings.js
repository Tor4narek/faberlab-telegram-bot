'use client';
import { useEffect, useState } from 'react';
export default function WorkspacePublicationSettings({request,destinations,workspaceId=null}){
  const [config,setConfig]=useState(null),[channel,setChannel]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const path='publication-settings'+(workspaceId?'?workspaceId='+encodeURIComponent(workspaceId):'');
  useEffect(()=>{let live=true;request(path).then(x=>{if(live){setConfig(x);setChannel(x.testChannel);}}).catch(e=>{if(live)setError(e.message);});return ()=>{live=false;};},[path]);
  async function save(enabled){
    setBusy(true);setError('');try{const x=await request(path,'POST',{testChannel:channel,richEnabled:enabled});setConfig(x);}
    catch(e){setError(e.message);}finally{setBusy(false);}
  }
  return <section className="post-publication-settings"><h3>Настройки публикации</h3>
    {error&&<p role="alert">{error}</p>}
    <label>Приватный тестовый канал<select value={channel} onChange={e=>setChannel(e.target.value)}>
      <option value="">Не выбран</option>
      {destinations.filter(d=>d.platform==='telegram'&&(d.workspaceId||null)===workspaceId).map(d=><option key={d.id} value={d.id.slice(9)}>{d.label}</option>)}
    </select></label>
    <button disabled={busy||!config} onClick={()=>save(channel===config?.testChannel&&!!config?.richEnabled)}>Сохранить канал</button>
    <p>{config?.testedAt?'Тест Rich Messages выполнен '+new Date(config.testedAt).toLocaleString('ru-RU'):'Для Rich Messages отправьте тестовую копию из предпросмотра.'}</p>
    <button disabled={busy||!config||(!config.richEnabled&&(!config.testedAt||channel!==config.testChannel))}
      onClick={()=>{if(config.richEnabled||window.confirm('Вы проверили тестовую публикацию в Telegram?'))save(!config.richEnabled);}}>
      {config?.richEnabled?'Выключить Rich Messages':'Включить Rich Messages'}
    </button>
    {!workspaceId&&<button disabled={busy} onClick={async()=>{setBusy(true);setError('');try{await request('webhook','POST',{});setError('Webhook проверен');}
      catch(e){setError(e.message);}finally{setBusy(false);}}}>Проверить webhook</button>}
  </section>;
}
