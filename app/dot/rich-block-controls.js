'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import katex from 'katex';
import { richButtonLink } from '../../lib/post-blocks.mjs';
import { mapPoint, mapCoordinates, mapTiles, MAX_LATITUDE } from '../../lib/map-viewport.mjs';
import EditorPopover from './editor-popover';
import EmojiLibrary from './emoji-library';

export function Dialog({title, onClose, children, className = ''}) {
  const ref = useRef(null), close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const previous = document.activeElement;
    const panel = ref.current;
    (panel.querySelector('[data-autofocus]')||panel.querySelector('input, textarea, select')||panel.querySelector('button'))?.focus();
    function key(e) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close.current(); }
      if (e.key !== 'Tab') return;
      const fields = [...panel.querySelectorAll('button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), a[href], [tabindex="0"]')].filter(el => el.getClientRects().length);
      if (!fields.length) { e.preventDefault(); return; }
      if (e.shiftKey && document.activeElement === fields[0]) { e.preventDefault(); fields.at(-1).focus(); }
      else if (!e.shiftKey && document.activeElement === fields.at(-1)) { e.preventDefault(); fields[0].focus(); }
    }
    document.addEventListener('keydown', key, true);
    return () => { document.removeEventListener('keydown', key, true); if (previous?.isConnected) previous.focus({preventScroll:true}); };
  }, []);
  return createPortal(<div className="rich-dialog-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}>
    <div ref={ref} className={'rich-dialog '+className} role="dialog" aria-modal="true" aria-label={title}>
      <header><strong>{title}</strong><button type="button" className="rich-dialog-close" aria-label="Закрыть" onClick={onClose}>×</button></header>
      {children}
    </div>
  </div>, document.body);
}

export function MathPreview({expression}) {
  const html = useMemo(() => {
    try { return katex.renderToString(expression || '\\square', {throwOnError:true, trust:false, maxExpand:1000, output:'htmlAndMathml'}); }
    catch { return null; }
  }, [expression]);
  return html ? <span className="block-math" dangerouslySetInnerHTML={{__html:html}}/> : <span className="math-error" role="alert">Проверьте синтаксис LaTeX</span>;
}

export function MathBlock({block:b, change}) {
  const [anchor,setAnchor] = useState(b.configured === false && !b.dismissed ? true : null);
  const [value,setValue] = useState(b.expression || '');
  const trigger = useRef(null);
  function close() { setAnchor(null); if (b.configured === false && !b.dismissed) change(b.id,{dismissed:true}); }
  function save() {
    if (!value.trim()) return;
    try { katex.renderToString(value,{throwOnError:true,trust:false,maxExpand:1000}); } catch { return; }
    change(b.id,{expression:value,configured:true}); setAnchor(null);
  }
  useEffect(()=>{ if(anchor===true&&trigger.current)setAnchor(trigger.current); },[anchor]);
  const valid=useMemo(()=>{try{if(!value.trim())return false;katex.renderToString(value,{throwOnError:true,trust:false,maxExpand:1000});return true;}catch{return false;}},[value]);
  return <div className="block-formula">
    <button ref={trigger} type="button" className={'formula-trigger'+(!b.expression?' is-empty':'')} aria-label="Изменить формулу"
      onClick={e=>{setValue(b.expression||'');setAnchor(e.currentTarget);}}>
      {b.expression?<MathPreview expression={b.expression}/>:<><strong>∑ Формула</strong><small>Введите LaTeX…</small></>}
    </button>
    {anchor&&anchor!==true&&<EditorPopover anchor={anchor} onClose={close} label="Формула" className="math-editor-popover">
      <strong>Формула</strong>
      <textarea data-autofocus aria-label="Код формулы" placeholder="E = mc^2" value={value} onChange={e=>setValue(e.target.value)}/>
      {value&&<MathPreview expression={value}/>}
      <small>{'Например: x^2, \\frac{a}{b}, \\sqrt{x}'}</small>
      <div className="rich-dialog-actions"><button type="button" onClick={close}>Отмена</button><button type="button" className="primary" disabled={!valid} onClick={save}>Готово</button></div>
    </EditorPopover>}
  </div>;
}

const languages = [['','Код'],['js','JavaScript'],['ts','TypeScript'],['python','Python'],['html','HTML'],['css','CSS'],['json','JSON'],['bash','Bash'],['sql','SQL']];
export function CodeBlock({block:b,change}) {
  const area=useRef(null);
  function key(e) {
    if(!e.altKey||!['ArrowRight','ArrowLeft'].includes(e.key))return;
    e.preventDefault();
    const el=e.currentTarget, start=el.selectionStart, end=el.selectionEnd;
    const text=el.value;
    let from=start,to=end,replacement='  ';
    if(e.key==='ArrowLeft'){
      from=text.lastIndexOf('\n',start-1)+1;to=from+(text.slice(from).match(/^ {1,2}|^\t/)?.[0].length||0);replacement='';
    }else if(start!==end){
      from=text.lastIndexOf('\n',start-1)+1;replacement='  '+text.slice(from,end).replaceAll('\n','\n  ');
    }
    change(b.id,{text:text.slice(0,from)+replacement+text.slice(to)},b.id+':code');
    requestAnimationFrame(()=>{if(area.current)area.current.setSelectionRange(from+replacement.length,from+replacement.length);});
  }
  return <div className="block-code-frame">
    <div className="block-code-header"><select aria-label="Выбрать язык блока кода" value={b.language||''}
      onChange={e=>change(b.id,{language:e.target.value})}>
      {!languages.some(([v])=>v===b.language)&&b.language&&<option value={b.language}>{b.language}</option>}
      {languages.map(([v,label])=><option key={v} value={v}>{label}</option>)}
    </select></div>
    <textarea ref={area} className="block-code" aria-label="Код" aria-keyshortcuts="Alt+ArrowRight Alt+ArrowLeft" title="Alt + → или ← для изменения отступа" placeholder="Код" rows={Math.max(1,Math.min(200,(b.text||'').split('\n').length))}
      spellCheck={false} value={b.text} onKeyDown={key} onChange={e=>change(b.id,{text:e.target.value},b.id+':code')}/>
  </div>;
}

export function MapViewport({value, interactive=false, onChange}) {
  const ref=useRef(null), drag=useRef(null), [size,setSize]=useState([640,360]);
  const [tileErrors,setTileErrors]=useState(()=>new Set());
  useEffect(()=>{
    const el=ref.current, observer=new ResizeObserver(()=>setSize([el.clientWidth,el.clientHeight]));
    observer.observe(el);return ()=>observer.disconnect();
  },[]);
  const tiles=useMemo(()=>mapTiles(value.latitude,value.longitude,value.zoom,...size),[value.latitude,value.longitude,value.zoom,size]);
  const failed=tiles.length>0&&tiles.every(tile=>tileErrors.has(tile.key));
  function tileStatus(key, failed) {
    setTileErrors(current=>{
      if(current.has(key)===failed)return current;
      const next=new Set([...current].slice(-127));
      if(failed)next.add(key);
      else next.delete(key);
      return next;
    });
  }
  const ratio=Number.isFinite(value.width/value.height)&&value.width>0&&value.height>0?value.width/value.height:16/9;
  function down(e) {
    if(!interactive||e.button!==0||![value.latitude,value.longitude,value.zoom].every(Number.isFinite))return;
    const point=mapPoint(value.latitude,value.longitude,value.zoom);
    drag.current={x:e.clientX,y:e.clientY,point,zoom:value.zoom};
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function move(e) {
    const d=drag.current;if(!d)return;
    onChange(mapCoordinates(d.point.x+d.x-e.clientX,d.point.y+d.y-e.clientY,d.zoom));
  }
  function zoom(delta) { onChange({zoom:Math.min(24,Math.max(0,value.zoom+delta))}); }
  return <div ref={ref} className={'rich-map-viewport'+(interactive?' is-interactive':'')} style={{aspectRatio:ratio}}
    role={interactive?'group':'img'} aria-label={interactive?'Карта: двигайте, чтобы выбрать место':'Предпросмотр карты'}
    onPointerDown={down} onPointerMove={move} onPointerUp={()=>{drag.current=null;}} onPointerCancel={()=>{drag.current=null;}}>
    <div className="rich-map-tiles" aria-hidden="true">{tiles.map(t=><img key={t.key} alt="" draggable={false}
      src={'https://tile.openstreetmap.org/'+t.z+'/'+t.x+'/'+t.y+'.png'} onError={()=>tileStatus(t.key,true)} onLoad={()=>tileStatus(t.key,false)}
      style={{left:t.left,top:t.top,width:t.size,height:t.size}}/>)}</div>
    <svg className="rich-map-pin" viewBox="0 0 30 40" aria-hidden="true"><path d="M15 39S2 24 2 15a13 13 0 1 1 26 0c0 9-13 24-13 24Z" fill="#e75459" stroke="white" strokeWidth="2"/><circle cx="15" cy="15" r="5" fill="white"/></svg>
    {interactive&&<div className="rich-map-zoom" onPointerDown={e=>e.stopPropagation()}>
      <button type="button" aria-label="Увеличить масштаб" disabled={value.zoom>=24} onClick={()=>zoom(1)}>+</button>
      <button type="button" aria-label="Уменьшить масштаб" disabled={value.zoom<=0} onClick={()=>zoom(-1)}>−</button>
    </div>}
    {failed&&<span className="rich-map-offline">Карта недоступна</span>}
    <span className="rich-map-attribution">© OpenStreetMap</span>
  </div>;
}

function parseLocation(text) {
  const coords=text.trim().match(/^(-?\d+(?:\.\d+)?)\s*[,;]\s*(-?\d+(?:\.\d+)?)$/);
  const url=text.match(/#map=(\d+)\/(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)/);
  if(coords)return {latitude:+coords[1],longitude:+coords[2]};
  if(url)return {zoom:+url[1],latitude:+url[2],longitude:+url[3]};
  try {const u=new URL(text);if(u.searchParams.has('mlat')&&u.searchParams.has('mlon'))return {latitude:+u.searchParams.get('mlat'),longitude:+u.searchParams.get('mlon')};}catch{}
  return null;
}
const validPoint=p=>p&&Number.isFinite(p.latitude)&&Math.abs(p.latitude)<=MAX_LATITUDE&&Number.isFinite(p.longitude)&&Math.abs(p.longitude)<=180&&
  (p.zoom===undefined||(Number.isInteger(p.zoom)&&p.zoom>=0&&p.zoom<=24));

export function MapBlock({block:b,change,caption}) {
  const [editing,setEditing]=useState(b.configured===false&&!b.dismissed), [value,setValue]=useState(b), [query,setQuery]=useState('');
  const [results,setResults]=useState([]),[status,setStatus]=useState(''),[busy,setBusy]=useState(false);
  const searchController=useRef(null);
  useEffect(()=>()=>searchController.current?.abort(),[]);
  function open(){setValue(b);setQuery('');setResults([]);setStatus('');setEditing(true);}
  function close(){searchController.current?.abort();setEditing(false);if(b.configured===false&&!b.dismissed)change(b.id,{dismissed:true});}
  function patch(v){setValue(old=>({...old,...v}));}
  async function search(){
    if(!query.trim()||busy)return;
    const point=parseLocation(query);
    if(point){if(validPoint(point)){patch(point);setResults([]);setStatus('');}else setStatus('Проверьте координаты');return;}
    if(/^https?:\/\//i.test(query)){setStatus('В ссылке не найдены координаты');return;}
    const controller=new AbortController();searchController.current=controller;setBusy(true);setStatus('');setResults([]);
    try{
      const response=await fetch('https://nominatim.openstreetmap.org/search?'+new URLSearchParams({q:query,format:'jsonv2',limit:'5'}),{signal:controller.signal});
      if(!response.ok)throw Error();
      const rows=await response.json();setResults(rows);if(!rows.length)setStatus('Место не найдено');
    }catch(e){if(e.name!=='AbortError')setStatus('Поиск недоступен. Введите координаты через запятую.');}
    finally{setBusy(false);}
  }
  const shapes=[['Широкая',640,360],['Квадрат',500,500],['Высокая',360,640]];
  return <div className="block-map">
    <button type="button" className="map-preview-trigger" aria-label="Изменить карту" onClick={open}>
      {b.configured===false?<span>⌖ Настроить карту</span>:<><MapViewport value={b}/><span className="map-edit">✎ Изменить</span></>}
    </button>
    {editing&&<Dialog title="Карта" onClose={close} className="map-dialog">
      <form className="map-search" onSubmit={e=>{e.preventDefault();search();}}>
        <input data-autofocus aria-label="Адрес или ссылка на карту" placeholder="Адрес, место или ссылка на карту" value={query} onChange={e=>setQuery(e.target.value)}/>
        <button type="submit" className="primary" aria-label="Найти" disabled={busy||!query.trim()}>⌕</button>
      </form>
      {status&&<small role="status">{status}</small>}
      {!!results.length&&<div className="map-search-results">{results.map((r,i)=><button type="button" key={i} onClick={()=>{patch({latitude:+r.lat,longitude:+r.lon});setResults([]);setQuery(r.display_name);}}>{r.display_name}</button>)}</div>}
      <MapViewport value={value} interactive onChange={patch}/>
      <small>{Number.isFinite(value.latitude)?value.latitude.toFixed(5):'—'}, {Number.isFinite(value.longitude)?value.longitude.toFixed(5):'—'} · масштаб {Number.isFinite(value.zoom)?value.zoom:'—'}</small>
      <div className="map-shapes" role="group" aria-label="Форма карты">{shapes.map(([name,width,height])=>
        <button type="button" key={name} aria-pressed={value.width/value.height===width/height} onClick={()=>patch({width,height})}>
          <span className="shape-icon" style={{aspectRatio:width+'/'+height}}/>{name}
        </button>)}</div>
      <details className="map-coordinates"><summary>Координаты и масштаб</summary>
        {[['latitude','Широта'],['longitude','Долгота'],['zoom','Масштаб'],['width','Ширина'],['height','Высота']].map(([key,label])=>
          <label key={key}>{label}<input type="number" step={key==='latitude'||key==='longitude'?'any':1} value={Number.isFinite(value[key])?value[key]:''}
            onChange={e=>patch({[key]:e.target.value===''?NaN:Number(e.target.value)})}/></label>)}
      </details>
      <div className="rich-dialog-actions"><button type="button" onClick={close}>Отмена</button><button type="button" className="primary"
        disabled={!validPoint(value)||![value.width,value.height].every(n=>Number.isInteger(n)&&n>0&&n<=10000)||value.width+value.height>10000||Math.max(value.width/value.height,value.height/value.width)>20}
        onClick={()=>{const {latitude,longitude,zoom,width,height}=value;change(b.id,{latitude,longitude,zoom,width,height,configured:true});setEditing(false);}}>Вставить</button></div>
    </Dialog>}
    {caption}
  </div>;
}

export function ButtonsBlock({block:b,change}) {
  const [editing,setEditing]=useState(b.configured===false&&!b.dismissed),[draft,setDraft]=useState(null),[index,setIndex]=useState(0),[emoji,setEmoji]=useState(false);
  const fresh=()=>({text:'',url:'',style:'',action:'url'});
  const initial=()=>({buttons:b.configured===false?[fresh()]:structuredClone(b.buttons),align:b.align||'fill'});
  const value=draft||initial(), button=value.buttons[index]||fresh();
  function open(i){setDraft(initial());setIndex(i);setEmoji(false);setEditing(true);}
  function close(){setEditing(false);setDraft(null);setEmoji(false);if(b.configured===false&&!b.dismissed)change(b.id,{dismissed:true});}
  function patchButton(patch){setDraft(old=>{const d=old||initial();return {...d,buttons:d.buttons.map((x,i)=>i===index?{...x,...patch}:x)};});}
  function patch(patch){setDraft(old=>({...old||initial(),...patch}));}
  function add(){const d=value;if(d.buttons.length>=8)return;setDraft({...d,buttons:[...d.buttons,fresh()]});setIndex(d.buttons.length);setEmoji(false);}
  function move(delta){const d=value,j=index+delta;if(j<0||j>=d.buttons.length)return;
    const buttons=[...d.buttons];buttons.splice(j,0,buttons.splice(index,1)[0]);setDraft({...d,buttons});setIndex(j);}
  function del(){const buttons=value.buttons.filter((_,i)=>i!==index);if(!buttons.length){close();return;}
    setDraft({...value,buttons});setIndex(Math.min(index,buttons.length-1));}
  const valid=value.buttons.every(x=>x.text?.trim()&&x.text.length<=64&&(x.action==='copy'
    ?x.copyText?.trim()&&x.copyText.length<=256:!!richButtonLink(x.url)));
  return <div className="block-buttons">
    <div className={'block-buttons-row align-'+(b.align||'fill')} role="group" aria-label="Кнопки в посте">
      {b.buttons.map((x,i)=><button type="button" className={'block-button-pill style-'+(x.style||'default')} key={i} onClick={()=>open(i)}>
        {x.icon?.text&&<span>{x.icon.text}</span>}{x.text||'Кнопка'} <span aria-hidden="true">{x.action==='copy'?'▣':'↗'}</span>
      </button>)}
      {b.buttons.length<8&&<button type="button" className="block-button-add" aria-label="Добавить кнопку" onClick={()=>{open(b.buttons.length);const d=initial();setDraft({...d,buttons:[...d.buttons,fresh()]});}}>＋</button>}
    </div>
    {editing&&<Dialog title="Кнопки в посте" onClose={close} className="buttons-dialog">
      {value.buttons.length>1&&<div className="button-tabs">{value.buttons.map((x,i)=><button type="button" key={i} aria-pressed={i===index} onClick={()=>{setIndex(i);setEmoji(false);}}>{x.text||'Кнопка '+(i+1)}</button>)}</div>}
      <label className="rich-dialog-field">Текст<input data-autofocus value={button.text} maxLength={64} placeholder="Например, Купить" onChange={e=>patchButton({text:e.target.value})}/></label>
      <div className="rich-dialog-field">Что делает
        <div className="rich-choice-row">{[['url','Открывает ссылку'],['copy','Копирует текст']].map(([v,label])=>
          <button type="button" key={v} aria-pressed={(button.action||'url')===v} onClick={()=>patchButton({action:v})}>{label}</button>)}</div>
      </div>
      {button.action==='copy'?<label className="rich-dialog-field">Текст для копирования<input value={button.copyText||''} maxLength={256} onChange={e=>patchButton({copyText:e.target.value})}/></label>:
        <label className="rich-dialog-field">Ссылка<input value={button.url||''} placeholder="https:// или tg://..." onChange={e=>patchButton({url:e.target.value})}/></label>}
      <div className="rich-dialog-field">Премиум эмодзи
        <button type="button" onClick={()=>setEmoji(!emoji)}>{button.icon?.text||'☺'} {button.icon?'Изменить':'Выбрать'}</button>
        {emoji&&<EmojiLibrary onPick={x=>{patchButton({icon:{text:x.text,customId:x.customId}});setEmoji(false);}}/>}
        {button.icon&&<button type="button" onClick={()=>patchButton({icon:null})}>Убрать эмодзи</button>}
      </div>
      <div className="rich-dialog-field">Цвет<div className="rich-choice-row">
        {[['','Обычная'],['primary','Синяя'],['success','Зелёная'],['danger','Красная']].map(([v,label])=>
          <button type="button" key={v} aria-pressed={(button.style||'')===v} onClick={()=>patchButton({style:v})}><i className={'button-color color-'+(v||'default')}/>{label}</button>)}</div>
      </div>
      <div className="rich-dialog-field">Ряд кнопок<div className="rich-choice-row align-choices">
        {[['fill','Во всю ширину'],['left','Слева'],['center','По центру'],['right','Справа']].map(([v,label])=>
          <button type="button" key={v} aria-pressed={value.align===v} onClick={()=>patch({align:v})}>{label}</button>)}</div>
      </div>
      {value.buttons.length>1&&<div className="rich-choice-row">
        <button type="button" disabled={index===0} onClick={()=>move(-1)}>← Влево</button>
        <button type="button" disabled={index===value.buttons.length-1} onClick={()=>move(1)}>Вправо →</button>
        <button type="button" onClick={del}>Удалить</button>
      </div>}
      <div className="rich-dialog-actions">
        <button type="button" disabled={value.buttons.length>=8} onClick={add}>＋ Ещё кнопка</button>
        <button type="button" onClick={close}>Отмена</button>
        <button type="button" className="primary" disabled={!valid} onClick={()=>{change(b.id,{...value,configured:true});setEditing(false);setDraft(null);}}>Готово</button>
      </div>
    </Dialog>}
  </div>;
}
