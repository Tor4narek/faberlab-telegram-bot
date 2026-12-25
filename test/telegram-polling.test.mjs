import test from 'node:test';
import assert from 'node:assert/strict';
import {pollBatch} from '../lib/telegram-polling.mjs';

test('forwards updates before advancing the Telegram offset',async()=>{
  const calls=[];
  const fetchImpl=async(url,options)=>{
    calls.push({url,body:JSON.parse(options.body),headers:options.headers});
    return url.includes('/getUpdates')?Response.json({ok:true,result:[{update_id:41},{update_id:42}]}):Response.json({ok:true});
  };
  assert.equal(await pollBatch({token:'test',secret:'test-secret',internalUrl:'http://web/hook',offset:41,fetchImpl}),43);
  assert.equal(calls.length,3);
  assert.equal(calls[0].body.offset,41);
  assert.equal(calls[1].headers['x-telegram-bot-api-secret-token'],'test-secret');
});

test('does not return an advanced offset when delivery fails',async()=>{
  const fetchImpl=async url=>url.includes('/getUpdates')?Response.json({ok:true,result:[{update_id:41}]}):new Response(null,{status:500});
  await assert.rejects(pollBatch({token:'test',secret:'test',internalUrl:'http://web/hook',offset:41,fetchImpl}),/delivery failed/);
});
