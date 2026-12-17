// The editor stores a rectangular grid. Covered slots belong to the cell
// above or to their left and are omitted from Telegram's table rows.
const blank = () => ({text:'', header:false, align:'left'});
const clean = cell => {
  const {covered, colspan, rowspan, ...rest} = cell;
  return rest;
};

export function tableRects(rows) {
  if (!Array.isArray(rows) || !rows.length || !Array.isArray(rows[0]) || !rows[0].length)
    throw Error('Некорректная таблица');
  const height=rows.length, width=rows[0].length;
  if (height>100 || width>20 || rows.some(r=>!Array.isArray(r)||r.length!==width))
    throw Error('Некорректный размер таблицы');
  const occupied=Array.from({length:height},()=>Array(width).fill(false)), rects=[];
  for(let row=0;row<height;row++)for(let col=0;col<width;col++){
    const cell=rows[row][col];
    if(!cell||typeof cell!=='object')throw Error('Некорректная ячейка');
    if(occupied[row][col]){
      if(!cell.covered||cell.text!==''||cell.colspan||cell.rowspan)throw Error('Ячейки пересекаются');
      continue;
    }
    if(cell.covered)throw Error('Ячейка без начала');
    const w=cell.colspan??1,h=cell.rowspan??1;
    if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||col+w>width||row+h>height)
      throw Error('Некорректный размер ячейки');
    for(let y=row;y<row+h;y++)for(let x=col;x<col+w;x++){
      if(occupied[y][x])throw Error('Ячейки пересекаются');
      occupied[y][x]=true;
    }
    rects.push({row,col,height:h,width:w,cell:clean(cell)});
  }
  return rects;
}

function build(height,width,rects) {
  const rows=Array.from({length:height},()=>Array(width).fill(null));
  for(const r of rects){
    const {row,col,height:h,width:w}=r;
    for(let y=row;y<row+h;y++)for(let x=col;x<col+w;x++){
      if(rows[y]?.[x]!==null)throw Error('Ячейки пересекаются');
      rows[y][x]=y===row&&x===col
        ?{...clean(r.cell),...(w>1?{colspan:w}:{}),...(h>1?{rowspan:h}:{})}
        :{text:'',covered:true};
    }
  }
  return rows.map(r=>r.map(c=>c||blank()));
}

export function tableSelection(rows,start,end=start) {
  const rects=tableRects(rows);
  const clamp=([r,c])=>[Math.max(0,Math.min(rows.length-1,r)),Math.max(0,Math.min(rows[0].length-1,c))];
  start=clamp(start);end=clamp(end);
  let top=Math.min(start[0],end[0]),left=Math.min(start[1],end[1]);
  let bottom=Math.max(start[0],end[0])+1,right=Math.max(start[1],end[1])+1,selected=[];
  let changed;
  do {
    changed=false;
    selected=rects.filter(r=>r.row<bottom&&r.row+r.height>top&&r.col<right&&r.col+r.width>left);
    for(const r of selected){
      const bounds=[Math.min(top,r.row),Math.min(left,r.col),Math.max(bottom,r.row+r.height),Math.max(right,r.col+r.width)];
      if(bounds[0]!==top||bounds[1]!==left||bounds[2]!==bottom||bounds[3]!==right){
        [top,left,bottom,right]=bounds;changed=true;
      }
    }
  }while(changed);
  return {top,left,bottom,right,rects:selected};
}

function hasText(v) {
  return typeof v==='string'?!!v.trim():Array.isArray(v)?v.some(hasText):!!v&&typeof v==='object'&&!!(v.text||v.expression||v.button);
}
export function mergeTableCells(rows,start,end) {
  const s=tableSelection(rows,start,end);
  if(s.rects.length<2)return structuredClone(rows);
  const content=s.rects.map(r=>r.cell.text).filter(hasText);
  const text=content.length>1?content.flatMap((v,i)=>i?['\n',v]:[v]):content[0]||'';
  const first=s.rects[0], merged={row:s.top,col:s.left,height:s.bottom-s.top,width:s.right-s.left,cell:{...first.cell,text}};
  return build(rows.length,rows[0].length,[...tableRects(rows).filter(r=>!s.rects.some(x=>x.row===r.row&&x.col===r.col)),merged]);
}

export function splitTableCell(rows,row,col) {
  const rects=tableRects(rows), r=rects.find(x=>row>=x.row&&row<x.row+x.height&&col>=x.col&&col<x.col+x.width);
  if(!r)return structuredClone(rows);
  return build(rows.length,rows[0].length,rects.map(x=>x===r?{...x,height:1,width:1}:x));
}

export function changeTableLine(rows,axis,at,remove=false) {
  const vertical=axis==='row', size=vertical?rows.length:rows[0].length;
  if(!['row','col'].includes(axis)||!Number.isInteger(at)||at<0||at>size-(remove?1:0)||
    (remove&&size<=1)||(!remove&&size>=(vertical?100:20)))throw Error('Недопустимый размер таблицы');
  const start=vertical?'row':'col', span=vertical?'height':'width', delta=remove?-1:1;
  const rects=tableRects(rows).flatMap(r=>{
    const p=r[start],n=r[span],next={...r};
    if(remove&&at>=p&&at<p+n){
      if(n===1)return [];
      next[span]=n-1;
    }else if(!remove&&at>p&&at<p+n)next[span]=n+1;
    else if(p>=at)next[start]=p+delta;
    return [next];
  });
  return build(rows.length+(vertical?delta:0),rows[0].length+(vertical?0:delta),rects);
}
