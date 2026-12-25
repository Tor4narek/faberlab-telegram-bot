import test from 'node:test';
import assert from 'node:assert/strict';
import {telegramIdentityFromClaims} from '../lib/workspace-identity.mjs';

test('Telegram identity accepts numeric and decimal string IDs after nonce verification',()=>{
  assert.equal(telegramIdentityFromClaims({id:506420941,nonce:'session'},'session'),'506420941');
  assert.equal(telegramIdentityFromClaims({id:'506420941',nonce:'session'},'session'),'506420941');
  for(const id of [null,'','abc','-1','9007199254740992',1.5])
    assert.throws(()=>telegramIdentityFromClaims({id,nonce:'session'},'session'));
  for(const nonce of [undefined,'','other',42])
    assert.throws(()=>telegramIdentityFromClaims({id:506420941,nonce},'session'));
});
