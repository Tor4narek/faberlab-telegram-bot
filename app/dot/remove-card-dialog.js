'use client';
import DeleteButton from './delete-button';
import {useState} from 'react';
import {WorkspaceDialog,DialogActions} from './workspace-ui';

export default function RemoveCardDialog({kind,name,onClose,onRemove}) {
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 async function confirm(){
  setBusy(true);setError('');
  try{await onRemove();onClose();}catch(e){setError(e.message);}finally{setBusy(false);}
 }
 return <WorkspaceDialog title={kind==='lead'?'Удалить лида?':'Удалить задачу?'} onClose={()=>{if(!busy)onClose();}}>
  <p>«{name}» будет скрыт из списка. Связанные публикации и история переписки сохранятся.</p>
  {error&&<p role="alert" className="error">{error}</p>}
  <DialogActions><button disabled={busy} onClick={onClose}>Отмена</button>
   <DeleteButton busy={busy} onClick={confirm}/></DialogActions>
 </WorkspaceDialog>;
}
