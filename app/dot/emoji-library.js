'use client';
import { useEffect, useState } from 'react';
const standard=['✨','🚀','💡','🤖','✅','🔥','📌','⚙️','📊','🔗','👀','💬','🎯','📈','🧩','⭐','💻','📣'];
async function api(path,body){
  const r=await fetch('/api/workspace/v1/emoji'+path,{method:body?'POST':'GET',headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined});
  const data=await r.json();if(!r.ok)throw Error(data.error||'Ошибка библиотеки');return data;
}
export default function EmojiLibrary({onPick,onArt}) {
  const [packs,setPacks]=useState([]),[selected,setSelected]=useState(''),[name,setName]=useState(''),[error,setError]=useState('');
  const [manage,setManage]=useState(false),[canManage,setCanManage]=useState(false),[columns,setColumns]=useState(4),[rows,setRows]=useState(2);
  const refresh=()=>api('').then(x=>{setPacks(x.rows||[]);setCanManage(!!x.canManage);});
  useEffect(()=>{refresh().catch(e=>setError(e.message));},[]);
  async function action(path,body){try{setError('');await api(path,body);await refresh();setName('');}catch(e){setError(e.message);}}
  const pack=packs.find(p=>p.name===selected),items=pack?.items||[];
  function insertArt(){
    const art=Array.from({length:rows},(_,i)=>items.slice(i*columns,(i+1)*columns)
      .map(x=>({type:'custom_emoji',custom_emoji_id:x.id,alternative_text:x.text})));
    onArt(art);
  }
  return <div className="emoji-library">
    <div className="emoji-keys">{standard.map(x=><button type="button" key={x} onClick={()=>onPick({text:x})}>{x}</button>)}</div>
    <label className="block-field">Пак<select value={selected} onChange={e=>setSelected(e.target.value)}><option value="">Выберите пак</option>
      {packs.filter(p=>!p.hidden).map(p=><option key={p.name} value={p.name}>{p.title}</option>)}</select></label>
    {pack&&!pack.hidden&&<><div className="emoji-keys">{items.map(x=><button type="button" key={x.id} title={x.text} onClick={()=>onPick({text:x.text,customId:x.id})}>
      {x.preview?<img src={'/api/workspace/v1/emoji/preview/'+x.id} alt={x.text}/>:x.text}</button>)}</div>
      {onArt&&<div className="block-actions"><label>Столбцы <input type="number" min="1" max="20" value={columns} onChange={e=>setColumns(Number(e.target.value))}/></label>
        <label>Строки <input type="number" min="1" max="20" value={rows} onChange={e=>setRows(Number(e.target.value))}/></label>
        <button type="button" disabled={!Number.isInteger(columns)||!Number.isInteger(rows)||columns<1||rows<1||columns>20||rows>20||columns*rows>items.length}
          onClick={insertArt}>
          Вставить сетку</button></div>}</>}
    {canManage&&<button type="button" onClick={()=>setManage(!manage)}>Управление паками</button>}
    {canManage&&manage&&<div><form onSubmit={e=>{e.preventDefault();action('/import',{name});}}>
      <input placeholder="https://t.me/addemoji/…" value={name} onChange={e=>setName(e.target.value)}/><button>Импортировать</button></form>
      {packs.map((p,i)=><div key={p.name}><small>{p.title}</small> <button type="button" onClick={()=>action('/'+p.name,{hidden:!p.hidden})}>{p.hidden?'Восстановить':'Скрыть'}</button>
        <button type="button" disabled={i===0} onClick={()=>action('/'+p.name,{position:i-1})}>↑</button></div>)}</div>}
    {error&&<p role="alert">{error}</p>}
  </div>;
}
