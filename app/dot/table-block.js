'use client';
import { useRef, useState } from 'react';
import InlineEditor from './block-inline';
import EditorPopover from './editor-popover';
import EditorIcon from './editor-icon';
import { tableRects, tableSelection, mergeTableCells, splitTableCell, changeTableLine } from '../../lib/table-grid.mjs';

export default function TableBlock({block:b,change,editToken,caption}) {
  const root=useRef(null);
  const [cell,setCell]=useState([0,0]),[end,setEnd]=useState(null);
  const [selecting,setSelecting]=useState(false),[settings,setSettings]=useState(null);
  const rects=tableRects(b.rows);
  const current=rects.find(r=>cell[0]>=r.row&&cell[0]<r.row+r.height&&cell[1]>=r.col&&cell[1]<r.col+r.width)||rects[0];
  const row=current.row,col=current.col;
  const selection=tableSelection(b.rows,[row,col],end||[row,col]);
  const multiple=selection.rects.length>1, spans=rects.some(r=>r.width>1||r.height>1);
  const replace=(rows,position=[row,col])=>{
    change(b.id,{rows});setCell(position);setEnd(null);setSelecting(false);
  };
  const mutate=fn=>{const rows=structuredClone(b.rows);fn(rows);change(b.id,{rows});};
  function line(axis,at,remove=false) {
    const rows=changeTableLine(b.rows,axis,at,remove);
    replace(rows,[Math.min(row,rows.length-1),Math.min(col,rows[0].length-1)]);
  }
  function merge(){replace(mergeTableCells(b.rows,[row,col],end||[row,col]),[selection.top,selection.left]);setSettings(null);}
  function split(){replace(splitTableCell(b.rows,row,col));setSettings(null);}
  function move(axis,delta) {
    const index=axis==='row'?row:col;
    mutate(a=>{
      if(axis==='row')a.splice(index+delta,0,a.splice(index,1)[0]);
      else a.forEach(r=>r.splice(index+delta,0,r.splice(index,1)[0]));
    });
    setCell(axis==='row'?[row+delta,col]:[row,col+delta]);setEnd(null);
  }
  function pick(e,r,c) {
    if(e.shiftKey||selecting){
      e.preventDefault();e.stopPropagation();setEnd([r,c]);setSelecting(false);setSettings(null);
    }else{setCell([r,c]);setEnd(null);}
  }
  return <div ref={root} className={'block-table'+(b.bordered?' bordered':'')+(b.striped?' striped':'')+(b.compact?' compact':'')}
    onKeyDownCapture={e=>{if(e.key==='Escape'&&(selecting||multiple)){e.preventDefault();e.stopPropagation();setEnd(null);setSelecting(false);}}}>
    <div className="block-table-body"><div className="block-table-scroll"><table><tbody>{b.rows.map((r,i)=><tr key={i}>
      {r.map((c,j)=>c.covered?null:<td key={j} data-cell={i+'-'+j} rowSpan={c.rowspan||1} colSpan={c.colspan||1}
        style={{verticalAlign:c.valign||'top'}}
        className={(c.header?'header ':'')+(multiple&&i>=selection.top&&i<selection.bottom&&j>=selection.left&&j<selection.right?'range-cell':row===i&&col===j?'current-cell':'')}
        onPointerDownCapture={e=>pick(e,i,j)}>
        <InlineEditor value={c.text} label={'Ячейка '+(i+1)+'-'+(j+1)} align={c.align} onTokenEdit={editToken}
          onFocus={()=>{if(selecting){setEnd([i,j]);setSelecting(false);}else{setCell([i,j]);setEnd(null);}}} onChange={v=>mutate(a=>a[i][j].text=v)}/>
      </td>)}
    </tr>)}</tbody></table></div>
      <button type="button" className="table-add-column" aria-label="Добавить столбец" title="Добавить столбец" disabled={b.rows[0].length>=20}
        onClick={()=>line('col',b.rows[0].length)}><EditorIcon name="plus"/></button>
    </div>
    <button type="button" className="table-add-row" aria-label="Добавить строку" title="Добавить строку" disabled={b.rows.length>=100}
      onClick={()=>line('row',b.rows.length)}><EditorIcon name="plus"/></button>
    {(selecting||multiple)&&<div className="table-range-actions" role="status">
      {selecting?'Выберите последнюю ячейку':'Выбрано ячеек: '+selection.rects.length}
      {multiple&&<button type="button" onClick={merge}>Объединить ячейки</button>}
      <button type="button" onClick={()=>{setEnd(null);setSelecting(false);}}>Отмена</button>
    </div>}
    <div className="block-table-quick"><button type="button" aria-expanded={!!settings} onClick={e=>setSettings(e.currentTarget)}>
      <EditorIcon name="settings"/> Настройки таблицы</button></div>
    {settings&&<EditorPopover anchor={settings} onClose={()=>setSettings(null)} label="Настройки таблицы" className="table-settings-popover">
      <strong>Настройки таблицы</strong>
      <div className="cell-tools">
        <button type="button" aria-pressed={!!current.cell.header} onClick={()=>mutate(a=>a[row][col].header=!a[row][col].header)}>Заголовок</button>
        <select aria-label="Выравнивание ячейки" value={current.cell.align||'left'} onChange={e=>mutate(a=>a[row][col].align=e.target.value)}>
          <option value="left">Лево</option><option value="center">Центр</option><option value="right">Право</option>
        </select>
      </div>
      <label>По вертикали <select aria-label="Вертикальное выравнивание" value={current.cell.valign||'top'}
        onChange={e=>mutate(a=>a[row][col].valign=e.target.value)}>
        <option value="top">Сверху</option><option value="middle">Посередине</option><option value="bottom">Снизу</option>
      </select></label>
      <small>Выбрана ячейка {row+1}–{col+1}</small>
      <div className="block-actions">
        <button type="button" onClick={()=>{
          root.current?.querySelector('[data-cell="'+row+'-'+col+'"] [contenteditable="true"]')?.focus();
          setEnd(null);setSelecting(true);setSettings(null);
        }}>Выбрать диапазон</button>
        {multiple&&<button type="button" onClick={merge}>Объединить ячейки</button>}
        {(current.width>1||current.height>1)&&<button type="button" onClick={split}>Разделить ячейку</button>}
        {[-1,1].map(n=><button type="button" key={'ir'+n} disabled={b.rows.length>=100}
          onClick={()=>line('row',row+(n>0?current.height:0))}>{n<0?'Строка выше':'Строка ниже'}</button>)}
        {[-1,1].map(n=><button type="button" key={'ic'+n} disabled={b.rows[0].length>=20}
          onClick={()=>line('col',col+(n>0?current.width:0))}>{n<0?'Столбец слева':'Столбец справа'}</button>)}
        <button type="button" disabled={b.rows.length<2} onClick={()=>line('row',row,true)}>− Строка</button>
        <button type="button" disabled={b.rows[0].length<2} onClick={()=>line('col',col,true)}>− Столбец</button>
        {[-1,1].map(n=><button type="button" key={'r'+n} disabled={spans||row+n<0||row+n>=b.rows.length}
          onClick={()=>move('row',n)}>Строка {n<0?'↑':'↓'}</button>)}
        {[-1,1].map(n=><button type="button" key={'c'+n} disabled={spans||col+n<0||col+n>=b.rows[0].length}
          onClick={()=>move('col',n)}>Столбец {n<0?'←':'→'}</button>)}
      </div>
      {spans&&<small>Для перемещения строк и столбцов сначала разделите ячейки.</small>}
      {['bordered','striped','compact'].map((k,i)=><label key={k}><input type="checkbox" checked={!!b[k]}
        onChange={e=>change(b.id,{[k]:e.target.checked})}/> {['Границы','Полосы','Компактно'][i]}</label>)}
      <button type="button" onClick={()=>setSettings(null)}>Готово</button>
    </EditorPopover>}
    {caption}
  </div>;
}
