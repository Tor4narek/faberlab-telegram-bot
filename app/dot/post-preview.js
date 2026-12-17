'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { compileDocument, safeLink, plainBlocks } from '../../lib/post-document.mjs';
import { richButtonLink } from '../../lib/post-blocks.mjs';
import { MapViewport } from './rich-block-controls';
import './rich-block-controls.css';
import DocumentAttachment from './document-attachment';
import VisualMedia from './visual-media';
import katex from 'katex';
import 'katex/dist/katex.min.css';

const profiles = {
  desktop:{label:'Telegram Desktop',font:'Open Sans, Arial, sans-serif',size:13,width:560},
  android:{label:'Android',font:'Roboto, Arial, sans-serif',size:16,width:360},
  apple:{label:'iPhone и Mac',font:'-apple-system, BlinkMacSystemFont, Arial, sans-serif',size:17,width:390},
  mac:{label:'Mac · широкий',font:'-apple-system, BlinkMacSystemFont, Arial, sans-serif',size:17,width:560}
};
const methodLabels = {
  sendMessage:'Текстовое сообщение', sendPhoto:'Фото с подписью',
  sendMediaGroup:'Альбом', sendRichMessage:'Rich Message'
};
function InlineSpoiler({children}) {
  const [revealed,setRevealed]=useState(false);
  if(revealed)return children;
  return <span className="tg-spoiler" role="button" tabIndex={0} aria-label="Показать спойлер"
    onClick={()=>setRevealed(true)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();setRevealed(true);}}}>
    <span inert aria-hidden="true">{children}</span>
  </span>;
}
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
    case 'spoiler':return <InlineSpoiler>{inner}</InlineSpoiler>;
    case 'url':return safeLink(value.url)?<a href={safeLink(value.url)} target="_blank" rel="noreferrer">{inner}</a>:inner;
    case 'button':return <RichButton button={value.button} inline/>;
    case 'custom_emoji':return <span title={'Emoji '+value.custom_emoji_id}>{value.alternative_text}</span>;
    case 'date_time':return <time dateTime={new Date(value.unix_time*1000).toISOString()}>{new Date(value.unix_time*1000).toLocaleString('ru-RU')}</time>;
    case 'anchor_link':return <a href={'#tg-'+value.anchor_name}>{inner}</a>;
    case 'reference_link':return <a href={'#tg-'+value.reference_name}>{inner}</a>;
    case 'reference':return <span id={'tg-'+value.name}>{inner}</span>;
    case 'mathematical_expression':return <MathView expression={value.expression}/>;
    default:return inner;
  }
}
function RichButton({button:b,inline=false}) {
  if(!b)return null;
  const className=(inline?'tg-inline-button':'tg-rich-button')+' style-'+(b.style||'default');
  const content=<><Inline value={b.text}/> <span aria-hidden="true">{b.copy_text?'▣':'↗'}</span></>;
  if(b.copy_text)return <button type="button" className={className} onClick={()=>navigator.clipboard?.writeText(b.copy_text.text)}>{content}</button>;
  const url=richButtonLink(b.url);
  return url?<a className={className} href={url} target="_blank" rel="noreferrer">{content}</a>:<span className={className}>{content}</span>;
}
function Slides({blocks}) {
  const [index,setIndex]=useState(0), current=Math.min(index,Math.max(0,blocks.length-1));
  if(!blocks.length)return null;
  return <div className="tg-slides-stage"><Block block={blocks[current]}/>
    {blocks.length>1&&<>
      <button type="button" aria-label="Предыдущий слайд" className="tg-slide-prev" disabled={!current} onClick={()=>setIndex(current-1)}>‹</button>
      <button type="button" aria-label="Следующий слайд" className="tg-slide-next" disabled={current===blocks.length-1} onClick={()=>setIndex(current+1)}>›</button>
      <span className="tg-slide-count">{current+1}/{blocks.length}</span>
    </>}
  </div>;
}
function MathView({expression}) {
  let html;try{html=katex.renderToString(expression||'',{throwOnError:true,trust:false});}catch{return <code>{expression}</code>;}
  return <span dangerouslySetInnerHTML={{__html:html}}/>;
}
function SpoilerMedia({hidden,children}) {
  const [revealed,setRevealed]=useState(false);
  if(!hidden)return children;
  return <div className="tg-media-spoiler">
    <div className={revealed?'':'tg-media-concealed'} inert={!revealed}>{children}</div>
    {!revealed&&<button type="button" onClick={()=>setRevealed(true)}>Показать медиа</button>}
  </div>;
}
function ExpandableQuote({children}) {
  const [expanded,setExpanded]=useState(false);
  return <blockquote className="tg-expandable-quote">
    <div className={expanded?'':'tg-quote-collapsed'}>{children}</div>
    <button type="button" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>{expanded?'Свернуть':'Показать полностью'}</button>
  </blockquote>;
}
function Block({block:b}) {
  const mediaUrl=b.assetId?'/api/workspace/v1/media/'+b.assetId:null;
  const caption=b.caption?.text??b.caption;
  const cap=caption?<div className="tg-caption"><Inline value={caption}/>{b.caption?.credit&&<Inline value={b.caption.credit}/>}</div>:null;
  if (b.type==='photo') return mediaUrl?<figure>
    <SpoilerMedia key={mediaUrl} hidden={b.photo?.has_spoiler}><img className="tg-inline-photo" src={mediaUrl} alt={b.alt||''}/></SpoilerMedia>
    {cap}
  </figure>:null;
  if (['video','animation'].includes(b.type))return mediaUrl?<figure>
    <SpoilerMedia key={mediaUrl} hidden={b[b.type]?.has_spoiler}>
      <VisualMedia key={mediaUrl} src={mediaUrl} type={b.type} filename={b.filename} className={/\.gif$/i.test(b.filename||'')?'tg-inline-photo':undefined} alt={b.type==='animation'?'GIF':''}/>
    </SpoilerMedia>{cap}
  </figure>:null;
  if (b.type==='audio')return mediaUrl?<figure>{b.audioCoverId&&<img className="audio-cover-thumb" src={'/api/workspace/v1/media/'+b.audioCoverId} alt="Обложка аудио"/>}<audio controls src={mediaUrl}/>{cap}</figure>:null;
  if (b.type==='document')return mediaUrl?<figure>
    <DocumentAttachment assetId={b.assetId} filename={b.filename} byteSize={b.byteSize}/>{cap}
  </figure>:null;
  if (b.type==='heading') return <div className={'tg-heading h'+b.size}><Inline value={b.text}/></div>;
  if (b.type==='paragraph') return <div className="tg-paragraph"><Inline value={b.text}/></div>;
  if (b.type==='pre') return <pre><Inline value={b.text}/></pre>;
  if (b.type==='footer')return <footer><Inline value={b.text}/></footer>;
  if (b.type==='pullquote')return <aside className="tg-pullquote"><Inline value={b.text}/>{b.credit&&<small><Inline value={b.credit}/></small>}</aside>;
  if (b.type==='mathematical_expression')return <div className="tg-formula"><MathView expression={b.expression}/></div>;
  if (b.type==='anchor')return <span id={'tg-'+b.name}/>;
  if (b.type==='details')return <details open={b.is_open}><summary><Inline value={b.summary}/></summary>{b.blocks.map((x,i)=><Block key={i} block={x}/>)}</details>;
  if (b.type==='buttons')return <div className="tg-buttons"><div className={'tg-rich-buttons-row '+(!b.align?'fill':'')}
    style={{justifyContent:b.align||'stretch'}}>{b.buttons.map((x,i)=><RichButton key={i} button={x}/>)}</div></div>;
  if (b.type==='slideshow')return <figure className="tg-slideshow"><Slides blocks={b.blocks}/>{cap}</figure>;
  if (['collage','album'].includes(b.type))return <figure className={'tg-'+b.type}><div>{b.blocks.map((x,i)=><Block key={i} block={x}/>)}</div>{cap}</figure>;
  if (b.type==='map'){
    const value={...b.location,zoom:b.zoom,width:b.width,height:b.height};
    return <figure><MapViewport value={value}/>{cap}</figure>;
  }
  if (b.type==='divider') return <hr/>;
  if (b.type==='blockquote'||b.type==='expandable_blockquote') {
    const content=<>{b.blocks.map((x,i)=><Block key={i} block={x}/>)}{b.credit&&<cite><Inline value={b.credit}/></cite>}</>;
    return b.type==='blockquote'?<blockquote>{content}</blockquote>:<ExpandableQuote>{content}</ExpandableQuote>;
  }
  if (b.type==='list') return <div>{b.items.map((item,i)=><div className="tg-list" key={i}><span>{item.has_checkbox?(item.is_checked?'☑':'☐'):item.value?item.value+'.':'•'}</span><div>{item.blocks.map((x,j)=><Block key={j} block={x}/>)}</div></div>)}</div>;
  if (b.type==='table') return <div className={'tg-table'+(b.is_bordered?' bordered':'')+(b.is_striped?' striped':'')+(b.is_compact?' compact':'')}>
    <table><tbody>{b.cells.map((r,i)=><tr key={i}>{r.map((c,j)=><td key={j} colSpan={c.colspan||1} rowSpan={c.rowspan||1} style={{textAlign:c.align,verticalAlign:c.valign}}>{c.is_header?<strong><Inline value={c.text}/></strong>:<Inline value={c.text}/>}</td>)}</tr>)}</tbody></table>
    {b.caption&&<div className="tg-caption"><Inline value={b.caption}/></div>}
  </div>;
  return null;
}
export default function PostPreview({document:doc,target,channelLabel,publicationPlan,showFeed=false}) {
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
      if(scene.current&&device.current){
        const style=getComputedStyle(scene.current);
        const available=scene.current.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight);
        setDimensions({available,height:device.current.offsetHeight});
      }
    });
    observer.observe(scene.current);observer.observe(device.current);
    return ()=>observer.disconnect();
  },[plain]);
  const compiled=useMemo(()=>{
    if(publicationPlan)return {plan:publicationPlan};
    try {return {plan:compileDocument(plain?{...doc,cover:{mode:'none'},buttons:[]}:doc,target)};}
    catch(e){return {error:e.message};}
  },[doc,target,plain,publicationPlan]);
  const p=profiles[profile], plan=compiled.plan, scale=Math.min(1,Math.max(0.1,dimensions.available/p.width));
  if(plain){
    const text=publicationPlan?.text??(plan?plainBlocks(plan.blocks):'');
    return <section className="post-preview"><div className="preview-controls"><strong>Предпросмотр · {channelLabel||target}</strong></div>
      <div className="panel"><pre>{compiled.error||text}</pre><small>{[...text].length} символов</small></div></section>;
  }
  const channel=channelLabel||'Faber Lab';
  const coverId=plan?.method==='sendPhoto'&&(publicationPlan?plan.coverId:doc.cover.assetId);
  const coverBelow=publicationPlan?plan.coverBelow:doc.cover.below;
  const coverSpoiler=publicationPlan?plan.coverSpoiler:doc.cover.spoiler;
  const cover=coverId?<SpoilerMedia key={coverId} hidden={coverSpoiler}>
    <img className="tg-cover" src={'/api/workspace/v1/media/'+coverId} alt="Обложка"/>
  </SpoilerMedia>:null;
  const buttons=plan?.method==='sendMediaGroup'?[]:(publicationPlan?.buttons??doc.buttons);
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
      <div className="tg-channel"><span className="tg-avatar" aria-hidden="true">{Array.from(channel)[0]?.toUpperCase()}</span>
        <div><b>{channel}</b><small>{showFeed?'Пример ленты канала':'канал'}</small></div></div>
      {showFeed&&<div className="tg-feed-date">Сегодня</div>}
      {compiled.error?<p role="alert">{compiled.error}</p>:<div className="tg-bubble">
        {!coverBelow&&cover}
        {(plan.blocks||[]).map((b,i)=><Block key={i} block={b}/>)}
        {coverBelow&&cover}
        <small className="tg-time">12:34</small>
      </div>}
      {buttons.length>0&&<div className="tg-buttons">{[...new Set(buttons.map(b=>b.row))].sort((a,b)=>a-b).map(r=><div key={r}>{buttons.filter(b=>b.row===r).map((b,i)=><span key={i}>{b.text||'Кнопка'} ↗</span>)}</div>)}</div>}
    </div></div></div>
    {plan&&<small>{methodLabels[plan.method]} · Вид может отличаться в приложении Telegram.</small>}
  </section>;
}
