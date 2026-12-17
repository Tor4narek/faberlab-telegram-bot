'use client';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { catalog, createBlock, blockId, cloneBlock, importMarkdown, plainInline, blockLink, richButtonLink, numberFootnotes } from '../../lib/post-blocks.mjs';
import InlineEditor, { inlineCommand, replaceInlineToken, atInlineBoundary, inlineLength, placeInlineCaret } from './block-inline';
import EmojiLibrary from './emoji-library';
import MediaToEmoji from './media-to-emoji';
import EditorPopover from './editor-popover';
import EditorIcon, { blockIcon } from './editor-icon';
import FilePicker from './file-picker';
import DocumentAttachment from './document-attachment';
import VisualMedia from './visual-media';
import { prepareImage, audioInfo, removeBackground, videoAsAnimation, mediaType } from './media-client';
import { zonedDateTime, localDateTime } from '../../lib/time-zone.mjs';
import TableBlock from './table-block';
import { Dialog, MathPreview, MathBlock, CodeBlock, MapBlock, ButtonsBlock } from './rich-block-controls';
import 'katex/dist/katex.min.css';
import './block-editor.css';
import './rich-block-controls.css';

const copy=structuredClone;
const mediaGroups=['gallery','collage','slideshow'];
const groupMedia=['photo','video'];
function locations(blocks,parent=null) {
  const out=[];
  blocks.forEach((b,index)=>{
    out.push({b,index,parent,siblings:blocks});
    if(b.children)out.push(...locations(b.children,b.id));
    if(b.items)b.items.forEach(i=>{if(i.children)out.push(...locations(i.children,i.id));if(i.extra)out.push(...locations(i.extra,i.id));});
  });
  return out;
}
function spliceBlock(blocks,id) {
  const x=locations(blocks).find(x=>x.b.id===id);
  return x?x.siblings.splice(x.index,1)[0]:null;
}
function contains(b,id){return b.id===id||(b.children||[]).some(x=>contains(x,id))||(b.items||[]).some(i=>[...(i.children||[]),...(i.extra||[])].some(x=>contains(x,id)));}
function Field({label,value,onChange,options,type='text',min,max,step}) {
  return <label className="block-field"><span>{label}</span>{options?
    <select value={value??''} onChange={e=>onChange(e.target.value)}>{options.map(([v,t])=><option key={v} value={v}>{t}</option>)}</select>:
    <input type={type} min={min} max={max} step={step} value={value??''} onChange={e=>onChange(type==='number'?Number(e.target.value):e.target.value)}/>}</label>;
}
function MediaBlock({block:b,change,replace,removeBackground,convert,upload,toggleAnimation,caption}) {
  const [editing,setEditing]=useState(false),isVisual=['photo','video','animation'].includes(b.type);
  const src='/api/workspace/v1/media/'+b.assetId;
  return <div className="block-media">
    <div className="block-media-frame">
      {b.assetId&&(isVisual?<VisualMedia key={src} src={src} type={b.type} filename={b.filename} alt={b.type==='photo'?'Фото':'GIF'} onClick={()=>setEditing(!editing)}/>:
        b.type==='audio'?<audio controls src={src}/>:
        <DocumentAttachment assetId={b.assetId} filename={b.filename} byteSize={b.byteSize}/>)}
      <button type="button" className="block-media-settings" aria-expanded={editing}
        onClick={()=>setEditing(!editing)}><EditorIcon name="settings"/>{editing?'Закрыть':'Настроить медиа'}</button>
    </div>
    {editing&&<div className="block-media-controls block-context-panel">
      <div className="block-actions">
        <button type="button" onClick={replace}>{b.assetId?'Заменить файл':'Загрузить файл'}</button>
        {b.type==='photo'&&<button type="button" onClick={removeBackground}>Удалить фон</button>}
        {convert&&<button type="button" onClick={convert}>Создать эмодзи</button>}
        {b.originalAssetId&&b.type==='photo'&&<button type="button" onClick={()=>change(b.id,{assetId:b.originalAssetId,originalAssetId:null})}>Вернуть исходник</button>}
      </div>
      {(b.type==='video'||(b.type==='animation'&&b.originalAssetId))&&<label><input type="checkbox" checked={b.type==='animation'} onChange={e=>toggleAnimation(b,e.target.checked)}/> Как GIF</label>}
      {isVisual&&<label><input type="checkbox" checked={!!b.spoiler} onChange={e=>change(b.id,{spoiler:e.target.checked})}/> Спойлер</label>}
      {b.type==='audio'&&<>
        <div className="block-property-grid">{['title','artist','album'].map((k,i)=><Field key={k} label={['Название','Исполнитель','Альбом'][i]} value={b.audio?.[k]}
          onChange={v=>change(b.id,{audio:{...b.audio,[k]:v}},b.id+':'+k)}/>)}</div>
        {b.audio?.coverAssetId&&<img className="audio-cover-thumb" src={'/api/workspace/v1/media/'+b.audio.coverAssetId} alt="Обложка аудио"/>}
        <FilePicker title="Обложка аудио" action={b.audio?.coverAssetId?'Заменить обложку':'Выбрать обложку'}
          accept="image/png,image/jpeg,image/webp" attached={!!b.audio?.coverAssetId} onFile={upload}/>
        {b.audio?.coverAssetId&&<button type="button" onClick={()=>change(b.id,{audio:{...b.audio,coverAssetId:null}})}>Убрать обложку</button>}
        <label><input type="checkbox" checked={!!b.audio?.includeAlbum} onChange={e=>change(b.id,{audio:{...b.audio,includeAlbum:e.target.checked}})}/> Добавить альбом в подпись</label>
      </>}
    </div>}
    {caption}
  </div>;
}
function MediaGroup({block:b,renderBlock,onAdd,onMove,onUngroup,onMode,onReorder,caption}) {
  const [index,setIndex]=useState(0),last=Math.max(0,b.children.length-1),current=Math.min(index,last);
  return <div className={'block-media-group group-'+b.type}>
    <div className="block-group-stage">{b.children.map((child,i)=><div className="block-group-item" key={child.id}
      hidden={b.type==='slideshow'&&i!==current}>{renderBlock(child,b.id,true)}</div>)}
      {b.type==='slideshow'&&b.children.length>1&&<>
        <button type="button" className="group-nav prev" aria-label="Предыдущее медиа" disabled={current===0} onClick={()=>setIndex(current-1)}>‹</button>
        <button type="button" className="group-nav next" aria-label="Следующее медиа" disabled={current===last} onClick={()=>setIndex(current+1)}>›</button>
        <span className="group-counter">{current+1}/{last+1}</span>
      </>}
    </div>
    <div className="block-group-actions"><button type="button" onClick={onAdd}>＋ Медиа</button>
      <button type="button" onClick={onMove}>Добавить из документа</button>
      {b.type!=='gallery'&&<button type="button" onClick={()=>{onMode(b.type==='collage'?'slideshow':'collage');setIndex(0);}}>
        {b.type==='collage'?'Слайд-шоу':'Коллаж'}</button>}
      {b.type==='slideshow'&&b.children.length>1&&<>
        <button type="button" disabled={!current} onClick={()=>{onReorder(current,current-1);setIndex(current-1);}}>Слайд раньше</button>
        <button type="button" disabled={current===last} onClick={()=>{onReorder(current,current+1);setIndex(current+1);}}>Слайд позже</button>
      </>}
      <button type="button" onClick={onUngroup}>Разъединить группу</button></div>
    {caption}
  </div>;
}
export default function BlockEditor({blockDocument,markdown,onChange,upload,onSettings,workspaceId,
  canConvert=false,disabled=false,blockIssues=[],focusedBlock=null}) {
  const initial=useMemo(()=>{
    if(blockDocument){
      const document=numberFootnotes(blockDocument);
      if(!document.blocks.length)document.blocks.push(createBlock('paragraph'));
      return document;
    }
    try {const d=importMarkdown(markdown||'');if(!d.blocks.length)d.blocks.push(createBlock('paragraph'));return d;}
    catch(e){return {version:2,blocks:[{...createBlock('paragraph'),text:markdown||''}],importError:e.message};}
  // The parent remounts this editor when switching documents or source views.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[]);
  const [doc,setDoc]=useState(initial),[active,setActive]=useState(initial.blocks[0]?.id||null);
  const [menu,setMenu]=useState(null),[query,setQuery]=useState(''),[choice,setChoice]=useState(0);
  const [toolMenu,setToolMenu]=useState(null);
  const [contextMenu,setContextMenu]=useState(null);
  const [blockSelection,setBlockSelection]=useState(null),[blockMenu,setBlockMenu]=useState(null);
  const menuAnchor=useRef(null),toolAnchor=useRef(null);
  const [floating,setFloating]=useState(null),[message,setMessage]=useState(initial.importError||'');
  const [uploads,setUploads]=useState([]),[drag,setDrag]=useState(null);
  const [dropTarget,setDropTarget]=useState(null);
  const [processing,setProcessing]=useState(null);
  const [tokenDialog,setTokenDialog]=useState(null);
  const [moveDialog,setMoveDialog]=useState(null);
  const [emojiMedia,setEmojiMedia]=useState(null);
  const [collapsed,setCollapsed]=useState({});
  const savedRange=useRef(null);
  const tokenElement=useRef(null),pointerDrag=useRef(null);
  const controllers=useRef(new Map());
  const mounted=useRef(false);
  const root=useRef(null),search=useRef(null),markdownInput=useRef(null),current=useRef(doc),history=useRef({undo:[],redo:[],last:0,group:''});
  const focusAfter=useRef(null),caretAfter=useRef(null),handleFocusAfter=useRef(null),fileInput=useRef(null),uploadKind=useRef('media'),activeInput=useRef(null);
  const completedFocus=useRef(null);
  const insideGroup=menu?.position==='inside'&&mediaGroups.includes(locations(doc.blocks).find(x=>x.b.id===menu.id)?.b.type);
  const matches=catalog.filter(x=>(!insideGroup||['photo','video'].includes(x.key))&&x.label.toLowerCase().includes(query.toLowerCase()));
  const canEdit=!disabled&&!initial.importError;
  function commit(next,group='') {
    if(!canEdit)return;
    next=numberFootnotes(next);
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
    if(!canEdit)return;
    const h=history.current,from=redo?h.redo:h.undo,to=redo?h.undo:h.redo;
    if(!from.length)return;to.push(copy(current.current));const next=from.pop();
    current.current=next;setDoc(next);onChange(next);h.group='';setFloating(null);setBlockSelection(null);setBlockMenu(null);
  }
  useEffect(()=>{
    if(handleFocusAfter.current){
      const el=root.current?.querySelector(`[data-block-id="${CSS.escape(handleFocusAfter.current)}"] > .block-handle > .block-drag-handle`);
      handleFocusAfter.current=null;
      el?.focus({preventScroll:true});
    }
    if(!focusAfter.current)return;
    const el=root.current?.querySelector('[data-block-id="'+focusAfter.current+'"] [data-inline-editor], [data-list-item-id="'+focusAfter.current+'"] [data-inline-editor]');
    if(el){
      if(caretAfter.current?.id===focusAfter.current)placeInlineCaret(el,caretAfter.current.offset);
      else {el.focus();const range=document.createRange();range.selectNodeContents(el);range.collapse(false);const s=window.getSelection();s.removeAllRanges();s.addRange(range);}
    }
    caretAfter.current=null;
    focusAfter.current=null;
  },[doc]);
  useEffect(()=>{
    function clearOutside(e){
      if(e.target.closest?.('.block-drag-handle, .block-actions-popover'))return;
      setBlockSelection(null);
    }
    document.addEventListener('pointerdown',clearOutside,true);
    document.addEventListener('focusin',clearOutside,true);
    return ()=>{document.removeEventListener('pointerdown',clearOutside,true);document.removeEventListener('focusin',clearOutside,true);};
  },[]);
  useEffect(()=>{if(menu){search.current?.focus();setChoice(0);}},[menu]);
  useEffect(()=>{
    if(!focusedBlock){completedFocus.current=null;return;}
    if(completedFocus.current===focusedBlock)return;
    const hidden=locations(current.current.blocks).filter(({b})=>b.type==='details'&&collapsed[b.id]&&contains(b,focusedBlock)&&b.id!==focusedBlock);
    if(hidden.length){
      setCollapsed(previous=>({...previous,...Object.fromEntries(hidden.map(({b})=>[b.id,false]))}));
      return;
    }
    const element=root.current?.querySelector(`[data-block-id="${CSS.escape(focusedBlock)}"]`);
    if(!element)return;
    completedFocus.current=focusedBlock;
    element.focus({preventScroll:true});
    element.scrollIntoView({block:'center'});
  },[focusedBlock,collapsed]);
  useEffect(()=>{
    mounted.current=true;
    const uploads=controllers.current;
    return ()=>{mounted.current=false;uploads.forEach(controller=>controller.abort());
      if(pointerDrag.current?.frame)cancelAnimationFrame(pointerDrag.current.frame);
      pointerDrag.current?.ghost?.remove();document.body.classList.remove('is-block-dragging');};
  },[]);
  function rememberSelection(){
    const s=window.getSelection();
    const el=(s?.anchorNode?.nodeType===1?s.anchorNode:s?.anchorNode?.parentElement)?.closest('[data-inline-editor]');
    if(s?.rangeCount&&el&&root.current?.contains(el)&&el.contains(s.focusNode))savedRange.current=s.getRangeAt(0).cloneRange();
  }
  function restoreSelection(){
    const s=window.getSelection(),r=savedRange.current;
    if(r&&root.current?.contains(r.startContainer)){
      const el=(r.startContainer.nodeType===1?r.startContainer:r.startContainer.parentElement)?.closest('[data-inline-editor]');
      if(el?.contains(r.endContainer)){
        el.focus();s.removeAllRanges();s.addRange(r);return true;
      }
    }
    const block=locations(current.current.blocks).find(x=>x.b.id===active)?.b;
    const el=block&&['paragraph','heading','footer','pullquote'].includes(block.type)
      ?root.current?.querySelector('[data-block-id="'+active+'"] [data-inline-editor]'):null;
    if(el){el.focus();const range=document.createRange();range.selectNodeContents(el);range.collapse(false);s.removeAllRanges();s.addRange(range);return true;}
    return false;
  }
  function openMenu(where=null,anchor=null){
    if(!where){
      const all=locations(current.current.blocks);
      let found=all.find(x=>x.b.id===active);
      while(found?.parent){
        const parent=all.find(x=>x.b.id===found.parent||x.b.items?.some(i=>i.id===found.parent));
        if(!parent)break;
        found=parent;
      }
      where={id:found?.b.id||active,position:'after'};
    }
    rememberSelection();
    if(!anchor&&where.slash){
      const selection=window.getSelection();
      const caret=selection?.rangeCount?selection.getRangeAt(0).getBoundingClientRect():null;
      const editor=where.editor;
      anchor={
        getBoundingClientRect:()=>caret?.height?caret:editor.getBoundingClientRect(),
        focus:()=>restoreSelection()
      };
    }
    menuAnchor.current=anchor||root.current?.querySelector('.block-toolbar');
    setToolMenu(null);setQuery('');setChoice(0);setMenu(where);setFloating(null);
  }
  function openTool(kind,anchor){
    rememberSelection();toolAnchor.current=anchor;
    setMenu(null);setFloating(null);setToolMenu(old=>old===kind?null:kind);
  }
  function cancelMenu(){setMenu(null);}
  function insert(key,where=menu||{id:active,position:'after'}) {
    if(['inlineButton','section','datetime','footnote'].includes(key)){
      setMenu(null);openToken(key);return;
    }
    if(key==='photo'||key==='video'||key==='audio'||key==='document'){
      setMenu(null);chooseFile(key,where);return;
    }
    const next=copy(current.current),b=createBlock(key);
    const all=locations(next.blocks);
    const selected=all.find(x=>x.b.id===where?.id);
    const parentGroup=all.find(x=>x.b.id===selected?.parent&&mediaGroups.includes(x.b.type));
    const found=parentGroup||selected;
    // Insert into the empty paragraph at the caret.
    if(found&&where.position==='after'&&found.b.type==='paragraph'&&!plainInline(found.b.text)&&
      (where.slash||['heading','paragraph','pre','list','blockquote','expandable_blockquote','pullquote'].includes(b.type))){
      b.id=found.b.id;Object.assign(found.b,b);
      for(const k of Object.keys(found.b))if(!(k in b))delete found.b[k];
    }else if(found&&where.position==='inside'&&found.b.children)found.b.children.push(b);
    else if(found)found.siblings.splice(found.index+(where.position==='before'?0:1),0,b);
    else next.blocks.push(b);
    focusAfter.current=['map','buttons','mathematical_expression'].includes(b.type)?null:b.id;
    setActive(b.id);setMenu(null);commit(next);
  }
  function operate(id,action) {
    if(!canEdit)return;
    const next=copy(current.current),found=locations(next.blocks).find(x=>x.b.id===id);if(!found)return;
    const list=found.siblings;
    if(action==='delete'){
      list.splice(found.index,1);
      const neighbor=list[Math.min(found.index,list.length-1)]?.id||
        (locations(next.blocks).find(x=>x.b.id===found.parent)?.b.id)||
        locations(next.blocks).find(x=>x.b.items?.some(i=>i.id===found.parent))?.b.id;
      setBlockSelection(null);
      if(neighbor){setActive(neighbor);handleFocusAfter.current=neighbor;}
    }
    else handleFocusAfter.current=id;
    if(action==='copy')list.splice(found.index+1,0,cloneBlock(found.b));
    if(action==='up'&&found.index>0){list.splice(found.index,1);list.splice(found.index-1,0,found.b);}
    if(action==='down'&&found.index<list.length-1){list.splice(found.index,1);list.splice(found.index+1,0,found.b);}
    if(!next.blocks.length){const empty=createBlock('paragraph');next.blocks.push(empty);setActive(empty.id);focusAfter.current=empty.id;}
    setBlockMenu(null);commit(next);
  }
  function selectBlock(id){
    window.getSelection()?.removeAllRanges();
    setBlockSelection(id);setFloating(null);
  }
  function showBlockMenu(e,id){
    e.preventDefault();e.stopPropagation();
    if(!canEdit)return;
    const anchor=e.currentTarget;
    anchor.focus({preventScroll:true});selectBlock(id);setBlockMenu({id,anchor});
  }
  function moveInto(id,groupId){
    const next=copy(current.current),all=locations(next.blocks),from=all.find(x=>x.b.id===id),to=all.find(x=>x.b.id===groupId);
    if(!from||!to||!groupMedia.includes(from.b.type)||!mediaGroups.includes(to.b.type))return;
    const b=spliceBlock(next.blocks,id);to.b.children.push(b);commit(next);setMoveDialog(null);
  }
  function ungroup(id){
    const next=copy(current.current),found=locations(next.blocks).find(x=>x.b.id===id);if(!found)return;
    const children=found.b.children||[],caption=found.b.caption;
    if(plainInline(caption)){const p=createBlock('paragraph');p.text=caption;children.push(p);}
    found.siblings.splice(found.index,1,...children);commit(next);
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
    if(!groupMedia.includes(from.b.type)&&all.some(x=>x.b.id===to.parent&&mediaGroups.includes(x.b.type))){
      setMessage('В медиагруппу можно перемещать фото и видео.');return;
    }
    const b=spliceBlock(next.blocks,source),dest=locations(next.blocks).find(x=>x.b.id===id);
    if(!b||!dest)return;dest.siblings.splice(dest.index+(after?1:0),0,b);
    setDrag(null);commit(next);
  }
  function dragPosition(t){
    const page=root.current?.querySelector('.block-page');
    const hit=document.elementFromPoint(t.x,t.y);
    if(!page?.contains(hit))return null;
    let el=hit.closest('[data-block-id]');
    if(!el){
      // The pointer can stay in the gutter for the whole drag.
      const source=page.querySelector('[data-block-id="'+CSS.escape(t.id)+'"]');
      const siblings=[...(source?.parentElement?.children||[])].filter(node=>node.hasAttribute('data-block-id')&&node.getClientRects().length);
      if(siblings.length){
        el=siblings.find(node=>t.y<=node.getBoundingClientRect().bottom)||siblings.at(-1);
      }else{
        const topLevel=[...page.querySelectorAll(':scope > [data-block-id]')];
        el=topLevel.find(node=>t.y<=node.getBoundingClientRect().bottom)||topLevel.at(-1);
      }
    }
    if(!el||el.dataset.blockId===t.id||el.closest('.dragging'))return null;
    const r=el.getBoundingClientRect();
    return {id:el.dataset.blockId,after:t.y>r.top+r.height/2};
  }
  function showDropTarget(t){
    const target=dragPosition(t);
    setDropTarget(old=>old?.id===target?.id&&old?.after===target?.after?old:target);
  }
  function dragScroll(t){
    if(pointerDrag.current!==t||!t.started)return;
    const scroller=root.current?.closest('.workspace-editor-main');
    if(scroller){
      const r=scroller.getBoundingClientRect(),edge=48;
      const delta=t.y<r.top+edge?-Math.ceil((r.top+edge-t.y)/4):
        t.y>r.bottom-edge?Math.ceil((t.y-r.bottom+edge)/4):0;
      if(delta){scroller.scrollTop+=Math.max(-20,Math.min(20,delta));t.dirty=true;}
    }
    if(t.dirty){t.dirty=false;showDropTarget(t);if(t.ghost)t.ghost.style.transform=`translate3d(0,${t.y-t.startY}px,0)`;}
    t.frame=requestAnimationFrame(()=>dragScroll(t));
  }
  // The lifted preview follows the pointer while the original block keeps its place.
  function liftBlock(t){
    const source=root.current?.querySelector(`[data-block-id="${CSS.escape(t.id)}"]`);
    if(!source)return;
    const rect=source.getBoundingClientRect(),ghost=source.cloneNode(true);
    ghost.className='editor-block block-drag-ghost';
    ghost.removeAttribute('data-block-id');ghost.setAttribute('aria-hidden','true');ghost.inert=true;
    ghost.querySelectorAll('.block-handle').forEach(el=>el.remove());
    ghost.querySelectorAll('iframe, video, audio').forEach(el=>{
      const placeholder=document.createElement('span');placeholder.textContent=el.title||'Медиа';el.replaceWith(placeholder);
    });
    ghost.querySelectorAll('[id], [data-block-id], [data-inline-editor]').forEach(el=>{
      el.removeAttribute('id');el.removeAttribute('data-block-id');el.removeAttribute('data-inline-editor');
    });
    t.grab=Math.max(0,Math.min(t.startY-rect.top,Math.min(rect.height,220)));
    Object.assign(ghost.style,{left:rect.left+'px',width:rect.width+'px',top:(t.startY-t.grab)+'px'});
    document.body.appendChild(ghost);t.ghost=ghost;document.body.classList.add('is-block-dragging');
  }
  function pointerStart(e,id){
    if(e.button!==0||!canEdit)return;
    e.preventDefault();e.stopPropagation();
    const el=e.currentTarget;
    pointerDrag.current={id,pointerId:e.pointerId,x:e.clientX,y:e.clientY,startX:e.clientX,startY:e.clientY,started:false};
    setBlockMenu(null);selectBlock(id);
    el.focus({preventScroll:true});el.setPointerCapture(e.pointerId);
  }
  function pointerMove(e){
    const t=pointerDrag.current;if(!t||t.pointerId!==e.pointerId)return;
    t.x=e.clientX;t.y=e.clientY;
    if(!t.started&&Math.hypot(t.x-t.startX,t.y-t.startY)>=5){
      t.started=true;t.dirty=true;liftBlock(t);setDrag(t.id);setFloating(null);dragScroll(t);
    }
    if(t.started){e.preventDefault();t.dirty=true;}
  }
  function pointerEnd(e,cancel=false){
    const t=pointerDrag.current;if(!t||t.pointerId!==e.pointerId)return;
    pointerDrag.current=null;if(t.frame)cancelAnimationFrame(t.frame);
    t.ghost?.remove();document.body.classList.remove('is-block-dragging');
    if(t.started&&!cancel){
      t.x=e.clientX;t.y=e.clientY;const target=dragPosition(t);
      if(target)moveBlock(t.id,target.id,target.after);
    }
    setDrag(null);setDropTarget(null);
  }
  function addParagraphAfter(id,text='') {
    const next=copy(current.current),found=locations(next.blocks).find(x=>x.b.id===id);if(!found)return;
    const b=createBlock('paragraph');b.text=text;found.siblings.splice(found.index+1,0,b);
    focusAfter.current=b.id;setActive(b.id);commit(next);
  }
  function splitBlock(id,before,after){
    const next=copy(current.current),found=locations(next.blocks).find(x=>x.b.id===id);if(!found)return;
    const parent=locations(next.blocks).find(x=>x.b.id===found.parent);
    if(found.b.type==='paragraph'&&!plainInline(before)&&!plainInline(after)&&parent&&
      ['blockquote','expandable_blockquote','details'].includes(parent.b.type)&&found.index===found.siblings.length-1){
      if(found.siblings.length>1)found.siblings.splice(found.index,1);
      const paragraph=createBlock('paragraph');
      parent.siblings.splice(parent.index+1,0,paragraph);
      focusAfter.current=paragraph.id;setActive(paragraph.id);commit(next);return;
    }
    found.b.text=before;const b=createBlock('paragraph');b.text=after;
    found.siblings.splice(found.index+1,0,b);focusAfter.current=b.id;setActive(b.id);commit(next);
  }
  function pasteMarkdown(b,field,source,before,after){
    let parsed;
    try {parsed=importMarkdown(source).blocks;}catch(e){setMessage('Не удалось вставить Markdown. '+e.message);return true;}
    if(!parsed.length)return false;
    const join=(...parts)=>parts.flatMap(x=>Array.isArray(x)?x:[x]).filter(x=>x!=='');
    if(parsed.length===1&&parsed[0].type==='paragraph'){
      changeBlock(b.id,{[field]:join(before,parsed[0].text,after)});return true;
    }
    if(field!=='text'||b.type!=='paragraph')return false;
    const next=copy(current.current),found=locations(next.blocks).find(x=>x.b.id===b.id);if(!found)return false;
    const replacement=parsed;
    if(plainInline(before)){if(replacement[0].type==='paragraph')replacement[0].text=join(before,replacement[0].text);
      else replacement.unshift({...b,text:before});}
    if(plainInline(after)){const last=replacement.at(-1);if(last.type==='paragraph')last.text=join(last.text,after);
      else replacement.push({...createBlock('paragraph'),text:after});}
    replacement[0].id=b.id;
    found.siblings.splice(found.index,1,...replacement);
    focusAfter.current=replacement.at(-1).id;setActive(replacement.at(-1).id);commit(next);return true;
  }
  function splitList(b,i,before,after){
    const currentItem=b.items[i];
    if(!plainInline(before)&&!plainInline(after)&&!currentItem.children?.length&&!currentItem.extra?.length){
      const next=copy(current.current),found=locations(next.blocks).find(x=>x.b.id===b.id);if(!found)return;
      if(moveListItem(b.id,b.items[i].id,'outdent'))return;
      found.b.items.splice(i,1);const p=createBlock('paragraph'),list=found.siblings;
      if(!found.b.items.length)list.splice(found.index,1,p);else list.splice(found.index+1,0,p);
      focusAfter.current=p.id;setActive(p.id);commit(next);return;
    }
    const item={id:blockId(),text:after,checked:false,children:[]};
    updateList(b,a=>{a[i].text=before;a.splice(i+1,0,item);});focusAfter.current=item.id;
  }
  function moveListItem(listId,itemId,action){
    const next=copy(current.current),all=locations(next.blocks),found=all.find(x=>x.b.id===listId),list=found?.b;
    if(list?.type!=='list')return false;
    const i=list.items.findIndex(x=>x.id===itemId);if(i<0)return false;
    if(action==='up'||action==='down'){
      const dest=i+(action==='up'?-1:1);if(dest<0||dest>=list.items.length)return false;
      list.items.splice(dest,0,list.items.splice(i,1)[0]);
    }else if(action==='indent'){
      if(i===0)return false;
      const parent=list.items[i-1];parent.children||=[];
      let nested=parent.children.find(x=>x.type==='list'&&x.style===list.style);
      if(!nested){nested=createBlock(list.style);nested.items=[];parent.children.push(nested);}
      nested.items.push(list.items.splice(i,1)[0]);setActive(nested.id);
    }else if(action==='outdent'){
      const outer=all.find(x=>x.b.type==='list'&&x.b.items.some(item=>item.id===found.parent));
      if(!outer)return false;
      const parentIndex=outer.b.items.findIndex(item=>item.id===found.parent);
      outer.b.items.splice(parentIndex+1,0,list.items.splice(i,1)[0]);
      if(!list.items.length)found.siblings.splice(found.index,1);
      setActive(outer.b.id);
    }else return false;
    focusAfter.current=itemId;commit(next);return true;
  }
  function joinAtBoundary(e,id) {
    const side=e.key==='Backspace'?'start':'end';
    if(!atInlineBoundary(e.currentTarget,side))return;
    const found=locations(current.current.blocks).find(x=>x.b.id===id);
    if(!found||!['paragraph','heading'].includes(found.b.type))return;
    const adjacent=found.siblings[found.index+(side==='start'?-1:1)];
    if(!adjacent)return;
    if(!['paragraph','heading'].includes(adjacent.type)){
      e.preventDefault();
      if(side==='start'&&found.b.type==='paragraph'&&!plainInline(found.b.text)){operate(id,'delete');return;}
      root.current?.querySelector('[data-block-id="'+CSS.escape(adjacent.id)+'"] > .block-handle > .block-drag-handle')?.focus();
      return;
    }
    e.preventDefault();
    const target=side==='start'?adjacent:found.b;
    const targetElement=root.current?.querySelector('[data-block-id="'+CSS.escape(target.id)+'"] > [data-inline-editor]');
    const offset=inlineLength(targetElement);
    const next=copy(current.current),list=locations(next.blocks).find(x=>x.b.id===id).siblings;
    const index=list.findIndex(b=>b.id===id),left=side==='start'?index-1:index;
    const first=list[left],second=list[left+1];
    first.text=[...[first.text].flat(),...[second.text].flat()].filter(v=>v!=='');
    if(!first.text.length)first.text='';
    list.splice(left+1,1);
    focusAfter.current=first.id;caretAfter.current={id:first.id,offset};setActive(first.id);commit(next);
  }
  function openSlashMenu(e,id) {
    if(canEdit&&!e.nativeEvent.isComposing){
      const editor=e.currentTarget, selection=window.getSelection();
      if(selection?.isCollapsed&&selection.rangeCount&&editor.contains(selection.anchorNode)){
        const before=document.createRange();
        before.selectNodeContents(editor);
        before.setEnd(selection.anchorNode,selection.anchorOffset);
        const textBefore=before.toString();
        if(!textBefore||/\s$/.test(textBefore)||atInlineBoundary(editor,'start')){
          e.preventDefault();
          openMenu({id,position:'after',slash:true,editor});
          return true;
        }
      }
    }
    return false;
  }
  function inlineKey(e,id,field='text') {
    if(field==='text'&&e.key==='/'&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&openSlashMenu(e,id))return;
    if(e.key==='Enter'&&!e.shiftKey&&field==='text'){
      const b=locations(current.current.blocks).find(x=>x.b.id===id)?.b;
      if(b&&['paragraph','heading','footer','pullquote'].includes(b.type)){e.preventDefault();addParagraphAfter(id);}
    }
    if(['Backspace','Delete'].includes(e.key)&&field==='text'&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.shiftKey)joinAtBoundary(e,id);
  }
  async function addFiles(files,where=activeInput.current||{id:active,position:'after'},kind=uploadKind.current) {
    if(!files?.length)return;
    for(const file of [...files]){
      if(!mounted.current)return;
      const placement=where;
      const token=blockId(),controller=new AbortController();controllers.current.set(token,controller);
      setUploads(old=>[...old,{id:token,name:file.name,state:'Загрузка',file,where:placement,kind}]);
      try{
        const mime=mediaType(file),detected=mime==='image/gif'?'animation':mime.startsWith('image/')?'photo':mime.startsWith('video/')?'video':mime.startsWith('audio/')?'audio':'document';
        if((['photo','video','audio'].includes(kind)&&kind!==detected&&!(kind==='photo'&&detected==='animation'))||(where.position==='inside'&&!groupMedia.includes(detected)))
          throw Error('Тип файла не подходит для этого блока');
        const options={signal:controller.signal,onProgress:percent=>setUploads(old=>old.map(x=>x.id===token?
          {...x,percent,state:percent>=100?'Подготавливаем файл…':'Загрузка '+Math.floor(percent)+'%'}:x))};
        const prepared=kind==='document'?{file}:await prepareImage(file,options);
        const media=await upload(prepared.file,{...options,originalId:prepared.originalId});
        const type=kind==='media'||(kind==='photo'&&detected==='animation')?detected:kind;
        let audio=type==='audio'?await audioInfo(file):null;
        if(audio){const {picture,...meta}=audio;audio=meta;
          if(picture)try{const cover=await upload(picture,{signal:controller.signal});audio.coverAssetId=cover.id;}catch{} }
        controller.signal.throwIfAborted();
        const next=copy(current.current),b=createBlock(type);
        const fileData={assetId:media.id,filename:file.name,byteSize:Number(media.size??prepared.file.size)};
        Object.assign(b,fileData);
        if(prepared.originalId)b.originalAssetId=prepared.originalId;
        if(audio)b.audio=audio;
        const all=locations(next.blocks);
        const selected=all.find(x=>x.b.id===where?.id);
        const parentGroup=all.find(x=>x.b.id===selected?.parent&&mediaGroups.includes(x.b.type));
        if(parentGroup&&where.position==='replace'&&!groupMedia.includes(type))throw Error('Для медиагруппы выберите фото или видео');
        const found=parentGroup&&!groupMedia.includes(type)?parentGroup:selected;
        let insertedId=b.id;
        if(!found&&['inside','replace'].includes(placement.position))throw Error('Блок, в который загружался файл, удалён');
        if(found&&where.position==='replace'){
          insertedId=found.b.id;
          for(const k of ['originalAssetId','convertedAssetId','audio'])delete found.b[k];
          Object.assign(found.b,{type,...fileData});
          if(prepared.originalId)found.b.originalAssetId=prepared.originalId;if(audio)found.b.audio=audio;
        }
        else if(found&&where.position==='inside'&&found.b.children)found.b.children.push(b);
        else if(found)found.siblings.splice(found.index+(where.position==='before'?0:1),0,b);else next.blocks.push(b);
        commit(next);
        if(placement.position!=='inside')where={id:insertedId,position:'after'};
        setActive(insertedId);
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
  function chooseFile(kind,where={id:active,position:'after'}){
    uploadKind.current=kind;activeInput.current=where;
    const input=fileInput.current;if(!input)return;
    input.accept=({photo:'image/*,.heic,.heif',video:'video/*,.mov',audio:'audio/*,.flac',document:'',media:''})[kind]||'';
    input.multiple=where.position!=='replace';input.click();
  }
  function format(cmd) {
    if(cmd==='link'){openToken('link');return;}
    if(restoreSelection())inlineCommand(cmd);
  }
  function openToken(type,element=null){
    tokenElement.current=element;
    rememberSelection();
    const zone=Intl.DateTimeFormat().resolvedOptions().timeZone;
    const old=element?JSON.parse(element.dataset.faberInline):null;
    const range=savedRange.current,selected=range&&!range.collapsed&&root.current?.contains(range.startContainer)?range.toString():'';
    setTokenDialog({type,text:old?.button?.text||old?.text||(['inlineButton','section','link'].includes(type)&&selected)||(type==='link'?'':type==='section'?'К разделу':type==='footnote'?'1':type==='emoji'?'✨':'Открыть'),url:old?.button?.url||'https://',
      buttonAction:old?.button?.action|| (old?.button?.copyText?'copy':'url'),buttonCopy:old?.button?.copyText||'',
      buttonStyle:old?.button?.style||'',buttonIcon:old?.button?.icon||null,
      target:old?.anchor_name||'',anchorLabel:'',date:localDateTime(old?.unix_time?new Date(old.unix_time*1000):new Date(),zone),zone,format:old?.date_time_format||'dT',expression:old?.expression||(type==='math'&&selected)||'x^2',
      note:old?.reference_name?plainInline(locations(current.current.blocks).find(x=>x.b.name===old.reference_name)?.b.text):''});
  }
  function applyToken(){
    const d=tokenDialog;let token;
    try{
      if(d.type==='emoji')token=d.art?d.art.flatMap((r,i)=>i?['\n',...r]:r):d.customId?{type:'custom_emoji',custom_emoji_id:d.customId,alternative_text:d.text}:d.text;
      if(d.type==='link'){if(!blockLink(d.url))throw Error('Проверьте адрес ссылки');token={type:'url',text:d.text||d.url,url:d.url};}
      if(d.type==='inlineButton'){
        if(!d.text?.trim()||d.text.length>64||(d.buttonAction==='copy'?!d.buttonCopy?.trim()||d.buttonCopy.length>256:!richButtonLink(d.url)))
          throw Error('Проверьте текст и действие кнопки');
        token={type:'button',button:{text:d.text,url:d.buttonAction==='copy'?'':d.url,
          ...(d.buttonAction==='copy'?{action:'copy',copyText:d.buttonCopy}:{}),
          ...(d.buttonStyle?{style:d.buttonStyle}:{}),...(d.buttonIcon?{icon:d.buttonIcon}:{})}};
      }
      if(d.type==='section'){
        if(!d.target)throw Error('Выберите раздел или создайте якорь');
        let target=d.target;
        if(target==='new'){
          if(!d.anchorLabel.trim())throw Error('Укажите название якоря');
          const next=copy(current.current),anchor={id:blockId(),type:'anchor',label:d.anchorLabel.trim()};anchor.name=anchor.id;
          const found=locations(next.blocks).find(x=>x.b.id===active);
          if(found)found.siblings.splice(found.index,0,anchor);else next.blocks.unshift(anchor);
          commit(next);target=anchor.name;
        }
        token={type:'anchor_link',text:d.text,anchor_name:target};
      }
      if(d.type==='datetime')token={type:'date_time',text:d.text||d.date,unix_time:Math.floor(Date.parse(zonedDateTime(d.date,d.zone))/1000),date_time_format:d.format};
      if(d.type==='math')token={type:'mathematical_expression',expression:d.expression};
      if(d.type==='footnote'){
        if(!d.note?.trim())throw Error('Введите текст сноски');
        const existing=tokenElement.current?JSON.parse(tokenElement.current.dataset.faberInline).reference_name:null;
        const id=blockId(),name=existing||'note-'+id,next=copy(current.current.blocks);
        const note=locations(next).find(x=>x.b.type==='reference'&&x.b.name===name);
        if(note)note.b.text=d.note;else next.push({id,type:'reference',name,text:d.note});commit({version:2,blocks:next});
        token={type:'reference_link',text:'1',reference_name:name,auto_number:true};
      }
      if(token&&tokenElement.current?.isConnected){
        const el=tokenElement.current,editor=el.closest('[data-inline-editor]');
        replaceInlineToken(el,token);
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
    const b=createBlock(key);b.id=f.b.id;b.text=f.b.text;f.siblings[f.index]=b;commit(next);
  }
  function align(value){const f=locations(current.current.blocks).find(x=>x.b.id===active);
    if(f?.b.type==='paragraph')changeBlock(active,{align:value});}
  const formats=[['bold','B','B'],['italic','I','I'],['underline','U','U'],['strikeThrough','S','S'],['code','‹›',''],['link','↗','K'],['spoiler','◉','']];
  const formatLabels={bold:'Полужирный',italic:'Курсив',underline:'Подчёркнутый',strikeThrough:'Зачёркнутый',code:'Код',link:'Ссылка',spoiler:'Спойлер'};
  const shortcuts={bold:'Ctrl+B',italic:'Ctrl+I',underline:'Ctrl+U',strikeThrough:'Ctrl+Shift+X',code:'Ctrl+E',link:'Ctrl+K'};
  function onSelection(){
    const s=window.getSelection();
    const node=s?.anchorNode?.nodeType===1?s.anchorNode:s?.anchorNode?.parentElement;
    const editor=node?.closest('[data-inline-editor]');
    if(!canEdit||!s||s.isCollapsed||!s.rangeCount||!editor||!root.current?.contains(editor)||!editor.contains(s.focusNode)||menu||toolMenu||contextMenu||tokenDialog){
      setFloating(null);return;
    }
    rememberSelection();
    const r=s.getRangeAt(0).getBoundingClientRect();
    const width=Math.min(300,window.innerWidth-24);
    setFloating({top:r.top>=52?r.top-44:Math.min(window.innerHeight-44,r.bottom+8),left:Math.max(12,Math.min(window.innerWidth-width-12,r.left))});
  }
  useEffect(()=>{
    document.addEventListener('selectionchange',onSelection);
    window.addEventListener('scroll',onSelection,true);
    window.addEventListener('resize',onSelection);
    return ()=>{document.removeEventListener('selectionchange',onSelection);window.removeEventListener('scroll',onSelection,true);window.removeEventListener('resize',onSelection);};
  });
  function contextAt(e){
    if(!canEdit||!e.target.closest('[data-inline-editor], .block-drag-handle'))return;
    e.preventDefault();e.stopPropagation();
    rememberSelection();
    const block=e.target.closest('[data-block-id]');
    const id=block?.dataset.blockId;
    if(id)setActive(id);
    const anchor={getBoundingClientRect:()=>({left:e.clientX,right:e.clientX,top:e.clientY,bottom:e.clientY,width:0,height:0})};
    setMenu(null);setToolMenu(null);setFloating(null);setContextMenu({anchor,id});
  }
  function contextAction(action){
    setContextMenu(null);
    if(action==='undo'||action==='redo'){undo(action==='redo');return;}
    if(action==='delete'&&contextMenu?.id){operate(contextMenu.id,'delete');return;}
    if(action==='duplicate'&&contextMenu?.id){operate(contextMenu.id,'copy');return;}
    if(!restoreSelection())return;
    if(action==='cut'||action==='copy'||action==='paste'||action==='pasteText'){
      if(action==='paste'||action==='pasteText'){
        navigator.clipboard?.readText().then(text=>{if(restoreSelection())document.execCommand('insertText',false,text);})
          .catch(()=>setMessage('Для вставки используйте Ctrl+V.'));
      }else if(!document.execCommand(action))setMessage('Используйте '+(action==='cut'?'Ctrl+X':'Ctrl+C')+'.');
    }else if(action==='selectAll'){
      const sel=window.getSelection(),el=(sel.anchorNode?.nodeType===1?sel.anchorNode:sel.anchorNode?.parentElement)?.closest('[data-inline-editor]');
      if(el){const r=document.createRange();r.selectNodeContents(el);sel.removeAllRanges();sel.addRange(r);}
    }else format(action);
  }
  const formatButtons=(expanded=false)=>formats.map(([cmd,label])=><button type="button" key={cmd}
    title={formatLabels[cmd]+(shortcuts[cmd]?' · '+shortcuts[cmd]:'')} aria-label={formatLabels[cmd]}
    onMouseDown={e=>e.preventDefault()} onClick={()=>{setToolMenu(null);format(cmd);}}>{expanded?formatLabels[cmd]:label}</button>);
  function editable(b,field='text',label='Текст',className='') {
    return <InlineEditor value={b[field]??''} label={label} className={className} align={b.align}
      placeholder={field==='credit'?'Автор':field==='caption'?label:b.type==='heading'?'Заголовок':b.type==='footer'?'Подвал: мелкий текст в конце поста':'Введите текст'}
      onTokenEdit={editToken}
      onBeforeInput={field==='text'?e=>{if(e.data==='/')openSlashMenu(e,b.id);}:undefined}
      onPasteMarkdown={(source,before,after)=>pasteMarkdown(b,field,source,before,after)}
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
    <button type="button" className="block-add-nested" onClick={e=>openMenu({id:b.id,position:'inside'},e.currentTarget)}>＋ Добавить внутрь</button></div>;}
  function updateList(b,fn){const next=copy(b.items);fn(next);changeBlock(b.id,{items:next});}
  function renderBody(b,inMediaGroup=false) {
    if(['paragraph','heading','footer','pullquote','reference'].includes(b.type))return <>
      {b.type==='reference'&&<small>Сноска</small>}
      {editable(b,'text','Текст',b.type==='heading'?'block-h'+b.size:'')}
      {b.type==='pullquote'&&editable(b,'credit','Автор цитаты','block-credit')}
    </>;
    if(b.type==='divider')return <hr/>;
    if(b.type==='pre')return <CodeBlock block={b} change={changeBlock}/>;
    if(b.type==='mathematical_expression')return <MathBlock block={b} change={changeBlock}/>;
    if(['blockquote','expandable_blockquote','details'].includes(b.type))return <div className={'block-container '+b.type}>
      {b.type==='details'&&<div className="block-details-head">
        <button type="button" className={'block-details-toggle'+(collapsed[b.id]?' is-collapsed':'')} aria-expanded={!collapsed[b.id]}
          aria-label={collapsed[b.id]?'Развернуть в редакторе':'Свернуть в редакторе'}
          onClick={()=>setCollapsed(old=>({...old,[b.id]:!old[b.id]}))}><EditorIcon name="down"/></button>
        <InlineEditor value={b.summary} label="Заголовок" placeholder="Название" onFocus={()=>setActive(b.id)}
          onChange={v=>changeBlock(b.id,{summary:v},b.id+':summary')} onTokenEdit={editToken}/>
      </div>}
      {(!collapsed[b.id]||b.type!=='details')&&nested(b)}
      {b.type!=='details'&&editable(b,'credit','Автор цитаты','block-credit')}
    </div>;
    if(b.type==='list')return <div className="block-list">{b.items.map((item,i)=><div className="block-list-item" key={item.id}>
      {b.style==='check'?<input type="checkbox" checked={!!item.checked} onChange={e=>updateList(b,a=>a[i].checked=e.target.checked)}/>:<span>{b.style==='number'?(b.start||1)+i+'.':'•'}</span>}
      <div className="block-list-content" data-list-item-id={item.id}><InlineEditor value={item.text} label="Пункт списка" onFocus={()=>setActive(b.id)}
        onTokenEdit={editToken} onSplit={(a,c)=>splitList(b,i,a,c)}
        onChange={v=>updateList(b,a=>a[i].text=v)} onKeyDown={e=>{
          if(e.key==='Tab'){e.preventDefault();moveListItem(b.id,item.id,e.shiftKey?'outdent':'indent');}
          if(e.altKey&&['ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();moveListItem(b.id,item.id,e.key==='ArrowUp'?'up':'down');}
        }}/>
        {(item.children||[]).map(x=>renderBlock(x,item.id))}
        {(item.extra||[]).map(x=>renderBlock(x,item.id))}
      </div>
      <button type="button" title="Удалить пункт" onClick={()=>updateList(b,a=>a.splice(i,1))}>×</button>
      <button type="button" title="Пункт вверх" disabled={i===0} onClick={()=>moveListItem(b.id,item.id,'up')}>↑</button>
      <button type="button" title="Пункт вниз" disabled={i===b.items.length-1} onClick={()=>moveListItem(b.id,item.id,'down')}>↓</button>
    </div>)}
      {b.style==='number'&&<Field label="Начать с" type="number" min={1} value={b.start} onChange={v=>changeBlock(b.id,{start:v})}/>}
      <button type="button" onClick={()=>updateList(b,a=>a.push({id:blockId(),text:'',checked:false,children:[]}))}>＋ Пункт</button>
    </div>;
    if(b.type==='table')return <TableBlock block={b} change={changeBlock} editToken={editToken} caption={editable(b,'caption','Подпись таблицы','block-credit')}/>;
    if(b.type==='map')return <MapBlock block={b} change={changeBlock} caption={editable(b,'caption','Подпись карты','block-credit')}/>;
    if(b.type==='anchor')return <Field label="Якорь раздела" value={b.label||b.name} onChange={v=>changeBlock(b.id,{label:v},b.id+':label')}/>;
    if(b.type==='buttons')return <ButtonsBlock block={b} change={changeBlock}/>;
    if(['photo','video','animation','audio','document'].includes(b.type))return <MediaBlock block={b} change={changeBlock}
      replace={()=>chooseFile(b.type==='animation'?'media':b.type,{id:b.id,position:'replace'})}
      removeBackground={()=>startBackground(b)} toggleAnimation={toggleAnimation}
      convert={canConvert&&b.assetId&&['photo','video','animation'].includes(b.type)?()=>setEmojiMedia(b):null}
      upload={async file=>{try{const row=await upload(file);changeBlock(b.id,{audio:{...b.audio,coverAssetId:row.id}});}catch(err){setMessage(err.message);}}}
      caption={inMediaGroup&&!plainInline(b.caption)?null:editable(b,'caption','Подпись медиа','block-credit')}/>;
    if(['collage','slideshow','gallery'].includes(b.type))return <MediaGroup block={b} renderBlock={renderBlock}
      onAdd={()=>chooseFile('media',{id:b.id,position:'inside'})} onMove={()=>setMoveDialog({groupId:b.id})}
      onMode={type=>changeBlock(b.id,{type})} onReorder={(from,to)=>{
        const children=[...b.children];children.splice(to,0,children.splice(from,1)[0]);changeBlock(b.id,{children});
      }}
      onUngroup={()=>ungroup(b.id)} caption={editable(b,'caption','Подпись группы','block-credit')}/>;
    return <small>Раздел</small>;
  }
  function renderUpload(u) {
    const dismiss=()=>setUploads(items=>items.filter(item=>item.id!==u.id));
    return <div className="block-upload" key={u.id}>
      <strong title={u.name}>{u.name}</strong>
      <span role="status">{u.state}</span>
      {!u.failed&&<progress aria-label={'Загрузка '+u.name} max={100} value={u.percent}/>}
      <div className="block-actions">
        {u.failed?<><button type="button" onClick={()=>{dismiss();addFiles([u.file],u.where,u.kind);}}>Повторить</button>
          <button type="button" onClick={dismiss}>Закрыть</button></>:
          <button type="button" onClick={()=>controllers.current.get(u.id)?.abort()}>Отменить</button>}
      </div>
    </div>;
  }
  function renderBlock(b,parent=null,inMediaGroup=false) {
    const issues=blockIssues.filter(issue=>issue.blockId===b.id),issueId='publication-errors-'+b.id;
    const classes=['editor-block','block-type-'+b.type,active===b.id&&!blockSelection&&'selected',blockSelection===b.id&&'block-node-selected',drag===b.id&&'dragging',
      dropTarget?.id===b.id&&(dropTarget.after?'drop-after':'drop-before'),issues.length&&'has-publication-issue'].filter(Boolean).join(' ');
    return <div key={b.id} data-block-id={b.id} className={classes} tabIndex={issues.length?-1:undefined}
      aria-describedby={issues.length?issueId:undefined}
      onFocus={e=>{e.stopPropagation();setActive(b.id);if(!e.target.closest('.block-drag-handle'))setBlockSelection(null);}}>
      <div className="block-handle">
        <button type="button" className="block-drag-handle" disabled={!canEdit} title="Выбрать блок, перетащить или открыть меню правой кнопкой" aria-label="Перетащить блок"
          aria-pressed={blockSelection===b.id} onFocus={()=>selectBlock(b.id)}
          onClick={()=>selectBlock(b.id)} onContextMenu={e=>showBlockMenu(e,b.id)}
          onPointerDown={e=>pointerStart(e,b.id)} onPointerMove={pointerMove} onPointerUp={e=>pointerEnd(e)}
          onPointerCancel={e=>pointerEnd(e,true)} onLostPointerCapture={e=>pointerEnd(e,true)}
          onKeyDown={e=>{
            if(e.key==='ContextMenu'||(e.shiftKey&&e.key==='F10')){showBlockMenu(e,b.id);return;}
            if(['ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();operate(b.id,e.key==='ArrowUp'?'up':'down');}
          }}><EditorIcon name="grip"/></button>
      </div>
      {issues.length>0&&<ul className="block-issues" id={issueId}>
        {issues.map(({message})=><li key={message}>{message}</li>)}
      </ul>}
      {renderBody(b,inMediaGroup)}
    </div>;
  }
  return <div className="block-editor" ref={root} onContextMenu={contextAt} onMouseUp={onSelection} onKeyUp={onSelection}
    onKeyDownCapture={e=>{
      if(blockSelection&&e.target.closest('.block-drag-handle')&&!e.ctrlKey&&!e.metaKey&&!e.altKey){
        if(e.key==='Delete'||e.key==='Backspace'){e.preventDefault();e.stopPropagation();operate(blockSelection,'delete');return;}
        if(e.key==='Escape'){e.preventDefault();setBlockSelection(null);setBlockMenu(null);return;}
      }
      if(e.key==='Escape'){setFloating(null);setContextMenu(null);return;}
      if(canEdit&&e.target.closest('[data-inline-editor]')&&(e.ctrlKey||e.metaKey)){
        const key=e.key.toLowerCase();
        const cmd=({b:'bold',i:'italic',u:'underline',k:'link',e:'code'})[key]||(e.shiftKey&&key==='x'?'strikeThrough':null);
        if(cmd&&!e.altKey){e.preventDefault();rememberSelection();format(cmd);return;}
      }
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();undo(e.shiftKey);}
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='y'){e.preventDefault();undo(true);}
    }}
    onDragOver={e=>{if(e.dataTransfer.types.includes('Files'))e.preventDefault();}}
    onDrop={e=>{if(e.dataTransfer.files.length){e.preventDefault();addFiles(e.dataTransfer.files,{id:active,position:'after'},'media');}}}
    onPaste={e=>{const files=[...e.clipboardData.files];if(files.length){e.preventDefault();addFiles(files,{id:active,position:'after'},'media');}}}>
    <div className="block-toolbar" role="toolbar" aria-label="Инструменты редактора" onMouseDown={e=>{if(e.target.closest('button'))e.preventDefault();}}>
      <button type="button" className="editor-icon-button" title="Отменить" aria-label="Отменить" disabled={!history.current.undo.length} onClick={()=>undo()}><EditorIcon name="undo"/></button>
      <button type="button" className="editor-icon-button" title="Повторить" aria-label="Повторить" disabled={!history.current.redo.length} onClick={()=>undo(true)}><EditorIcon name="redo"/></button><i/>
      <button type="button" aria-expanded={!!menu} aria-haspopup="dialog" onClick={e=>menu?cancelMenu():openMenu(undefined,e.currentTarget)}><EditorIcon name="plus"/> Блоки <EditorIcon name="down"/></button>
      <select aria-label="Тип блока" value={(()=>{const b=locations(doc.blocks).find(x=>x.b.id===active)?.b;return b?.type==='heading'?'heading'+b.size:b?.type==='paragraph'?'paragraph':'';})()}
        onChange={e=>transform(e.target.value)}><option value="">Тип блока</option>{catalog.filter(x=>x.key==='paragraph'||x.key.startsWith('heading')).map(x=><option key={x.key} value={x.key}>{x.label}</option>)}</select>
      {['left','center','right'].map((v,i)=><button type="button" className="editor-icon-button alignment-tool" key={v} title={['Слева','По центру','Справа'][i]} aria-label={['Слева','По центру','Справа'][i]} onClick={()=>align(v)}><EditorIcon name={v}/></button>)}<i/>
      <button type="button" aria-label="Фото и видео" title="Фото и видео" onClick={()=>chooseFile('media')}><EditorIcon name="photo"/><span className="tool-label">Фото и видео</span></button>
      <button type="button" aria-label="Файл" title="Файл" onClick={()=>chooseFile('document')}><EditorIcon name="file"/><span className="tool-label">Файл</span></button>
      <button type="button" aria-label="Эмодзи" title="Эмодзи" onClick={()=>openToken('emoji')}><EditorIcon name="smile"/><span className="tool-label">Эмодзи</span></button>
      <button type="button" aria-label="Импорт .md" title="Импорт .md" onClick={()=>markdownInput.current?.click()}><EditorIcon name="import"/><span className="tool-label">Импорт .md</span></button>
      <button type="button" aria-expanded={toolMenu==='format'} onClick={e=>openTool('format',e.currentTarget)}>Формат <EditorIcon name="down"/></button>
      <button type="button" aria-expanded={toolMenu==='insert'} onClick={e=>openTool('insert',e.currentTarget)}>Вставить <EditorIcon name="down"/></button>
    </div>
    {toolMenu&&<EditorPopover anchor={toolAnchor.current} label={toolMenu==='format'?'Формат текста':'Вставить в текст'} onClose={()=>setToolMenu(null)}>
      <div className="editor-tool-options">{toolMenu==='format'?<>
        {formatButtons(true)}
        <div className="mobile-alignment-options"><small>Выравнивание</small>
          {['left','center','right'].map((v,i)=><button type="button" key={v} onClick={()=>{align(v);setToolMenu(null);}}>
            <EditorIcon name={v}/>{['Слева','По центру','Справа'][i]}</button>)}
        </div></>:
        <>
          <div className="mobile-insert-tools">
            <button type="button" onClick={()=>{setToolMenu(null);chooseFile('media');}}>Фото и видео</button>
            <button type="button" onClick={()=>{setToolMenu(null);chooseFile('document');}}>Файл</button>
            <button type="button" onClick={()=>{setToolMenu(null);openToken('emoji');}}>Эмодзи</button>
            <button type="button" onClick={()=>{setToolMenu(null);markdownInput.current?.click();}}>Импорт .md</button>
          </div>
          {[['inlineButton','Кнопка в тексте'],['section','Ссылка на раздел'],['datetime','Дата и время'],['math','Формула'],['footnote','Сноска']].map(([k,l])=>
            <button type="button" key={k} onClick={()=>{setToolMenu(null);openToken(k);}}>{l}</button>)}
        </>}</div>
    </EditorPopover>}
    {contextMenu&&<EditorPopover anchor={contextMenu.anchor} label="Контекстное меню" className="editor-context-menu" onClose={()=>setContextMenu(null)}>
      <div className="editor-context-items" onMouseDown={e=>e.preventDefault()}>
        {[[ 'cut','Вырезать','Ctrl+X'],['copy','Копировать','Ctrl+C'],['paste','Вставить','Ctrl+V'],['pasteText','Вставить как текст',''],['selectAll','Выделить текст','Ctrl+A']].map(([a,l,k])=><button type="button" key={a} onClick={()=>contextAction(a)}><span>{l}</span><kbd>{k}</kbd></button>)}
        <hr/>
        {formats.map(([a])=><button type="button" key={a} onClick={()=>contextAction(a)}><span>{formatLabels[a]}</span><kbd>{shortcuts[a]||''}</kbd></button>)}
        <hr/>
        {[['undo','Отменить','Ctrl+Z'],['redo','Повторить','Ctrl+Y'],['duplicate','Дублировать блок',''],['delete','Удалить блок','']].map(([a,l,k])=><button type="button" key={a} onClick={()=>contextAction(a)}><span>{l}</span><kbd>{k}</kbd></button>)}
      </div>
    </EditorPopover>}
    {floating&&<div className="block-floating" role="toolbar" aria-label="Форматирование выделения" style={floating} onMouseDown={e=>e.preventDefault()}>{formatButtons()}</div>}
    {message&&<p role="alert">{message} · Перейдите в Markdown для исправления.</p>}
    <div className="block-page">
      {doc.blocks.map(b=>{
        const pending=uploads.filter(u=>u.where.id&&contains(b,u.where.id));
        return <Fragment key={b.id}>
          {pending.filter(u=>u.where.position==='before').map(renderUpload)}
          {renderBlock(b)}
          {pending.filter(u=>u.where.position!=='before').map(renderUpload)}
        </Fragment>;
      })}
      {uploads.filter(u=>!u.where.id||!doc.blocks.some(b=>contains(b,u.where.id))).map(renderUpload)}
      <button type="button" className="block-page-add" onClick={e=>openMenu({id:doc.blocks.at(-1)?.id,position:'after'},e.currentTarget)}>＋ Добавить блок</button>
    </div>
    {blockMenu&&(()=>{
      const found=locations(doc.blocks).find(x=>x.b.id===blockMenu.id);
      if(!found)return null;
      const add=position=>{setBlockMenu(null);openMenu({id:found.b.id,position},blockMenu.anchor);};
      return <EditorPopover anchor={blockMenu.anchor} label="Действия с блоком" className="block-actions-popover" onClose={()=>setBlockMenu(null)}>
        <div className="editor-tool-options">
          <button type="button" data-autofocus onClick={()=>add('before')}>Добавить выше</button>
          <button type="button" onClick={()=>add('after')}>Добавить ниже</button>
          {found.b.type==='details'&&<button type="button" aria-pressed={!!found.b.open}
            onClick={()=>{changeBlock(found.b.id,{open:!found.b.open});setBlockMenu(null);}}>{found.b.open?'✓ ':''}Открыт по умолчанию</button>}
          {groupMedia.includes(found.b.type)&&<button type="button" onClick={()=>{setBlockMenu(null);setMoveDialog({id:found.b.id});}}>Перенести в группу</button>}
          {[['up','Вверх'],['down','Вниз'],['copy','Дублировать'],['delete','Удалить']].map(([a,l])=><button type="button" key={a}
            disabled={(a==='up'&&found.index===0)||(a==='down'&&found.index===found.siblings.length-1)}
            onClick={()=>operate(found.b.id,a)}>{l}</button>)}
        </div>
      </EditorPopover>;
    })()}
    {processing&&<div className="block-picker-layer"><div className="block-picker" role="dialog" aria-modal="true" aria-label="Обработка медиа">
      {processing.url&&<img src={processing.url} alt="Результат удаления фона" style={{maxWidth:'100%',maxHeight:360}}/>}
      {processing.label&&<p role="status">{processing.label}</p>}
      {['background','animation'].includes(processing.kind)&&<button onClick={applyProcessing}>Применить</button>}
      <button onClick={closeProcessing}>Закрыть</button>
    </div></div>}
      {emojiMedia&&<MediaToEmoji block={emojiMedia} workspaceId={workspaceId} onClose={()=>setEmojiMedia(null)} onInsert={item=>{
        const next=copy(current.current),found=locations(next.blocks).find(x=>x.b.id===emojiMedia.id);
        if(found){const b=createBlock('paragraph');b.text={type:'custom_emoji',custom_emoji_id:item.id,alternative_text:item.text};
          found.siblings.splice(found.index+1,0,b);commit(next);setActive(b.id);}
        setEmojiMedia(null);
      }}/>}
      {tokenDialog&&<Dialog title="Вставка" onClose={()=>setTokenDialog(null)}>
      <h3>{({emoji:'Эмодзи',link:'Ссылка',inlineButton:'Кнопка в тексте',section:'Ссылка на раздел',datetime:'Дата и время',math:'Формула',footnote:'Сноска'})[tokenDialog.type]}</h3>
      {['emoji','link','inlineButton','section','datetime'].includes(tokenDialog.type)&&<Field label="Текст" value={tokenDialog.text}
        onChange={v=>setTokenDialog({...tokenDialog,text:v})}/>}
      {tokenDialog.type==='emoji'&&<EmojiLibrary onPick={x=>setTokenDialog({...tokenDialog,...x,customId:x.customId||null,art:null})}
        onArt={art=>setTokenDialog({...tokenDialog,art})}/>}
      {tokenDialog.type==='link'&&<Field label="Ссылка" value={tokenDialog.url} onChange={v=>setTokenDialog({...tokenDialog,url:v})}/>}
      {tokenDialog.type==='inlineButton'&&<>
        <Field label="Что делает" value={tokenDialog.buttonAction} options={[['url','Открывает ссылку'],['copy','Копирует текст']]}
          onChange={v=>setTokenDialog({...tokenDialog,buttonAction:v})}/>
        {tokenDialog.buttonAction==='copy'?<Field label="Текст для копирования" value={tokenDialog.buttonCopy} onChange={v=>setTokenDialog({...tokenDialog,buttonCopy:v})}/>:
          <Field label="Ссылка" value={tokenDialog.url} onChange={v=>setTokenDialog({...tokenDialog,url:v})}/>}
        <Field label="Цвет" value={tokenDialog.buttonStyle} options={[['','Обычная'],['primary','Синяя'],['success','Зелёная'],['danger','Красная']]}
          onChange={v=>setTokenDialog({...tokenDialog,buttonStyle:v})}/>
        <button type="button" onClick={()=>setTokenDialog({...tokenDialog,pickButtonEmoji:!tokenDialog.pickButtonEmoji})}>Премиум эмодзи</button>
        {tokenDialog.pickButtonEmoji&&<EmojiLibrary onPick={x=>setTokenDialog({...tokenDialog,buttonIcon:{text:x.text,customId:x.customId},pickButtonEmoji:false})}/>}
        {tokenDialog.buttonIcon&&<button type="button" onClick={()=>setTokenDialog({...tokenDialog,buttonIcon:null})}>Убрать эмодзи</button>}
      </>}
      {tokenDialog.type==='section'&&<Field label="Заголовок" value={tokenDialog.target} onChange={v=>setTokenDialog({...tokenDialog,target:v})}
        options={[['','Выберите раздел'],...locations(doc.blocks).filter(x=>['heading','anchor'].includes(x.b.type)).map(x=>[x.b.id,x.b.label||plainInline(x.b.text)||'Без названия']),['new','Создать якорь здесь']]}/>}
      {tokenDialog.type==='section'&&tokenDialog.target==='new'&&<Field label="Название якоря" value={tokenDialog.anchorLabel}
        onChange={v=>setTokenDialog({...tokenDialog,anchorLabel:v})}/>}
      {tokenDialog.type==='datetime'&&<>
        <Field label="Дата и время" type="datetime-local" value={tokenDialog.date} onChange={v=>setTokenDialog({...tokenDialog,date:v})}/>
        <Field label="Часовой пояс" value={tokenDialog.zone} onChange={v=>setTokenDialog({...tokenDialog,zone:v})}/>
        <Field label="Формат" value={tokenDialog.format} options={[['d','Дата'],['t','Время'],['dT','Дата и время'],['wdt','День недели, дата и время'],['r','Относительный']]}
          onChange={v=>setTokenDialog({...tokenDialog,format:v})}/>
      </>}
      {tokenDialog.type==='math'&&<><Field label="LaTeX" value={tokenDialog.expression} onChange={v=>setTokenDialog({...tokenDialog,expression:v})}/><MathPreview expression={tokenDialog.expression}/></>}
      {tokenDialog.type==='footnote'&&<><small>Номер сноски обновляется автоматически.</small><label className="block-field">Текст сноски<textarea value={tokenDialog.note||''} onChange={e=>setTokenDialog({...tokenDialog,note:e.target.value})}/></label></>}
      {tokenDialog.error&&<p role="alert">{tokenDialog.error}</p>}
      <button onClick={applyToken}>Вставить</button> <button onClick={()=>setTokenDialog(null)}>Отмена</button>
    </Dialog>}
    <input hidden ref={fileInput} type="file" multiple onChange={e=>{addFiles(e.target.files);e.target.value='';}}/>
    <input hidden ref={markdownInput} type="file" accept=".md,text/markdown" onChange={e=>{importFile(e.target.files[0]);e.target.value='';}}/>
    {moveDialog&&<div className="block-picker-layer"><div className="block-picker" role="dialog" aria-modal="true"><h3>Переместить медиа</h3>
      {locations(doc.blocks).filter(x=>moveDialog.groupId?groupMedia.includes(x.b.type)&&x.parent!==moveDialog.groupId:mediaGroups.includes(x.b.type)).map(x=>
        <button key={x.b.id} onClick={()=>moveInto(moveDialog.id||x.b.id,moveDialog.groupId||x.b.id)}>{x.b.filename||x.b.type} · {x.b.id.slice(0,6)}</button>)}
      <button onClick={()=>setMoveDialog(null)}>Закрыть</button></div></div>}
    {menu&&<EditorPopover anchor={menuAnchor.current} onClose={cancelMenu} label="Добавить блок" className="blocks-popover">
      <div onKeyDown={e=>{
        if(e.target!==search.current)return;
        if(e.key==='ArrowDown'||e.key==='ArrowUp'){
          e.preventDefault();
          const next=(choice+(e.key==='ArrowDown'?1:-1)+Math.max(matches.length,1))%Math.max(matches.length,1);
          e.currentTarget.querySelectorAll('.block-picker-grid button')[next]?.scrollIntoView({block:'nearest'});
          setChoice(next);
        }
        if(e.key==='Enter'&&matches[choice]){e.preventDefault();insert(matches[choice].key,menu);}
      }}>
        <input ref={search} data-autofocus aria-label="Поиск блока" placeholder="Поиск блока…" value={query} onChange={e=>{setQuery(e.target.value);setChoice(0);}}/>
        <div className="block-picker-grid">{matches.map((x,i)=><button type="button" className={i===choice?'chosen':''} key={x.key} onClick={()=>insert(x.key,menu)}><EditorIcon name={blockIcon[x.key]||x.key}/>{x.label}</button>)}</div>
        {!matches.length&&<p>Блоки не найдены</p>}
        <button type="button" onClick={cancelMenu}>Закрыть</button>
      </div>
    </EditorPopover>}
  </div>;
}
