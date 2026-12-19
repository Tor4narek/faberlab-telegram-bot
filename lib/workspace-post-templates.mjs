import { randomUUID } from 'node:crypto';
import { DocumentError, validateDocument } from './post-document.mjs';
import { requireId } from './workspace-posts.mjs';

export async function listPostTemplates(db) {
  return (await db.query('SELECT id,name,document,updated_at FROM workspace_post_templates ORDER BY lower(name),id')).rows;
}

export async function savePostTemplate(db,id,{name,document}) {
  name=typeof name==='string'?name.trim():'';
  if(!name||name.length>100)throw new DocumentError('Введите название шаблона до 100 символов');
  validateDocument(document,{draft:true});
  if(!document.markdown.trim()&&!document.blockDocument?.blocks.length&&!document.cover.assetId)
    throw new DocumentError('Добавьте содержимое поста');
  const snapshot={...document,target:'',variants:{}};
  const data=JSON.stringify(snapshot);
  if(!id)return (await db.query(
    'INSERT INTO workspace_post_templates(id,name,document) VALUES ($1,$2,$3) RETURNING *',
    [randomUUID(),name,data])).rows[0];
  const row=(await db.query(
    'UPDATE workspace_post_templates SET name=$2,document=$3,updated_at=now() WHERE id=$1 RETURNING *',
    [requireId(id),name,data])).rows[0];
  if(!row)throw new DocumentError('Шаблон не найден',404);
  return row;
}
