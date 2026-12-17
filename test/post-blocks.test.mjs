import test from 'node:test';
import assert from 'node:assert/strict';
import { catalog, createBlock, importMarkdown, exportMarkdown, validateBlocks, compileBlocks, cloneBlock } from '../lib/post-blocks.mjs';
import { emptyDocument, compileDocument, telegramRichBlocks, validateDocument } from '../lib/post-document.mjs';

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
