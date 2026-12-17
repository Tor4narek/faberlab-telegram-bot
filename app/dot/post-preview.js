'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { compileDocument, safeLink, plainBlocks } from '../../lib/post-document.mjs';
import katex from 'katex';
import 'katex/dist/katex.min.css';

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
    case 'button':return safeLink(value.button?.url)?<a className="tg-inline-button" href={safeLink(value.button.url)}>{value.button.text} ↗</a>:null;
    case 'custom_emoji':return <span title={'Emoji '+value.custom_emoji_id}>{value.alternative_text}</span>;
    case 'date_time':return <time dateTime={new Date(value.unix_time*1000).toISOString()}>{new Date(value.unix_time*1000).toLocaleString('ru-RU')}</time>;
    case 'anchor_link':return <a href={'#tg-'+value.anchor_name}>{inner}</a>;
    case 'reference_link':return <a href={'#tg-'+value.reference_name}>{inner}</a>;
    case 'reference':return <span id={'tg-'+value.name}>{inner}</span>;
    case 'mathematical_expression':return <MathView expression={value.expression}/>;
    default:return inner;
  }
}
function MathView({expression}) {
  let html;try{html=katex.renderToString(expression||'',{throwOnError:true,trust:false});}catch{return <code>{expression}</code>;}
  return <span dangerouslySetInnerHTML={{__html:html}}/>;
}
function Block({block:b}) {
  const mediaUrl=b.assetId?'/api/workspace/v1/media/'+b.assetId:null;
  const caption=b.caption?.text??b.caption;
  const cap=caption?<div className="tg-caption"><Inline value={caption}/>{b.caption?.credit&&<Inline value={b.caption.credit}/>}</div>:null;
  if (b.type==='photo') return mediaUrl?<figure><img className="tg-inline-photo" src={mediaUrl} alt={b.alt||''}/>{cap}</figure>:null;
  if (['video','animation'].includes(b.type))return mediaUrl?<figure><video controls={b.type==='video'} autoPlay={b.type==='animation'} muted={b.type==='animation'} loop={b.type==='animation'} src={mediaUrl}/>{cap}</figure>:null;
  if (b.type==='audio')return mediaUrl?<figure>{b.audioCoverId&&<img className="audio-cover-thumb" src={'/api/workspace/v1/media/'+b.audioCoverId} alt="Обложка аудио"/>}<audio controls src={mediaUrl}/>{cap}</figure>:null;
  if (b.type==='document')return mediaUrl?<figure><a href={mediaUrl} download>▤ Файл</a>{cap}</figure>:null;
  if (b.type==='heading') return <div className={'tg-heading h'+b.size}><Inline value={b.text}/></div>;
  if (b.type==='paragraph') return <div className="tg-paragraph"><Inline value={b.text}/></div>;
  if (b.type==='pre') return <pre><Inline value={b.text}/></pre>;
  if (b.type==='footer')return <footer><Inline value={b.text}/></footer>;
  if (b.type==='pullquote')return <aside className="tg-pullquote"><Inline value={b.text}/>{b.credit&&<small><Inline value={b.credit}/></small>}</aside>;
  if (b.type==='mathematical_expression')return <div className="tg-formula"><MathView expression={b.expression}/></div>;
  if (b.type==='anchor')return <span id={'tg-'+b.name}/>;
  if (b.type==='details')return <details open={b.is_open}><summary><Inline value={b.summary}/></summary>{b.blocks.map((x,i)=><Block key={i} block={x}/>)}</details>;
  if (b.type==='buttons')return <div className="tg-buttons"><div style={{justifyContent:b.align}}>{b.buttons.map((x,i)=><a key={i} href={safeLink(x.url)||undefined}>{x.text} ↗</a>)}</div></div>;
  if (['collage','slideshow','album'].includes(b.type))return <figure className={'tg-'+b.type}><div>{b.blocks.map((x,i)=><Block key={i} block={x}/>)}</div>{cap}</figure>;
  if (b.type==='map'){
    const lat=b.location.latitude,lon=b.location.longitude,delta=180/Math.pow(2,b.zoom);
    const src='https://www.openstreetmap.org/export/embed.html?bbox='+[lon-delta,Math.max(-90,lat-delta/2),lon+delta,Math.min(90,lat+delta/2)].join(',')+'&marker='+lat+','+lon;
    return <figure><iframe title="Карта" loading="lazy" src={src} style={{width:'100%',height:Math.min(b.height,400),border:0}}/>{cap}</figure>;
  }
  if (b.type==='divider') return <hr/>;
  if (b.type==='blockquote'||b.type==='expandable_blockquote') {
    const content=<>{b.blocks.map((x,i)=><Block key={i} block={x}/>)}{b.credit&&<cite><Inline value={b.credit}/></cite>}</>;
    return b.type==='blockquote'?<blockquote>{content}</blockquote>:<details><summary>Цитата</summary><blockquote>{content}</blockquote></details>;
  }
  if (b.type==='list') return <div>{b.items.map((item,i)=><div className="tg-list" key={i}><span>{item.has_checkbox?(item.is_checked?'☑':'☐'):item.value?item.value+'.':'•'}</span><div>{item.blocks.map((x,j)=><Block key={j} block={x}/>)}</div></div>)}</div>;
  if (b.type==='table') return <div className="tg-table"><table><tbody>{b.cells.map((r,i)=><tr key={i}>{r.map((c,j)=><td key={j} style={{textAlign:c.align}}>{c.is_header?<strong><Inline value={c.text}/></strong>:<Inline value={c.text}/>}</td>)}</tr>)}</tbody></table>{b.caption&&<Inline value={b.caption}/>}</div>;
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
