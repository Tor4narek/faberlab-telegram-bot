'use client';
import { useId, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import EditorIcon from './editor-icon';

// Only the top dialog handles keyboard events when dialogs are nested.
const dialogs=[];
export function WorkspaceDialog({title,onClose,children,className='',size='normal'}) {
  const panel=useRef(null),close=useRef(onClose),titleId=useId();
  close.current=onClose;
  useLayoutEffect(()=>{
    const previous=document.activeElement,el=panel.current;
    const focusable=()=>[...el.querySelectorAll('button:not(:disabled), input:not(:disabled):not([type=hidden]), textarea:not(:disabled), select:not(:disabled), a[href], summary, [tabindex="0"]')].filter(node=>node.getClientRects().length);
    dialogs.push(el);
    const initial=focusable().find(node=>node.hasAttribute('data-autofocus'))
      ||focusable().find(node=>node.matches('input:not([type=checkbox]), textarea, select'))||el;
    initial.focus({preventScroll:true});
    function key(e){
      if(dialogs.at(-1)!==el)return;
      if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close.current?.();return;}
      if(e.key!=='Tab')return;
      const fields=focusable(), index=fields.indexOf(document.activeElement);
      if(!fields.length){e.preventDefault();el.focus();return;}
      if(index===-1||(e.shiftKey?index===0:index===fields.length-1)){
        e.preventDefault();
        (e.shiftKey?fields.at(-1):fields[0]).focus();
      }
    }
    document.addEventListener('keydown',key,true);
    return ()=>{
      document.removeEventListener('keydown',key,true);
      const wasTop=dialogs.at(-1)===el;
      const index=dialogs.indexOf(el);
      if(index!==-1)dialogs.splice(index,1);
      const parent=dialogs.at(-1);
      if(wasTop){
        const restore=previous?.isConnected&&(!parent||parent.contains(previous))?previous:parent;
        restore?.focus({preventScroll:true});
      }
    };
  },[]);
  if(typeof document==='undefined')return null;
  return createPortal(<div className="workspace-ui ws-dialog-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget&&dialogs.at(-1)===panel.current)close.current?.();}}>
    <section ref={panel} tabIndex={-1} className={'ws-dialog ws-dialog-'+size+' '+className} role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <header className="ws-dialog-header"><h2 id={titleId}>{title}</h2><button type="button" className="ws-dialog-close" aria-label="Закрыть" onClick={()=>close.current?.()}><EditorIcon name="close"/></button></header>
      {children}
    </section>
  </div>,document.body);
}
export function WorkspaceField({label,value,onChange,options,type='text',min,max,step,multiline=false,...props}){
  const common={value:value??'',onChange:e=>onChange(type==='number'&&e.target.value!==''?Number(e.target.value):e.target.value),...props};
  return <label className="ws-field"><span>{label}</span>{options?
    <select {...common}>{options.map(([v,t])=><option key={v} value={v}>{t}</option>)}</select>:
    multiline?<textarea {...common}/>:<input type={type} min={min} max={max} step={step} {...common}/>}</label>;
}
export function DialogActions({children}){return <div className="ws-dialog-actions">{children}</div>;}
export function WorkspaceLoading({children}){return <div className="ws-loading" role="status"><span className="ws-loading-indicator" aria-hidden="true"/>{children}</div>;}
