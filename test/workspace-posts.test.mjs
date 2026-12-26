import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import sharp from 'sharp';
import { emptyDocument, compileDocument, parseMarkdown, plainBlocks } from '../lib/post-document.mjs';
import { adapters, platformOf, listDestinations } from '../lib/publish-adapters.mjs';
import { createPost, updatePost, getPost, listPosts, syncSource, syncAllSources, storeMedia, hydrateCover, removePost } from '../lib/workspace-posts.mjs';
import { previewPost, publishPost } from '../lib/publishing.mjs';
import { saveSchedule, runSchedule } from '../lib/workspace-schedules.mjs';
import { operateMessage } from '../lib/workspace-messages.mjs';
import { requestPostCover, prepareWorkspaceCover } from '../lib/workspace-cover.mjs';
import { processWorkspaceEvent } from '../lib/workspace-events.mjs';
import { initializeDot, createTask, claimTask, submitTask, saveReview } from '../lib/dot.mjs';

test('Markdown compiles to Telegram entities and rich blocks without executing HTML',()=>{
  const doc={...emptyDocument(),markdown:'**Привет 😀** и [ссылка](https://example.com)\n\n:spoiler[секрет] :u[текст]'};
  const p=compileDocument(doc);
  assert.equal(p.method,'sendMessage'); assert.equal(p.text,'Привет 😀 и ссылка\n\nсекрет текст');
  assert.deepEqual(p.entities.find(e=>e.type==='bold'),{type:'bold',offset:0,length:9});
  assert.ok(p.entities.some(e=>e.type==='text_link'&&e.url==='https://example.com/'));
  assert.ok(p.entities.some(e=>e.type==='spoiler'));
  const tags=compileDocument({...emptyDocument(),markdown:'**Привет 😀** #faber_технологии https://example.com'});
  assert.ok(tags.entities.some(e=>e.type==='hashtag'&&tags.text.slice(e.offset,e.offset+e.length)==='#faber_технологии'));
  assert.ok(tags.entities.some(e=>e.type==='url'||e.type==='text_link'&&e.url==='https://example.com/'));
  const rich=compileDocument({...emptyDocument(),markdown:'# Заголовок\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n:::expandable\nЦитата\n:::'});
  assert.equal(rich.method,'sendRichMessage');
  assert.deepEqual(rich.blocks.map(b=>b.type),['heading','table','expandable_blockquote']);
  assert.throws(()=>parseMarkdown('<script>alert(1)</script>'));
  assert.throws(()=>parseMarkdown('[x](javascript:alert(1))'));
  assert.throws(()=>parseMarkdown('![x](https://example.com/x.png)'));
  assert.equal(compileDocument({...emptyDocument(),markdown:'x'.repeat(4097)}).method,'sendRichMessage');
  assert.equal(compileDocument({...emptyDocument(),markdown:'x'.repeat(4096)}).method,'sendMessage');
  const photo={...emptyDocument(),cover:{mode:'upload',assetId:'11111111-1111-4111-8111-111111111111'}};
  assert.equal(compileDocument({...photo,markdown:'x'.repeat(1024)}).method,'sendPhoto');
  assert.equal(compileDocument({...photo,markdown:'x'.repeat(1025)}).method,'sendRichMessage');
  assert.ok(compileDocument({...emptyDocument(),markdown:'**жирный \`код\`**'}).errors.length);
  assert.equal(plainBlocks(compileDocument({...emptyDocument(),markdown:'[Демо](https://example.com)'}).blocks),'Демо (https://example.com/)');
});
test('A publication adapter can be registered independently',async()=>{
  adapters.example={capabilities:{formats:['text']},listDestinations:async()=>[{id:'example:one',label:'Пример'}]};
  try{
    assert.equal(platformOf('example:one'),'example');
    const destinations=await listDestinations({query:async()=>({rows:[]})});
    assert.equal(destinations.find(d=>d.id==='example:one').platform,'example');
  }finally{delete adapters.example;}
});
test('Workspace imports Dot once, keeps edits, validates revisions and publishes once per target',async()=>{
  const engine=new PGlite();
  const query=async(sql,args)=>{const r=await engine.query(sql,args);return {...r,rowCount:r.rows.length||r.affectedRows||0};};
  const db={query,connect:async()=>({query,release(){}})};
  const original=globalThis.fetch;
  const calls=[];
  const photoRequests=[];
  process.env.TELEGRAM_BOT_TOKEN='test';
  globalThis.fetch=async(url,options)=>{
    const method=url.split('/').at(-1);calls.push(method);
    if(['sendPhoto','editMessageMedia'].includes(method))photoRequests.push({method,body:options.body});
    if(method==='getMe')return Response.json({ok:true,result:{id:123}});
    if(method==='getChatMember')return Response.json({ok:true,result:{status:'administrator',can_post_messages:true}});
    return Response.json({ok:true,result:{message_id:42}});
  };
  try {
    for(const file of ['schema','dot','workspace']) await engine.exec(await readFile(new URL('../db/'+file+'.sql',import.meta.url),'utf8'));
    await initializeDot(db);
    await db.query('INSERT INTO dot_channels(id,label) VALUES ($1,$2)',['-1001','Тест']);
    await db.query('INSERT INTO dot_channels(id,label) VALUES ($1,$2)',['-1002','Другой']);
    const manual=await createPost(db,{...emptyDocument(),markdown:'**Ручной**',target:'telegram:-1001'},'stable-key');
    assert.equal((await createPost(db,{...emptyDocument(),markdown:'**Ручной**',target:'telegram:-1001'},'stable-key')).id,manual.id);
    const summary=await listPosts(db,{summary:true,search:'Ручной'});
    assert.equal(summary.rows[0].document.markdown,'**Ручной**');
    assert.equal(summary.rows[0].id,manual.id);
    await assert.rejects(createPost(db,emptyDocument(),'stable-key'));
    const view=await previewPost(db,manual.id,1,'telegram:-1001');
    assert.equal(view.plan.entities[0].type,'bold');
    await publishPost(db,manual.id,1,view.target,view.planHash);
    await assert.rejects(publishPost(db,manual.id,1,view.target,view.planHash));
    assert.equal(calls.filter(x=>x==='sendMessage').length,1);
    const other=await previewPost(db,manual.id,1,'telegram:-1002');
    await publishPost(db,manual.id,1,other.target,other.planHash);
    assert.equal(calls.filter(x=>x==='sendMessage').length,2);
    const img=await sharp({create:{width:50,height:40,channels:3,background:'#ff0000'}}).png().toBuffer();
    const media=await storeMedia(db,img);
    assert.equal((await storeMedia(db,img)).id,media.id);
    const photo=await createPost(db,{...emptyDocument(),target:'telegram:-1001',markdown:'Подпись',
      cover:{mode:'upload',assetId:media.id,spoiler:true,below:true}});
    const photoPlan=await previewPost(db,photo.id,1,'telegram:-1001');
    assert.equal(photoPlan.plan.method,'sendPhoto');
    await publishPost(db,photo.id,1,photoPlan.target,photoPlan.planHash);
    assert.equal(photoRequests[0].method,'sendPhoto');
    assert.ok(photoRequests[0].body.get('photo') instanceof Blob);
    assert.equal(photoRequests[0].body.get('caption'),'Подпись');
    assert.equal(photoRequests[0].body.get('has_spoiler'),'true');
    assert.equal(photoRequests[0].body.get('show_caption_above_media'),'true');
    const changed=await updatePost(db,photo.id,1,{...photo.document,markdown:'Новая подпись',
      cover:{...photo.document.cover,spoiler:false}});
    await assert.rejects(updatePost(db,photo.id,1,photo.document));
    assert.equal(changed.revision,2);
    const {deliveries:[delivery]}=await previewPost(db,photo.id,2,'telegram:-1001');
    const update=await previewPost(db,photo.id,2,'telegram:-1001',{existingDelivery:delivery.id});
    await operateMessage(db,photo.id,delivery.id,{action:'update',revision:2,planHash:update.planHash});
    assert.equal(photoRequests[1].method,'editMessageMedia');
    const updatedPhoto=JSON.parse(photoRequests[1].body.get('media'));
    assert.equal(updatedPhoto.caption,'Новая подпись');
    assert.equal(updatedPhoto.has_spoiler,undefined);
    const missing={id:crypto.randomUUID(),type:'document',assetId:crypto.randomUUID(),caption:''};
    const absent=await createPost(db,{...emptyDocument(),blockDocument:{version:2,blocks:[missing]}});
    const missingPlan=await previewPost(db,absent.id,1,'telegram:-1001');
    assert.ok(missingPlan.plan.blockErrors.some(issue=>issue.blockId===missing.id&&/Файл не найден/.test(issue.message)));
    assert.ok(!JSON.stringify(missingPlan.plan.errors).includes(missing.assetId));
    const id=await createTask(db,'00000000-0000-4000-8000-000000000001',{});
    const claim=await claimTask(db,id,'dot');
    const result={tool_name:'Tool',title:'Тест',paragraphs:['Первый абзац'],source_url:'https://example.com/news',
      action_url:'https://example.com',action_label:'Демо',tool_url:'https://example.com',cover_title:'Тест',checked_at:'2026-12-17'};
    const row=await submitTask(db,id,'dot',claim.attempt,result);
    const post=await syncSource(db,'dot',id);
    assert.equal((await syncSource(db,'dot',id)).id,post.id);
    await syncAllSources(db);
    // A migrated Dot draft gets a cover request without a new Telegram notification.
    const coverRequest=(await db.query("SELECT id FROM workspace_events WHERE type='cover.requested'")).rows;
    assert.equal(coverRequest.length,1);
    const edited=await updatePost(db,post.id,post.revision,{...post.document,markdown:'Редакторский текст'});
    await saveReview(db,id,row.revision,{...result,title:'Новая версия'},row.settings);
    const synced=await syncSource(db,'dot',id);
    assert.equal(synced.document.markdown,'Редакторский текст');
    assert.ok(synced.suggested.markdown.includes('Новая версия'));
    assert.equal(synced.id,edited.id);
    await requestPostCover(db,synced);await requestPostCover(db,synced);
    assert.equal((await db.query("SELECT id FROM workspace_events WHERE type='cover.requested' AND payload->>'sourceRevision'=$1",[String(synced.source_revision)])).rows.length,1);
    await prepareWorkspaceCover(db,synced.id,synced.source_revision,{render:async()=>({png:img})});
    const covered=await getPost(db,synced.id);
    assert.equal(covered.document.markdown,'Редакторский текст');
    assert.equal(covered.document.cover.assetId,media.id);
    const ready=(await db.query("SELECT id FROM workspace_events WHERE type='cover.ready'")).rows[0];
    await processWorkspaceEvent(db,ready.id);
    assert.equal((await db.query('SELECT post_id FROM workspace_notifications WHERE post_id=$1',[synced.id])).rows.length,0);
    await syncAllSources(db);
    assert.equal((await listPosts(db,{limit:2})).rows.length,2);
    assert.equal((await getPost(db,manual.id)).id,manual.id);
    const unsafe=await createPost(db,{...emptyDocument(),markdown:'<script>alert(1)</script>',target:'telegram:-1001'});
    await assert.rejects(previewPost(db,unsafe.id,1,unsafe.document.target),/HTML/);
    const draft=await createPost(db,{...emptyDocument(),markdown:'Отложенный',target:'telegram:-1001'});
    const draftPlan=await previewPost(db,draft.id,draft.revision,draft.document.target);
    const scheduled=await saveSchedule(db,draft.id,{revision:draft.revision,target:draftPlan.target,
      planHash:draftPlan.planHash,runAt:new Date(Date.now()+60_000).toISOString()});
    await assert.rejects(removePost(db,draft.id,draft.revision+1),{status:409});
    await db.query("UPDATE workspace_schedules SET status='running' WHERE id=$1",[scheduled.id]);
    await assert.rejects(removePost(db,draft.id,draft.revision),{status:409});
    await db.query("UPDATE workspace_schedules SET status='scheduled' WHERE id=$1",[scheduled.id]);
    await removePost(db,draft.id,draft.revision);
    assert.equal((await db.query('SELECT status FROM workspace_schedules WHERE id=$1',[scheduled.id])).rows[0].status,'cancelled');
    assert.deepEqual(await runSchedule(db,scheduled.id,scheduled.generation),{skipped:true});
    await assert.rejects(previewPost(db,draft.id,draft.revision,draft.document.target),{status:404});
    await assert.rejects(updatePost(db,draft.id,draft.revision,draft.document),{status:404});

    await removePost(db,covered.id,covered.revision);
    assert.ok((await syncSource(db,'dot',id)).removed_at);
    await syncAllSources(db);
    const beforeRemoval=calls.length;
    await removePost(db,manual.id,manual.revision);
    assert.equal(calls.length,beforeRemoval,'Removal must not contact Telegram');
    assert.equal((await db.query("SELECT COUNT(*)::int AS count FROM workspace_deliveries WHERE post_id=$1 AND status='sent' AND deleted_at IS NULL",[manual.id])).rows[0].count,2);
    const listed=(await listPosts(db,{limit:30})).rows.map(row=>row.id);
    for(const removed of [draft.id,covered.id,manual.id])assert.ok(!listed.includes(removed));

  } finally {globalThis.fetch=original;await engine.close();}
});
