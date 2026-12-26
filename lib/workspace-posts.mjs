import { randomUUID, createHash } from 'node:crypto';
import sharp from 'sharp';
import { inTransaction } from './db.mjs';
import { emptyDocument, validateDocument, compileDocument, DocumentError } from './post-document.mjs';
import { downloadBotFile } from './telegram.mjs';
import { isDeepStrictEqual } from 'node:util';
import { assetStream } from './workspace-assets.mjs';
import { recordAssetOwner } from './workspace-identity.mjs';
import { prepareImportedDocument } from './workspace-document-migration.mjs';
import { materializePostSignature } from './post-inline-signature.mjs';

const hash = data => createHash('sha256').update(data).digest('hex');
const validId = id => typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
export function requireId(id) { if (!validId(id)) throw new DocumentError('Некорректный ID'); return id; }
export async function workspaceReady(db) {
  return !!(await db.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_name='workspace_posts'")).rows[0];
}
export async function lockSource(db,origin,id) {
  if(origin!=='manual') await db.query('SELECT pg_advisory_xact_lock(hashtext($1))',['workspace:'+origin+':'+id]);
}
const escapeMd = text => String(text ?? '').replace(/[\\`*_[\]<>~#|]/g, '\\$&');
function format(format, result, settings) {
  const values = {...result,signature:settings.signature || '',hashtags:settings.hashtags || ''};
  return String(format || '').replace(/\{([a-z][a-z0-9_]*)\}/g, (_,k) => Array.isArray(values[k]) ? values[k].join('\n\n') : String(values[k] ?? '')).replace(/\n{3,}/g,'\n\n').trim();
}
function fromTask(row) {
  const s = {...row.snapshot,...row.settings};
  if(row.snapshot.customPost)return prepareImportedDocument({...emptyDocument(),title:row.result.title,markdown:row.result.post_markdown,
    target:s.channel?'telegram:'+s.channel:'',
    cover:{mode:s.cover==='faber'&&(row.result.tool_url||row.result.cover_title)?'faber':'none',
      title:row.result.cover_title||row.result.title,toolName:row.result.tool_name||''}});
  // Template placeholders become ordinary editable post content.
  let fmt = s.format || '{title}\n\n{paragraphs}';
  fmt=fmt.replace(/^\{title\}(?=\s|$)/,'**{title}**')
    .replace(/\{action_label\}\s*→\s*\{action_url\}/g,'[{action_label}](<{action_url}>)');
  const plain = Object.fromEntries(Object.entries(row.result || {}).map(([k,v])=>[k,
    /(?:_url|website)$/.test(k) ? String(v).replaceAll('<','%3C').replaceAll('>','%3E') : Array.isArray(v) ? v.map(escapeMd) : typeof v==='string' ? escapeMd(v) : v]));
  const doc = {...emptyDocument(), markdown:format(fmt,plain,s),
    target:s.channel ? 'telegram:' + s.channel : '',
    cover:{mode:s.cover === 'none' || !s.cover ? 'none' : s.cover,
      title:row.result.cover_title||'',toolName:row.result.tool_name||''}};
  return prepareImportedDocument(doc);
}
function fromLegacy(row) {
  const p = row.payload;
  const md = ['**' + escapeMd(p.title) + '**', ...(p.paragraphs || []).map(escapeMd),
    '[' + escapeMd(p.action_label) + '](' + p.action_url + ')'].join('\n\n');
  return prepareImportedDocument(materializePostSignature({...emptyDocument(),markdown:md, hashtags:'#faber_технологии',
    signature:'ой, да куда мы лезем…\n[tg](https://t.me/faberlabteam) | faberlab@inbox.ru\n[faberlab.tech](https://faberlab.tech/)',
    target:process.env.TARGET_CHANNEL_ID ? 'telegram:' + process.env.TARGET_CHANNEL_ID : '',
    cover:{mode:'upload'}}));
}
export async function storeMedia(db, bytes, ownerId=null) {
  if (!Buffer.isBuffer(bytes)) bytes = Buffer.from(bytes);
  if (!bytes.length || bytes.length > 9_000_000) throw new DocumentError('Нужен PNG или JPG до 9 МБ',413);
  let meta, png;
  try {
    const image = sharp(bytes,{limitInputPixels:25_000_000});
    meta = await image.metadata();
    if (!['png','jpeg','webp'].includes(meta.format)) throw Error();
    png = await image.rotate().png().toBuffer();
  } catch { throw new DocumentError('Не удалось прочитать изображение'); }
  if (png.length > 10_000_000 || meta.width + meta.height > 10000 || Math.max(meta.width/meta.height,meta.height/meta.width)>20)
    throw new DocumentError('Изображение превышает ограничения Telegram');
  const digest = hash(png), id = randomUUID();
  await db.query('INSERT INTO workspace_media(id,digest,mime,width,height,content) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT(digest) DO NOTHING',
    [id,digest,'image/png',meta.width,meta.height,png]);
  const row=(await db.query('SELECT id,mime,width,height FROM workspace_media WHERE digest=$1',[digest])).rows[0];
  await recordAssetOwner(db,row.id,ownerId);return row;
}
export async function mediaById(db,id) {
  requireId(id);
  const row = (await db.query('SELECT * FROM workspace_media WHERE id=$1',[id])).rows[0] ||
    (await db.query('SELECT * FROM workspace_assets WHERE id=$1',[id])).rows[0];
  if (!row) throw new DocumentError('Изображение не найдено',404);
  return row;
}
export async function mediaBytes(row,max=10_000_000) {
  if(row.content)return row.content;
  if(Number(row.size)>max)throw new DocumentError('Файл слишком большой для обработки',413);
  const response=new Response(await assetStream(row));return Buffer.from(await response.arrayBuffer());
}
async function event(db,type,payload) {
  await db.query('INSERT INTO workspace_events(id,type,payload) VALUES ($1,$2,$3)',[randomUUID(),type,JSON.stringify(payload)]);
}
async function version(db,id,rev,doc) {
  await db.query('INSERT INTO workspace_post_versions(post_id,revision,document) VALUES ($1,$2,$3)',[id,rev,JSON.stringify(doc)]);
}
export async function getPost(db,id) {
  requireId(id);
  const row = (await db.query('SELECT * FROM workspace_posts WHERE id=$1',[id])).rows[0];
  if (!row) throw new DocumentError('Пост не найден',404);
  return row;
}
export async function postWithDeliveries(db,post) {
  const deliveries=(await db.query("SELECT id,target,status,external_id,revision,deleted_at,updated_at,snapshot->'document' AS document FROM workspace_deliveries WHERE post_id=$1 ORDER BY created_at DESC",[post.id])).rows;
  const schedules=(await db.query("SELECT id,target,revision,run_at,time_zone,status,error,delivery_id FROM workspace_schedules WHERE post_id=$1 ORDER BY created_at DESC",[post.id])).rows;
  const operations=(await db.query("SELECT o.id,o.delivery_id,o.action,o.status,o.error FROM workspace_message_operations o JOIN workspace_deliveries d ON d.id=o.delivery_id WHERE d.post_id=$1 AND o.status IN ('working','unknown') ORDER BY o.created_at DESC",[post.id])).rows;
  return {...post,deliveries,schedules,operations,published:deliveries.some(d=>d.status==='sent'&&!d.deleted_at)};
}
export async function createPost(db,document = emptyDocument(),requestKey = '',workspaceId = null) {
  validateDocument(document,{draft:true});
  if (requestKey && (typeof requestKey !== 'string' || requestKey.length > 200)) throw new DocumentError('Некорректный ключ запроса');
  return inTransaction(db,async c => {
    if (requestKey) {
      // Serialize requests with the same idempotency key.
      await c.query('SELECT pg_advisory_xact_lock(hashtext($1))',[requestKey]);
      const old = (await c.query('SELECT post_id,request_hash FROM workspace_requests WHERE key=$1',[requestKey])).rows[0];
      if (old) {
        if(old.request_hash!==hash(JSON.stringify(document))) throw new DocumentError('Ключ уже использован для другого поста',409);
        return getPost(c,old.post_id);
      }
    }
    const id = randomUUID();
    await c.query("INSERT INTO workspace_posts(id,origin,document,workspace_id) VALUES ($1,'manual',$2,$3)",[id,JSON.stringify(document),workspaceId]);
    await version(c,id,1,document);
    if (requestKey) await c.query('INSERT INTO workspace_requests(key,post_id,request_hash) VALUES ($1,$2,$3)',[requestKey,id,hash(JSON.stringify(document))]);
    await event(c,'post.created',{postId:id,revision:1});
    return getPost(c,id);
  });
}
export async function updatePost(db,id,revision,document,assignWorkspaceId=null) {
  requireId(id); validateDocument(document,{draft:true});
  return inTransaction(db,async c => {
    const row = (await c.query('SELECT * FROM workspace_posts WHERE id=$1 FOR UPDATE',[id])).rows[0];
    if (!row||row.removed_at) throw new DocumentError('Пост не найден',404);
    if (row.revision !== revision) throw new DocumentError('Пост изменился. Загрузите актуальную версию',409);
    if(assignWorkspaceId&&(row.workspace_id||row.origin!=='manual'||row.document.target))throw new DocumentError('Пространство уже выбрано',409);
    const active = (await c.query("SELECT id FROM workspace_deliveries WHERE post_id=$1 AND status='sending'",[id])).rows[0];
    if (active) throw new DocumentError('Публикация выполняется',409);
    if(!assignWorkspaceId && !row.suggested && isDeepStrictEqual(row.document,document)) return row;
    const rev = revision + 1;
    await c.query('UPDATE workspace_posts SET document=$1,revision=$2,modified=true,updated_at=now(),workspace_id=COALESCE($4,workspace_id) WHERE id=$3',[JSON.stringify(document),rev,id,assignWorkspaceId]);
    await version(c,id,rev,document); await event(c,'post.changed',{postId:id,revision:rev});
    return getPost(c,id);
  });
}
export async function removePost(db,id,revision) {
  if(!Number.isInteger(revision)||revision<1)throw new DocumentError('Проверьте версию поста');
  const identity=await getPost(db,id);
  await inTransaction(db,async c=>{
    await lockSource(c,identity.origin,identity.source_id);
    const post=(await c.query('SELECT revision,removed_at FROM workspace_posts WHERE id=$1 FOR UPDATE',[id])).rows[0];
    if(!post||post.removed_at)throw new DocumentError('Пост не найден',404);
    if(post.revision!==revision)throw new DocumentError('Пост изменился. Откройте актуальную версию.',409);
    const deliveries=(await c.query(
      "SELECT id FROM workspace_deliveries WHERE post_id=$1 AND status IN ('sending','unknown')",[id])).rows;
    if(deliveries.length)throw new DocumentError('Сначала дождитесь отправки или проверьте её результат.',409);
    const operations=(await c.query(
      "SELECT o.id FROM workspace_message_operations o JOIN workspace_deliveries d ON d.id=o.delivery_id WHERE d.post_id=$1 AND o.status IN ('working','unknown')",[id])).rows;
    if(operations.length)throw new DocumentError('Сначала проверьте результат изменения опубликованного сообщения.',409);
    const schedules=(await c.query(
      "SELECT status FROM workspace_schedules WHERE post_id=$1 AND status IN ('scheduled','running','unknown') FOR UPDATE",[id])).rows;
    if(schedules.some(({status})=>status!=='scheduled'))
      throw new DocumentError('Сначала проверьте отправку по расписанию.',409);
    await c.query("UPDATE workspace_schedules SET status='cancelled',generation=generation+1,updated_at=now() WHERE post_id=$1 AND status='scheduled'",[id]);
    await c.query('UPDATE workspace_posts SET removed_at=now(),updated_at=now() WHERE id=$1',[id]);
  });
}
export async function sourcePost(db,origin,id) {
  return (await db.query('SELECT * FROM workspace_posts WHERE origin=$1 AND source_id=$2',[origin,id])).rows[0] || null;
}
export async function syncLegacyIfReady(db,id) {
  try { if(await workspaceReady(db)) await syncSource(db,'legacy',id); }
  catch(e){console.error('Синхронизация старого поста',e.message);}
}
export async function syncSource(db,origin,id) {
  requireId(id);
  if (!['dot','legacy'].includes(origin)) throw new DocumentError('Некорректный источник');
  return inTransaction(db,async c => {
    await lockSource(c,origin,id);
    const table = origin === 'dot' ? 'dot_tasks' : 'drafts';
    const src = (await c.query('SELECT * FROM ' + table + ' WHERE id=$1 FOR UPDATE',[id])).rows[0];
    if (!src || (origin === 'dot' && (src.snapshot?.process !== 'post' || !src.result)) ||
      (origin === 'legacy' && src.status === 'archived')) return null;
    let post = (await c.query('SELECT * FROM workspace_posts WHERE origin=$1 AND source_id=$2 FOR UPDATE',[origin,id])).rows[0];
    if(post?.removed_at)return post;
    const doc = origin === 'dot' ? fromTask(src) : fromLegacy(src);
    if (!post) {
      const pid = randomUUID();
      await c.query('INSERT INTO workspace_posts(id,origin,source_id,source_revision,document,created_at) VALUES ($1,$2,$3,$4,$5,$6)',
        [pid,origin,id,src.revision,JSON.stringify(doc),src.created_at]);
      await version(c,pid,1,doc); await event(c,'post.created',{postId:pid,revision:1,origin});
      post = await getPost(c,pid);
    } else if (post.source_revision !== src.revision) {
      if (!post.modified) {
        await c.query('UPDATE workspace_posts SET document=$1,source_revision=$2,revision=revision+1,updated_at=now() WHERE id=$3',
          [JSON.stringify(doc),src.revision,post.id]);
        await version(c,post.id,post.revision+1,doc);
        await event(c,'post.changed',{postId:post.id,revision:post.revision+1});
      } else {
        await c.query('UPDATE workspace_posts SET suggested=$1,source_revision=$2,revision=revision+1,updated_at=now() WHERE id=$3',
          [JSON.stringify(doc),src.revision,post.id]);
        await version(c,post.id,post.revision+1,post.document);
        await event(c,'post.changed',{postId:post.id,revision:post.revision+1});
      }
      post = await getPost(c,post.id);
    }
    // Preserve historical deliveries and uncertain outcomes across both sources.
    let receipts = [];
    if (origin === 'dot') {
      receipts = (await c.query('SELECT * FROM dot_publications WHERE task_id=$1',[id])).rows.map(p=>({
        platform:p.platform, status:p.status, external:p.external_id,
        target:p.platform === 'telegram' ? 'telegram:' + (src.settings?.channel || src.snapshot?.channel || 'unknown') : p.platform + ':default'
      }));
      if (!receipts.length && src.status === 'done' && src.external_id)
        receipts.push({platform:'telegram',status:'sent',external:src.external_id,target:'telegram:'+(doc.target?.replace(/^telegram:/,'') || 'unknown')});
      if (!receipts.length && ['sending','unknown'].includes(src.status))
        receipts.push({platform:'telegram',status:'unknown',target:'telegram:'+(doc.target?.replace(/^telegram:/,'') || 'unknown')});
    } else if (['published','publishing','publication_unknown'].includes(src.status)) {
      receipts.push({platform:'telegram',status:src.status==='published'?'sent':'unknown',
        external:src.publication_message_id, target:'telegram:'+(process.env.TARGET_CHANNEL_ID || 'unknown')});
    }
    for (const r of receipts) {
      if (!['sent','unknown','sending'].includes(r.status)) continue;
      const recorded = (await c.query("SELECT id FROM workspace_deliveries WHERE post_id=$1 AND platform=$2 AND status IN ('sent','sending','unknown')",[post.id,r.platform])).rows[0];
      if (recorded) continue;
      await c.query('INSERT INTO workspace_deliveries(id,post_id,revision,target,platform,plan_hash,snapshot,status,external_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT DO NOTHING',
        [randomUUID(),post.id,post.revision,r.target,r.platform,'imported',JSON.stringify({origin,sourceId:id}),r.status==='sending'?'unknown':r.status,r.external || null]);
    }
    return post;
  });
}
export async function syncAllSources(db) {
  const tasks = (await db.query(`SELECT t.id FROM dot_tasks t LEFT JOIN workspace_posts p ON p.origin='dot' AND p.source_id=t.id
    WHERE p.removed_at IS NULL AND t.snapshot->>'process'='post' AND t.result IS NOT NULL AND (p.id IS NULL OR p.source_revision<>t.revision
      OR ((t.external_id IS NOT NULL OR t.status IN ('unknown','sending')) AND NOT EXISTS
        (SELECT 1 FROM workspace_deliveries d WHERE d.post_id=p.id AND d.status IN ('sent','unknown','sending'))))`)).rows;
  const legacy = (await db.query(`SELECT d.id FROM drafts d LEFT JOIN workspace_posts p ON p.origin='legacy' AND p.source_id=d.id
    WHERE p.removed_at IS NULL AND d.status<>'archived' AND (p.id IS NULL OR p.source_revision<>d.revision
      OR (d.status IN ('published','publishing','publication_unknown') AND NOT EXISTS
        (SELECT 1 FROM workspace_deliveries w WHERE w.post_id=p.id AND w.status IN ('sent','unknown','sending'))))`)).rows;
  for (const row of tasks) await syncSource(db,'dot',row.id);
  for (const row of legacy) await syncSource(db,'legacy',row.id);
  // Recover covers for imported drafts. The unique event key makes this repeatable.
  await db.query(`INSERT INTO workspace_events(id,type,payload)
    SELECT gen_random_uuid(),'cover.requested',jsonb_build_object('postId',p.id,'sourceRevision',p.source_revision)
    FROM workspace_posts p WHERE p.removed_at IS NULL AND p.origin='dot' AND NOT p.modified
      AND p.document->'cover'->>'mode'='faber' AND p.document->'cover'->>'assetId' IS NULL
      AND NOT EXISTS (SELECT 1 FROM workspace_deliveries d WHERE d.post_id=p.id AND d.status IN ('sent','sending','unknown'))
    ON CONFLICT DO NOTHING`);
}
export async function hydrateCover(db,post) {
  if (post.removed_at || post.document.cover?.mode === 'none' || post.document.cover?.assetId || post.origin === 'manual') return post;
  let bytes;
  if (post.origin === 'dot') bytes = (await db.query('SELECT image FROM dot_assets WHERE task_id=$1 AND revision=$2',[post.source_id,post.source_revision])).rows[0]?.image;
  if (post.origin === 'legacy') {
    const file = (await db.query('SELECT image_file_id FROM drafts WHERE id=$1',[post.source_id])).rows[0]?.image_file_id;
    if (file) {
      try { bytes = await downloadBotFile(file); }
      catch { return post; }
    }
  }
  if (!bytes) return post;
  const media = await storeMedia(db,bytes);
  // Hydration only fills an absent asset and never overwrites a concurrent edit.
  await inTransaction(db,async c => {
    const current = (await c.query('SELECT * FROM workspace_posts WHERE id=$1 FOR UPDATE',[post.id])).rows[0];
    if (current.removed_at || current.revision !== post.revision || current.document.cover?.assetId) return;
    const doc = {...current.document,cover:{...current.document.cover,assetId:media.id}};
    const rev = current.revision + 1;
    await c.query('UPDATE workspace_posts SET document=$1,revision=$2,updated_at=now() WHERE id=$3',[JSON.stringify(doc),rev,post.id]);
    await version(c,post.id,rev,doc);
  });
  return getPost(db,post.id);
}
export async function listPosts(db,{summary=false,cursor,limit=30,search='',status='all',targets=null,workspaceId=undefined}={}) {
  limit = Math.max(1,Math.min(100,Number(limit)||30));
  let point = null;
  if (cursor) {
    try { point = JSON.parse(Buffer.from(cursor,'base64url').toString()); requireId(point.id); if (!Number.isFinite(Date.parse(point.date))) throw Error(); }
    catch { throw new DocumentError('Некорректная страница'); }
  }
  const archiveEnabled=process.env.WORKSPACE_ARCHIVE_ENABLED==='1';
  const rows = (await db.query(`WITH facts AS (
    SELECT p.*, EXISTS(SELECT 1 FROM workspace_deliveries d WHERE d.post_id=p.id AND d.status='sent' AND d.deleted_at IS NULL) AS published,
      EXISTS(SELECT 1 FROM workspace_deliveries d WHERE d.post_id=p.id AND d.status IN ('unknown','rejected')) AS has_error,
      EXISTS(SELECT 1 FROM workspace_deliveries d WHERE d.post_id=p.id AND d.status='sent' AND d.deleted_at IS NULL AND d.revision<p.revision
        AND EXISTS(SELECT 1 FROM workspace_post_versions v WHERE v.post_id=p.id AND v.revision>d.revision AND v.content_changed)) AS edited,
      EXISTS(SELECT 1 FROM workspace_schedules s WHERE s.post_id=p.id AND s.status IN ('scheduled','running')) AS scheduled
    FROM workspace_posts p WHERE p.removed_at IS NULL)
    SELECT ${summary ? `id,revision,origin,updated_at,pinned,published,scheduled,has_error,edited,
      jsonb_build_object('title',document->'title','cover',document->'cover',
       'markdown',left(document->>'markdown',512),'blockDocument',jsonb_build_object('blocks',
       (SELECT jsonb_agg(jsonb_build_object('text',b->'text','summary',b->'summary')) FROM (SELECT b FROM jsonb_array_elements(CASE WHEN jsonb_typeof(document#>'{blockDocument,blocks}')='array' THEN document#>'{blockDocument,blocks}' ELSE '[]'::jsonb END) b WHERE b ? 'text' OR b ? 'summary' LIMIT 4) first_blocks)
       )) AS document` : '*'},updated_at::text AS cursor_time FROM facts p WHERE ($1::timestamptz IS NULL OR (p.pinned,p.updated_at,p.id)<($6::boolean,$1::timestamptz,$2::uuid))
    AND ($8::text[] IS NULL OR (p.document->>'target'=ANY($8) AND
      NOT EXISTS(SELECT 1 FROM jsonb_object_keys(COALESCE(p.document->'variants','{}'::jsonb)) k WHERE k LIKE '%:%' AND NOT (k=ANY($8))) AND
      NOT EXISTS(SELECT 1 FROM workspace_deliveries d WHERE d.post_id=p.id AND NOT (d.target=ANY($8))) AND
      NOT EXISTS(SELECT 1 FROM workspace_schedules s WHERE s.post_id=p.id AND NOT (s.target=ANY($8)))))
    AND (NOT $10::boolean OR p.workspace_id IS NOT DISTINCT FROM $9::uuid)
    AND ($3='' OR p.document->>'markdown' ILIKE '%' || $3 || '%' OR p.document->>'title' ILIKE '%' || $3 || '%')
    AND (($7::boolean AND $4='archive' AND p.archived) OR
      (NOT p.archived AND $4<>'archive' AND ($4='all' OR ($4='published' AND p.published) OR
       ($4='draft' AND NOT p.published AND NOT p.scheduled) OR ($4='scheduled' AND p.scheduled) OR
       ($4='edited' AND p.edited) OR ($4='error' AND p.has_error))))
    ORDER BY p.pinned DESC,p.updated_at DESC,p.id DESC LIMIT $5`,[point?.date || null,point?.id || null,search,status,limit+1,!!point?.pinned,archiveEnabled,targets,workspaceId||null,workspaceId!==undefined])).rows;
  const more = rows.length > limit; if (more) rows.pop();
  const last = rows.at(-1);
  return {rows,archiveEnabled,next:more ? Buffer.from(JSON.stringify({date:last.cursor_time,id:last.id,pinned:last.pinned})).toString('base64url') : null};
}
export async function setPostFlags(db,id,{pinned,archived}) {
  requireId(id);
  if(pinned!==undefined&&typeof pinned!=='boolean'||archived!==undefined&&typeof archived!=='boolean')
    throw new DocumentError('Некорректные настройки библиотеки');
  if(archived!==undefined&&process.env.WORKSPACE_ARCHIVE_ENABLED!=='1')throw new DocumentError('Архив выключен');
  const row=(await db.query('UPDATE workspace_posts SET pinned=COALESCE($2,pinned),archived=COALESCE($3,archived) WHERE id=$1 AND removed_at IS NULL RETURNING *',
    [id,pinned??null,archived??null])).rows[0];
  if(!row)throw new DocumentError('Пост не найден',404);return row;
}
