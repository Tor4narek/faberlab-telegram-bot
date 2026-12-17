import test from 'node:test';
import assert from 'node:assert/strict';
import { catalog, createBlock, importMarkdown, exportMarkdown, validateBlocks, compileBlocks, cloneBlock, numberFootnotes, mapEmbedUrl } from '../lib/post-blocks.mjs';
import { emptyDocument, compileDocument, telegramRichBlocks, validateDocument, plainBlocks } from '../lib/post-document.mjs';

const asset='11111111-1111-4111-8111-111111111111';
test('Every block survives source round-trip with stable IDs',()=>{
  for(const entry of catalog){
    const b=createBlock(entry.key);
    if(b.assetId!==undefined)b.assetId=asset;
    if(b.type==='heading'||b.type==='paragraph'){
      if(typeof b.text==='string')b.text={type:'bold',text:'Текст 😀'};
    }
    if(b.type==='table')b.rows[1][1].text={type:'spoiler',text:'Секрет'};
    if(b.type==='details'||b.type==='blockquote'||b.type==='expandable_blockquote')b.children[0].text='Внутри';
    if(['gallery','collage','slideshow'].includes(b.type))b.children.push({...createBlock('photo'),assetId:asset,caption:'Фото'});
    const doc={version:2,blocks:[b]};
    assert.deepEqual(importMarkdown(exportMarkdown(doc)),doc,entry.key);
    const compiled=compileBlocks(doc);assert.ok(Array.isArray(compiled.blocks),entry.key);
    const copy=cloneBlock(b);assert.notEqual(copy.id,b.id);validateBlocks({version:2,blocks:[copy]});
  }
});
test('Nested content compiles to Telegram types and preserves media and formatting',()=>{
  const heading={...createBlock('heading2'),text:'Раздел'};
  const link={...createBlock('paragraph'),text:[{type:'anchor_link',text:'К разделу',anchor_name:heading.id},' ',
    {type:'custom_emoji',custom_emoji_id:'12345',alternative_text:'✨'}]};
  const group={...createBlock('collage'),children:[{...createBlock('photo'),assetId:asset,caption:{type:'italic',text:'Фото'}}]};
  const doc={...emptyDocument(),blockDocument:{version:2,blocks:[heading,link,group]},markdown:exportMarkdown({version:2,blocks:[heading,link,group]})};
  const plan=compileDocument(doc);assert.equal(plan.method,'sendRichMessage');assert.deepEqual(plan.errors,[]);
  assert.deepEqual(plan.assetIds,[asset]);
  const blocks=telegramRichBlocks(plan.blocks,()=> 'attach://photo');
  assert.equal(blocks[0].type,'anchor');assert.equal(blocks[0].name,heading.id);
  assert.equal(blocks[3].blocks[0].photo.media,'attach://photo');
  assert.deepEqual(blocks[3].blocks[0].caption.text,{type:'italic',text:'Фото'});
});
test('Markdown preserves literal code and ordered children of lists',()=>{
  const source='# <u>Раздел</u>\n\n`<u>буквально</u>`\n\n- Пункт\n\n  > Цитата\n\n  - Подпункт\n\n  Абзац\n\n[Ссылка][demo]\n\n[demo]: https://example.com/';
  const doc=importMarkdown(source);
  assert.deepEqual(doc.blocks[0].text,{type:'underline',text:'Раздел'});
  assert.deepEqual(doc.blocks[1].text,{type:'code',text:'<u>буквально</u>'});
  assert.deepEqual(doc.blocks[2].items[0].children.map(b=>b.type),['blockquote','list','paragraph']);
  assert.equal(doc.blocks[3].text.url,'https://example.com/');
  assert.deepEqual(importMarkdown(exportMarkdown(doc)),doc);
  assert.throws(()=>importMarkdown('Вводная.\n\n<img src="invalid">'),/Строка 3/);
});
test('Document metadata survives Markdown and stays out of Telegram payloads',()=>{
  const file={...createBlock('document'),assetId:asset,filename:'Материалы.pdf',byteSize:7200};
  const doc={version:2,blocks:[file]};
  assert.deepEqual(importMarkdown(exportMarkdown(doc)),doc);
  const [block]=compileBlocks(doc).blocks;
  assert.equal(block.filename,file.filename);
  assert.equal(block.byteSize,file.byteSize);
  const [wire]=telegramRichBlocks([block],()=> 'attach://document');
  assert.deepEqual(wire,{type:'document',document:{type:'document',media:'attach://document'}});
});
test('Publication plan attributes album limits and shared attachments to their source blocks',()=>{
  const first={...createBlock('photo'),assetId:asset};
  const second={...createBlock('photo'),assetId:asset};
  const gallery={...createBlock('gallery'),children:[first]};
  const blockDocument={version:2,blocks:[gallery,second]};
  const plan=compileDocument({...emptyDocument(),blockDocument});
  assert.deepEqual(plan.assetBlocks[asset],[first.id,second.id]);
  assert.ok(plan.blockErrors.some(issue=>issue.blockId===gallery.id&&/2–10/.test(issue.message)));
  assert.ok(plan.blockErrors.some(issue=>issue.blockId===gallery.id&&/отдельным альбомом/.test(issue.message)));
});
test('Reject unsafe or malformed documents and report dangling references',()=>{
  assert.throws(()=>importMarkdown('<script>alert(1)</script>'));
  assert.throws(()=>importMarkdown('[bad](javascript:alert(1))'));
  const b={...createBlock('paragraph'),text:{type:'url',text:'bad',url:'javascript:alert(1)'}};
  assert.throws(()=>validateBlocks({version:2,blocks:[b]}));
  const table={...createBlock('table'),rows:[]};assert.throws(()=>validateBlocks({version:2,blocks:[table]}));
  const ref={...createBlock('paragraph'),text:{type:'anchor_link',text:'Раздел',anchor_name:'missing'}};
  assert.match(compileBlocks({version:2,blocks:[ref]}).errors[0].message,/удалён/);
  assert.throws(()=>validateBlocks({version:2,blocks:[ref,ref]}));
  assert.ok(compileDocument({...emptyDocument(),blockDocument:{version:2,blocks:[createBlock('paragraph')]}}).errors.length);
  assert.throws(()=>validateDocument({...emptyDocument(),variants:{telegram:{markdown:'',blockDocument:{version:2,blocks:[b]}}}}));
});
test('Footnotes follow document order after moving blocks and retain their targets',()=>{
  const first={...createBlock('paragraph'),text:{type:'reference_link',text:'7',reference_name:'note-a',auto_number:true}};
  const second={...createBlock('paragraph'),text:{type:'reference_link',text:'2',reference_name:'note-b',auto_number:true}};
  const notes=[{id:crypto.randomUUID(),type:'reference',name:'note-a',text:'Первая'},
    {id:crypto.randomUUID(),type:'reference',name:'note-b',text:'Вторая'}];
  const doc=numberFootnotes({version:2,blocks:[second,first,...notes]});
  assert.equal(doc.blocks[0].text.text,'1');assert.equal(doc.blocks[1].text.text,'2');
  const plan=compileBlocks(doc);assert.deepEqual(plan.errors,[]);
  assert.deepEqual(plan.blocks[0].text,{type:'reference_link',text:'1',reference_name:'note-b'});
  assert.equal(second.text.text,'2','normalization must not mutate the source');
});

test('Duplicating a subtree remaps its own anchors and notes while preserving external links',()=>{
  const anchor={id:crypto.randomUUID(),type:'anchor',name:'named_section'};
  const note={id:crypto.randomUUID(),type:'reference',name:'named_note',text:'Сноска'};
  const paragraph={...createBlock('paragraph'),text:[
    {type:'anchor_link',text:'Раздел',anchor_name:'named_section'},' ',
    {type:'reference_link',text:'1',reference_name:'named_note',auto_number:true},' ',
    {type:'anchor_link',text:'Другой раздел',anchor_name:'external_section'}
  ]};
  const group={...createBlock('details'),children:[anchor,note,paragraph]};
  const cloned=cloneBlock(group);
  const [a,n,p]=cloned.children;
  assert.notEqual(a.name,anchor.name);assert.notEqual(n.name,note.name);
  assert.equal(p.text[0].anchor_name,a.name);
  assert.equal(p.text[2].reference_name,n.name);
  assert.equal(p.text[4].anchor_name,'external_section');
  assert.equal(paragraph.text[0].anchor_name,'named_section');
  validateBlocks({version:2,blocks:[group,cloned]});
});

test('Text previews preserve meaningful rich content and links',()=>{
  const paragraph={...createBlock('paragraph'),text:[
    {type:'button',button:{text:'Демо',url:'https://example.com/'}},' ',
    {type:'custom_emoji',custom_emoji_id:'12345',alternative_text:'✨'},' ',
    {type:'date_time',text:'Дата',unix_time:1767225600,date_time_format:'dT'},' ',
    {type:'mathematical_expression',expression:'x^2'},' ',
    {type:'reference_link',text:'1',reference_name:'note-a'}
  ]};
  const note={id:crypto.randomUUID(),type:'reference',name:'note-a',text:'Источник'};
  const buttons={...createBlock('buttons'),buttons:[{text:'Сайт',url:'https://example.com/'}]};
  const details={...createBlock('details'),summary:'Подробности',children:[paragraph,note,buttons]};
  const plan=compileBlocks({version:2,blocks:[details]});
  assert.deepEqual(plan.errors,[]);
  const result=plainBlocks(plan.blocks);
  for(const fragment of ['Подробности','Демо — https://example.com/','✨','UTC','x^2','[1]','Источник','Сайт — https://example.com/'])
    assert.ok(result.includes(fragment),fragment);
});
test('Map preview validates coordinates and section anchors compile to native blocks',()=>{
  assert.equal(mapEmbedUrl({latitude:91,longitude:0,zoom:12}),null);
  assert.equal(mapEmbedUrl({latitude:0,longitude:0,zoom:25}),null);
  const map=new URL(mapEmbedUrl({latitude:55.75,longitude:37.62,zoom:12}));
  assert.equal(map.searchParams.get('marker'),'55.75,37.62');
  const anchor={id:crypto.randomUUID(),type:'anchor',name:'section_1',label:'Раздел'};
  const link={...createBlock('paragraph'),text:{type:'anchor_link',text:'К разделу',anchor_name:'section_1'}};
  const plan=compileBlocks({version:2,blocks:[anchor,link]});
  assert.deepEqual(plan.errors,[]);assert.deepEqual(plan.blocks[0],{type:'anchor',name:'section_1'});
  assert.throws(()=>validateBlocks({version:2,blocks:[{...anchor,name:'bad name'}]}));
});
