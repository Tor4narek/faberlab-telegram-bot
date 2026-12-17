import { getPool } from '../lib/db.mjs';
import { prepareDocumentV2, migratePostDocument } from '../lib/workspace-document-migration.mjs';
import { writeFile, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { encryptWorkspaceBackup, decryptWorkspaceBackup } from '../lib/workspace-migration-backup.mjs';

const args=process.argv.slice(2),apply=args.includes('--apply');
const backupIndex=args.indexOf('--backup'),backupPath=backupIndex<0?'':args[backupIndex+1];

if(apply&&!backupPath)throw Error('Для --apply укажите --backup и путь к новой зашифрованной копии');
const db=getPool();
try {
  const posts=(await db.query('SELECT * FROM workspace_posts ORDER BY id')).rows;
  const candidates=[],rejected=[];
  for(const post of posts){
    try {if(prepareDocumentV2(post.document).changed)candidates.push(post);}
    catch(e){rejected.push({id:post.id,revision:post.revision,error:e.message});}
  }
  console.log(JSON.stringify({total:posts.length,candidates:candidates.length,rejected},null,2));
  if(apply){
    const ids=candidates.map(p=>p.id);
    const versions=ids.length?(await db.query('SELECT * FROM workspace_post_versions WHERE post_id=ANY($1::uuid[]) ORDER BY post_id,revision',[ids])).rows:[];
    const snapshot={createdAt:new Date().toISOString(),posts:candidates,versions};
    const serializable=JSON.parse(JSON.stringify(snapshot));
    await writeFile(resolve(backupPath),JSON.stringify(encryptWorkspaceBackup(serializable)),{flag:'wx',mode:0o600});
    const verified=decryptWorkspaceBackup(JSON.parse(await readFile(resolve(backupPath),'utf8')));
    if(!isDeepStrictEqual(verified,serializable))throw Error('Проверка резервной копии не пройдена');
    // Additive schema change. Existing historical versions are content changes.
    await db.query('ALTER TABLE workspace_post_versions ADD COLUMN IF NOT EXISTS content_changed boolean NOT NULL DEFAULT true');
    const results=[];
    for(const post of candidates){
      try {results.push({id:post.id,...await migratePostDocument(db,post)});}
      catch(e){results.push({id:post.id,error:e.message});}
    }
    console.log(JSON.stringify({backup:resolve(backupPath),results},null,2));
    if(rejected.length||results.some(r=>r.error))process.exitCode=1;
  }else if(rejected.length)process.exitCode=1;
} finally {await db.end();}
