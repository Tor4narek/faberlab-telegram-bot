import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { emptyDocument, compileDocument } from '../lib/post-document.mjs';
import { createPost, updatePost, listPosts } from '../lib/workspace-posts.mjs';
import { prepareDocumentV2, migratePostDocument } from '../lib/workspace-document-migration.mjs';
import { encryptWorkspaceBackup, decryptWorkspaceBackup } from '../lib/workspace-migration-backup.mjs';

test('Migration retains history and publication plans and skips stale or active posts',async()=>{
  const engine=new PGlite(),query=async(sql,args)=>{const r=await engine.query(sql,args);return {...r,rowCount:r.rows.length||r.affectedRows||0};};
  const db={query,connect:async()=>({query,release(){}})};
  try {
    for(const f of ['schema','dot','workspace'])await engine.exec(await readFile(new URL('../db/'+f+'.sql',import.meta.url),'utf8'));
    const doc={...emptyDocument(),markdown:'**Новость**\n\nТекст',hashtags:'#тест',signature:'[Сайт](https://example.com/)',target:'telegram:-1001'};
    const post=await createPost(db,doc);
    const prepared=prepareDocumentV2(doc);
    assert.equal(prepared.changed,true);
    assert.deepEqual(compileDocument(prepared.document).blocks,compileDocument(doc).blocks);
    assert.deepEqual(await migratePostDocument(db,post),{revision:2});
    const versions=(await query('SELECT revision,document,content_changed FROM workspace_post_versions WHERE post_id=$1 ORDER BY revision',[post.id])).rows;
    assert.deepEqual(versions[0].document,doc);assert.equal(versions[1].content_changed,false);
    assert.deepEqual(await migratePostDocument(db,post),{skipped:'changed'});
    const next={...post,revision:2,document:versions[1].document};
    assert.deepEqual(await migratePostDocument(db,next),{skipped:'current'});
    await query("INSERT INTO workspace_deliveries(id,post_id,revision,target,platform,plan_hash,snapshot,status) VALUES (gen_random_uuid(),$1,1,'telegram:-1001','telegram','test','{}','sent')",[post.id]);
    assert.equal((await listPosts(db)).rows[0].edited,false);
    await updatePost(db,post.id,2,{...next.document,options:{...doc.options,silent:true}});
    assert.equal((await listPosts(db)).rows[0].edited,true);
    const other=await createPost(db,doc);
    await query("INSERT INTO workspace_deliveries(id,post_id,revision,target,platform,plan_hash,snapshot,status) VALUES (gen_random_uuid(),$1,1,'telegram:-1001','telegram','test','{}','sending')",[other.id]);
    assert.deepEqual(await migratePostDocument(db,other),{skipped:'in-flight'});
  } finally {await engine.close();}
});

test('Encrypted backup can be recovered and detects tampering',()=>{
  const snapshot={posts:[{id:'example',document:{markdown:'Пример'}}],versions:[]};
  const encrypted=encryptWorkspaceBackup(snapshot);
  assert.ok(!JSON.stringify(encrypted).includes('Пример'));
  assert.deepEqual(decryptWorkspaceBackup(encrypted),snapshot);
  const data=Buffer.from(encrypted.data,'base64');data[data.length-1]^=1;
  assert.throws(()=>decryptWorkspaceBackup({...encrypted,data:data.toString('base64')}));
});
