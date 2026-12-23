import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../integrations/chatgpt-sites/worker.mjs';

const request=(method,params={},id=1)=>new Request('https://example.test/mcp',{
 method:'POST',headers:{'content-type':'application/json'},
 body:JSON.stringify({jsonrpc:'2.0',id,method,params})
});
test('MCP exposes only task tools and rejects unexpected arguments',async()=>{
 const list=await (await worker.fetch(request('tools/list'),{})).json();
 assert.deepEqual(list.result.tools.map(tool=>tool.name),['list_tasks','claim_task','get_task','renew_task','submit_result','request_data']);
 const invalid=await (await worker.fetch(request('tools/call',{name:'list_tasks',arguments:{action:'publish'}}),{})).json();
 assert.equal(invalid.result.isError,true);
 const noToken=await (await worker.fetch(request('tools/call',{name:'list_tasks',arguments:{}}),{})).json();
 assert.equal(noToken.result.isError,true);
});
test('MCP forwards only the selected task action to the configured backend',async()=>{
 const old=globalThis.fetch;
 globalThis.fetch=async (url,options)=>{
  assert.equal(url,'https://faberlab-telegram-bot.vercel.app/api/dot-mcp');
  assert.equal(options.headers.Authorization,'Bearer fake-token');
  assert.deepEqual(JSON.parse(options.body),{id:'one',attempt:'two',action:'renew_task'});
  return Response.json({status:'working'});
 };
 try{
  const result=await (await worker.fetch(request('tools/call',{name:'renew_task',arguments:{id:'one',attempt:'two'}}),{DOT_MCP_API_TOKEN:'fake-token'})).json();
  assert.equal(JSON.parse(result.result.content[0].text).status,'working');
 }finally{globalThis.fetch=old;}
});


import { agentForAuthorization } from '../lib/mcp-auth.mjs';
test('agent credentials can be revoked independently',()=>{
 const first='a'.repeat(40), second='b'.repeat(40);
 assert.equal(agentForAuthorization('Bearer '+first,JSON.stringify({dot:first,other:second})),'mcp:dot');
 assert.equal(agentForAuthorization('Bearer '+first,JSON.stringify({other:second})),null);
 assert.equal(agentForAuthorization('Bearer '+second,JSON.stringify({other:second})),'mcp:other');
 assert.equal(agentForAuthorization('Bearer short',JSON.stringify({dot:'short'})),null);
});


import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import { claimTask, submitTask, workAction } from '../lib/dot.mjs';
test('agent leases and generic schema protect submission',async()=>{
 const engine=new PGlite();
 const query=async(sql,args)=>{const r=await engine.query(sql,args);return {...r,rowCount:r.rows.length||r.affectedRows||0};};
 const db={query,connect:async()=>({query,release(){}})};
 const id='22222222-2222-4222-8222-222222222222';
 try{
  await engine.exec(await readFile(new URL('../db/dot.sql',import.meta.url),'utf8'));
  const snapshot={process:'research',instruction:'Find information',resultSchema:{type:'object',properties:{summary:{type:'string'}},required:['summary'],additionalProperties:false}};
  await query('INSERT INTO dot_tasks(id,snapshot,inputs) VALUES ($1,$2,$3)',[id,JSON.stringify(snapshot),'{}']);
  const competing=await Promise.allSettled([claimTask(db,id,'mcp:dot'),claimTask(db,id,'mcp:other')]);
  assert.equal(competing.filter(x=>x.status==='fulfilled').length,1);
  const winner=competing.findIndex(x=>x.status==='fulfilled');
  const claim=competing[winner].value;
  const owner=winner===0?'mcp:dot':'mcp:other';
  const stranger=winner===0?'mcp:other':'mcp:dot';
  await assert.rejects(workAction(db,id,stranger,claim.attempt,'heartbeat'));
  await assert.rejects(submitTask(db,id,owner,claim.attempt,{summary:2}));
  const submitted=await submitTask(db,id,owner,claim.attempt,{summary:'Done'});
  assert.equal(submitted.status,'review');
  assert.equal((await submitTask(db,id,owner,claim.attempt,{summary:'Done'})).duplicate,true);
  await assert.rejects(submitTask(db,id,owner,claim.attempt,{summary:'Different'}));
 }finally{await engine.close();}
});

