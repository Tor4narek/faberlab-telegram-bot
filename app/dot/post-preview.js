'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { compileDocument, safeLink, plainBlocks } from '../../lib/post-document.mjs';

const profiles = {
  desktop:{label:'Telegram Desktop',font:'Open Sans, Arial, sans-serif',size:13,width:560},
  android:{label:'Android',font:'Roboto, Arial, sans-serif',size:16,width:360},
  apple:{label:'iPhone и Mac',font:'-apple-system, BlinkMacSystemFont, Arial, sans-serif',size:17,width:390},
  mac:{label:'Mac · широкий',font:'-apple-system, BlinkMacSystemFont, Arial, sans-serif',size:17,width:560}
};
function Inline({value}) {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map((v,i)=><Inline key={i} value={v}/>);
  if (!value) return null;
  const inner = <Inline value={value.text}/>;
  switch(value.type) {
    case 'bold':return <strong>{inner}</strong>;
    case 'italic':return <em>{inner}</em>;
    case 'underline':return <u>{inner}</u>;
    case 'strikethrough':return <s>{inner}</s>;
    case 'code':return <code>{inner}</code>;
    case 'spoiler':return <details className="tg-spoiler"><summary>Спойлер</summary>{inner}</details>;
    case 'url':return safeLink(value.url)?<a href={safeLink(value.url)} target="_blank" rel="noreferrer">{inner}</a>:inner;
    default:return inner;
  }
}
function Block({block:b}) {
  if (b.type==='photo') return b.assetId?<img className="tg-inline-photo" src={'/api/workspace/v1/media/'+b.assetId} alt={b.alt||''}/>:null;
  if (b.type==='heading') return <div className={'tg-heading h'+b.size}><Inline value={b.text}/></div>;
  if (b.type==='paragraph') return <div className="tg-paragraph"><Inline value={b.text}/></div>;
  if (b.type==='pre') return <pre><Inline value={b.text}/></pre>;
  if (b.type==='divider') return <hr/>;
  if (b.type==='blockquote'||b.type==='expandable_blockquote') {
    const content=b.blocks.map((x,i)=><Block key={i} block={x}/>);
    return b.type==='blockquote'?<blockquote>{content}</blockquote>:<details><summary>Цитата</summary><blockquote>{content}</blockquote></details>;
  }
  if (b.type==='list') return <div>{b.items.map((item,i)=><div className="tg-list" key={i}><span>{item.value?item.value+'.':'•'}</span><div>{item.blocks.map((x,j)=><Block key={j} block={x}/>)}</div></div>)}</div>;
  if (b.type==='table') return <div className="tg-table"><table><tbody>{b.cells.map((r,i)=><tr key={i}>{r.map((c,j)=><td key={j} style={{textAlign:c.align}}>{c.is_header?<strong><Inline value={c.text}/></strong>:<Inline value={c.text}/>}</td>)}</tr>)}</tbody></table></div>;
  return null;
}
export default function PostPreview({document:doc,target,channelLabel}) {
  const plain=!!target&&!target.startsWith('telegram:')&&target!=='telegram';
  const [profile,setProfile]=useState('desktop'),[dark,setDark]=useState(true);
  const scene=useRef(null),device=useRef(null);
  const [dimensions,setDimensions]=useState({available:560,height:0});
  useEffect(()=>{
    try {const saved=localStorage.getItem('faber-preview-profile');if(saved&&profiles[saved])setProfile(saved);}catch{}
  },[]);
  useEffect(()=>{
    if(!scene.current||!device.current)return;
    const observer=new ResizeObserver(()=>{
      if(scene.current&&device.current)setDimensions({available:scene.current.clientWidth-36,height:device.current.offsetHeight});
    });
    observer.observe(scene.current);observer.observe(device.current);
    return ()=>observer.disconnect();
  },[plain]);
  const compiled=useMemo(()=>{try{return {plan:compileDocument(plain?{...doc,cover:{mode:'none'},buttons:[]}:doc,target)}}catch(e){return {error:e.message}}},[doc,target,plain]);
  const p=profiles[profile], plan=compiled.plan, scale=Math.min(1,Math.max(0.1,dimensions.available/p.width));
  if(plain)return <section className="post-preview"><div className="preview-controls"><strong>Предпросмотр · {channelLabel||target}</strong></div>
    <div className="panel"><pre style={{whiteSpace:'pre-wrap'}}>{plan?plainBlocks(plan.blocks):compiled.error}</pre>
      <small>{plan?[...plainBlocks(plan.blocks)].length:0} символов</small></div></section>;
  return <section className="post-preview">
    <div className="preview-controls"><strong>Предпросмотр</strong>
      <select aria-label="Устройство Telegram" value={profile} onChange={e=>{setProfile(e.target.value);try{localStorage.setItem('faber-preview-profile',e.target.value);}catch{}}}>
        {Object.entries(profiles).map(([k,v])=><option key={k} value={k}>{v.label}</option>)}
      </select>
      <button type="button" onClick={()=>setDark(!dark)}>{dark?'☀ Светлая':'☾ Тёмная'}</button>
    </div>
    <div ref={scene} className={'tg-scene '+(dark?'dark':'light')}>
      <div className="tg-scale" style={{width:p.width*scale,height:dimensions.height?dimensions.height*scale:'auto'}}>
      <div ref={device} className="tg-device" style={{width:p.width,fontFamily:p.font,fontSize:p.size,transform:'scale('+scale+')',transformOrigin:'top left'}}>
      <div className="tg-channel"><span className="tg-avatar">F</span><div><b>{channelLabel||'Faber Lab'}</b><small>канал</small></div></div>
      {compiled.error?<p role="alert">{compiled.error}</p>:<div className="tg-bubble">
        {doc.cover.mode!=='none'&&doc.cover.assetId&&!doc.cover.below&&<img className="tg-cover" src={'/api/workspace/v1/media/'+doc.cover.assetId} alt="Обложка"/>}
        {plan.blocks.filter(b=>!(b.type==='photo'&&b.assetId===doc.cover.assetId)).map((b,i)=><Block key={i} block={b}/>)}
        {doc.cover.mode!=='none'&&doc.cover.assetId&&doc.cover.below&&<img className="tg-cover" src={'/api/workspace/v1/media/'+doc.cover.assetId} alt="Обложка"/>}
        <small className="tg-time">12:34 ✓✓</small>
      </div>}
      {doc.buttons.length>0&&<div className="tg-buttons">{[...new Set(doc.buttons.map(b=>b.row))].sort((a,b)=>a-b).map(r=><div key={r}>{doc.buttons.filter(b=>b.row===r).map((b,i)=><span key={i}>{b.text||'Кнопка'} ↗</span>)}</div>)}</div>}
    </div></div></div>
    {plan&&<small>{plan.method==='sendRichMessage'?'Rich Message':plan.method==='sendPhoto'?'Фото с подписью':'Текстовое сообщение'} · Вид может отличаться в приложении Telegram.</small>}
  </section>;
}
