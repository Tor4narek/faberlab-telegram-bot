import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';
import {initializeDot,createTask,claimTask,submitTask,notifyReview,deliver} from '../lib/dot.mjs';
import {handleDotTelegram} from '../lib/dot-telegram.mjs';
import {textChunks} from '../lib/client-card.mjs';

test('Telegram ведёт к карточке лида и не отправляет письмо',async()=>{
 const engine=new PGlite(),oldFetch=globalThis.fetch;
 const query=async(sql,args)=>{const r=await engine.query(sql,args);return {...r,rowCount:r.rows.length||r.affectedRows||0};};
 const db={query,connect:async()=>({query,release(){}})},calls=[];
 globalThis.fetch=async(url,options)=>{calls.push(JSON.parse(options.body));return Response.json({ok:true,result:{message_id:1}});};
 process.env.EDITOR_LEADS_TOPIC_ID='80';process.env.TELEGRAM_BOT_TOKEN='fake';process.env.EDITOR_CHAT_ID='-100123';process.env.ALLOWED_USER_IDS='11';
 try{
  for(const file of ['dot.sql','workspace-leads.sql'])await engine.exec(await readFile(new URL('../db/'+file,import.meta.url),'utf8'));
  await initializeDot(db);
  await engine.exec('CREATE TABLE editor_topics(chat_id bigint PRIMARY KEY,topic_id bigint)');
  const id=await createTask(db,'00000000-0000-4000-8000-000000000002',{});
  const claim=await claimTask(db,id,'dot');
  const row=await submitTask(db,id,'dot',claim.attempt,{company_name:'Компания',website:'https://example.com',analysis:'Наблюдение',source_urls:['https://example.com'],service_proposal:'Сайт',email_subject:'Идея',email_body:'Здравствуйте'});
  await notifyReview(row,db);
  assert.match(calls.at(-1).reply_markup.inline_keyboard[0][0].url,/workspace=leads/);
  assert.equal(calls.at(-1).message_thread_id,80);
  assert.equal(calls.at(-1).reply_markup.inline_keyboard[0][1].text,'Добавить клиента');
  await assert.rejects(deliver(db,id,row.revision));
  await handleDotTelegram(db,{callback_query:{id:'cb',from:{id:11},message:{chat:{id:-100123}},data:'dt:send:'+id+':'+row.revision}});
  assert.equal((await db.query('SELECT count(*) FROM dot_publications')).rows[0].count,0);
 }finally{globalThis.fetch=oldFetch;await engine.close();}
});
test('Разбиение сохраняет текст и пары Unicode',()=>{
 const text='😀'.repeat(5000),parts=textChunks(text);
 assert.equal(parts.join(''),text);
 assert.ok(parts.every(s=>s.length<=4000&&!/[\uD800-\uDBFF]$/.test(s)));
});

