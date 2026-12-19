'use client';
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

// Only the top dialog handles keyboard events when dialogs are nested.
const dialogs=[];
export function WorkspaceDialog({title,onClose,children,className='',size='normal'}) {
  const panel=useRef(null),close=useRef(onClose);
  close.current=onClose;
  useEffect(()=>{
    const previous=document.activeElement,el=panel.current;
    dialogs.push(el);
    (el.querySelector('[data-autofocus]')||el.querySelector('input:not([type=hidden]), textarea, select')||el.querySelector('button'))?.focus({preventScroll:true});
    function key(e){
      if(dialogs.at(-1)!==el)return;
      if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close.current?.();return;}
      if(e.key!=='Tab')return;
      const fields=[...el.querySelectorAll('button:not(:disabled), input:not(:disabled):not([type=hidden]), textarea:not(:disabled), select:not(:disabled), a[href], [tabindex="0"]')].filter(n=>n.getClientRects().length);
      if(!fields.length){e.preventDefault();el.focus();return;}
      if(e.shiftKey&&document.activeElement===fields[0]){e.preventDefault();fields.at(-1).focus();}
      else if(!e.shiftKey&&document.activeElement===fields.at(-1)){e.preventDefault();fields[0].focus();}
    }
    document.addEventListener('keydown',key,true);
    return ()=>{
      document.removeEventListener('keydown',key,true);
      const i=dialogs.indexOf(el);if(i!==-1)dialogs.splice(i,1);
      if(previous?.isConnected)previous.focus({preventScroll:true});
    };
  },[]);
  if(typeof document==='undefined')return null;
  return createPortal(<div className="workspace-ui ws-dialog-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget&&dialogs.at(-1)===panel.current)close.current?.();}}>
    <section ref={panel} tabIndex={-1} className={'ws-dialog ws-dialog-'+size+' '+className} role="dialog" aria-modal="true" aria-label={title}>
      <header className="ws-dialog-header"><strong>{title}</strong><button type="button" className="ws-dialog-close" aria-label="Закрыть" onClick={()=>close.current?.()}>×</button></header>
      {children}
    </section>
  </div>,document.body);
}
export function WorkspaceField({label,value,onChange,options,type='text',min,max,step,multiline=false,...props}){
  const common={value:value??'',onChange:e=>onChange(type==='number'&&e.target.value!==''?Number(e.target.value):e.target.value),...props};
  return <label className="ws-field block-field"><span>{label}</span>{options?
    <select {...common}>{options.map(([v,t])=><option key={v} value={v}>{t}</option>)}</select>:
    multiline?<textarea {...common}/>:<input type={type} min={min} max={max} step={step} {...common}/>}</label>;
}
export function DialogActions({children}){return <div className="ws-dialog-actions">{children}</div>;}
export function WorkspaceLoading({children}){return <div className="ws-loading" role="status"><span className="ws-loading-indicator" aria-hidden="true"/>{children}</div>;}
