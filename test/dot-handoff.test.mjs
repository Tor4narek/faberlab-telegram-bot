import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { connectDotGmail, dotHandoffStatus, sendDotHandoff } from '../lib/dot-handoff.mjs';

test('Dot handoff sends only once to the configured mailbox and leaves the task available to claim',async()=>{
  process.env.DOT_SESSION_SECRET='test-handoff';
  const db=new PGlite();
  const id='94fd1cfb-444a-4f94-b678-713f58f6acbc';
  const sent=[];
  const transport=()=>({verify:async()=>{},close(){},async sendMail(message){
    sent.push(message);
    return {accepted:[message.to],messageId:'<test>'};
  }});
  try{
    for(const file of ['dot.sql','dot-handoff.sql'])await db.exec(await readFile(new URL('../db/'+file,import.meta.url),'utf8'));
    await db.query("INSERT INTO dot_tasks(id,snapshot,inputs) VALUES ($1,'{}','{}')",[id]);
    await assert.rejects(sendDotHandoff(db,id,'https://workspace.example',transport));
    await connectDotGmail(db,{sender:'owner@gmail.com',recipient:'test@workspace.dotmail.com',password:'abcdefghijklmnop'},transport);
    const attempts=await Promise.allSettled(Array.from({length:2},()=>sendDotHandoff(db,id,'https://workspace.example',transport)));
    assert.equal(attempts.filter(result=>result.status==='fulfilled').length,1);
    assert.equal(sent.length,1);
    assert.equal(sent[0].to,'test@workspace.dotmail.com');
    assert.match(sent[0].text,new RegExp(id));
    assert.deepEqual(await dotHandoffStatus(db,id),{
      configured:true, sender:'owner@gmail.com', recipient:'test@workspace.dotmail.com', status:'sent',
    });
    const task=await db.query('SELECT status FROM dot_tasks WHERE id=$1',[id]);
    assert.equal(task.rows[0].status,'new');
  }finally{await db.close();}
});
