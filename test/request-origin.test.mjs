import test from 'node:test';
import assert from 'node:assert/strict';
import { isSameOrigin, isSecureRequest } from '../lib/request-origin.mjs';

test('uses the configured public origin behind a reverse proxy', () => {
  const previous = process.env.PUBLIC_BASE_URL;
  process.env.PUBLIC_BASE_URL = 'https://workplace.faberlab.tech';
  const request = origin => new Request('http://localhost:3000/api/dot/login', { headers: origin ? { origin } : {} });
  try {
    assert.equal(isSameOrigin(request('https://workplace.faberlab.tech')), true);
    for (const origin of [null, 'null', 'https://evil.example', 'http://workplace.faberlab.tech', 'invalid']) {
      assert.equal(isSameOrigin(request(origin)), false);
    }
    assert.equal(isSecureRequest(request(null)), true);
  } finally {
    if (previous === undefined) delete process.env.PUBLIC_BASE_URL;
    else process.env.PUBLIC_BASE_URL = previous;
  }
});
