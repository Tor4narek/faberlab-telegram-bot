import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {insertDraft,getDraft} from '../lib/db.mjs';
import {legacyAction,legacyPost} from '../lib/legacy-posts.mjs';
test('Workspace edits and archive operate on the same draft used by Telegram',async()=>{
 const engine=new PGlite();
 const query=async(sql,args)=>{const r=await engine.query(sql,args);return {...r,rowCount:r.rows.length||r.affectedRows||0};};
 const db={query,connect:async()=>({query,release(){}})};
 try {
  await engine.exec(await readFile(new URL('../db/schema.sql',import.meta.url),'utf8'));
  const payload={schema_version:1,tool_name:'Пример',title:'Пост',paragraphs:['Первый абзац','Второй абзац'],source_url:'https://example.com/news',action_url:'https://example.com',action_label:'Демо',tool_url:'https://example.com',cover_title:'Пост',checked_at:'2026-12-15T12:00:00Z'};
  const {row}=await insertDraft(db,'legacy:workspace:test',payload);
  assert.equal(legacyPost(row).status,'review');
  const changed=await legacyAction(db,row.id,'review',{revision:1,result:{...payload,title:'Новый заголовок'}});
  assert.equal((await getDraft(db,row.id)).payload.title,'Новый заголовок');
  await assert.rejects(legacyAction(db,row.id,'reject',{revision:1}));
  const archived=await legacyAction(db,row.id,'reject',{revision:changed.row.revision});
  assert.equal((await getDraft(db,row.id)).status,'archived');
  const restored=await legacyAction(db,row.id,'restore',{revision:archived.row.revision});
  assert.equal(restored.row.status,'review');
  assert.equal((await db.query('SELECT count(*) FROM drafts')).rows[0].count,1);
 } finally {await engine.close();}
});
