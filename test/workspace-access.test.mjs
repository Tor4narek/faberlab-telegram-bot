import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHmac } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { workspaceSession, workspaceActor, telegramActor, assertPost, assertDocument, assertMedia, recordAssetOwner, validateMiniApp } from '../lib/workspace-identity.mjs';
import { createPost, listPosts, getPost } from '../lib/workspace-posts.mjs';
import { emptyDocument } from '../lib/post-document.mjs';
import { previewPost } from '../lib/publishing.mjs';
import { saveSchedule, cancelSchedule, runSchedule } from '../lib/workspace-schedules.mjs';
import { operateMessage } from '../lib/workspace-messages.mjs';

test('Channel grants, revocation, scheduling and message operations',async()=>{
  const engine=new PGlite(),query=async(sql,args)=>{const r=await engine.query(sql,args);return {...r,rowCount:r.rows.length||r.affectedRows||0};};
  const db={query,connect:async()=>({query,release(){}})};
  const original=globalThis.fetch;process.env.DOT_SESSION_SECRET='test-session-secret';process.env.TELEGRAM_BOT_TOKEN='test';
  globalThis.fetch=async(url)=>{
    const method=url.split('/').at(-1);
    return Response.json({ok:true,result:method==='getMe'?{id:123}:method==='getChatMember'?{status:'administrator',can_post_messages:true}:method==='deleteMessage'?true:{message_id:42}});
  };
  try{
    for(const f of ['schema','dot','workspace'])await engine.exec(await readFile(new URL('../db/'+f+'.sql',import.meta.url),'utf8'));
    await db.query("INSERT INTO workspace_members(telegram_id,role) VALUES (10,'editor'),(11,'editor')");
    await db.query("INSERT INTO workspace_channel_grants VALUES (10,'telegram:-1001'),(11,'telegram:-1002')");
    await db.query("INSERT INTO dot_channels(id,label) VALUES ('-1001','Один'),('-1002','Два')");
    const req=new Request('https://example.com',{headers:{cookie:'dot_session='+workspaceSession(10)}});
    const actor=await workspaceActor(db,req),other=await telegramActor(db,11);
    const post=await createPost(db,{...emptyDocument(),markdown:'Первый',target:'telegram:-1001'});
    const second=await createPost(db,{...emptyDocument(),markdown:'Второй',target:'telegram:-1002'});
    assert.equal((await listPosts(db,{targets:actor.targets})).rows.length,1);
    await assertPost(db,actor,post);await assert.rejects(assertPost(db,actor,second));
    assert.throws(()=>assertDocument(actor,{target:'telegram:-1002'}));
    const media='11111111-1111-4111-8111-111111111111';await recordAssetOwner(db,media,10);
    await assertMedia(db,actor,media);await assert.rejects(assertMedia(db,other,media));
    const plan=await previewPost(db,post.id,1,'telegram:-1001');
    const schedule=await saveSchedule(db,post.id,{revision:1,target:plan.target,planHash:plan.planHash,runAt:new Date(Date.now()+60000)},'telegram:10');
    await cancelSchedule(db,post.id,schedule.id);
    const next=await saveSchedule(db,post.id,{revision:1,target:plan.target,planHash:plan.planHash,runAt:new Date(Date.now()+60000)},'telegram:10');
    await db.query("UPDATE workspace_schedules SET run_at=now()-interval '1 second' WHERE id=$1",[next.id]);
    await db.query('UPDATE workspace_members SET active=false WHERE telegram_id=10');
    assert.equal(await telegramActor(db,10,{legacy:true}),null);
    assert.equal((await runSchedule(db,next.id,next.generation)).failed,true);
    assert.equal((await db.query('SELECT id FROM workspace_deliveries')).rows.length,0);
    await db.query('UPDATE workspace_members SET active=true WHERE telegram_id=10');
    const third=await saveSchedule(db,post.id,{revision:1,target:plan.target,planHash:plan.planHash,runAt:new Date(Date.now()+60000)},'telegram:10');
    await db.query("UPDATE workspace_schedules SET run_at=now()-interval '1 second' WHERE id=$1",[third.id]);
    assert.equal((await runSchedule(db,third.id,third.generation)).status,'sent');
    const delivery=(await db.query('SELECT id FROM workspace_deliveries WHERE post_id=$1',[post.id])).rows[0];
    assert.equal((await operateMessage(db,post.id,delivery.id,{action:'delete'})).status,'done');
    assert.ok((await db.query('SELECT deleted_at FROM workspace_deliveries WHERE id=$1',[delivery.id])).rows[0].deleted_at);
  }finally{globalThis.fetch=original;await engine.close();}
});
test('Mini App data must have a valid Telegram signature',()=>{
  process.env.TELEGRAM_BOT_TOKEN='test';
  const p=new URLSearchParams({auth_date:String(Math.floor(Date.now()/1000)),user:JSON.stringify({id:42,first_name:'Test'})});
  const data=[...p.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>k+'='+v).join('\n');
  const key=createHmac('sha256','WebAppData').update('test').digest();p.set('hash',createHmac('sha256',key).update(data).digest('hex'));
  assert.equal(validateMiniApp(p.toString()).id,42);p.set('user','{"id":43}');assert.throws(()=>validateMiniApp(p.toString()));
});
