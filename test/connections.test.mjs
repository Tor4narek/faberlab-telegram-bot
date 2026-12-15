import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { saveMail, mailConfig } from '../lib/connections.mjs';
test('SMTP secrets are encrypted and retained when an empty password is saved',async()=>{
 const engine=new PGlite();
 try {
  await engine.exec('CREATE TABLE dot_connections(id text PRIMARY KEY, encrypted text NOT NULL)');
  process.env.DOT_SESSION_SECRET='test-workspace-key';
  const db={query:(sql,args)=>engine.query(sql,args)};
  const value={host:'smtp.example.com',port:465,secure:true,user:'team',password:'private-test-value',from:'team@example.com'};
  await saveMail(db,value);
  const saved=(await db.query('SELECT encrypted FROM dot_connections')).rows[0].encrypted;
  assert.ok(!saved.includes(value.password));
  assert.equal((await mailConfig(db)).password,value.password);
  await saveMail(db,{...value,password:'',port:587,secure:false});
  assert.equal((await mailConfig(db)).password,value.password);
  await assert.rejects(saveMail(db,{...value,port:1}));
 } finally {await engine.close();}
});
