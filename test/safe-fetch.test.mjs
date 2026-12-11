import test from 'node:test';
import assert from 'node:assert/strict';
import { assertPublicUrl, isPrivateAddress } from '../lib/safe-fetch.mjs';

test('screenshot proxy blocks private networks and non-HTTPS targets', async () => {
  for (const address of ['127.0.0.1', '10.0.0.1', '172.16.0.1', '192.168.1.1', '169.254.169.254', '::1', 'fc00::1', 'fe80::1']) {
    assert.equal(isPrivateAddress(address), true, address);
  }
  await assert.rejects(assertPublicUrl('http://example.com/'), /public HTTPS/);
  await assert.rejects(assertPublicUrl('https://localhost/'), /Private hostname/);
  await assert.rejects(assertPublicUrl('https://127.0.0.1/'), /Private address/);
  await assert.rejects(assertPublicUrl('https://169.254.169.254/latest/meta-data/'), /Private address/);
});
