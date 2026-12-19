import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyDocument, compileDocument, documentText, useMainPostText } from '../lib/post-document.mjs';
import { importMarkdown, plainInline } from '../lib/post-blocks.mjs';
import { materializePostSignature, expandPostTemplate } from '../lib/post-inline-signature.mjs';

test('Legacy signature and hashtags become editable paragraphs once per enabled version', () => {
  const original = {...emptyDocument(), markdown:'**Новость**\n\nТекст',
    blockDocument:importMarkdown('**Новость**\n\nТекст'), hashtags:'#faber_технологии',
    signature:'ой, да куда мы лезем…\n[tg](https://t.me/faberlabteam) | faberlab@inbox.ru',
    variants:{threads:{markdown:'Коротко',includeFooter:false},telegram:{markdown:'Другая версия'}}};
  const result=materializePostSignature(original);
  assert.equal(original.hashtags,'#faber_технологии');
  assert.equal(result.hashtags,'');assert.equal(result.signature,'');
  assert.equal(result.includeFooter,false);
  assert.equal(result.variants.threads.markdown,'Коротко');
  assert.ok(result.blockDocument.blocks.some(b=>plainInline(b.text)==='#faber_технологии'));
  assert.ok(result.variants.telegram.blockDocument.blocks.some(b=>plainInline(b.text)==='#faber_технологии'));
  assert.equal(compileDocument(result).text,compileDocument(original).text);
  assert.equal(compileDocument(result,'threads').text,compileDocument(original,'threads').text);
  assert.equal(compileDocument(result,'telegram').text,compileDocument(original,'telegram').text);
  assert.deepEqual(materializePostSignature(result),result);
  assert.match(documentText(result),/faberlab/);
});

test('Legacy post template fields are expanded in place', () => {
  const result=expandPostTemplate({process:'post',format:'{title}\n\n{hashtags}\n\n{signature}',
    hashtags:'#тест',signature:'[tg](https://t.me/faberlabteam)'});
  assert.equal(result.format,'{title}\n\n#тест\n\n[tg](https://t.me/faberlabteam)');
  assert.equal(result.hashtags,'');assert.equal(result.signature,'');
  const email={process:'email',signature:'Подпись'};
  assert.deepEqual(expandPostTemplate(email),email);
});

test('Unsupported old markup remains available in source mode', () => {
  const result=materializePostSignature({...emptyDocument(),markdown:'<unknown>Текст</unknown>',signature:'Подпись'});
  assert.match(result.markdown,/<unknown>Текст<\/unknown>/);
  assert.match(result.markdown,/Подпись/);
  assert.equal(result.blockDocument,undefined);
});

test('single text is used on every destination without changing older revisions',()=>{
  const legacy={...emptyDocument(),markdown:'Основной текст',variants:{
    threads:{markdown:'Текст Threads'},'telegram:-1001':{markdown:'Текст канала'}
  }};
  const current=useMainPostText(legacy);
  for(const [target,previous] of [['threads','Текст Threads'],['telegram:-1001','Текст канала']]){
    assert.equal(compileDocument(current,target).text,'Основной текст');
    assert.equal(documentText(current,target),'Основной текст');
    assert.equal(compileDocument(legacy,target).text,previous);
  }
  assert.deepEqual(current.variants,legacy.variants);
});
