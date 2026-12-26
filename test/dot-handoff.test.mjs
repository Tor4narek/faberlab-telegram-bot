import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { createTask, claimTask, recoverDotTasks } from '../lib/dot.mjs';
import { dotHandoffStatus, notifyDotOfNewTask } from '../lib/dot-handoff.mjs';

test('Only new cards send an ID-only notification and mail failures preserve the board',async()=>{
  const db=new PGlite();
  const sent=[];
  const env={DOT_NOTIFICATION_ENABLED:'1',DOT_NOTIFICATION_SMTP_PASSWORD:'mock-secret'};
  const transportFactory=()=>({close(){},async sendMail(message){
    sent.push(message);
    return {accepted:[message.to],messageId:'<test>'};
  }});
  const notificationOptions={env,transportFactory};
  const requestId=randomUUID();
  const create=(options)=>createTask(db,null,{additional_prompt:'Private task text'},'post',undefined,options);
  try{
    for(const file of ['dot.sql','dot-handoff.sql'])await db.exec(await readFile(new URL('../db/'+file,import.meta.url),'utf8'));
    const ids=await Promise.all([create({requestId,notificationOptions}),create({requestId,notificationOptions})]);
    assert.deepEqual(ids,[requestId,requestId]);
    assert.deepEqual(sent,[{
      from:'faberlab@inbox.ru',to:'pld-faberlab@dotmail.com',subject:'Faber Lab: проверить доску',text:requestId,
    }]);
    assert.equal((await dotHandoffStatus(db,requestId)).status,'sent');

    await db.query("UPDATE dot_tasks SET inputs=$2 WHERE id=$1",[requestId,JSON.stringify({edited:true})]);
    await claimTask(db,requestId,'dot');
    await db.query("UPDATE dot_tasks SET lease_until=now()-interval '1 minute' WHERE id=$1",[requestId]);
    await recoverDotTasks(db);
    await notifyDotOfNewTask(db,requestId,notificationOptions);
    assert.equal(sent.length,1);
    assert.equal((await db.query('SELECT status FROM dot_tasks WHERE id=$1',[requestId])).rows[0].status,'new');

    let attempts=0;
    const failing={env,transportFactory:()=>({close(){},async sendMail(){
      attempts++;
      throw Object.assign(new Error('SMTP failure'),{code:'EAUTH'});
    }})};
    const failed=await create({requestId:randomUUID(),notificationOptions:failing});
    assert.equal(await create({requestId:failed,notificationOptions:failing}),failed);
    assert.equal(attempts,1);
    assert.equal((await dotHandoffStatus(db,failed)).status,'failed');
    assert.equal((await db.query('SELECT status FROM dot_tasks WHERE id=$1',[failed])).rows[0].status,'new');

    const disabled=await create({notificationOptions:{...notificationOptions,env:{DOT_NOTIFICATION_ENABLED:'1'}}});
    assert.equal((await dotHandoffStatus(db,disabled)).status,undefined);
    assert.equal(sent.length,1);
    const queued=randomUUID();
    const options={requestId:queued,notificationOptions:{...notificationOptions,queued:true}};
    await Promise.all([create(options),create(options)]);
    assert.equal((await dotHandoffStatus(db,queued)).status,'pending');
    assert.equal(sent.length,1);
    await Promise.all([1,2].map(()=>notifyDotOfNewTask(db,queued,notificationOptions)));
    assert.equal(sent.length,2);
    assert.equal(sent[1].text,queued);
    assert.equal((await dotHandoffStatus(db,queued)).status,'sent');
  }finally{await db.close();}
});
