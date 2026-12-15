import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { initializeDot, createTask, claimTask, submitTask, saveReview, reviewAction, formatted, deliver, saveTemplate, sessionFor, readSession } from '../lib/dot.mjs';

test('Dot tasks retain templates, claims, revisions and one publication', async () => {
  const engine = new PGlite();
  const query = async (sql, args) => { const r = await engine.query(sql, args); return { ...r, rowCount: r.rows.length || r.affectedRows || 0 }; };
  const db = { query, connect: async () => ({ query, release() {} }) };
  const oldFetch = globalThis.fetch;
  let sends = 0;
  globalThis.fetch = async () => { sends++; return Response.json({ ok:true, result:{ message_id:12 } }); };
  process.env.TELEGRAM_BOT_TOKEN = 'test';
  try {
    await engine.exec(await readFile(new URL('../db/dot.sql', import.meta.url), 'utf8'));
    await initializeDot(db);
    const template = '00000000-0000-4000-8000-000000000001';
    const id = await createTask(db, template, {});
    const claim = await claimTask(db, id, 'dot');
    await assert.rejects(claimTask(db, id, 'other'));
    const result = { tool_name:'Tool', title:'Заявки', paragraphs:['Первый абзац','Второй абзац'], source_url:'https://example.com/news', action_url:'https://example.com', action_label:'Демо', tool_url:'https://example.com', cover_title:'Заявки', checked_at:'2026-12-15' };
    await assert.rejects(submitTask(db, id, 'other', claim.attempt, result));
    const review = await submitTask(db, id, 'dot', claim.attempt, result);
    assert.equal((await submitTask(db, id, 'dot', claim.attempt, result)).duplicate, true);
    await db.query('INSERT INTO dot_channels(id,label) VALUES ($1,$2)', ['-100123','Канал']);
    const edited = await saveReview(db, id, review.revision, result, { cover:'none', channel:'-100123', format:'{title}\n{signature}', signature:'Подпись' });
    assert.equal(formatted(edited).body, 'Заявки\nПодпись');
    await assert.rejects(deliver(db, id, review.revision));
    await deliver(db, id, edited.revision);
    await assert.rejects(deliver(db, id, edited.revision));
    assert.equal(sends, 1);
    const email = await createTask(db, '00000000-0000-4000-8000-000000000002', {additional_prompt:'Посмотри интернет-магазины'});
    const c = await claimTask(db, email, 'dot');
    const e = await submitTask(db, email, 'dot', c.attempt, { company_name:'Компания', website:'https://example.org', analysis:'Наблюдение', source_urls:['https://example.org'], service_proposal:'Сайт', email_subject:'Идея', email_body:'Здравствуйте' });
    assert.match(formatted(e).body, /Здравствуйте/);
    await reviewAction(db, email, e.revision, 'revise', 'Уточнить');
    assert.equal((await db.query('SELECT status FROM dot_tasks WHERE id=$1',[email])).rows[0].status,'new');
  } finally { globalThis.fetch = oldFetch; await engine.close(); }
});

test('board sessions require a configured secret and valid password', () => {
  process.env.DOT_SESSION_SECRET = 'test-secret';
  process.env.DOT_BOARD_PASSWORD = 'test-password';
  const token = sessionFor('test-password');
  assert.equal(readSession(token), 'dot');
  assert.equal(readSession(token + 'x'), null);
  assert.throws(() => sessionFor('wrong'));
});
