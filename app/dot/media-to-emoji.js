'use client';
import { useEffect, useRef, useState } from 'react';
import { WorkspaceDialog, DialogActions } from './workspace-ui';

async function prepare(blob,format){
  if(blob.size>100_000_000)throw Error('Для преобразования выберите файл до 100 МБ');
  if(format==='video')return new Promise((resolve,reject)=>{
    const worker=new Worker('/workspace/emoji-worker.js');
    worker.onmessage=({data})=>{worker.terminate();data.error?reject(Error(data.error)):resolve(data.blob);};
    worker.onerror=()=>{worker.terminate();reject(Error('Ошибка преобразования видео'));};worker.postMessage(blob);
  });
  let image,objectUrl;
  if(blob.type.startsWith('video/')){
    objectUrl=URL.createObjectURL(blob);image=document.createElement('video');image.muted=true;image.src=objectUrl;
    await new Promise((resolve,reject)=>{image.onloadeddata=resolve;image.onerror=()=>reject(Error('Не удалось открыть видео'));});
  }else image=await createImageBitmap(blob);
  const canvas=document.createElement('canvas');canvas.width=canvas.height=100;
  const width=image.videoWidth||image.width,height=image.videoHeight||image.height;
  const ctx=canvas.getContext('2d'),scale=Math.min(100/width,100/height),w=width*scale,h=height*scale;
  ctx.drawImage(image,(100-w)/2,(100-h)/2,w,h);image.close?.();if(objectUrl)URL.revokeObjectURL(objectUrl);
  return new Promise((resolve,reject)=>canvas.toBlob(x=>x?resolve(x):reject(Error('Ошибка изображения')),'image/png'));
}
export default function MediaToEmoji({block,workspaceId,onClose,onInsert}){
  const [config,setConfig]=useState(null),[format,setFormat]=useState(block.type==='photo'?'static':'video'),[preview,setPreview]=useState('');
  const [owner,setOwner]=useState(''),[title,setTitle]=useState('Faber Lab'),[fallback,setFallback]=useState('✨'),[setName,setSetName]=useState('');
  const [busy,setBusy]=useState(false),[error,setError]=useState('');const prepared=useRef(null),requestId=useRef(crypto.randomUUID());
  const path='/api/workspace/v1/emoji/conversion'+(workspaceId?'?workspaceId='+encodeURIComponent(workspaceId):'');
  useEffect(()=>{let live=true;fetch(path).then(async r=>{const x=await r.json();if(!r.ok)throw Error(x.error);if(live)setConfig(x);})
    .catch(e=>{if(live)setError(e.message);});return ()=>{live=false;};},[path]);
  useEffect(()=>()=>{if(preview)URL.revokeObjectURL(preview);},[preview]);
  async function generate(){
    setBusy(true);setError('');prepared.current=null;setPreview('');
    try{
      const r=await fetch('/api/workspace/v1/media/'+block.assetId);if(!r.ok)throw Error('Файл недоступен');
      const blob=await prepare(await r.blob(),format);if(blob.size>256000)throw Error('Файл больше 256 КБ');
      prepared.current=blob;setPreview(URL.createObjectURL(blob));requestId.current=crypto.randomUUID();
    }catch(e){setError(e.message);}finally{setBusy(false);}
  }
  async function submit(){
    if(!prepared.current||!window.confirm('Создать эмодзи в Telegram для указанного владельца?'))return;
    setBusy(true);setError('');try{
      const form=new FormData();for(const [k,v] of Object.entries({requestId:requestId.current,owner,title,fallback,setName,format,test:String(!config?.verified)}))form.set(k,v);
      form.set('file',prepared.current,format==='static'?'emoji.png':'emoji.webm');
      const r=await fetch(path,{method:'POST',body:form}),data=await r.json();if(!r.ok)throw Error(data.error||'Ошибка Telegram');
      onInsert(data.item);
    }catch(e){setError(e.message);}finally{setBusy(false);}
  }
  return <WorkspaceDialog title="Медиа в эмодзи" onClose={onClose}><p>Исходный файл останется в посте. Эмодзи добавится рядом с ним.</p>
    {config&&!config.verified&&<p>Транспорт ещё не проверен. Доступно тестовое создание пака.</p>}
    <label>Формат<select value={format} onChange={e=>{setFormat(e.target.value);prepared.current=null;setPreview('');}}>
      <option value="static">Статичный</option>{block.type!=='photo'&&<option value="video">Видео</option>}</select></label>
    <button disabled={busy||!config} onClick={generate}>Подготовить превью</button>
    {preview&&(format==='video'?<video src={preview} autoPlay loop muted width="100" height="100"/>:<img src={preview} width="100" height="100" alt="Превью эмодзи"/>)}
    <label>Telegram ID владельца<input value={owner} onChange={e=>setOwner(e.target.value)} inputMode="numeric"/></label>
    <label>Пак<select value={setName} onChange={e=>{setSetName(e.target.value);const p=config?.sets.find(s=>s.name===e.target.value);if(p){setOwner(String(p.owner_telegram_id));setTitle(p.title);}}}>
      <option value="">Новый пак</option>{config?.sets.map(s=><option key={s.name} value={s.name}>{s.title}</option>)}</select></label>
    {!setName&&<label>Название пака<input value={title} onChange={e=>setTitle(e.target.value)}/></label>}
    <label>Обычный эмодзи<input value={fallback} onChange={e=>setFallback(e.target.value)}/></label>
    {error&&<p role="alert">{error}</p>}
    <DialogActions><button className="primary" disabled={busy||!preview||!owner||!config} onClick={submit}>{config?.verified?'Создать эмодзи':'Создать тестовый эмодзи'}</button> <button disabled={busy} onClick={onClose}>Закрыть</button></DialogActions>
  </WorkspaceDialog>;
}
