import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { insertDraft, getDraft } from '../lib/db.mjs';
import { validateDraft } from '../lib/validation.mjs';

const adapter = (engine) => ({
  query: (sql, params) => engine.query(sql, params),
  connect: async () => ({ query: (sql, params) => engine.query(sql, params), release() {} }),
});

test('real PostgreSQL schema persists drafts and enforces one publication claim', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'faberlab-pg-'));
  try {
    let engine = new PGlite(directory);
    await engine.exec(await readFile(new URL('../db/schema.sql', import.meta.url), 'utf8'));
    let db = adapter(engine);
    const payload = validateDraft({
      schema_version: 1, tool_name: 'Example AI', title: 'Поиск по документам',
      paragraphs: ['Инструмент ищет ответы в документах компании.', 'Поддержка находит нужную инструкцию перед ответом клиенту.'],
      source_url: 'https://example.com/news', action_url: 'https://example.com/demo', action_label: 'Посмотреть демо',
      tool_url: 'https://example.com/', cover_title: 'Поиск по документам', checked_at: '2026-12-11T09:00:00Z',
    });
    const first = await insertDraft(db, 'example:release:real-postgres', payload);
    assert.equal(first.created, true);
    assert.equal((await db.query('SELECT id FROM jobs')).rows.length, 1);
    await engine.close();
    engine = new PGlite(directory);
    db = adapter(engine);
    assert.equal((await getDraft(db, first.row.id)).id, first.row.id);
    const repeat = await insertDraft(db, 'example:release:real-postgres', payload);
    assert.equal(repeat.created, false);
    const statement = "UPDATE drafts SET status='publishing' WHERE id=$1 AND revision=1 AND status='draft' RETURNING id";
    const [a, b] = await Promise.all([db.query(statement, [first.row.id]), db.query(statement, [first.row.id])]);
    assert.equal(a.rows.length + b.rows.length, 1);
    assert.equal((await getDraft(db, first.row.id)).status, 'publishing');
    await engine.close();
  } finally {
    if (dirname(resolve(directory)) !== resolve(tmpdir())) throw new Error('Unexpected temporary database path');
    await rm(directory, { recursive: true, force: true });
  }
});
