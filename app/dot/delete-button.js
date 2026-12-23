'use client';
import EditorIcon from './editor-icon';
import './delete-button.css';

export default function DeleteButton({label='Удалить',iconOnly=false,busy=false,disabled=false,className='',onClick,...props}){
 return <button {...props} type="button" className={'ws-delete-button '+(iconOnly?'ws-delete-button-icon ':'')+className}
  aria-label={label} title={iconOnly?label:undefined} aria-busy={busy||undefined} disabled={disabled||busy}
  onClick={event=>{event.stopPropagation();onClick?.(event);}}>
  <EditorIcon name="trash"/>{!iconOnly&&<span>{busy?'Удаляем…':label}</span>}
 </button>;
}
