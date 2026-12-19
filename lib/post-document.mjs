import { validateBlocks, compileBlocks, parseFaberMarkdown } from './post-blocks.mjs';

export class DocumentError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
const fail = message => { throw new DocumentError(message); };
export function safeLink(value) {
  try {
    const url = new URL(value);
    if (!['https:', 'http:', 'mailto:'].includes(url.protocol)) return null;
    if (url.username || url.password) return null;
    return url.href;
  } catch { return null; }
}
export function emptyDocument() {
  return { schemaVersion: 1, markdown: '', signature: '', hashtags: '', cover: { mode: 'none' },
    buttons: [], target: '', options: { silent: false, protect: false }, variants: {} };
}
export function validateDocument(doc,{draft=false}={}) {
  if (!doc || doc.schemaVersion !== 1 || typeof doc.markdown !== 'string' || doc.markdown.length > 100000)
    fail('Проверьте текст поста');
  for (const key of ['signature','hashtags','target']) {
    if (typeof doc[key] !== 'string' || doc[key].length > 12000) fail('Проверьте поле ' + key);
  }
  if (!['none','upload','faber'].includes(doc.cover?.mode)) fail('Выберите обложку');
  if (doc.cover?.assetId && !/^[0-9a-f-]{36}$/i.test(doc.cover.assetId)) fail('Некорректная обложка');
  if (!Array.isArray(doc.buttons) || doc.buttons.length > 20) fail('Слишком много кнопок');
  for (const b of doc.buttons) {
    if (!b||typeof b.text !== 'string' || b.text.length > 64 || typeof b.url!=='string'||b.url.length>2048 ||
      (!draft&&(!b.text.trim()||!/^https:\/\//.test(b.url)||!safeLink(b.url))))
      fail('Проверьте текст и HTTPS-ссылку кнопки');
    if (!Number.isInteger(b.row) || b.row < 0 || b.row > 19) fail('Проверьте ряд кнопки');
  }
  if (!doc.options || typeof doc.options.silent !== 'boolean' || typeof doc.options.protect !== 'boolean') fail('Проверьте параметры');
  if(doc.includeFooter!==undefined&&typeof doc.includeFooter!=='boolean')fail('Проверьте подпись');
  if(doc.blockDocument) {
    try { validateBlocks(doc.blockDocument); } catch(e) { fail(e.message); }
  }
  if (!doc.variants || typeof doc.variants !== 'object' || Array.isArray(doc.variants) ||
      Object.values(doc.variants).some(v => !v || typeof v.markdown !== 'string' || v.markdown.length > 100000))
    fail('Проверьте варианты текста');
  for(const v of Object.values(doc.variants))if(v.blockDocument){
    try{validateBlocks(v.blockDocument);}catch(e){fail(e.message);}
  }
  if(!draft){
    if(!doc.blockDocument) parseMarkdown(doc.markdown);
    for (const v of Object.values(doc.variants)) if(!v.blockDocument) parseMarkdown(v.markdown);
    parseMarkdown(doc.signature);
  }
  return doc;
}
// Only the editor's underline markup is translated. Other HTML is rejected.
export function parseMarkdown(markdown) {
  const tree = parseFaberMarkdown(markdown);
  function inspect(node) {
    if (node.type === 'html') fail('HTML и MDX в постах не поддерживаются');
    if (['link','definition'].includes(node.type) && !safeLink(node.url)) fail('Недопустимая ссылка');
    if (node.type === 'image' && !/^asset:[0-9a-f-]{36}$/i.test(node.url)) fail('Загрузите изображение в Workspace');
    if (node.type.includes('Directive') && !['u','spoiler','expandable'].includes(node.name))
      fail('Неподдерживаемая директива: ' + node.name);
    for (const child of node.children || []) inspect(child);
  }
  inspect(tree);
  return tree;
}
// Preserve legacy variant data and frozen publication revisions.
export function useMainPostText(doc) {
  return !doc.useMainText && Object.keys(doc.variants || {}).length
    ? {...doc,useMainText:true}
    : doc;
}
function targetVariant(doc, target) {
  return doc.useMainText ? undefined : doc.variants?.[target] || doc.variants?.[target.split(':')[0]];
}
export function documentText(doc, target = '') {
  const variant = targetVariant(doc,target);
  if((variant?.includeFooter??doc.includeFooter)===false)return variant?.markdown??doc.markdown;
  return [variant?.markdown ?? doc.markdown, doc.hashtags, doc.signature].filter(x => x?.trim()).join('\n\n');
}
const styles = { strong:'bold', emphasis:'italic', delete:'strikethrough', inlineCode:'code' };
function inline(node) {
  if (node.type === 'text') return node.value;
  if (node.type === 'break') return '\n';
  if (node.type === 'inlineCode') return { type:'code', text:node.value };
  const children = (node.children || []).map(inline);
  const text = children.length === 1 ? children[0] : children;
  if (styles[node.type]) return { type:styles[node.type], text };
  if (node.type === 'link') return { type:'url', text, url:safeLink(node.url) };
  if (node.type === 'textDirective' && ['u','spoiler'].includes(node.name))
    return { type:node.name === 'u' ? 'underline' : 'spoiler', text };
  if (node.type === 'image') fail('Изображение должно быть отдельным блоком');
  if (node.type === 'linkReference') fail('Используйте обычную ссылку с адресом');
  return text;
}
const asInline = nodes => {
  const result = nodes.map(inline);
  return result.length === 1 ? result[0] : result;
};
function blocks(node) {
  switch (node.type) {
    case 'root': return node.children.flatMap(blocks);
    case 'paragraph':
      if (node.children.length === 1 && node.children[0].type === 'image')
        return [{ type:'photo', photo:{ type:'photo', media:'asset:' + node.children[0].url.slice(6) }, assetId:node.children[0].url.slice(6), alt:node.children[0].alt || '' }];
      return [{ type:'paragraph', text:asInline(node.children) }];
    case 'heading': return [{ type:'heading', size:node.depth, text:asInline(node.children) }];
    case 'code': return [{ type:'pre', text:node.value }];
    case 'thematicBreak': return [{ type:'divider' }];
    case 'blockquote': return [{ type:'blockquote', blocks:node.children.flatMap(blocks) }];
    case 'containerDirective':
      if (node.name === 'expandable') return [{ type:'expandable_blockquote', blocks:node.children.flatMap(blocks) }];
      fail('Директива должна быть внутри абзаца');
    case 'list': return [{ type:'list', items:node.children.map((item, i) => ({
      blocks:item.children.flatMap(blocks), ...(typeof item.checked === 'boolean' ? {has_checkbox:true,is_checked:item.checked} : {}),
      ...(node.ordered ? {type:'1', value:(node.start || 1) + i} : {})
    })) }];
    case 'table': return [{ type:'table', cells:node.children.map((row, i) => row.children.map((cell, j) => ({
      text:asInline(cell.children), ...(i === 0 ? {is_header:true} : {}), ...(node.align?.[j] ? {align:node.align[j]} : {})
    }))) }];
    case 'definition': return [];
    default: fail('Неподдерживаемый блок: ' + node.type);
  }
}
function flatten(value, output) {
  if (typeof value === 'string') { output.text += value; return; }
  if (Array.isArray(value)) { value.forEach(v => flatten(v, output)); return; }
  if (!value) return;
  const offset = output.text.length;
  flatten(value.text, output);
  const length = output.text.length - offset;
  if (length) output.entities.push({ type:value.type === 'url' ? 'text_link' : value.type, offset, length,
    ...(value.type === 'url' ? {url:value.url} : {}) });
}
function detectTelegramEntities(output) {
  const patterns=[
    ['url',/https?:\/\/[^\s<>]+/gu],
    ['email',/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/gu],
    ['hashtag',/(?<![\p{L}\p{N}_])#[\p{L}\p{N}_]+/gu],
    ['mention',/(?<![\w@])@[A-Za-z0-9_]{5,32}\b/gu]
  ];
  for(const [type,pattern] of patterns)for(const match of output.text.matchAll(pattern)){
    const value=type==='url'?match[0].replace(/[.,!?;:]+$/,''):match[0];
    const offset=match.index,length=value.length;
    if(!length||output.entities.some(e=>offset<e.offset+e.length&&e.offset<offset+length&&
      ['code','pre','text_link','url','email','hashtag','mention'].includes(e.type)))continue;
    output.entities.push({type,offset,length});
  }
  output.entities.sort((a,b)=>a.offset-b.offset||b.length-a.length);
}
export function compileDocument(doc, target = '') {
  validateDocument(doc);
  const variant=targetVariant(doc,target);
  const blockDocument=variant ? variant.blockDocument : doc.blockDocument;
  const structured=blockDocument?compileBlocks(blockDocument):null;
  const footer=blockDocument&&(variant?.includeFooter??doc.includeFooter)!==false
    ?[doc.hashtags,doc.signature].filter(x=>x?.trim()).join('\n\n'):'';
  const richBlocks = structured
    ? [...structured.blocks,...(footer?blocks(parseMarkdown(footer)):[])]
    : blocks(parseMarkdown(documentText(doc, target)));
  const simpleInline=v=>typeof v==='string'||Array.isArray(v)&&v.every(simpleInline)||
    !!v&&['bold','italic','underline','strikethrough','code','spoiler','url'].includes(v.type)&&simpleInline(v.text);
  const simple = richBlocks.every(b => b.type === 'paragraph'&&simpleInline(b.text));
  const output = {text:'', entities:[]};
  if (simple) richBlocks.forEach((b, i) => { if (i) output.text += '\n\n'; flatten(b.text, output); });
  const blockErrors=[...(structured?.errors||[])];
  const errors=[...new Set(blockErrors.map(x=>x.message))];
  function report(message,block){
    if(!errors.includes(message))errors.push(message);
    const blockId=structured?.sourceIds.get(block);
    if(blockId&&!blockErrors.some(issue=>issue.blockId===blockId&&issue.message===message)){
      blockErrors.push({blockId,message});
    }
  }
  if(simple&&output.text.length<=4096){
    for(let i=0;i<output.entities.length;i++)for(let j=i+1;j<output.entities.length;j++){
      const a=output.entities[i],b=output.entities[j];
      if(a.offset>=b.offset+b.length||b.offset>=a.offset+a.length)continue;
      if(['code','pre'].includes(a.type)||['code','pre'].includes(b.type)||
        (a.type==='text_link'&&b.type==='text_link'))
        errors.push('Telegram не поддерживает такое вложение форматирования. Разделите выделения.');
    }
    detectTelegramEntities(output);
  }
  if ((!richBlocks.length || simple&&!output.text.trim()) && doc.cover.mode === 'none') errors.push('Добавьте текст или обложку');
  const assetIds=[],assetSources=new Map();
  function walk(b){
    for(const id of [b.assetId,b.audioCoverId].filter(Boolean)){
      assetIds.push(id);
      const blockId=structured?.sourceIds.get(b);
      if(blockId){
        if(!assetSources.has(id))assetSources.set(id,new Set());
        assetSources.get(id).add(blockId);
      }
    }
    b.blocks?.forEach(walk);
    b.items?.forEach(item=>item.blocks?.forEach(walk));
  }
  richBlocks.forEach(walk);
  const cover = doc.cover.mode !== 'none';
  let method = simple && (cover ? output.text.length <= 1024 : output.text.length <= 4096) ? (cover ? 'sendPhoto' : 'sendMessage') : 'sendRichMessage';
  let album;
  const albums=[];
  const findAlbums=b=>{if(b.type==='album')albums.push(b);(b.blocks||[]).forEach(findAlbums);(b.items||[]).forEach(i=>i.blocks.forEach(findAlbums));};
  richBlocks.forEach(findAlbums);
  if(albums.length){
    method='sendMediaGroup';
    const group=albums[0],tail=richBlocks.slice(1);
    if(albums.length!==1||richBlocks[0]!==group||tail.some(b=>!['paragraph','footer'].includes(b.type))||cover||doc.buttons.length)
      for(const album of albums)report('Галерея отправляется отдельным альбомом. Уберите другие блоки, обложку и кнопки или выберите коллаж или слайд-шоу.',album);
    for(const album of albums)if(album.blocks.length<2||album.blocks.length>10||album.blocks.some(b=>!['photo','video'].includes(b.type)))
      report('Для альбома нужны 2–10 фото или видео.',album);
    const captions=[group.caption?.text,...tail.map(b=>b.text)].filter(Boolean);
    album=group.blocks.map((b,i)=>{
      const parts=[b.caption?.text,...(i===0?captions:[])].filter(Boolean),out={text:'',entities:[]};
      if(parts.some(x=>!simpleInline(x)))report('В подписи альбома доступно обычное текстовое форматирование.',i===0?group:b);
      else parts.forEach((v,j)=>{if(j)out.text+='\n\n';flatten(v,out);});
      if(out.text.length>1024)report('Подпись элемента альбома превышает 1024 символа.',i===0?group:b);
      return {type:b.type,assetId:b.assetId,caption:out.text,entities:out.entities,spoiler:!!b[b.type]?.has_spoiler};
    });
  }
  if (cover && !doc.cover.assetId) errors.push('Подготовьте обложку');
  if (method === 'sendRichMessage' && cover) {
    const photo={type:'photo', assetId:doc.cover.assetId, photo:{type:'photo',media:'asset:' + doc.cover.assetId,
      ...(doc.cover.spoiler?{has_spoiler:true}:{})}};
    if(doc.cover.below) richBlocks.push(photo); else richBlocks.unshift(photo);
  }
  if (method === 'sendRichMessage') {
    let count=0,media=0,characters=0,tooDeep=false;
    const measureText=(v,depth=0)=>{
      if(depth>16)tooDeep=true;
      if(typeof v==='string')characters+=[...v].length;
      else if(Array.isArray(v))v.forEach(x=>measureText(x,depth+1));
      else if(v)measureText(v.text,depth+1);
    };
    const measure=(b,depth=0)=>{
      count++;if(depth>16)tooDeep=true;
      if(b.type==='photo')media++;
      if(b.text)measureText(b.text,depth);
      if(b.cells){count+=b.cells.length;if(b.cells.some(r=>r.length>20))errors.push('В таблице Telegram допускается до 20 столбцов');b.cells.flat().forEach(c=>measureText(c.text,depth));}
      (b.blocks||[]).forEach(x=>measure(x,depth+1));
      (b.items||[]).forEach(i=>{count++;i.blocks.forEach(x=>measure(x,depth+1));});
    };
    richBlocks.forEach(b=>measure(b));
    if(characters>32768||count>500||media>50||tooDeep)errors.push('Пост превышает ограничения Telegram Rich Messages');
  }
  return { method, text:output.text, entities:output.entities, blocks:richBlocks, assetIds, ...(album?{album}:{}), errors,
    blockErrors,assetBlocks:Object.fromEntries([...assetSources].map(([id,blocks])=>[id,[...blocks]])),
    warnings:method === 'sendRichMessage' ? ['Публикация в формате Rich Message'] : [] };
}
export function telegramRichBlocks(blocks, resolveAsset) {
  return blocks.map(b => {
    if (['photo','video','animation','audio','document'].includes(b.type) && b[b.type]) {
      const {assetId,audioCoverId,filename,byteSize,...rest}=b;
      return {...rest,[b.type]:{...b[b.type],media:resolveAsset(assetId),...(audioCoverId?{thumbnail:resolveAsset(audioCoverId,{thumbnail:true})}:{})}};
    }
    if (b.type === 'photo') return {type:'photo',photo:{type:'photo',media:resolveAsset(b.assetId)}};
    if (b.blocks) return {...b, blocks:telegramRichBlocks(b.blocks,resolveAsset)};
    if (b.items) return {...b, items:b.items.map(i=>({...i,blocks:telegramRichBlocks(i.blocks,resolveAsset)}))};
    return b;
  });
}
export function plainBlocks(blocks) {
  const notes=new Map();
  function collectText(v){
    if(Array.isArray(v)){v.forEach(collectText);return;}
    if(!v||typeof v!=='object')return;
    if(v.type==='reference_link')notes.set(v.reference_name,String(v.text));
    if(v.text)collectText(v.text);
  }
  function collect(b){
    for(const key of ['text','summary','credit'])collectText(b[key]);
    collectText(b.caption?.text);
    (b.cells||[]).flat().forEach(c=>collectText(c.text));
    (b.blocks||[]).forEach(collect);
    (b.items||[]).forEach(i=>(i.blocks||[]).forEach(collect));
  }
  blocks.forEach(collect);
  function date(v){
    const d=new Date(v.unix_time*1000);
    if(!Number.isFinite(d.getTime()))return String(v.text||'');
    const fmt=v.date_time_format||'dT', options={timeZone:'UTC'};
    if(fmt.includes('w'))options.weekday='long';
    if(fmt.includes('d')||fmt.includes('D')||fmt==='r'||fmt===''){options.day='numeric';options.month='long';options.year='numeric';}
    if(fmt.includes('t')||fmt.includes('T')||fmt==='r'){options.hour='2-digit';options.minute='2-digit';options.hourCycle='h23';}
    return new Intl.DateTimeFormat('ru-RU',options).format(d)+' UTC';
  }
  function text(v) {
    if(typeof v==='string')return v;
    if(Array.isArray(v))return v.map(text).join('');
    if(!v)return '';
    if(v.type==='button')return [text(v.button?.text),v.button?.url].filter(Boolean).join(' — ');
    if(v.type==='custom_emoji')return v.alternative_text||'';
    if(v.type==='date_time')return date(v);
    if(v.type==='mathematical_expression')return v.expression||'';
    if(v.type==='reference_link')return '['+text(v.text)+']';
    if(v.type==='reference')return (notes.has(v.name)?'['+notes.get(v.name)+'] ':'')+text(v.text);
    const label=text(v.text);
    return v.type==='url'&&label!==v.url?label+' ('+v.url+')':label;
  }
  function block(b) {
    const caption=text(b.caption?.text??b.caption),credit=text(b.credit??b.caption?.credit);
    if(b.type==='buttons')return (b.buttons||[]).map(x=>[text(x.text),x.url].filter(Boolean).join(' — ')).join('\n');
    if(b.type==='mathematical_expression')return b.expression||'';
    if(b.type==='map'){
      const {latitude,longitude}=b.location||{};
      const link=Number.isFinite(latitude)&&Number.isFinite(longitude)?'https://www.openstreetmap.org/?mlat='+latitude+'&mlon='+longitude+'#map='+b.zoom+'/'+latitude+'/'+longitude:'';
      return [caption,link].filter(Boolean).join('\n');
    }
    if(b.blocks)return [text(b.summary),...b.blocks.map(block),caption,credit].filter(Boolean).join('\n');
    if(b.items)return b.items.map(i=>(i.value?i.value+'. ':'• ')+i.blocks.map(block).join('\n')).join('\n');
    if(b.cells)return [b.cells.map(r=>r.map(c=>text(c.text)).join(' | ')).join('\n'),caption].filter(Boolean).join('\n');
    if(b.text)return [text(b.text),credit].filter(Boolean).join('\n');
    return [caption,credit].filter(Boolean).join('\n');
  }
  return blocks.map(block).filter(Boolean).join('\n\n');
}
