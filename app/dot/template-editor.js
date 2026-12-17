'use client';
import { useState } from 'react';
import { expandPostTemplate } from '../../lib/post-inline-signature.mjs';
export default function TemplateEditor({ initial, channels, onSave, onBack }) {
  const [data,setData] = useState(()=>expandPostTemplate(initial));
  const set = (key,value) => setData(d => ({...d,[key]:value}));
  const field = (label,key,multi = false) => <label>{label}{multi
    ? <textarea value={data[key] || ''} onChange={e => set(key,e.target.value)} />
    : <input value={data[key] || ''} onChange={e => set(key,e.target.value)} />}</label>;
  function changeField(index, patch) { set('fields',data.fields.map((f,i) => i === index ? {...f,...patch} : f)); }
  return <section className="template-form">
    {field('Название','name')}
    {field('Инструкция Dot','instruction',true)}
    <h3>Входные поля</h3>
    {data.fields.map((f,i) => <fieldset key={i}>
      <label>Название<input value={f.label} onChange={e => changeField(i,{label:e.target.value})} /></label>
      <label>Ключ<input value={f.key} onChange={e => changeField(i,{key:e.target.value})} /></label>
      <select value={f.type} onChange={e => changeField(i,{type:e.target.value})}>{['text','url','number','select'].map(t => <option key={t}>{t}</option>)}</select>
      <label><input type="checkbox" checked={!!f.required} onChange={e => changeField(i,{required:e.target.checked})} /> Обязательно</label>
      {f.type === 'select' && <input placeholder="Варианты через запятую" value={(f.options || []).join(',')} onChange={e => changeField(i,{options:e.target.value.split(',').map(x => x.trim())})} />}
      <button onClick={() => set('fields',data.fields.filter((_,n) => n !== i))}>Удалить</button>
    </fieldset>)}
    <button onClick={() => set('fields',[...data.fields,{key:'field_'+(data.fields.length+1),label:'',type:'text',required:false}])}>+ Поле</button>
    <h3>Оформление</h3>
    {data.process === 'email' && field('Шаблон темы','subject')}
    {field('Шаблон текста','format',true)}
    <small>Подставляйте поля ответа в фигурных скобках, например {'{title}'} или {'{email_body}'}.</small>
    {data.process !== 'post' && field('Подпись','signature',true)}
    {data.process === 'post' && <>
      <label>Обложка<select value={data.cover} onChange={e => set('cover',e.target.value)}><option value="faber">Faber Lab</option><option value="upload">Загрузить вручную</option><option value="none">Без обложки</option></select></label>
      <label>Канал<select value={data.channel || ''} onChange={e => set('channel',e.target.value)}><option value="">Выберите канал</option>{channels.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}</select></label>
    </>}
    {data.process === 'email' && field('Подключение отправителя','sender')}
    <p><button onClick={() => onSave(data)}>Сохранить</button><button onClick={onBack}>← Назад</button></p>
  </section>;
}
