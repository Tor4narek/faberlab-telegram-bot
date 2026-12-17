'use client';
import {useEffect,useState} from 'react';
import FilePicker from './file-picker';
export default function TaskScreenshot({task,editable,run}) {
 const [attachment,setAttachment]=useState(null),[version,setVersion]=useState(0);
 useEffect(()=>{
  let live=true;
  fetch('/api/dot/tasks/'+task.id).then(r=>r.ok?r.json():null).then(data=>{if(live)setAttachment(data?.screenshot??null);}).catch(()=>{});
  return ()=>{live=false;};
 },[task.id,task.attempt]);
 return <section className="panel screenshot-attachment">
  <h3>Скриншот инструмента</h3>
  <p>{attachment?'Прикреплён · '+attachment.filename:'Скриншот пока не прикреплён.'}</p>
  {editable&&<><p>Сделайте скриншот страницы в своём браузере и загрузите файл. Сервер вставит его в обложку после сдачи ответа.</p>
   <FilePicker title="Скриншот инструмента" action={attachment?'Заменить скриншот':'Прикрепить скриншот'} accept="image/png,image/jpeg" attached={!!attachment} hint="PNG или JPG, до 3 МБ" onFile={file=>{
   run(async()=>{
    if(file.size>3*1024*1024)throw Error('Размер скриншота должен быть до 3 МБ');
    const form=new FormData();form.set('file',file);form.set('attempt',task.attempt);
    const response=await fetch('/api/dot/tasks/'+task.id+'/screenshot',{method:'POST',body:form});
    const result=await response.json();if(!response.ok)throw Error(result.error||'Не удалось прикрепить скриншот');
    setAttachment(result);setVersion(v=>v+1);
   });
  }}/></>}
  {attachment&&<a href={'/api/dot/tasks/'+task.id+'/screenshot'} target="_blank" rel="noreferrer"><img style={{width:'100%',maxWidth:700,borderRadius:12}} alt="Прикреплённый скриншот инструмента" src={'/api/dot/tasks/'+task.id+'/screenshot?v='+version}/></a>}
 </section>;
}
