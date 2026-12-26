'use client';
import {useEffect,useState} from 'react';
import {plainInline} from '../../lib/post-blocks.mjs';
import {workspaceRequest as request} from './workspace-request';
import DeleteButton from './delete-button';

export const title=doc=>doc.title||((doc.blockDocument?.blocks||[]).map(b=>plainInline(b.text||b.summary)).find(x=>x.trim())||
  (doc.markdown||'').split('\n').find(x=>x.trim()&&!x.startsWith('<!--'))?.replace(/^[#*\s]+/,'')||'Без названия').slice(0,100);

export default function PostLibrary({active,onOpen,onNew,refresh,onClose,onDelete}) {
  const [rows,setRows]=useState([]),[search,setSearch]=useState(''),[filter,setFilter]=useState('all');
  const [next,setNext]=useState(null),[error,setError]=useState('');
  const [archiveEnabled,setArchiveEnabled]=useState(false);
  useEffect(()=>{
    let live=true;const timer=setTimeout(()=>request('posts?'+new URLSearchParams({summary:1,search,status:filter})).then(x=>{
      if(live){setRows(x.rows);setNext(x.next);setArchiveEnabled(!!x.archiveEnabled);setError('');}
    }).catch(e=>{if(live)setError(e.message);}),180);
    return ()=>{live=false;clearTimeout(timer);};
  },[search,filter,refresh]);
  const group=r=>r.pinned?'Закреплённые':new Date(r.updated_at).toDateString()===new Date().toDateString()?'Сегодня':'Ранее';
  return <aside className="post-library" aria-label="Библиотека постов">
    <div className="library-head"><strong>Мои посты</strong><button title="Свернуть библиотеку" onClick={onClose}>‹</button></div>
    <button className="library-new" onClick={onNew}>＋ Новый пост</button>
    <input placeholder="Поиск по тексту" aria-label="Поиск по тексту постов" value={search} onChange={e=>setSearch(e.target.value)}/>
    <div className="library-filters">{[['all','Все'],['draft','Черновики'],['scheduled','Отложены'],['published','Опубликованы'],['edited','Изменены'],['error','Ошибки'],...(archiveEnabled?[['archive','Архив']]:[])].map(([k,l])=>
      <button key={k} className={filter===k?'active':''} onClick={()=>setFilter(k)}>{l}</button>)}</div>
    {error&&<p role="alert">{error}</p>}
    {['Закреплённые','Сегодня','Ранее'].map(g=>rows.some(r=>group(r)===g)&&<div key={g} className="library-group"><small>{g}</small>
      {rows.filter(r=>group(r)===g).map(r=><div key={r.id} className={'library-entry '+(active===r.id?'active':'')}>
        <button className="library-card" onClick={()=>onOpen(r.id)}>
          <strong>{r.pinned?'★ ':''}{title(r.document)}</strong><span>{r.scheduled?'Отложен':r.has_error?'Ошибка':r.edited?'Изменён':r.published?'Опубликован':'Черновик'} · {new Date(r.updated_at).toLocaleDateString('ru-RU')}</span>
        </button>
        <details><summary aria-label="Действия с постом">⋯</summary>
          <button onClick={async()=>{try{const {row}=await request('posts/'+r.id+'/library','POST',{pinned:!r.pinned});setRows(a=>a.map(x=>x.id===r.id?{...x,...row}:x));}catch(e){setError(e.message);}}}>
            {r.pinned?'Открепить':'Закрепить'}</button>
          <DeleteButton label="Удалить пост" onClick={()=>onDelete(r)}/>
          {archiveEnabled&&<button onClick={async()=>{try{await request('posts/'+r.id+'/library','POST',{archived:!r.archived});setRows(a=>a.filter(x=>x.id!==r.id));}catch(e){setError(e.message);}}}>
            {r.archived?'Восстановить':'В архив'}</button>}
        </details>
      </div>)}</div>)}
    {!rows.length&&!error&&<small>Постов не найдено</small>}
    {next&&<button onClick={async()=>{try{const x=await request('posts?'+new URLSearchParams({summary:1,search,status:filter,cursor:next}));setRows(a=>[...a,...x.rows]);setNext(x.next);}catch(e){setError(e.message);}}}>Ещё</button>}
  </aside>;
}
