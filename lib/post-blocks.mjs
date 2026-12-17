import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkDirective from 'remark-directive';
import { tableRects } from './table-grid.mjs';

const parser = unified().use(remarkParse).use(remarkGfm).use(remarkDirective);
export function parseFaberMarkdown(markdown) {
  const tree=parser.parse(String(markdown||''));
  const definitions=new Map();
  function collect(node){
    if(node.type==='definition'&&!definitions.has(node.identifier))definitions.set(node.identifier,node);
    node.children?.forEach(collect);
  }
  function normalize(node){
    if(node.type==='linkReference'||node.type==='imageReference'){
      const definition=definitions.get(node.identifier);
      if(definition){node.type=node.type==='linkReference'?'link':'image';node.url=definition.url;}
    }
    if(!node.children)return;
    const groups=[{children:[]}];
    for(const child of node.children){
      normalize(child);
      if(child.type==='html'&&child.value==='<u>')groups.push({opening:child,children:[]});
      else if(child.type==='html'&&child.value==='</u>'&&groups.length>1){
        const group=groups.pop();
        groups.at(-1).children.push({type:'textDirective',name:'u',children:group.children});
      }else groups.at(-1).children.push(child);
    }
    while(groups.length>1){
      const group=groups.pop();
      groups.at(-1).children.push(group.opening,...group.children);
    }
    node.children=groups[0].children;
  }
  collect(tree);normalize(tree);
  return tree;
}
export const blockId = () => globalThis.crypto.randomUUID();
export const assetId = value => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
export function blockLink(value) {
  try { const u = new URL(value); return ['https:','http:','mailto:'].includes(u.protocol) && !u.username && !u.password ? u.href : null; }
  catch { return null; }
}
export function richButtonLink(value) {
  try { const u=new URL(value);return ['https:','http:','tg:'].includes(u.protocol)&&!u.username&&!u.password?u.href:null; }
  catch { return null; }
}
function validRichButton(b) {
  if(!b||typeof b.text!=='string'||!b.text.trim()||b.text.length>64)return false;
  if(b.style&&!['primary','success','danger'].includes(b.style))return false;
  if(b.icon?.customId&&!/^\d+$/.test(b.icon.customId))return false;
  return b.action==='copy'
    ?typeof b.copyText==='string'&&b.copyText.length>=1&&b.copyText.length<=256
    :(!b.action||b.action==='url')&&!!richButtonLink(b.url);
}
function telegramButton(b) {
  const icon=b.icon?.customId?{type:'custom_emoji',custom_emoji_id:b.icon.customId,alternative_text:b.icon.text||'▫'}:b.icon?.text;
  const text=icon?[icon,' '+b.text]:b.text;
  return {text,...(b.style?{style:b.style}:{}),...(b.action==='copy'?{copy_text:{text:b.copyText}}:{url:richButtonLink(b.url)||b.url})};
}
export const catalog = [
  ...Array.from({length:6},(_,i)=>({key:'heading'+(i+1),label:'Заголовок '+(i+1),icon:'H'+(i+1)})),
  {key:'paragraph',label:'Обычный текст',icon:'▤'}, {key:'bullet',label:'Маркированный список',icon:'☷'},
  {key:'number',label:'Нумерованный список',icon:'≡'}, {key:'check',label:'Чек-лист',icon:'☑'},
  {key:'quote',label:'Цитата',icon:'❞'}, {key:'expandable',label:'Свёрнутая цитата',icon:'❞'},
  {key:'divider',label:'Разделитель',icon:'—'}, {key:'details',label:'Сворачиваемый блок',icon:'›'},
  {key:'pullquote',label:'Выносная цитата',icon:'▏'}, {key:'table',label:'Таблица',icon:'▦'},
  {key:'map',label:'Карта',icon:'⌖'}, {key:'buttons',label:'Кнопки в посте',icon:'▣'},
  {key:'inlineButton',label:'Кнопка в тексте',icon:'↗'}, {key:'button',label:'Кнопка',icon:'↗'},
  {key:'code',label:'Код',icon:'‹›'}, {key:'math',label:'Формула',icon:'∑'},
  {key:'footnote',label:'Сноска',icon:'*'}, {key:'section',label:'Ссылка на раздел',icon:'#'},
  {key:'datetime',label:'Дата и время',icon:'◷'}, {key:'footer',label:'Подвал',icon:'▤'},
  {key:'photo',label:'Фото',icon:'▧'}, {key:'video',label:'Видео',icon:'▷'},
  {key:'audio',label:'Аудио',icon:'♫'}, {key:'document',label:'Файл',icon:'▤'},
  {key:'gallery',label:'Галерея',icon:'▦'}, {key:'collage',label:'Коллаж',icon:'▦'}, {key:'slideshow',label:'Слайд-шоу',icon:'▣'}
];
const paragraph = (text='') => ({id:blockId(),type:'paragraph',text});
export function createBlock(key) {
  const b={id:blockId()};
  if (/^heading[1-6]$/.test(key)) return {...b,type:'heading',size:Number(key.at(-1)),text:''};
  if (['bullet','number','check'].includes(key)) return {...b,type:'list',style:key,start:1,items:[{id:blockId(),text:'',checked:false,children:[]}]};
  if (['quote','expandable'].includes(key)) return {...b,type:key==='quote'?'blockquote':'expandable_blockquote',children:[paragraph()],credit:''};
  if (key==='details') return {...b,type:'details',summary:'Подробнее',open:false,children:[paragraph()]};
  if (key==='table') return {...b,type:key,rows:Array.from({length:2},(_,i)=>Array.from({length:2},()=>({text:'',header:i===0,align:'left'}))),bordered:true,striped:false,compact:false,caption:''};
  if (key==='map') return {...b,type:key,latitude:55.75393,longitude:37.62080,zoom:11,width:640,height:360,caption:'',configured:false};
  if (key==='buttons'||key==='button') return {...b,type:'buttons',align:'fill',configured:false,buttons:[{text:'',url:''}]};
  if (key==='inlineButton') return {...b,type:'paragraph',text:{type:'button',button:{text:'Кнопка',url:'https://example.com'}}};
  if (key==='footnote') return {...b,type:'reference',name:'note-'+b.id,text:''};
  if (key==='section') return {...b,type:'paragraph',text:{type:'anchor_link',text:'Перейти к разделу',anchor_name:''}};
  if (key==='datetime') return {...b,type:'paragraph',text:{type:'date_time',text:'Дата',unix_time:Math.floor(Date.now()/1000),date_time_format:'d'}};
  if (['photo','video','animation','audio','document'].includes(key)) return {...b,type:key,assetId:'',caption:'',spoiler:false};
  if (['collage','slideshow','gallery'].includes(key)) return {...b,type:key,children:[],caption:''};
  if (key==='code') return {...b,type:'pre',text:'',language:''};
  if (key==='math') return {...b,type:'mathematical_expression',expression:'',configured:false};
  if (key==='pullquote') return {...b,type:key,text:'',credit:''};
  if (key==='footer') return {...b,type:key,text:''};
  if (key==='divider') return {...b,type:key};
  return paragraph();
}
export function cloneBlock(value) {
  const copy=structuredClone(value), names=new Map();
  const visit=v=>{if(!v||typeof v!=='object')return;if(Array.isArray(v)){v.forEach(visit);return;}
    if(v.id){
      const old=v.id;v.id=blockId();names.set(old,v.id);
      // Named targets inside the copied subtree must remain independent.
      // Links to targets outside the subtree continue to point to the original.
      if(v.type==='anchor'&&v.name)names.set(v.name,v.id);
      if(v.type==='reference'&&v.name)names.set(v.name,'note-'+v.id);
    }
    Object.values(v).forEach(visit);};
  visit(copy);
  const relink=v=>{if(!v||typeof v!=='object')return;if(Array.isArray(v)){v.forEach(relink);return;}
    for(const k of ['anchor_name','reference_name','name'])if(names.has(v[k]))v[k]=names.get(v[k]);Object.values(v).forEach(relink);};
  relink(copy);return copy;
}
export function plainInline(v) {
  if(typeof v==='string')return v;
  if(Array.isArray(v))return v.map(plainInline).join('');
  if(!v)return '';
  return v.type==='button'?v.button?.text||'':v.type==='custom_emoji'?v.alternative_text||'':v.type==='mathematical_expression'?v.expression||'':plainInline(v.text);
}
// Number automatic footnotes by the first occurrence of their links in the document.
export function numberFootnotes(document) {
  const result=structuredClone(document),numbers=new Map();
  const inline=v=>{
    if(Array.isArray(v)){v.forEach(inline);return;}
    if(!v||typeof v!=='object')return;
    if(v.type==='reference_link'&&v.auto_number&&v.reference_name){
      if(!numbers.has(v.reference_name))numbers.set(v.reference_name,numbers.size+1);
      v.text=String(numbers.get(v.reference_name));return;
    }
    if(v.text)inline(v.text);
  };
  const walk=b=>{
    if(b.type==='table')for(const row of b.rows)for(const cell of row)inline(cell.text);
    else if(b.type==='list')for(const item of b.items){inline(item.text);(item.children||[]).forEach(walk);(item.extra||[]).forEach(walk);}
    else if(b.children)(b.children||[]).forEach(walk);
    else inline(b.text);
    for(const k of ['summary','credit','caption'])inline(b[k]);
  };
  result.blocks.forEach(walk);return result;
}
export function mapEmbedUrl({latitude,longitude,zoom}) {
  if(!Number.isFinite(latitude)||Math.abs(latitude)>85.0511||!Number.isFinite(longitude)||Math.abs(longitude)>180||!Number.isInteger(zoom)||zoom<0||zoom>24)return null;
  const delta=180/2**zoom,latDelta=delta*Math.cos(latitude*Math.PI/180)/2;
  const bbox=[Math.max(-180,longitude-delta),Math.max(-85.0511,latitude-latDelta),Math.min(180,longitude+delta),Math.min(85.0511,latitude+latDelta)];
  return 'https://www.openstreetmap.org/export/embed.html?'+new URLSearchParams({bbox:bbox.join(','),marker:latitude+','+longitude}).toString();
}
function fromInline(n) {
  if(n.type==='text')return n.value;
  if(n.type==='break')return '\n';
  if(n.type==='inlineCode')return {type:'code',text:n.value};
  const text=(n.children||[]).map(fromInline); const t=text.length===1?text[0]:text;
  const styles={strong:'bold',emphasis:'italic',delete:'strikethrough'};
  if(styles[n.type])return {type:styles[n.type],text:t};
  if(n.type==='link'){if(!blockLink(n.url))throw Error('Недопустимая ссылка');return {type:'url',text:t,url:n.url};}
  if(n.type==='textDirective'&&['u','spoiler'].includes(n.name))return {type:n.name==='u'?'underline':'spoiler',text:t};
  throw Error('Неподдерживаемая разметка '+n.type);
}
const inlineNodes = nodes => {const a=nodes.map(fromInline);return a.length===1?a[0]:a;};
function fromNode(n) {
  const id=blockId();
  if(n.type==='paragraph'){
    if(n.children.length===1&&n.children[0].type==='image'){
      const m=/^asset:([0-9a-f-]{36})$/i.exec(n.children[0].url);if(!m||!assetId(m[1]))throw Error('Загрузите изображение в Workspace');
      return {id,type:'photo',assetId:m[1],caption:n.children[0].alt||'',spoiler:false};
    }
    return {id,type:'paragraph',text:inlineNodes(n.children)};
  }
  if(n.type==='heading')return {id,type:'heading',size:n.depth,text:inlineNodes(n.children)};
  if(n.type==='code'){
    if(n.lang==='faber-block'){let b;try{b=JSON.parse(n.value);}catch{throw Error('Некорректный блок Faber');}return b;}
    return {id,type:'pre',text:n.value,language:n.lang||''};
  }
  if(n.type==='thematicBreak')return {id,type:'divider'};
  if(n.type==='blockquote')return {id,type:'blockquote',children:n.children.map(fromNode),credit:''};
  if(n.type==='containerDirective'&&n.name==='expandable')return {id,type:'expandable_blockquote',children:n.children.map(fromNode),credit:''};
  if(n.type==='list')return {id,type:'list',style:n.children.some(x=>typeof x.checked==='boolean')?'check':n.ordered?'number':'bullet',start:n.start||1,
    items:n.children.map(x=>{
      const first=x.children[0],hasLead=first?.type==='paragraph';
      return {id:blockId(),text:hasLead?inlineNodes(first.children):'',checked:!!x.checked,
        children:x.children.slice(hasLead?1:0).map(fromNode).filter(Boolean)};
    })};
  if(n.type==='table')return {id,type:'table',rows:n.children.map((r,i)=>r.children.map((c,j)=>({text:inlineNodes(c.children),header:i===0,align:n.align?.[j]||'left'}))),bordered:true,striped:false,compact:false,caption:''};
  if(n.type==='definition')return null;
  throw Error('Неподдерживаемый блок '+n.type);
}
export function importMarkdown(markdown) {
  // A marker preserves block IDs through source editing. All other HTML is rejected.
  const tree=parseFaberMarkdown(markdown);
  let nextId=null;const blocks=[];
  for(const n of tree.children){
    const marker=n.type==='html'&&/^<!--\s*faber:([a-f0-9-]{36})\s*-->$/i.exec(n.value);
    if(marker){nextId=marker[1];continue;}
    let b;
    try {b=fromNode(n);}
    catch(e){throw Error(`Строка ${n.position.start.line}. ${e.message}`,{cause:e});}
    if(b){if(nextId)b.id=nextId;blocks.push(b);}nextId=null;
  }
  const result={version:2,blocks};validateBlocks(result);return result;
}
const escapeText = s => String(s).replace(/[\\`*_\[\]<>~|]/g,'\\$&');
function inlineMarkdown(v) {
  if(typeof v==='string')return escapeText(v);
  if(Array.isArray(v))return v.map(inlineMarkdown).join('');
  if(!v)return '';
  const t=inlineMarkdown(v.text);
  if(v.type==='bold')return '**'+t+'**';if(v.type==='italic')return '*'+t+'*';
  if(v.type==='strikethrough')return '~~'+t+'~~';if(v.type==='underline')return ':u['+t+']';
  if(v.type==='spoiler')return ':spoiler['+t+']';
  if(v.type==='code'&&typeof v.text==='string'&&!v.text.includes('`'))return '`'+v.text+'`';
  if(v.type==='url'&&blockLink(v.url))return '['+t+'](<'+v.url.replaceAll('>','%3E')+'>)';
  throw Error('Расширенное форматирование');
}
function fence(b) {const json=JSON.stringify(b,null,2);const ticks='`'.repeat(Math.max(3,...(json.match(/`+/g)||[]).map(x=>x.length+1)));return ticks+'faber-block\n'+json+'\n'+ticks;}
function blockMarkdown(b) {
  try {
    if(b.type==='paragraph'&&!b.align)return inlineMarkdown(b.text);
    if(b.type==='heading')return '#'.repeat(b.size)+' '+inlineMarkdown(b.text);
    if(b.type==='divider')return '---';
    if(b.type==='pre'&&!String(b.text).includes('```'))return '```'+(b.language||'')+'\n'+b.text+'\n```';
    if(b.type==='photo'&&b.assetId&&!b.spoiler&&typeof b.caption==='string')return '!['+escapeText(b.caption)+'](asset:'+b.assetId+')';
  } catch {}
  return fence(b);
}
export function exportMarkdown(doc) {
  const withoutIds=v=>Array.isArray(v)?v.map(withoutIds):v&&typeof v==='object'
    ?Object.fromEntries(Object.entries(v).filter(([k])=>k!=='id').map(([k,x])=>[k,withoutIds(x)])):v;
  return doc.blocks.map(b=>{
    let source=blockMarkdown(b);
    try {
      const restored=importMarkdown(source).blocks;
      if(restored.length!==1||JSON.stringify(withoutIds(restored[0]))!==JSON.stringify(withoutIds(b)))source=fence(b);
    } catch { source=fence(b); }
    return '<!-- faber:'+b.id+' -->\n\n'+source;
  }).join('\n\n');
}

const blockTypes=new Set(['paragraph','heading','pre','divider','list','blockquote','expandable_blockquote','details','pullquote','table','map','buttons','mathematical_expression','reference','anchor','footer','photo','video','animation','audio','document','collage','slideshow','gallery']);
const inlineTypes=new Set(['bold','italic','underline','strikethrough','code','spoiler','url','button','custom_emoji','date_time','mathematical_expression','anchor_link','reference','reference_link']);
export function validateBlocks(doc) {
  if(!doc||doc.version!==2||!Array.isArray(doc.blocks))throw Error('Некорректный документ блоков');
  let count=0;const ids=new Set();
  const str=(s,max=100000)=>{if(typeof s!=='string'||s.length>max)throw Error('Некорректное поле блока');};
  const inline=(v,d=0)=>{if(d>20)throw Error('Слишком глубокое форматирование');if(typeof v==='string'){str(v);return;}
    if(Array.isArray(v)){v.forEach(x=>inline(x,d+1));return;}
    if(!v||!inlineTypes.has(v.type))throw Error('Неизвестное форматирование');
    if(v.type==='url'&&!blockLink(v.url))throw Error('Недопустимая ссылка');
    if(v.type==='button'){if(!v.button||typeof v.button.text!=='string'||typeof v.button.url!=='string')throw Error('Некорректная кнопка');return;}
    if(v.type==='custom_emoji'){if(!/^\d+$/.test(v.custom_emoji_id))throw Error('Некорректный эмодзи');str(v.alternative_text,32);return;}
    if(v.type==='mathematical_expression'){str(v.expression,4000);return;}
    if(v.type==='date_time'&&(!Number.isSafeInteger(v.unix_time)||Math.abs(v.unix_time)>8640000000000||! /^(?:r|w?[dD]?[tT]?)$/.test(v.date_time_format??'')))throw Error('Некорректная дата');
    inline(v.text,d+1);
  };
  const walk=(b,d=0)=>{
    if(!b||!blockTypes.has(b.type)||!assetId(b.id)||ids.has(b.id)||d>16||++count>500)throw Error('Некорректный или повторяющийся блок');ids.add(b.id);
    if(b.text!==undefined)inline(b.text);
    for(const k of ['caption','credit','summary'])if(b[k]!==undefined)inline(b[k]);
    if(b.type==='heading'&&(!Number.isInteger(b.size)||b.size<1||b.size>6))throw Error('Некорректный заголовок');
    if(b.type==='anchor'&&(typeof b.name!=='string'||! /^[a-zA-Z0-9_-]{1,128}$/.test(b.name)))throw Error('Некорректный якорь');
    if(b.type==='pre'){str(b.text);str(b.language||'',64);}
    if(b.type==='mathematical_expression')str(b.expression,4000);
    if(b.type==='map'&&(!Number.isFinite(b.latitude)||Math.abs(b.latitude)>90||!Number.isFinite(b.longitude)||Math.abs(b.longitude)>180||!Number.isInteger(b.zoom)||b.zoom<0||b.zoom>24||![b.width,b.height].every(x=>Number.isInteger(x)&&x>0&&x<=10000)||b.width+b.height>10000||Math.max(b.width/b.height,b.height/b.width)>20))throw Error('Проверьте координаты и размер карты');
    if(['photo','video','animation','audio','document'].includes(b.type)&&b.assetId&&!assetId(b.assetId))throw Error('Некорректный файл');
    if(b.type==='document'){
      if(b.filename!==undefined)str(b.filename,255);
      if(b.byteSize!==undefined&&(!Number.isSafeInteger(b.byteSize)||b.byteSize<0||b.byteSize>2_000_000_000))throw Error('Некорректный размер файла');
    }
    if(b.type==='audio'&&b.audio?.coverAssetId&&!assetId(b.audio.coverAssetId))throw Error('Некорректная обложка аудио');
    if(b.type==='buttons'){if(!Array.isArray(b.buttons)||b.buttons.length>8)throw Error('В ряду до 8 кнопок');b.buttons.forEach(x=>{str(x.text,64);str(x.url||'',2048);});}
    if(b.type==='table'){tableRects(b.rows);b.rows.flat().forEach(c=>{inline(c.text);if(c.align&&!['left','center','right'].includes(c.align)||c.valign&&!['top','middle','bottom'].includes(c.valign))throw Error('Некорректное выравнивание');});}
    if(b.children){if(!Array.isArray(b.children))throw Error('Некорректные вложения');b.children.forEach(x=>walk(x,d+1));}
    if(b.type==='list'){if(!['bullet','number','check'].includes(b.style)||!Array.isArray(b.items))throw Error('Некорректный список');b.items.forEach(i=>{inline(i.text);(i.children||[]).forEach(x=>walk(x,d+1));(i.extra||[]).forEach(x=>walk(x,d+1));});}
  };
  doc.blocks.forEach(b=>walk(b));return doc;
}

// Convert the editor model to Bot API InputRichBlock objects. Editor-only
// properties and IDs never cross the transport boundary.
export function compileBlocks(doc) {
  validateBlocks(doc);
  doc=numberFootnotes(doc);
  const errors=[], warnings=[], assets=[], anchors=new Set(), links=[], refs=new Set(), refLinks=[];
  const sourceIds=new WeakMap();
  const problem=(b,message)=>errors.push({blockId:b.id,message});
  const scanInline=(v,b)=>{
    if(Array.isArray(v)){v.forEach(x=>scanInline(x,b));return;}
    if(!v||typeof v==='string')return;
    if(v.type==='anchor_link')links.push({b,name:v.anchor_name});
    if(v.type==='reference_link')refLinks.push({b,name:v.reference_name});
    if(v.type==='reference')refs.add(v.name);
    if(v.type==='button'&&!validRichButton(v.button))problem(b,'Проверьте текст и действие кнопки');
    if(v.text)scanInline(v.text,b);
  };
  const scan=b=>{
    if(b.type==='heading')anchors.add(b.id);
    if(b.type==='anchor')anchors.add(b.name);
    if(b.type==='reference')refs.add(b.name);
    for(const k of ['text','caption','credit','summary'])scanInline(b[k],b);
    if(b.rows)b.rows.flat().forEach(c=>scanInline(c.text,b));
    if(b.items)b.items.forEach(i=>{scanInline(i.text,b);(i.children||[]).forEach(scan);(i.extra||[]).forEach(scan);});
    (b.children||[]).forEach(scan);
  };
  doc.blocks.forEach(scan);
  links.filter(x=>!x.name||!anchors.has(x.name)).forEach(x=>problem(x.b,'Раздел удалён или не выбран'));
  refLinks.filter(x=>!refs.has(x.name)).forEach(x=>problem(x.b,'Сноска для ссылки удалена'));
  const inline=v=>{
    if(Array.isArray(v))return v.map(inline);
    if(typeof v==='string'||v==null)return v||'';
    const t={...v};delete t.auto_number;if('text' in t)t.text=inline(t.text);
    if(t.type==='button')t.button=telegramButton(t.button);
    if(t.type==='url')t.url=blockLink(t.url);
    return t;
  };
  const caption=b=>{
    const text=inline(b.caption),album=b.type==='audio'&&b.audio?.includeAlbum&&b.audio?.album;
    return plainInline(b.caption)||album?{caption:{text:album?[...(plainInline(b.caption)?[text,'\n']:[]),'Альбом: '+album]:text}}:{};
  };
  const convert=b=>convertBlock(b).map(block=>{
    sourceIds.set(block,b.id);
    return block;
  });
  const convertBlock=b=>{
    switch(b.type){
      case 'paragraph':
        if(!plainInline(b.text).trim())return [];
        if(b.align&&b.align!=='left')problem(b,'Telegram не поддерживает выравнивание абзаца. Выберите выравнивание слева перед публикацией.');
        return [{type:'paragraph',text:inline(b.text)}];
      case 'heading':
        if(!plainInline(b.text).trim()){problem(b,'Введите текст заголовка');return [];}
        return [...(links.some(x=>x.name===b.id)?[{type:'anchor',name:b.id}]:[]),{type:'heading',size:b.size,text:inline(b.text)}];
      case 'pre':
        if(!b.text.trim()){problem(b,'Введите код');return [];}
        return [{type:'pre',text:b.text,...(b.language?{language:b.language}:{})}];
      case 'divider':return [{type:'divider'}];
      case 'footer':return [{type:'footer',text:inline(b.text)}];
      case 'pullquote':return [{type:'pullquote',text:inline(b.text),...(plainInline(b.credit)?{credit:inline(b.credit)}:{})}];
      case 'blockquote':case 'expandable_blockquote':
        return [{type:b.type,blocks:(b.children||[]).flatMap(convert),...(plainInline(b.credit)?{credit:inline(b.credit)}:{})}];
      case 'details':return [{type:'details',summary:inline(b.summary),blocks:(b.children||[]).flatMap(convert),...(b.open?{is_open:true}:{})}];
      case 'list':return [{type:'list',items:b.items.map((item,i)=>({
        blocks:[{type:'paragraph',text:inline(item.text)},...(item.children||[]).flatMap(convert),...(item.extra||[]).flatMap(convert)],
        ...(b.style==='check'?{has_checkbox:true,...(item.checked?{is_checked:true}:{})}:{}),
        ...(b.style==='number'?{type:'1',value:(b.start||1)+i}:{})
      }))}];
      case 'table':return [{type:'table',cells:b.rows.map(r=>r.filter(c=>!c.covered).map(c=>({text:inline(c.text),...(c.header?{is_header:true}:{}),...(c.align?{align:c.align}:{}),...(c.valign?{valign:c.valign}:{}),...(c.colspan>1?{colspan:c.colspan}:{}),...(c.rowspan>1?{rowspan:c.rowspan}:{})}))),
        ...(b.bordered?{is_bordered:true}:{}),...(b.striped?{is_striped:true}:{}),...(b.compact?{is_compact:true}:{}),...(plainInline(b.caption)?{caption:inline(b.caption)}:{})}];
      case 'map':
        if(b.configured===false)problem(b,'Настройте карту');
        return [{type:'map',location:{latitude:b.latitude,longitude:b.longitude},zoom:b.zoom,width:b.width,height:b.height,...caption(b)}];
      case 'buttons':{
        if(!b.buttons.length)problem(b,'Добавьте кнопку');
        b.buttons.forEach(x=>{if(!validRichButton(x))problem(b,'Проверьте текст и действие кнопки');});
        return [{type:'buttons',...(['left','center','right'].includes(b.align)?{align:b.align}:{}),buttons:b.buttons.map(telegramButton)}];
      }
      case 'mathematical_expression':
        if(!b.expression?.trim())problem(b,'Введите формулу');
        return [{type:'mathematical_expression',expression:b.expression}];
      case 'reference':return [{type:'paragraph',text:{type:'reference',name:b.name,text:inline(b.text)}}];
      case 'anchor':return [{type:'anchor',name:b.name||b.id}];
      case 'collage':case 'slideshow':case 'gallery':
        if(!b.children?.length)problem(b,'Добавьте медиа в группу');
        return [{type:b.type==='gallery'?'album':b.type,blocks:(b.children||[]).flatMap(convert),...caption(b)}];
      case 'photo':case 'video':case 'animation':case 'audio':case 'document':{
        if(!assetId(b.assetId))problem(b,'Загрузите файл');else assets.push(b.assetId);
        const media={type:b.type,media:'asset:'+b.assetId,...(b.spoiler&&['photo','video','animation'].includes(b.type)?{has_spoiler:true}:{}),
          ...(b.type==='audio'&&b.audio?.title?{title:b.audio.title}:{}),...(b.type==='audio'&&b.audio?.artist?{performer:b.audio.artist}:{})};
        const documentMetadata=['document','animation'].includes(b.type)?{filename:b.filename,byteSize:b.byteSize}:{};
        return [{type:b.type,[b.type]:media,assetId:b.assetId,...documentMetadata,
          ...(b.type==='audio'&&b.audio?.coverAssetId?{audioCoverId:b.audio.coverAssetId}:{}),...caption(b)}];
      }
      default:problem(b,'Неизвестный блок');return [];
    }
  };
  return {blocks:doc.blocks.flatMap(convert),errors,warnings,assets,sourceIds};
}
