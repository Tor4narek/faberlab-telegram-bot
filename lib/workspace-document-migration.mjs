import { isDeepStrictEqual } from 'node:util';
import { importMarkdown, exportMarkdown } from './post-blocks.mjs';
import { compileDocument, validateDocument } from './post-document.mjs';
import { inTransaction } from './db.mjs';

// Keep the original Markdown and all publication settings alongside the v2 tree.
// Refuse conversion when the two representations would produce different plans.
export function prepareDocumentV2(document) {
  const next=structuredClone(document);
  let changed=false;
  for(const body of [next,...Object.values(next.variants||{})]){
    if(body.blockDocument)continue;
    const tree=importMarkdown(body.markdown||'');
    if(!isDeepStrictEqual(tree,importMarkdown(exportMarkdown(tree))))
      throw Error('Разметка не проходит обратное преобразование');
    body.blockDocument=tree;changed=true;
  }
  if(!changed)return {document:next,changed:false};
  validateDocument(next,{draft:true});
  for(const target of ['',...Object.keys(document.variants||{})]){
    const before=compileDocument(document,target),after=compileDocument(next,target);
    for(const key of ['method','text','entities','blocks','assetIds','album','errors','warnings']){
      if(!isDeepStrictEqual(before[key],after[key]))
        throw Error('План публикации изменился при преобразовании ('+key+')');
    }
  }
  return {document:next,changed:true};
}

// Importers can retain an unsupported source for manual repair.
export function prepareImportedDocument(document) {
  try{return prepareDocumentV2(document).document;}
  catch{return document;}
}

export async function migratePostDocument(db,expected) {
  return inTransaction(db,async c=>{
    const row=(await c.query('SELECT * FROM workspace_posts WHERE id=$1 FOR UPDATE',[expected.id])).rows[0];
    if(!row||row.revision!==expected.revision||!isDeepStrictEqual(row.document,expected.document))
      return {skipped:'changed'};
    if((await c.query("SELECT 1 FROM workspace_deliveries WHERE post_id=$1 AND status='sending' UNION ALL SELECT 1 FROM workspace_message_operations o JOIN workspace_deliveries d ON d.id=o.delivery_id WHERE d.post_id=$1 AND o.status='working' LIMIT 1",[row.id])).rows.length)
      return {skipped:'in-flight'};
    const result=prepareDocumentV2(row.document);
    if(!result.changed)return {skipped:'current'};
    // Historical versions are also used by scheduled deliveries and old receipts.
    await c.query('INSERT INTO workspace_post_versions(post_id,revision,document) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING',
      [row.id,row.revision,JSON.stringify(row.document)]);
    const original=(await c.query('SELECT document FROM workspace_post_versions WHERE post_id=$1 AND revision=$2',[row.id,row.revision])).rows[0];
    if(!isDeepStrictEqual(original.document,row.document))throw Error('Исходная версия не совпадает с историей');
    const revision=row.revision+1;
    await c.query('UPDATE workspace_posts SET document=$1,revision=$2 WHERE id=$3',
      [JSON.stringify(result.document),revision,row.id]);
    await c.query('INSERT INTO workspace_post_versions(post_id,revision,document,content_changed) VALUES ($1,$2,$3,false)',
      [row.id,revision,JSON.stringify(result.document)]);
    return {revision};
  });
}
