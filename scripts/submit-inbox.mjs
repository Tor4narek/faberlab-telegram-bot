import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { basename, resolve, sep } from 'node:path';

const api = 'https://faberlab-telegram-bot.vercel.app/api/drafts';
const token = process.env.DOT_INGEST_API_KEY;
if (!token) throw new Error('GitHub Actions secret DOT_INGEST_API_KEY is missing');

function changedFiles() {
  const manual = process.env.MANUAL_FILE?.trim();
  if (manual) return [manual];
  const sha = process.env.GITHUB_SHA;
  const before = process.env.GITHUB_EVENT_BEFORE;
  if (!sha) throw new Error('GITHUB_SHA is missing');
  const args = before && !/^0+$/.test(before)
    ? ['diff', '--name-only', '-z', before, sha]
    : ['ls-tree', '-r', '--name-only', '-z', sha];
  return execFileSync('git', args, { encoding: 'utf8' }).split('\0').filter(Boolean);
}

function resolveInboxFile(path) {
  if (!/^inbox\/[A-Za-z0-9._-]+\.json$/.test(path)) throw new Error(`Rejected path: ${path}`);
  const full = resolve(process.cwd(), path);
  if (!full.startsWith(`${resolve(process.cwd(), 'inbox')}${sep}`)) throw new Error('Inbox path escaped repository');
  return full;
}

const files = [...new Set(changedFiles())].filter((path) => path.startsWith('inbox/') && path.endsWith('.json'));
if (!files.length) {
  console.log('No inbox JSON files in this change.');
  process.exit(0);
}

for (const path of files) {
  const fullPath = resolveInboxFile(path);
  let payload;
  try { payload = JSON.parse(await readFile(fullPath, 'utf8')); }
  catch (error) { throw new Error(`${path}: invalid JSON (${error.message})`); }

  const stem = basename(path, '.json');
  const idempotencyKey = `github-${stem}`;
  if (idempotencyKey.length < 12 || idempotencyKey.length > 200) throw new Error(`${path}: filename must produce a 12–200 character idempotency key`);

  const response = await fetch(api, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify(payload),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`${path}: API returned HTTP ${response.status}: ${body.error ?? 'unknown error'}`);
  console.log(`Submitted ${path}: draft ${body.id}, status ${body.status}, deduplicated ${body.deduplicated}`);
}
