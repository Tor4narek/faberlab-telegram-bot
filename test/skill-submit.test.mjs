import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

test('Dot skill submits one draft with its stable key and returns its ID', async () => {
  const id = 'a15a6dfa-3cec-4db4-beb2-88dc98f9d10a';
  const payload = { schema_version: 1, title: 'Проверка' };
  const temp = await mkdtemp(join(tmpdir(), 'faberlab-skill-'));
  const file = join(temp, 'draft.json');
  await writeFile(file, JSON.stringify(payload));
  let received = 0;
  const server = createServer(async (req, res) => {
    received++;
    assert.equal(req.method, 'POST');
    assert.equal(req.url, '/api/drafts');
    assert.equal(req.headers.authorization, 'Bearer test-ingest-key');
    assert.equal(req.headers['idempotency-key'], 'example:release:2026-12-11');
    const body = [];
    for await (const chunk of req) body.push(chunk);
    assert.deepEqual(JSON.parse(Buffer.concat(body).toString()), payload);
    res.writeHead(201, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ id, status: 'draft', deduplicated: false }));
  });
  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const child = spawn(process.execPath, [fileURLToPath(new URL('../dot-skill/submit-draft.mjs', import.meta.url)), file, 'example:release:2026-12-11'], {
      env: { ...process.env, FABERLAB_BOT_API_URL: `http://127.0.0.1:${server.address().port}`, DOT_INGEST_API_KEY: 'test-ingest-key' },
    });
    const output = [];
    for await (const chunk of child.stdout) output.push(chunk);
    const code = await new Promise((resolve) => child.on('close', resolve));
    assert.equal(code, 0);
    assert.equal(received, 1);
    assert.equal(JSON.parse(Buffer.concat(output).toString()).id, id);
  } finally {
    server.close();
    await rm(temp, { recursive: true, force: true });
  }
});
