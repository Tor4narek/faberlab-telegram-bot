import test from 'node:test';
import assert from 'node:assert/strict';
import {telegramIdentityFromClaims,boardRole,workspaceSession} from '../lib/workspace-identity.mjs';

test('Telegram identity accepts numeric and decimal string IDs after nonce verification',()=>{
  assert.equal(telegramIdentityFromClaims({id:506420941,nonce:'session'},'session'),'506420941');
  assert.equal(telegramIdentityFromClaims({id:'506420941',nonce:'session'},'session'),'506420941');
  for(const id of [null,'','abc','-1','9007199254740992',1.5])
    assert.throws(()=>telegramIdentityFromClaims({id,nonce:'session'},'session'));
  for(const nonce of [undefined,'','other',42])
    assert.throws(()=>telegramIdentityFromClaims({id:506420941,nonce},'session'));
});

test('Only active Telegram owners receive full board privileges',async()=>{
  process.env.DOT_SESSION_SECRET='test-session-secret';
  const req=new Request('https://example.com',{headers:{cookie:'dot_session='+workspaceSession(42)}});
  const db=role=>({query:async sql=>({rows:sql.includes('workspace_members')?[{role,active:role!=='revoked'}]:[]})});
  assert.equal(await boardRole(db('owner'),req,'workspace'),'editor');
  assert.equal(await boardRole(db('editor'),req,'workspace'),'workspace');
  await assert.rejects(boardRole(db('revoked'),req,'workspace'));
  assert.equal(await boardRole(db('owner'),req,'dot'),'dot');
});
