import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {initializeDot,createTask,claimTask,submitTask,notifyReview,taskById} from '../lib/dot.mjs';
import {handleDotTelegram} from '../lib/dot-telegram.mjs';
import {clientCard,textChunks} from '../lib/client-card.mjs';
test('Telegram client review supports full preview, edits and saving without sending',async()=>{
 const engine=new PGlite(), oldFetch=globalThis.fetch;
 const query=async(sql,args)=>{const r=await engine.query(sql,args);return {...r,rowCount:r.rows.length||r.affectedRows||0};};
 const db={query,connect:async()=>({query,release(){}})},calls=[];
 let messageId=100;
 globalThis.fetch=async(url,options)=>{
  const payload=JSON.parse(options.body);const method=url.split('/').at(-1);
  calls.push({method,payload,id:messageId});
  return Response.json({ok:true,result:{message_id:messageId++}});
 };
 process.env.TELEGRAM_BOT_TOKEN='fake';process.env.EDITOR_CHAT_ID='-100123';
 process.env.ALLOWED_USER_IDS='11';
 const callback=(data)=>handleDotTelegram(db,{callback_query:{id:'cb',from:{id:11},message:{chat:{id:-100123},message_id:50,message_thread_id:22,is_topic_message:true},data}});
 try{
  await engine.exec(await readFile(new URL('../db/dot.sql',import.meta.url),'utf8'));
  await engine.exec('CREATE TABLE editor_topics(chat_id bigint PRIMARY KEY,topic_id bigint)');
  await db.query('INSERT INTO editor_topics VALUES (-100123,22)');
  await initializeDot(db);
  const id=await createTask(db,'00000000-0000-4000-8000-000000000002',{});
  const claim=await claimTask(db,id,'dot');
  const result={company_name:'Компания',website:'https://example.com',analysis:'Неудобная форма заявки. '.repeat(10),source_urls:['https://example.com'],service_proposal:'Улучшить сайт',email_subject:'Идея',email_body:'Здравствуйте! '+ 'Полный текст письма. '.repeat(185),contact_email:'client@example.com'};
  let row=await submitTask(db,id,'dot',claim.attempt,result);
  await notifyReview(row,db);
  const messages=calls.filter(c=>c.method==='sendMessage');
  assert.ok(messages.length>1);
  assert.ok(messages.every(c=>c.payload.text.length<=4096&&c.payload.message_thread_id===22));
  const joined=messages.map(c=>c.payload.text).join('\n');
  for(const field of ['Компания','https://example.com','Неудобная форма заявки','client@example.com','Идея']) assert.ok(joined.includes(field));
  assert.ok(joined.includes(result.email_body.slice(-80)));
  assert.ok(messages.at(-1).payload.reply_markup.inline_keyboard.flat().some(b=>b.text==='Оставить черновиком'));
  await callback('dt:field:'+id+':'+row.revision+':recipient');
  const prompt=calls.filter(c=>c.method==='sendMessage').at(-1);
  await handleDotTelegram(db,{message:{from:{id:11},chat:{id:-100123},reply_to_message:{message_id:prompt.id},text:'new@example.com'}});
  row=await taskById(db,id);
  assert.equal(row.settings.recipient,'new@example.com');
  for(const [field,value] of [['email_subject','Новая тема'],['email_body','Исправленное письмо с подписью']]){
   await callback('dt:field:'+id+':'+row.revision+':'+field);
   const editPrompt=calls.filter(c=>c.method==='sendMessage').at(-1);
   await handleDotTelegram(db,{message:{from:{id:11},chat:{id:-100123},reply_to_message:{message_id:editPrompt.id},text:value}});
   row=await taskById(db,id);
  }
  const preview=clientCard(row);
  assert.ok(preview.includes('Новая тема'));
  assert.ok(preview.includes('Исправленное письмо с подписью'));
  assert.ok(!preview.includes('Команда Faber Lab'));
  const revision=row.revision;
  await callback('dt:draft:'+id+':'+revision);
  row=await taskById(db,id);
  assert.equal(row.status,'review');assert.equal(row.delivery,'draft');
  assert.equal(row.result.company_name,'Компания');
  await callback('dt:send:'+id+':'+revision);
  assert.equal((await db.query('SELECT count(*) FROM dot_publications')).rows[0].count,0);
  assert.ok(calls.at(-1).payload.text.includes('изменилась'));
 }finally{globalThis.fetch=oldFetch;await engine.close();}
});
test('long text splitting preserves content and valid surrogate pairs',()=>{
 const text='😀'.repeat(5000);
 const parts=textChunks(text);
 assert.equal(parts.join(''),text);
 assert.ok(parts.every(s=>s.length<=4000&&!/[\uD800-\uDBFF]$/.test(s)));
});

