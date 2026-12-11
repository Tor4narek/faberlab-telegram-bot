import { readFile } from 'node:fs/promises';

const [file, idempotencyKey] = process.argv.slice(2);
if (!file || !idempotencyKey) throw new Error('Usage: node submit-draft.mjs draft.json idempotency-key');
const base = (process.env.FABERLAB_BOT_API_URL ?? 'https://faberlab-telegram-bot.vercel.app').replace(/\/$/, '');
const key = process.env.DOT_INGEST_API_KEY;
if (!key) throw new Error('DOT_INGEST_API_KEY is required');
const body = await readFile(file, 'utf8');
for (let attempt = 0; attempt < 3; attempt++) {
  try {
    const response = await fetch(`${base}/api/drafts`, {
      method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey }, body,
      signal: AbortSignal.timeout(15000),
    });
    const result = await response.json();
    if (response.ok) {
      if (typeof result.id !== 'string' || !/^[0-9a-f-]{36}$/.test(result.id)) throw new Error('API did not return a draft ID');
      console.log(JSON.stringify(result));
      process.exit(0);
    }
    if (response.status < 500 && response.status !== 429) throw new Error(`${response.status}: ${result.error ?? 'invalid request'}`);
    if (attempt === 2) throw new Error(`${response.status}: ${result.error ?? 'temporary failure'}`);
    await new Promise((resolve) => setTimeout(resolve, Number(response.headers.get('retry-after') ?? 2 ** attempt) * 1000));
  } catch (error) {
    if (attempt === 2 || /^4\d\d:/.test(error.message)) throw error;
    await new Promise((resolve) => setTimeout(resolve, 2 ** attempt * 1000));
  }
}
