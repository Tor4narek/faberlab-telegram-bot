'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { catalog, createBlock, blockId, cloneBlock, importMarkdown, plainInline, blockLink } from '../../lib/post-blocks.mjs';
import InlineEditor, { inlineCommand } from './block-inline';
import EmojiLibrary from './emoji-library';
import MediaToEmoji from './media-to-emoji';
import { prepareImage, audioInfo, removeBackground, videoAsAnimation } from './media-client';
import { zonedDateTime, localDateTime } from '../../lib/time-zone.mjs';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import './block-editor.css';

const copy=structuredClone;
function locations(blocks,parent=null) {
  const out=[];
  blocks.forEach((b,index)=>{
    out.push({b,index,parent});
    if(b.children)out.push(...locations(b.children,b.id));
    if(b.items)b.items.forEach(i=>{if(i.children)out.push(...locations(i.children,i.id));if(i.extra)out.push(...locations(i.extra,i.id));});
  });
  return out;
}
function container(blocks,parent) {
  if(!parent)return blocks;
  const found=locations(blocks).find(x=>x.b.id===parent)?.b;
  if(found)return found.children||(found.children=[]);
  for(const {b} of locations(blocks))if(b.items){const i=b.items.find(x=>x.id===parent);if(i)return i.children||(i.children=[]);}
  return null;
}
function spliceBlock(blocks,id) {
  const x=locations(blocks).find(x=>x.b.id===id);
  return x?container(blocks,x.parent)?.splice(x.index,1)[0]:null;
}
function contains(b,id){return b.id===id||(b.children||[]).some(x=>contains(x,id))||(b.items||[]).some(i=>[...(i.children||[]),...(i.extra||[])].some(x=>contains(x,id)));}
function Field({label,value,onChange,options,type='text',min,max,step}) {
  return <label className="block-field"><span>{label}</span>{options?
    <select value={value??''} onChange={e=>onChange(e.target.value)}>{options.map(([v,t])=><option key={v} value={v}>{t}</option>)}</select>:
    <input type={type} min={min} max={max} step={step} value={value??''} onChange={e=>onChange(type==='number'?Number(e.target.value):e.target.value)}/>}</label>;
}
function MathPreview({expression}) {
  const html=useMemo(()=>{try{return katex.renderToString(expression||'\\square',{throwOnError:true,trust:false,output:'htmlAndMathml'});}catch(e){return null;}},[expression]);
  return html?<div className="block-math" dangerouslySetInnerHTML={{__html:html}}/>:<p role="alert">Проверьте синтаксис LaTeX</p>;
}
function TableBlock({block:b,change,editToken,caption}) {
  const [cell,setCell]=useState([0,0]);
  const row=Math.min(cell[0],b.rows.length-1),col=Math.min(cell[1],b.rows[0].length-1);
  const mutate=fn=>{const rows=copy(b.rows);fn(rows);change(b.id,{rows});};
  const move=(a,i,n)=>{if(i+n>=0&&i+n<a.length)a.splice(i+n,0,a.splice(i,1)[0]);};
  const blank=()=>({text:'',header:false,align:'left'});
  return <div className="block-table"><div className="block-table-scroll"><table><tbody>{b.rows.map((r,i)=><tr key={i}>
    {r.map((c,j)=><td key={j} className={c.header?'header':''}><InlineEditor value={c.text} label={'Ячейка '+(i+1)+'-'+(j+1)} align={c.align}
      onTokenEdit={editToken} onFocus={()=>setCell([i,j])} onChange={v=>mutate(a=>a[i][j].text=v)}/>
      <div className="cell-tools"><button type="button" title="Заголовочная ячейка" onClick={()=>{setCell([i,j]);mutate(a=>a[i][j].header=!a[i][j].header);}}>H</button>
      <select aria-label="Выравнивание ячейки" value={c.align||'left'} onChange={e=>mutate(a=>a[i][j].align=e.target.value)}><option value="left">Лево</option><option value="center">Центр</option><option value="right">Право</option></select></div>
    </td>)}</tr>)}</tbody></table></div>
    <small>Выбрана ячейка {row+1}–{col+1}</small>
    <div className="block-actions">
      <button onClick={()=>{mutate(a=>a.splice(row+1,0,a[0].map(blank)));setCell([row+1,col]);}}>＋ Строка</button>
      <button onClick={()=>{mutate(a=>a.forEach(r=>r.splice(col+1,0,blank())));setCell([row,col+1]);}}>＋ Столбец</button>
      <button disabled={b.rows.length<2} onClick={()=>{mutate(a=>a.splice(row,1));setCell([Math.max(0,row-1),col]);}}>− Строка</button>
      <button disabled={b.rows[0].length<2} onClick={()=>{mutate(a=>a.forEach(r=>r.splice(col,1)));setCell([row,Math.max(0,col-1)]);}}>− Столбец</button>
      {[-1,1].map(n=><button key={'r'+n} disabled={row+n<0||row+n>=b.rows.length} onClick={()=>{mutate(a=>move(a,row,n));setCell([row+n,col]);}}>Строка {n<0?'↑':'↓'}</button>)}
      {[-1,1].map(n=><button key={'c'+n} disabled={col+n<0||col+n>=b.rows[0].length} onClick={()=>{mutate(a=>a.forEach(r=>move(r,col,n)));setCell([row,col+n]);}}>Столбец {n<0?'←':'→'}</button>)}
    </div>
    {['bordered','striped','compact'].map((k,i)=><label key={k}><input type="checkbox" checked={!!b[k]} onChange={e=>change(b.id,{[k]:e.target.checked})}/> {['Границы','Полосы','Компактно'][i]}</label>)}
    {caption}
  </div>;
}
export default function BlockEditor({blockDocument,markdown,onChange,upload,onSettings,workspaceId,canConvert=false,disabled=false}) {
  const initial=useMemo(()=>{
    if(blockDocument)return copy(blockDocument);
    try {const d=importMarkdown(markdown||'');if(!d.blocks.length)d.blocks.push(createBlock('paragraph'));return d;}
    catch(e){return {version:2,blocks:[{...createBlock('paragraph'),text:markdown||''}],importError:e.message};}
  // The parent remounts this editor when switching documents or source views.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[]);
  const [doc,setDoc]=useState(initial),[active,setActive]=useState(initial.blocks[0]?.id||null);
  const [menu,setMenu]=useState(null),[query,setQuery]=useState(''),[choice,setChoice]=useState(0);
  const [floating,setFloating]=useState(null),[message,setMessage]=useState(initial.importError||'');
  const [uploads,setUploads]=useState([]),[drag,setDrag]=useState(null);
  const [processing,setProcessing]=useState(null);
  const [tokenDialog,setTokenDialog]=useState(null);
  const [moveDialog,setMoveDialog]=useState(null);
  const [emojiMedia,setEmojiMedia]=useState(null);
  const savedRange=useRef(null);
  const tokenElement=useRef(null),touch=useRef(null);
  const controllers=useRef(new Map());
  const root=useRef(null),search=useRef(null),markdownInput=useRef(null),current=useRef(doc),history=useRef({undo:[],redo:[],last:0,group:''});
  const focusAfter=useRef(null),fileInput=useRef(null),uploadKind=useRef('media'),activeInput=useRef(null);
  const groupTypes=['gallery','collage','slideshow'],mediaTypes=['photo','video','animation'];
  const insideGroup=menu?.position==='inside'&&groupTypes.includes(locations(doc.blocks).find(x=>x.b.id===menu.id)?.b.type);
  const matches=catalog.filter(x=>(!insideGroup||['photo','video'].includes(x.key))&&x.label.toLowerCase().includes(query.toLowerCase()));
  const canEdit=!disabled&&!initial.importError;
  function commit(next,group='') {
    if(!canEdit)return;
    const h=history.current,now=Date.now();
    if(!group||group!==h.group||now-h.last>650){h.undo.push(copy(current.current));if(h.undo.length>100)h.undo.shift();}
    h.redo=[];h.last=now;h.group=group;
    current.current=next;setDoc(next);onChange(next);
  }
  function changeBlock(id,changes,group='') {
    const next=copy(current.current),found=locations(next.blocks).find(x=>x.b.id===id);
    if(!found)return;
    Object.assign(found.b,changes);commit(next,group);
  }
  function undo(redo=false){
    const h=history.current,from=redo?h.redo:h.undo,to=redo?h.undo:h.redo;
    if(!from.length)return;to.push(copy(current.current));const next=from.pop();
    current.current=next;setDoc(next);onChange(next);h.group='';setFloating(null);
  }
  useEffect(()=>{
    if(!focusAfter.current)return;
    const el=root.current?.querySelector('[data-block-id="'+focusAfter.current+'"] [data-inline-editor], [data-list-item-id="'+focusAfter.current+'"] [data-inline-editor]');
    if(el){el.focus();const range=document.createRange();range.selectNodeContents(el);range.collapse(false);const s=window.getSelection();s.removeAllRanges();s.addRange(range);}
    focusAfter.current=null;
  },[doc]);
  useEffect(()=>{if(menu){search.current?.focus();setChoice(0);}},[menu]);
  function rememberSelection(){
    const s=window.getSelection();
    const el=(s?.anchorNode?.nodeType===1?s.anchorNode:s?.anchorNode?.parentElement)?.closest('[data-inline-editor]');
    if(s?.rangeCount&&el&&root.current?.contains(el)&&el.contains(s.focusNode))savedRange.current=s.getRangeAt(0).cloneRange();
  }
  function restoreSelection(){
    const s=window.getSelection(),r=savedRange.current;
    if(r&&root.current?.contains(r.startContainer)){
      const el=(r.startContainer.nodeType===1?r.startContainer:r.startContainer.parentElement)?.closest('[data-inline-editor]');
      if(el?.contains(r.endContainer)&&el.closest('[data-block-id]')?.dataset.blockId===active){
        el.focus();s.removeAllRanges();s.addRange(r);return true;
      }
    }
    const block=locations(current.current.blocks).find(x=>x.b.id===active)?.b;
    const el=block&&['paragraph','heading','footer','pullquote'].includes(block.type)
      ?root.current?.querySelector('[data-block-id="'+active+'"] [data-inline-editor]'):null;
    if(el){el.focus();const range=document.createRange();range.selectNodeContents(el);range.collapse(false);s.removeAllRanges();s.addRange(range);return true;}
    return false;
  }
  function openMenu(where={id:active,position:'after'}){rememberSelection();setQuery('');setChoice(0);setMenu(where);setFloating(null);}
  function cancelMenu(){const slash=menu?.slash;setMenu(null);if(slash&&restoreSelection())inlineCommand('insert','/');}
  function insert(key,where=menu||{id:active,position:'after'}) {
    if(['inlineButton','section','datetime','footnote'].includes(key)){
      setMenu(null);openToken(key);return;
    }
    if(key==='photo'||key==='video'||key==='audio'||key==='document'){
      uploadKind.current=key;activeInput.current=where;setMenu(null);fileInput.current?.click();return;
    }
    const next=copy(current.current),b=createBlock(key);
    const found=locations(next.blocks).find(x=>x.b.id===where?.id);
    // Choosing a text style in an empty paragraph converts that paragraph.
    if(found&&found.b.type==='paragraph'&&!plainInline(found.b.text)&&['heading','paragraph','pre','list','blockquote','expandable_blockquote','pullquote'].includes(b.type)){
      b.id=found.b.id;Object.assign(found.b,b);
      for(const k of Object.keys(found.b))if(!(k in b))delete found.b[k];
    }else if(found&&where.position==='inside'&&found.b.children)found.b.children.push(b);
    else if(found)container(next.blocks,found.parent).splice(found.index+(where.position==='before'?0:1),0,b);
    else next.blocks.push(b);
    focusAfter.current=b.id;setActive(b.id);setMenu(null);commit(next);
  }
  function operate(id,action) {
    const next=copy(current.current),found=locations(next.blocks).find(x=>x.b.id===id);if(!found)return;
    const list=container(next.blocks,found.parent);if(!list)return;
    if(action==='delete')list.splice(found.index,1);
    if(action==='copy')list.splice(found.index+1,0,cloneBlock(found.b));
    if(action==='up'&&found.index>0){list.splice(found.index,1);list.splice(found.index-1,0,found.b);}
    if(action==='down'&&found.index<list.length-1){list.splice(found.index,1);list.splice(found.index+1,0,found.b);}
    if(!next.blocks.length)next.blocks.push(createBlock('paragraph'));
    commit(next);
  }
  function moveInto(id,groupId){
    const next=copy(current.current),all=locations(next.blocks),from=all.find(x=>x.b.id===id),to=all.find(x=>x.b.id===groupId);
    if(!from||!to||!mediaTypes.includes(from.b.type)||!groupTypes.includes(to.b.type))return;
    const b=spliceBlock(next.blocks,id);to.b.children.push(b);commit(next);setMoveDialog(null);
  }
  function ungroup(id){
    const next=copy(current.current),found=locations(next.blocks).find(x=>x.b.id===id);if(!found)return;
    const children=found.b.children||[],caption=found.b.caption;
    if(plainInline(caption)){const p=createBlock('paragraph');p.text=caption;children.push(p);}
    container(next.blocks,found.parent).splice(found.index,1,...children);commit(next);
  }
  async function importFile(file){
    if(!file)return;
    try{const parsed=importMarkdown(await file.text()),next=copy(current.current);
      const empty=next.blocks.length===1&&next.blocks[0].type==='paragraph'&&!plainInline(next.blocks[0].text);
      next.blocks=empty?parsed.blocks:[...next.blocks,...parsed.blocks];if(next.blocks.length){commit(next);setMessage('');}}
    catch(e){setMessage('Не удалось импортировать Markdown. '+e.message);}
  }
  function moveBlock(source,id,after) {
    if(!source||source===id)return;
    const next=copy(current.current),all=locations(next.blocks),from=all.find(x=>x.b.id===source),to=all.find(x=>x.b.id===id);
    if(!from||!to||contains(from.b,to.parent)||contains(from.b,id))return;
    const b=spliceBlock(next.blocks,source),dest=locations(next.blocks).find(x=>x.b.id===id);
    if(!b||!dest)return;container(next.blocks,dest.parent).splice(dest.index+(after?1:0),0,b);
    setDrag(null);commit(next);
  }
  function dropAt(e,id) {
    e.preventDefault();e.stopPropagation();
    const source=e.dataTransfer.getData('application/x-faber-block')||drag;
    moveBlock(source,id,e.clientY>e.currentTarget.getBoundingClientRect().top+e.currentTarget.clientHeight/2);
  }
  function touchStart(e,id){
    if(e.pointerType!=='touch')return;
    const el=e.currentTarget,entry={id,x:e.clientX,y:e.clientY,el,started:false};
    entry.timer=setTimeout(()=>{entry.started=true;setDrag(id);el.setPointerCapture(e.pointerId);},450);touch.current=entry;
  }
  function touchMove(e){
    const t=touch.current;if(!t)return;
    if(!t.started&&Math.hypot(e.clientX-t.x,e.clientY-t.y)>10){clearTimeout(t.timer);touch.current=null;}
    if(t.started){e.preventDefault();t.x=e.clientX;t.y=e.clientY;}
  }
  function touchEnd(e,cancel=false){
    const t=touch.current;if(!t)return;clearTimeout(t.timer);touch.current=null;
    if(t.started&&!cancel){const el=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-block-id]');
      if(el){const r=el.getBoundingClientRect();moveBlock(t.id,el.dataset.blockId,e.clientY>r.top+r.height/2);}}
    setDrag(null);
  }
  function addParagraphAfter(id,text='') {
    const next=copy(current.current),found=locations(next.blocks).find(x=>x.b.id===id);if(!found)return;
    const b=createBlock('paragraph');b.text=text;container(next.blocks,found.parent).splice(found.index+1,0,b);
    focusAfter.current=b.id;setActive(b.id);commit(next);
  }
  function splitBlock(id,before,after){
    const next=copy(current.current),found=locations(next.blocks).find(x=>x.b.id===id);if(!found)return;
    found.b.text=before;const b=createBlock('paragraph');b.text=after;
    container(next.blocks,found.parent).splice(found.index+1,0,b);focusAfter.current=b.id;setActive(b.id);commit(next);
  }
  function splitList(b,i,before,after){
    if(!plainInline(before)&&!plainInline(after)){
      const next=copy(current.current),found=locations(next.blocks).find(x=>x.b.id===b.id);if(!found)return;
      found.b.items.splice(i,1);const p=createBlock('paragraph'),list=container(next.blocks,found.parent);
      if(!found.b.items.length)list.splice(found.index,1,p);else list.splice(found.index+1,0,p);
      focusAfter.current=p.id;setActive(p.id);commit(next);return;
    }
    const item={id:blockId(),text:after,checked:false,children:[]};
    updateList(b,a=>{a[i].text=before;a.splice(i+1,0,item);});focusAfter.current=item.id;
  }
  function inlineKey(e,id,field='text') {
    if(e.key==='/'&&!e.ctrlKey&&!e.metaKey){
      const s=window.getSelection();if(s?.isCollapsed&&s.anchorOffset===0&&!(s.anchorNode?.textContent||'').trim()){
        e.preventDefault();openMenu({id,position:'after',slash:true});return;
      }
    }
    if(e.key==='Enter'&&!e.shiftKey&&field==='text'){
      const b=locations(current.current.blocks).find(x=>x.b.id===id)?.b;
      if(b&&['paragraph','heading','footer','pullquote'].includes(b.type)){e.preventDefault();addParagraphAfter(id);}
    }
    if(e.key==='Backspace'&&field==='text'){
      const b=locations(current.current.blocks).find(x=>x.b.id===id)?.b;
      if(b?.type==='paragraph'&&!plainInline(b.text)&&current.current.blocks.length>1){e.preventDefault();operate(id,'delete');}
    }
  }
  async function addFiles(files,where=activeInput.current||{id:active,position:'after'},kind=uploadKind.current) {
    if(!files?.length)return;
    for(const file of [...files]){
      const token=blockId(),controller=new AbortController();controllers.current.set(token,controller);
      setUploads(old=>[...old,{id:token,name:file.name,state:'Загрузка',file,where,kind}]);
      try{
        const options={signal:controller.signal,onProgress:percent=>setUploads(old=>old.map(x=>x.id===token?{...x,state:'Загрузка '+Math.round(percent)+'%'}:x))};
        const prepared=await prepareImage(file,options),media=await upload(prepared.file,{...options,originalId:prepared.originalId});
        const mime=prepared.file.type||file.type;
        const type=kind==='media'?(mime==='image/gif'?'animation':mime.startsWith('image/')?'photo':mime.startsWith('video/')?'video':mime.startsWith('audio/')?'audio':'document'):kind;
        let audio=type==='audio'?await audioInfo(file):null;
        if(audio){const {picture,...meta}=audio;audio=meta;
          if(picture)try{const cover=await upload(picture);audio.coverAssetId=cover.id;}catch{} }
        const next=copy(current.current),b=createBlock(type);b.assetId=media.id;b.filename=file.name;
        if(prepared.originalId)b.originalAssetId=prepared.originalId;
        if(audio)b.audio=audio;
        const found=locations(next.blocks).find(x=>x.b.id===where?.id);
        if(found&&where.position==='replace'){found.b.assetId=media.id;found.b.filename=file.name;if(prepared.originalId)found.b.originalAssetId=prepared.originalId;}
        else if(found&&where.position==='inside'&&found.b.children)found.b.children.push(b);
        else if(found)container(next.blocks,found.parent).splice(found.index+(where.position==='before'?0:1),0,b);else next.blocks.push(b);
        commit(next);where={id:b.id,position:'after'};setActive(b.id);
        setUploads(old=>old.filter(x=>x.id!==token));
      }catch(e){setUploads(old=>old.map(x=>x.id===token?{...x,state:controller.signal.aborted?'Отменено':e.message||'Ошибка загрузки',failed:true}:x));}
      finally{controllers.current.delete(token);}
    }
  }
  async function toggleAnimation(b,enabled){
    if(!enabled&&b.originalAssetId){changeBlock(b.id,{type:'video',assetId:b.originalAssetId,convertedAssetId:b.assetId});return;}
    if(enabled&&b.convertedAssetId){changeBlock(b.id,{type:'animation',assetId:b.convertedAssetId,originalAssetId:b.assetId});return;}
    if(!b.assetId)return;
    setProcessing({id:b.id,kind:'busy',label:'Преобразуем видео…'});
    try{
      const r=await fetch('/api/workspace/v1/media/'+b.assetId);if(!r.ok)throw Error('Файл недоступен');
      const blob=await videoAsAnimation(await r.blob()),file=new File([blob],'animation.mp4',{type:'video/mp4'});
      const media=await upload(file,{originalId:b.assetId});
      setProcessing({id:b.id,kind:'animation',assetId:media.id,originalId:b.assetId});
    }catch(e){setProcessing({id:b.id,kind:'error',label:e.message});}
  }
  async function startBackground(b){
    if(!b.assetId)return;
    setProcessing({id:b.id,kind:'busy',label:'Удаляем фон…'});
    try{
      const r=await fetch('/api/workspace/v1/media/'+b.assetId);if(!r.ok)throw Error('Фото недоступно');
      const blob=await removeBackground(await r.blob());
      setProcessing({id:b.id,kind:'background',blob,url:URL.createObjectURL(blob),originalId:b.assetId});
    }catch(e){setProcessing({id:b.id,kind:'error',label:e.message});}
  }
  function closeProcessing(){if(processing?.url)URL.revokeObjectURL(processing.url);setProcessing(null);}
  async function applyProcessing(){
    const p=processing;if(!p)return;
    try{
      if(p.kind==='background'){
        const media=await upload(new File([p.blob],'without-background.png',{type:'image/png'}),{originalId:p.originalId});
        changeBlock(p.id,{assetId:media.id,originalAssetId:p.originalId});
      }else if(p.kind==='animation')changeBlock(p.id,{type:'animation',assetId:p.assetId,originalAssetId:p.originalId});
      closeProcessing();
    }catch(e){setProcessing({...p,kind:'error',label:e.message});}
  }
  function chooseFile(kind,where={id:active,position:'after'}){uploadKind.current=kind;activeInput.current=where;fileInput.current?.click();}
  function format(cmd) {
    if(cmd==='link'){const url=window.prompt('Адрес ссылки','https://');if(url&&blockLink(url))inlineCommand('link',url);return;}
    inlineCommand(cmd);
  }
  function openToken(type,element=null){
    tokenElement.current=element;
    rememberSelection();
    const zone=Intl.DateTimeFormat().resolvedOptions().timeZone;
    const old=element?JSON.parse(element.dataset.faberInline):null;
    setTokenDialog({type,text:old?.button?.text||old?.text||(type==='section'?'К разделу':type==='footnote'?'*':type==='emoji'?'✨':'Открыть'),url:old?.button?.url||'https://',
      target:old?.anchor_name||'',date:localDateTime(old?.unix_time?new Date(old.unix_time*1000):new Date(),zone),zone,format:old?.date_time_format||'dT',expression:old?.expression||'x^2',
      note:old?.reference_name?plainInline(locations(current.current.blocks).find(x=>x.b.name===old.reference_name)?.b.text):''});
  }
  function applyToken(){
    const d=tokenDialog;let token;
    try{
      if(d.type==='emoji')token=d.art?d.art.flatMap((r,i)=>i?['\n',...r]:r):d.customId?{type:'custom_emoji',custom_emoji_id:d.customId,alternative_text:d.text}:d.text;
      if(d.type==='inlineButton'){if(!d.text||!blockLink(d.url))throw Error('Проверьте текст и ссылку');token={type:'button',button:{text:d.text,url:d.url}};}
      if(d.type==='section'){if(!d.target)throw Error('Выберите заголовок');token={type:'anchor_link',text:d.text,anchor_name:d.target};}
      if(d.type==='datetime')token={type:'date_time',text:d.text||d.date,unix_time:Math.floor(Date.parse(zonedDateTime(d.date,d.zone))/1000),date_time_format:d.format};
      if(d.type==='math')token={type:'mathematical_expression',expression:d.expression};
      if(d.type==='footnote'){
        if(!d.note?.trim())throw Error('Введите текст сноски');
        const existing=tokenElement.current?JSON.parse(tokenElement.current.dataset.faberInline).reference_name:null;
        const id=blockId(),name=existing||'note-'+id,next=copy(current.current.blocks);
        const note=locations(next).find(x=>x.b.type==='reference'&&x.b.name===name);
        if(note)note.b.text=d.note;else next.push({id,type:'reference',name,text:d.note});commit({version:2,blocks:next});
        token={type:'reference_link',text:d.text||'*',reference_name:name};
      }
      if(token&&tokenElement.current?.isConnected){
        const el=tokenElement.current,editor=el.closest('[data-inline-editor]');
        if(typeof token==='string')el.replaceWith(document.createTextNode(token));
        else {el.dataset.faberInline=JSON.stringify(token);el.textContent=plainInline(token)||token.button?.text||'Вставка';}
        editor?.dispatchEvent(new Event('input',{bubbles:true}));
      }else if(token){
        if(restoreSelection())inlineCommand('insert',token);
        else addParagraphAfter(active,token);
      }
      tokenElement.current=null;
      setTokenDialog(null);
    }catch(e){setTokenDialog({...d,error:e.message});}
  }
  function transform(key){
    const next=copy(current.current),f=locations(next.blocks).find(x=>x.b.id===active);if(!f)return;
    if(!['paragraph','heading','footer'].includes(f.b.type))return;
    const b=createBlock(key);b.id=f.b.id;b.text=f.b.text;container(next.blocks,f.parent)[f.index]=b;commit(next);
  }
  function align(value){const f=locations(current.current.blocks).find(x=>x.b.id===active);
    if(f?.b.type==='paragraph')changeBlock(active,{align:value});}
  function onSelection(){
    const s=window.getSelection();
    if(!s||s.isCollapsed||!s.rangeCount||!root.current?.contains(s.anchorNode)){setFloating(null);return;}
    const r=s.getRangeAt(0).getBoundingClientRect();setFloating({top:Math.max(4,r.top-44),left:Math.max(4,Math.min(window.innerWidth-300,r.left))});
  }
  const formats=[['bold','Ж'],['italic','К'],['underline','Ч'],['strikeThrough','З'],['code','‹›'],['link','↗'],['spoiler','Спойлер']];
  const formatButtons=()=>formats.map(([cmd,label])=><button type="button" key={cmd} title={cmd} aria-label={cmd}
    onMouseDown={e=>e.preventDefault()} onClick={()=>format(cmd)}>{label}</button>);
  function editable(b,field='text',label='Текст',className='') {
    return <InlineEditor value={b[field]??''} label={label} className={className} align={b.align}
      onTokenEdit={editToken}
      onSplit={field==='text'&&['paragraph','heading','footer','pullquote'].includes(b.type)?(a,c)=>splitBlock(b.id,a,c):undefined}
      onFocus={()=>setActive(b.id)} onChange={v=>{
        const heading=b.type==='paragraph'&&field==='text'&&/^(#{1,6}) $/.exec(plainInline(v));
        if(heading)changeBlock(b.id,{type:'heading',size:heading[1].length,text:''});
        else changeBlock(b.id,{[field]:v},b.id+':'+field);
      }}
      onKeyDown={e=>inlineKey(e,b.id,field)}/>;
  }
  function editToken(el){
    const v=JSON.parse(el.dataset.faberInline),type=({button:'inlineButton',anchor_link:'section',date_time:'datetime',reference_link:'footnote',mathematical_expression:'math',custom_emoji:'emoji'})[v.type];
    if(type){openToken(type,el);if(v.type==='custom_emoji')setTokenDialog(old=>({...old,customId:v.custom_emoji_id,text:v.alternative_text}));}
  }
  function nested(b){return <div className="block-nested">{(b.children||[]).map(x=>renderBlock(x,b.id))}
    <button type="button" className="block-add-nested" onClick={()=>openMenu({id:b.id,position:'inside'})}>＋ Добавить внутрь</button></div>;}
  function updateList(b,fn){const next=copy(b.items);fn(next);changeBlock(b.id,{items:next});}
  function renderBody(b) {
    if(['paragraph','heading','footer','pullquote','reference'].includes(b.type))return <>
      {b.type==='reference'&&<small>Сноска</small>}
      {editable(b,'text','Текст',b.type==='heading'?'block-h'+b.size:'')}
      {b.type==='pullquote'&&editable(b,'credit','Автор цитаты','block-credit')}
    </>;
    if(b.type==='divider')return <hr/>;
    if(b.type==='pre')return <><Field label="Язык" value={b.language} onChange={v=>changeBlock(b.id,{language:v},b.id+':lang')}/>
      <textarea className="block-code" aria-label="Код" value={b.text} onChange={e=>changeBlock(b.id,{text:e.target.value},b.id+':code')}/></>;
    if(b.type==='mathematical_expression')return <><Field label="LaTeX" value={b.expression} onChange={v=>changeBlock(b.id,{expression:v},b.id+':math')}/><MathPreview expression={b.expression}/></>;
    if(['blockquote','expandable_blockquote','details'].includes(b.type))return <div className={'block-container '+b.type}>
      {b.type==='details'?<><label className="block-field">Заголовок <input value={plainInline(b.summary)} onChange={e=>changeBlock(b.id,{summary:e.target.value},b.id+':summary')}/></label>
        <label><input type="checkbox" checked={!!b.open} onChange={e=>changeBlock(b.id,{open:e.target.checked})}/> Открыт по умолчанию</label></>:
        <small>{b.type==='blockquote'?'Цитата':'Свёрнутая цитата'}</small>}
      {nested(b)}
      {b.type!=='details'&&editable(b,'credit','Автор цитаты','block-credit')}
    </div>;
    if(b.type==='list')return <div className="block-list">{b.items.map((item,i)=><div className="block-list-item" key={item.id}>
      {b.style==='check'?<input type="checkbox" checked={!!item.checked} onChange={e=>updateList(b,a=>a[i].checked=e.target.checked)}/>:<span>{b.style==='number'?(b.start||1)+i+'.':'•'}</span>}
      <div className="block-list-content" data-list-item-id={item.id}><InlineEditor value={item.text} label="Пункт списка" onFocus={()=>setActive(b.id)}
        onTokenEdit={editToken} onSplit={(a,c)=>splitList(b,i,a,c)}
        onChange={v=>updateList(b,a=>a[i].text=v)} onKeyDown={e=>{
          if(e.key==='Tab'){e.preventDefault();if(i>0)updateList(b,a=>{
            const nested=a[i-1].children?.find(x=>x.type==='list')||createBlock(b.style);
            if(!a[i-1].children.includes(nested))a[i-1].children.push(nested);
            const item=a.splice(i,1)[0];nested.items.push(item);
          });}
        }}/>
        {(item.children||[]).map(x=>renderBlock(x,item.id))}
      </div>
      <button type="button" title="Удалить пункт" onClick={()=>updateList(b,a=>a.splice(i,1))}>×</button>
    </div>)}
      {b.style==='number'&&<Field label="Начать с" type="number" min={1} value={b.start} onChange={v=>changeBlock(b.id,{start:v})}/>}
      <button type="button" onClick={()=>updateList(b,a=>a.push({id:blockId(),text:'',checked:false,children:[]}))}>＋ Пункт</button>
    </div>;
    if(b.type==='table')return <TableBlock block={b} change={changeBlock} editToken={editToken} caption={editable(b,'caption','Подпись таблицы','block-credit')}/>;
    if(b.type==='map')return <div className="block-property-grid">
      {[['latitude','Широта',-90,90,.000001],['longitude','Долгота',-180,180,.000001],['zoom','Масштаб',0,24,1],['width','Ширина',1,10000,1],['height','Высота',1,10000,1]].map(([k,l,min,max,step])=>
        <Field key={k} label={l} type="number" min={min} max={max} step={step} value={b[k]} onChange={v=>changeBlock(b.id,{[k]:v},b.id+':'+k)}/>)}
      <a target="_blank" rel="noreferrer" href={'https://www.openstreetmap.org/?mlat='+b.latitude+'&mlon='+b.longitude+'#map='+b.zoom+'/'+b.latitude+'/'+b.longitude}>Открыть точку на карте ↗</a>
      {editable(b,'caption','Подпись карты','block-credit')}
    </div>;
    if(b.type==='buttons')return <><Field label="Выравнивание" value={b.align} options={[['left','Слева'],['center','По центру'],['right','Справа']]} onChange={v=>changeBlock(b.id,{align:v})}/>
      {b.buttons.map((x,i)=><div className="block-property-grid" key={i}>
        {['text','url'].map(k=><Field key={k} label={k==='text'?'Текст':'Ссылка'} value={x[k]} onChange={v=>{const a=copy(b.buttons);a[i][k]=v;changeBlock(b.id,{buttons:a},b.id+':'+i+k);}}/>)}
        <button onClick={()=>changeBlock(b.id,{buttons:b.buttons.filter((_,j)=>i!==j)})}>Удалить</button>
        {i>0&&<button onClick={()=>{const a=copy(b.buttons);[a[i-1],a[i]]=[a[i],a[i-1]];changeBlock(b.id,{buttons:a});}}>←</button>}
      </div>)}
      <button disabled={b.buttons.length>=8} onClick={()=>changeBlock(b.id,{buttons:[...b.buttons,{text:'Кнопка',url:'https://example.com'}]})}>＋ Кнопка</button>
    </>;
    if(['photo','video','animation','audio','document'].includes(b.type))return <div className="block-media">
      {b.assetId&&(b.type==='photo'?<img src={'/api/workspace/v1/media/'+b.assetId} alt="Фото"/>:
        b.type==='audio'?<audio controls src={'/api/workspace/v1/media/'+b.assetId}/>:
        ['video','animation'].includes(b.type)?<video controls={b.type==='video'} autoPlay={b.type==='animation'} muted={b.type==='animation'} loop={b.type==='animation'} src={'/api/workspace/v1/media/'+b.assetId}/>:
        <a href={'/api/workspace/v1/media/'+b.assetId} download>{b.filename||'Скачать файл'}</a>)}
      <button onClick={()=>chooseFile(b.type==='animation'?'video':b.type,{id:b.id,position:'replace'})}>{b.assetId?'Заменить файл':'Загрузить файл'}</button>
      {['video','animation'].includes(b.type)&&<label><input type="checkbox" checked={b.type==='animation'} onChange={e=>toggleAnimation(b,e.target.checked)}/> Как GIF</label>}
      {b.type==='photo'&&<button onClick={()=>startBackground(b)}>Удалить фон</button>}
      {canConvert&&b.assetId&&['photo','video','animation'].includes(b.type)&&<button onClick={()=>setEmojiMedia(b)}>Создать эмодзи</button>}
      {b.originalAssetId&&b.type==='photo'&&<button onClick={()=>changeBlock(b.id,{assetId:b.originalAssetId,originalAssetId:null})}>Вернуть исходник</button>}
      {b.type==='audio'&&['title','artist','album'].map((k,i)=><Field key={k} label={['Название','Исполнитель','Альбом'][i]} value={b.audio?.[k]}
        onChange={v=>changeBlock(b.id,{audio:{...b.audio,[k]:v}},b.id+':'+k)}/>)}
      {b.type==='audio'&&<>
        {b.audio?.coverAssetId&&<img className="audio-cover-thumb" src={'/api/workspace/v1/media/'+b.audio.coverAssetId} alt="Обложка аудио"/>}
        <label>Обложка аудио<input type="file" accept="image/png,image/jpeg,image/webp" onChange={async e=>{
          const file=e.target.files[0];if(!file)return;
          try{const row=await upload(file);changeBlock(b.id,{audio:{...b.audio,coverAssetId:row.id}});}catch(err){setMessage(err.message);}
        }}/></label>
        {b.audio?.coverAssetId&&<button onClick={()=>changeBlock(b.id,{audio:{...b.audio,coverAssetId:null}})}>Убрать обложку</button>}
        <label><input type="checkbox" checked={!!b.audio?.includeAlbum} onChange={e=>changeBlock(b.id,{audio:{...b.audio,includeAlbum:e.target.checked}})}/> Добавить альбом в подпись</label>
      </>}
      {['photo','video','animation'].includes(b.type)&&<label><input type="checkbox" checked={!!b.spoiler} onChange={e=>changeBlock(b.id,{spoiler:e.target.checked})}/> Спойлер</label>}
      {editable(b,'caption','Подпись медиа','block-credit')}
    </div>;
    if(['collage','slideshow','gallery'].includes(b.type))return <div className="block-container">
      <small>{b.type==='collage'?'Коллаж':b.type==='gallery'?'Галерея':'Слайд-шоу'}</small>{nested(b)}
      <button onClick={()=>chooseFile('media',{id:b.id,position:'inside'})}>＋ Медиа</button>
      <button onClick={()=>setMoveDialog({groupId:b.id})}>Добавить из документа</button>
      <button onClick={()=>ungroup(b.id)}>Разъединить группу</button>
      {editable(b,'caption','Подпись группы','block-credit')}
    </div>;
    return <small>Раздел</small>;
  }
  function renderBlock(b,parent=null) {
    return <div key={b.id} data-block-id={b.id} className={'editor-block '+(active===b.id?'selected':'')+(drag===b.id?' dragging':'')}
      onFocus={e=>{e.stopPropagation();setActive(b.id);}} onDragOver={e=>{if(e.dataTransfer.types.includes('application/x-faber-block'))e.preventDefault();}}
      onDrop={e=>dropAt(e,b.id)}>
      <div className="block-handle" onMouseDown={e=>e.preventDefault()}>
        <button type="button" draggable title="Перетащить блок" aria-label="Перетащить блок"
          onPointerDown={e=>touchStart(e,b.id)} onPointerMove={touchMove} onPointerUp={e=>touchEnd(e)} onPointerCancel={e=>touchEnd(e,true)}
          onDragStart={e=>{e.dataTransfer.setData('application/x-faber-block',b.id);setDrag(b.id);}} onDragEnd={()=>setDrag(null)}>⠿</button>
        <details><summary aria-label="Действия с блоком">⋯</summary><div className="block-context">
          <button onClick={()=>openMenu({id:b.id,position:'before'})}>Добавить выше</button>
          <button onClick={()=>openMenu({id:b.id,position:'after'})}>Добавить ниже</button>
          {mediaTypes.includes(b.type)&&<button onClick={e=>{e.currentTarget.closest('details').open=false;setMoveDialog({id:b.id});}}>Перенести в группу</button>}
          {[['up','Вверх'],['down','Вниз'],['copy','Дублировать'],['delete','Удалить']].map(([a,l])=><button key={a} onClick={e=>{e.currentTarget.closest('details').open=false;operate(b.id,a);}}>{l}</button>)}
        </div></details>
      </div>
      {renderBody(b)}
    </div>;
  }
  return <div className="block-editor" ref={root} onMouseUp={onSelection} onKeyUp={onSelection}
    onKeyDownCapture={e=>{
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();undo(e.shiftKey);}
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='y'){e.preventDefault();undo(true);}
    }}
    onDragOver={e=>{if(e.dataTransfer.types.includes('Files'))e.preventDefault();}}
    onDrop={e=>{if(e.dataTransfer.files.length){e.preventDefault();addFiles(e.dataTransfer.files,{id:active,position:'after'},'media');}}}
    onPaste={e=>{const files=[...e.clipboardData.files];if(files.length){e.preventDefault();addFiles(files,{id:active,position:'after'},'media');}}}>
    <div className="block-toolbar" onMouseDown={e=>{if(e.target.closest('button'))e.preventDefault();}}>
      <button title="Отменить" disabled={!history.current.undo.length} onClick={()=>undo()}>↶</button>
      <button title="Повторить" disabled={!history.current.redo.length} onClick={()=>undo(true)}>↷</button><i/>
      <button onClick={()=>openMenu()}>＋ Блоки ▾</button>
      <select aria-label="Тип блока" value={(()=>{const b=locations(doc.blocks).find(x=>x.b.id===active)?.b;return b?.type==='heading'?'heading'+b.size:b?.type==='paragraph'?'paragraph':'';})()}
        onChange={e=>transform(e.target.value)}><option value="">Тип блока</option>{catalog.filter(x=>x.key==='paragraph'||x.key.startsWith('heading')).map(x=><option key={x.key} value={x.key}>{x.label}</option>)}</select>
      {['left','center','right'].map((v,i)=><button key={v} title={['Слева','По центру','Справа'][i]} onClick={()=>align(v)}>{['≡','≡','≡'][i]}</button>)}<i/>
      <button onClick={()=>chooseFile('media')}>▧ Фото и видео</button><button onClick={()=>chooseFile('document')}>⌕ Файл</button>
      <button onClick={()=>openToken('emoji')}>☺ Эмодзи</button>
      <button onClick={()=>markdownInput.current?.click()}>Импорт .md</button>
      <details className="toolbar-more"><summary>Формат ▾</summary><div className="block-context">{formatButtons()}</div></details>
      <details className="toolbar-more"><summary>Вставить ▾</summary><div className="block-context">
        {[['inlineButton','Кнопка в тексте'],['section','Ссылка на раздел'],['datetime','Дата и время'],['math','Формула'],['footnote','Сноска']].map(([k,l])=>
          <button key={k} onClick={()=>openToken(k)}>{l}</button>)}</div></details>
    </div>
    {floating&&<div className="block-floating" style={floating} onMouseDown={e=>e.preventDefault()}>{formatButtons()}</div>}
    {message&&<p role="alert">{message} · Перейдите в Markdown для исправления.</p>}
    <div className="block-page">
      {doc.blocks.map(b=>renderBlock(b))}
      <button className="block-page-add" onClick={()=>openMenu({id:doc.blocks.at(-1)?.id,position:'after'})}>＋ Добавить блок</button>
    </div>
    {uploads.map(u=><p role="status" key={u.id}>{u.name} · {u.state} {u.failed?
      <button onClick={()=>{setUploads(a=>a.filter(x=>x.id!==u.id));addFiles([u.file],u.where,u.kind);}}>Повторить</button>:
      <button onClick={()=>controllers.current.get(u.id)?.abort()}>Отменить</button>}
      {u.failed&&<button onClick={()=>setUploads(a=>a.filter(x=>x.id!==u.id))}>Скрыть</button>}</p>)}
    {processing&&<div className="block-picker-layer"><div className="block-picker" role="dialog" aria-modal="true" aria-label="Обработка медиа">
      {processing.url&&<img src={processing.url} alt="Результат удаления фона" style={{maxWidth:'100%',maxHeight:360}}/>}
      {processing.label&&<p role="status">{processing.label}</p>}
      {['background','animation'].includes(processing.kind)&&<button onClick={applyProcessing}>Применить</button>}
      <button onClick={closeProcessing}>Закрыть</button>
    </div></div>}
      {emojiMedia&&<MediaToEmoji block={emojiMedia} workspaceId={workspaceId} onClose={()=>setEmojiMedia(null)} onInsert={item=>{
        const next=copy(current.current),found=locations(next.blocks).find(x=>x.b.id===emojiMedia.id);
        if(found){const b=createBlock('paragraph');b.text={type:'custom_emoji',custom_emoji_id:item.id,alternative_text:item.text};
          container(next.blocks,found.parent).splice(found.index+1,0,b);commit(next);setActive(b.id);}
        setEmojiMedia(null);
      }}/>}
      {tokenDialog&&<div className="block-picker-layer"><div className="block-picker" role="dialog" aria-modal="true" aria-label="Вставка"
      onKeyDown={e=>{if(e.key==='Escape')setTokenDialog(null);}}>
      <h3>{({emoji:'Эмодзи',inlineButton:'Кнопка в тексте',section:'Ссылка на раздел',datetime:'Дата и время',math:'Формула',footnote:'Сноска'})[tokenDialog.type]}</h3>
      {['emoji','inlineButton','section','datetime','footnote'].includes(tokenDialog.type)&&<Field label="Текст" value={tokenDialog.text}
        onChange={v=>setTokenDialog({...tokenDialog,text:v})}/>}
      {tokenDialog.type==='emoji'&&<EmojiLibrary onPick={x=>setTokenDialog({...tokenDialog,...x,customId:x.customId||null,art:null})}
        onArt={art=>setTokenDialog({...tokenDialog,art})}/>}
      {tokenDialog.type==='inlineButton'&&<Field label="Ссылка" value={tokenDialog.url} onChange={v=>setTokenDialog({...tokenDialog,url:v})}/>}
      {tokenDialog.type==='section'&&<Field label="Заголовок" value={tokenDialog.target} onChange={v=>setTokenDialog({...tokenDialog,target:v})}
        options={[['','Выберите раздел'],...locations(doc.blocks).filter(x=>x.b.type==='heading').map(x=>[x.b.id,plainInline(x.b.text)||'Без названия'])]}/>}
      {tokenDialog.type==='datetime'&&<>
        <Field label="Дата и время" type="datetime-local" value={tokenDialog.date} onChange={v=>setTokenDialog({...tokenDialog,date:v})}/>
        <Field label="Часовой пояс" value={tokenDialog.zone} onChange={v=>setTokenDialog({...tokenDialog,zone:v})}/>
        <Field label="Формат" value={tokenDialog.format} options={[['d','Дата'],['t','Время'],['dT','Дата и время'],['wdt','День недели, дата и время'],['r','Относительный']]}
          onChange={v=>setTokenDialog({...tokenDialog,format:v})}/>
      </>}
      {tokenDialog.type==='math'&&<><Field label="LaTeX" value={tokenDialog.expression} onChange={v=>setTokenDialog({...tokenDialog,expression:v})}/><MathPreview expression={tokenDialog.expression}/></>}
      {tokenDialog.type==='footnote'&&<label className="block-field">Текст сноски<textarea value={tokenDialog.note||''} onChange={e=>setTokenDialog({...tokenDialog,note:e.target.value})}/></label>}
      {tokenDialog.error&&<p role="alert">{tokenDialog.error}</p>}
      <button onClick={applyToken}>Вставить</button> <button onClick={()=>setTokenDialog(null)}>Отмена</button>
    </div></div>}
    <input hidden ref={fileInput} type="file" multiple onChange={e=>{addFiles(e.target.files);e.target.value='';}}/>
    <input hidden ref={markdownInput} type="file" accept=".md,text/markdown" onChange={e=>{importFile(e.target.files[0]);e.target.value='';}}/>
    {moveDialog&&<div className="block-picker-layer"><div className="block-picker" role="dialog" aria-modal="true"><h3>Переместить медиа</h3>
      {locations(doc.blocks).filter(x=>moveDialog.groupId?mediaTypes.includes(x.b.type)&&x.parent!==moveDialog.groupId:groupTypes.includes(x.b.type)).map(x=>
        <button key={x.b.id} onClick={()=>moveInto(moveDialog.id||x.b.id,moveDialog.groupId||x.b.id)}>{x.b.filename||x.b.type} · {x.b.id.slice(0,6)}</button>)}
      <button onClick={()=>setMoveDialog(null)}>Закрыть</button></div></div>}
    {menu&&<div className="block-picker-layer" onMouseDown={e=>{if(e.target===e.currentTarget)cancelMenu();}}>
      <div className="block-picker" role="dialog" aria-label="Добавить блок" onKeyDown={e=>{
        if(e.key==='Escape'){e.preventDefault();cancelMenu();}
        if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();setChoice(n=>(n+(e.key==='ArrowDown'?1:-1)+Math.max(matches.length,1))%Math.max(matches.length,1));}
        if(e.key==='Enter'&&matches[choice]){e.preventDefault();insert(matches[choice].key,menu);}
      }}>
        <input ref={search} placeholder="Поиск блока…" value={query} onChange={e=>{setQuery(e.target.value);setChoice(0);}}/>
        <div className="block-picker-grid">{matches.map((x,i)=><button type="button" className={i===choice?'chosen':''} key={x.key} onClick={()=>insert(x.key,menu)}><span>{x.icon}</span>{x.label}</button>)}</div>
        {!matches.length&&<p>Блоки не найдены</p>}
        <button type="button" onClick={cancelMenu}>Закрыть</button>
      </div>
    </div>}
  </div>;
}
