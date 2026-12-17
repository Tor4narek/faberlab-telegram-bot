'use client';
import { useEffect, useRef } from 'react';
import { blockLink, plainInline } from '../../lib/post-blocks.mjs';
import katex from 'katex';

const tags={bold:'strong',italic:'em',underline:'u',strikethrough:'s',code:'code',spoiler:'span',url:'a'};
function nodeFor(v) {
  if(typeof v==='string'||v==null)return document.createTextNode(v||'');
  if(Array.isArray(v)){const f=document.createDocumentFragment();v.forEach(x=>f.append(nodeFor(x)));return f;}
  if(!tags[v.type]){
    const el=document.createElement('span');el.contentEditable='false';el.className='inline-token';el.tabIndex=0;
    el.dataset.faberInline=JSON.stringify(v);el.dataset.inlineType=v.type;
    if(v.type==='mathematical_expression'){
      try{el.innerHTML=katex.renderToString(v.expression||'',{throwOnError:true,trust:false,maxExpand:1000});}
      catch{el.textContent=v.expression||'Формула';}
    }else{
      el.textContent=(v.type==='button'&&v.button?.icon?.text?v.button.icon.text+' ':'')+ (plainInline(v)||v.button?.text||'Вставка');
      if(v.type==='button')el.classList.add('style-'+(v.button?.style||'default'));
    }
    return el;
  }
  const el=document.createElement(tags[v.type]);
  if(v.type==='spoiler')el.dataset.spoiler='true';
  if(v.type==='url')el.setAttribute('href',blockLink(v.url)||'');
  el.append(nodeFor(v.text));return el;
}
export function replaceInlineToken(element, value) {
  element.replaceWith(nodeFor(value));
}
function readNode(n) {
  if(n.nodeType===3)return n.textContent;
  if(n.nodeType!==1)return '';
  if(n.dataset?.faberInline){try{return JSON.parse(n.dataset.faberInline);}catch{return n.textContent;}}
  if(['SCRIPT','STYLE','IFRAME','OBJECT','SVG'].includes(n.tagName))return '';
  if(n.tagName==='BR')return '\n';
  const children=[...n.childNodes].map(readNode).filter(x=>x!=='');
  const text=children.length===1?children[0]:children;
  const type={B:'bold',STRONG:'bold',I:'italic',EM:'italic',U:'underline',S:'strikethrough',STRIKE:'strikethrough',DEL:'strikethrough',CODE:'code'}[n.tagName]
    ||(n.dataset?.spoiler?'spoiler':null);
  if(type)return {type,text};
  if(n.tagName==='A'){const url=blockLink(n.getAttribute('href'));return url?{type:'url',text,url}:text;}
  // Browsers use inline styles when pasting from office editors.
  let value=text;
  if(n.style?.fontWeight==='bold'||Number(n.style?.fontWeight)>=600)value={type:'bold',text:value};
  if(n.style?.fontStyle==='italic')value={type:'italic',text:value};
  if(n.style?.textDecorationLine?.includes('underline'))value={type:'underline',text:value};
  if(n.style?.textDecorationLine?.includes('line-through'))value={type:'strikethrough',text:value};
  return ['DIV','P'].includes(n.tagName)?['\n',value]:value;
}
function readRoot(el) {
  const nodes=[...el.childNodes].map(readNode).filter(x=>x!=='');
  return nodes.length===1?nodes[0]:nodes;
}
function splitAtSelection(el){
  const s=window.getSelection();if(!s?.rangeCount||!el.contains(s.anchorNode))return null;
  const selected=s.getRangeAt(0),before=document.createRange(),after=document.createRange();
  before.selectNodeContents(el);before.setEnd(selected.startContainer,selected.startOffset);
  after.selectNodeContents(el);after.setStart(selected.endContainer,selected.endOffset);
  return [readRoot(before.cloneContents()),readRoot(after.cloneContents())];
}
// Treat inline tokens and line breaks as content when navigating between blocks.
function inlineUnits(node) {
  if(node.nodeType===3)return node.textContent.length;
  if(node.nodeType!==1&&node.nodeType!==11)return 0;
  if(node.nodeName==='BR')return 1;
  if(node.dataset?.faberInline)return node.textContent.length||1;
  return [...node.childNodes].reduce((n,child)=>n+inlineUnits(child),0);
}
export function inlineLength(el){
  if(!el||(!el.textContent&&el.querySelectorAll('br').length===1&&!el.querySelector('[data-faber-inline]')))return 0;
  return inlineUnits(el);
}
export function atInlineBoundary(el,side) {
  const selection=window.getSelection();
  if(!el||!selection?.isCollapsed||!selection.rangeCount||!el.contains(selection.anchorNode))return false;
  const selected=selection.getRangeAt(0),part=document.createRange();
  part.selectNodeContents(el);
  if(side==='start')part.setEnd(selected.startContainer,selected.startOffset);
  else part.setStart(selected.endContainer,selected.endOffset);
  const fragment=part.cloneContents();
  if(!el.textContent&&el.querySelectorAll('br').length===1&&!el.querySelector('[data-faber-inline]'))return true;
  return inlineUnits(fragment)===0;
}
export function placeInlineCaret(el,offset) {
  const range=document.createRange();
  function place(node) {
    if(node.nodeType===3){
      if(offset<=node.textContent.length){range.setStart(node,offset);return true;}
      offset-=node.textContent.length;return false;
    }
    if(node.nodeType!==1)return false;
    if(node.nodeName==='BR'||node.dataset?.faberInline){
      const length=inlineUnits(node);
      if(offset<=length){if(offset===0)range.setStartBefore(node);else range.setStartAfter(node);return true;}
      offset-=length;return false;
    }
    return [...node.childNodes].some(place);
  }
  if(![...el.childNodes].some(place)){range.selectNodeContents(el);range.collapse(false);}
  else range.collapse(true);
  el.focus({preventScroll:true});
  const selection=window.getSelection();selection.removeAllRanges();selection.addRange(range);
}
export function inlineCommand(command,value) {
  const selection=window.getSelection();
  if(!selection?.anchorNode)return;
  if(command==='link'){
    const url=blockLink(value);if(!url)return;
    document.execCommand('createLink',false,url);
  }else if(command==='spoiler'||command==='code'){
    const range=selection.rangeCount?selection.getRangeAt(0):null;if(!range||range.collapsed)return;
    const el=document.createElement(command==='code'?'code':'span');
    if(command==='spoiler')el.dataset.spoiler='true';
    el.append(range.extractContents());range.insertNode(el);range.selectNodeContents(el);
    selection.removeAllRanges();selection.addRange(range);
  }else if(command==='insert'){
    const range=selection.rangeCount?selection.getRangeAt(0):null;if(!range)return;
    range.deleteContents();const node=nodeFor(value),last=node.nodeType===11?node.lastChild:node;
    if(!last)return;range.insertNode(node);range.setStartAfter(last);range.collapse(true);
    selection.removeAllRanges();selection.addRange(range);
  }else document.execCommand(command,false);
  const el=(selection.anchorNode?.nodeType===1?selection.anchorNode:selection.anchorNode?.parentElement)?.closest('[data-inline-editor]');
  el?.dispatchEvent(new Event('input',{bubbles:true}));
}
export default function InlineEditor({value='',onChange,onFocus,onKeyDown,onBeforeInput,onSplit,onTokenEdit,onPasteMarkdown,placeholder='Введите текст',className='',label='Текст',align}) {
  const ref=useRef(null),last=useRef(null);
  useEffect(()=>{
    const el=ref.current, serialized=JSON.stringify(value);
    if(!el||last.current===serialized)return;
    el.replaceChildren(nodeFor(value));last.current=serialized;
  },[value]);
  function changed(){const next=readRoot(ref.current);last.current=JSON.stringify(next);onChange(next);}
  function paste(e){
    const html=e.clipboardData.getData('text/html'),text=e.clipboardData.getData('text/plain');
    if(!html&&onPasteMarkdown&&/(?:^|\n)(?:#{1,6} |[-*+] |\d+\. |> |```|---\s*$)|\*\*\S[\s\S]*?\*\*|~~\S[\s\S]*?~~|`[^`\n]+`|\[[^\]\n]+\]\([^)\n]+\)/.test(text)){
      const parts=splitAtSelection(ref.current);
      if(parts&&onPasteMarkdown(text,...parts)){e.preventDefault();return;}
    }
    e.preventDefault();
    if(html){
      const parsed=new DOMParser().parseFromString(html,'text/html');
      const safe=[...parsed.body.childNodes].map(readNode);
      const sel=window.getSelection();if(!sel?.rangeCount)return;
      const range=sel.getRangeAt(0);range.deleteContents();
      const fragment=nodeFor(safe),end=fragment.lastChild;range.insertNode(fragment);
      if(end){range.setStartAfter(end);range.collapse(true);sel.removeAllRanges();sel.addRange(range);}
    }else document.execCommand('insertText',false,e.clipboardData.getData('text/plain'));
    changed();
  }
  return <div ref={ref} data-inline-editor contentEditable suppressContentEditableWarning role="textbox"
    aria-label={label} aria-multiline="true" data-placeholder={placeholder} className={'block-inline '+className}
    style={{textAlign:align||'left'}} onInput={changed} onBeforeInput={onBeforeInput} onPaste={paste}
    onFocus={e=>onFocus?.(e)} onDoubleClick={e=>{const el=e.target.closest('[data-faber-inline]');if(el)onTokenEdit?.(el);}}
    onKeyDown={e=>{if(e.key==='Enter'&&e.target.dataset?.faberInline){e.preventDefault();onTokenEdit?.(e.target);return;}
      if(e.key==='Enter'&&!e.shiftKey&&onSplit){const parts=splitAtSelection(ref.current);if(parts){e.preventDefault();onSplit(...parts);return;}}
      if(e.key==='Enter'&&e.shiftKey){e.preventDefault();document.execCommand('insertLineBreak');return;}onKeyDown?.(e);}}/>;
}
