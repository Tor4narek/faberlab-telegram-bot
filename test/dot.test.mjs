import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { initializeDot, createTask, claimTask, submitTask, saveReview, reviewAction, formatted, deliver, sessionFor, readSession } from '../lib/dot.mjs';
import { saveThreads } from '../lib/connections.mjs';

test('Dot tasks support direct creation, claims, revisions and one publication', async () => {
  const engine = new PGlite();
  const query = async (sql, args) => { const r = await engine.query(sql, args); return { ...r, rowCount: r.rows.length || r.affectedRows || 0 }; };
  const db = { query, connect: async () => ({ query, release() {} }) };
  const oldFetch = globalThis.fetch;
  let sends = 0;
  globalThis.fetch = async () => { sends++; return Response.json({ ok:true, result:{ message_id:12 } }); };
  process.env.TELEGRAM_BOT_TOKEN = 'test';
  try {
    await engine.exec(await readFile(new URL('../db/dot.sql', import.meta.url), 'utf8'));
    await engine.exec(await readFile(new URL('../db/workspace-leads.sql', import.meta.url), 'utf8'));
    await initializeDot(db);
    await engine.exec(await readFile(new URL('../db/workspace-post-templates.sql',import.meta.url),'utf8'));
    const ref='10000000-0000-4000-8000-000000000001';
    await db.query('INSERT INTO workspace_post_templates(id,name,document) VALUES ($1,$2,$3)',[ref,'Кейс',JSON.stringify({markdown:'Задача\n\nРезультат'})]);
    const custom=await createTask(db,null,{topic:'Кейс магазина',post_template_id:ref},'post');
    const customClaim=await claimTask(db,custom,'dot');
    await db.query('UPDATE workspace_post_templates SET name=$1 WHERE id=$2',['Обновлённый кейс',ref]);
    const customReview=await submitTask(db,custom,'dot',customClaim.attempt,{title:'Кейс магазина',source_url:'https://example.com/case',post_markdown:'**Задача**\n\nОформить каталог.'});
    assert.equal(customReview.snapshot.postReference.name,'Кейс');
    assert.equal(formatted(customReview).body,'**Задача**\n\nОформить каталог.');
    const id = await createTask(db, null, {additional_prompt:'Найди инструмент для магазина'});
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
    // Connecting Threads reads the profile. Publishing creates a container and
    // publishes it, without sending to Telegram again.
    process.env.DOT_SESSION_SECRET='test-dual-platform';
    globalThis.fetch=async (url,options)=>{
      if(url.includes('/me?')) return Response.json({id:'thread-user',username:'faber'});
      assert.match(url,/graph\.threads\.net/);
      if(url.endsWith('/threads')) assert.equal(JSON.parse(options.body).text,'Заявки\nПодпись');
      sends++;
      return Response.json({id:url.endsWith('/threads_publish')?'published-thread':'container'});
    };
    await saveThreads(db,'fake-thread-token');
    await deliver(db,id,edited.revision,'threads');
    await assert.rejects(deliver(db,id,edited.revision,'threads'));
    assert.equal(sends,3);
    assert.equal((await db.query('SELECT platform FROM dot_publications WHERE task_id=$1',[id])).rows.length,2);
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
