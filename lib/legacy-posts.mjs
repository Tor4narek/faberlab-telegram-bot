import { getDraft } from './db.mjs';
import { postPlain, postHtml } from './post.mjs';
import { validateDraft } from './validation.mjs';
import { DotError } from './dot.mjs';
import { downloadBotFile } from './telegram.mjs';
import { publish } from './bot.mjs';
import { processRenderJob } from './jobs.mjs';
import { randomUUID } from 'node:crypto';
import { syncLegacyIfReady } from './workspace-posts.mjs';

export function legacyPost(row) {
 return {
  id:row.id, source:'drafts', snapshot:{name:row.payload.title,process:'post',instruction:'Пост из общей редакции Faber Lab'},
  inputs:{},result:row.payload,settings:{cover:row.image_file_id?'upload':'faber',channel:process.env.TARGET_CHANNEL_ID||''},
  status:({draft:'review',archived:'closed',published:'done',publishing:'sending',publication_unknown:'unknown'})[row.status],
  revision:row.revision,created_at:row.created_at,history:[],image_ready:!!row.image_file_id,
  publication_message_id:row.publication_message_id,last_error:row.last_error,render_status:row.render_status
 };
}
export async function legacyAction(db,id,action,body) {
 const row=await getDraft(db,id);
 if(!row) throw new DotError('Пост не найден',404);
 if(action==='get') return {row:legacyPost(row)};
 if(action==='preview') return {output:{body:postPlain(row.payload),channel:process.env.TARGET_CHANNEL_ID,cover:row.image_file_id?'upload':'none',subject:''}};
 if(action==='image') {
  if(!row.image_file_id) throw new DotError('Обложка не готова',404);
  return {image:await downloadBotFile(row.image_file_id)};
 }
 if(row.revision!==body.revision) throw new DotError('Пост изменился. Откройте актуальную версию',409);
 if(action==='restore') {
  const updated=await db.query("UPDATE drafts SET status='draft',revision=revision+1,updated_at=now() WHERE id=$1 AND revision=$2 AND status='archived' RETURNING *",[id,row.revision]);
  if(!updated.rowCount) throw new DotError('Пост изменился',409);
  await syncLegacyIfReady(db,id);
  return {row:legacyPost(updated.rows[0])};
 }
 if(row.status!=='draft') throw new DotError('Пост уже опубликован, архивирован или отправляется',409);
 if(action==='review') {
  const payload=validateDraft(body.result);
  const changed=payload.cover_title!==row.payload.cover_title||payload.tool_url!==row.payload.tool_url;
  const updated=await db.query("UPDATE drafts SET payload=$1,revision=revision+1,image_file_id=CASE WHEN $2 THEN NULL ELSE image_file_id END,render_status=CASE WHEN $2 THEN 'pending' ELSE render_status END,updated_at=now() WHERE id=$3 AND revision=$4 AND status='draft' RETURNING *",[JSON.stringify(payload),changed,id,row.revision]);
  if(!updated.rowCount) throw new DotError('Пост изменился',409);
  await syncLegacyIfReady(db,id);
  return {row:legacyPost(updated.rows[0])};
 }
 if(action==='reject'||action==='close') {
  const updated=await db.query("UPDATE drafts SET status='archived',revision=revision+1,updated_at=now() WHERE id=$1 AND revision=$2 AND status='draft' RETURNING *",[id,row.revision]);
  if(!updated.rowCount) throw new DotError('Пост изменился',409);
  return {row:legacyPost(updated.rows[0])};
 }
 if(action==='cover') {
  const job=randomUUID();
  await db.query('INSERT INTO jobs(id,type,draft_id,input_revision) VALUES ($1,$2,$3,$4)',[job,'render',id,row.revision]);
  const r=await processRenderJob(db,job);
  if(r.error) throw new DotError(r.error);
  return {ok:true};
 }
 if(action==='send') {
  if(body.platform&&body.platform!=='telegram') throw new DotError('Для старого поста пока доступна публикация в Telegram');
  await publish(db,row,{id:Number((process.env.ALLOWED_USER_IDS||'').split(',')[0])},undefined,true);
  const current=await getDraft(db,id);
  if(current.status!=='published') throw new DotError(current.last_error||'Проверьте отправку',409);
  return {row:legacyPost(current)};
 }
 throw new DotError('Действие недоступно для этого поста');
}
