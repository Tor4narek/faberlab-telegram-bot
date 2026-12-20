import { randomUUID, createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { inTransaction } from './db.mjs';
import { tg, sendPhotoBytes } from './telegram.mjs';
import { renderCover } from './cover.mjs';
import { escapeHtml } from './post.mjs';
import { defaultTopic, topicOptions } from './topics.mjs';
import { notifyDotOfNewTask } from './dot-handoff.mjs';

const hash = value => createHash('sha256').update(value).digest('hex');
export class DotError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
const fail = (message, status) => { throw new DotError(message, status); };
export function equal(a, b) {
  const x = Buffer.from(a ?? ''), y = Buffer.from(b ?? '');
  return x.length === y.length && timingSafeEqual(x, y);
}
const secret = () => process.env.DOT_SESSION_SECRET || '';
export function sessionFor(password) {
  if (!secret()) fail('Вход не настроен', 503);
  const role = process.env.DOT_BOARD_PASSWORD && equal(password, process.env.DOT_BOARD_PASSWORD) ? 'dot' :
    process.env.EDITOR_BOARD_PASSWORD && equal(password, process.env.EDITOR_BOARD_PASSWORD) ? 'editor' : null;
  if (!role) fail('Неверный пароль', 401);
  const payload = Buffer.from(JSON.stringify({ role, exp: Date.now() + 8 * 3600000 })).toString('base64url');
  return payload + '.' + createHmac('sha256', secret()).update(payload).digest('base64url');
}
export function readSession(token) {
  if (!secret() || !token) return null;
  const [payload, sig] = token.split('.');
  if (!payload || !equal(sig, createHmac('sha256', secret()).update(payload).digest('base64url'))) return null;
  try { const s = JSON.parse(Buffer.from(payload, 'base64url')); return s.exp > Date.now() && ['dot','editor','workspace'].includes(s.role) ? s.role : null; } catch { return null; }
}
const str = (v, name, max = 4000) => {
  if (typeof v !== 'string' || !v.trim() || v.length > max) fail('Проверьте поле «' + name + '»');
  return v.trim();
};
const defaults = {
  post: {
    name: 'ИИ-инструменты для бизнеса', process: 'post',
    fields: [{ key: 'additional_prompt', label: 'Дополнительный промпт', type: 'text', required: false }],
    instruction: 'Найди полезный ИИ-инструмент для бизнеса. Проверь первоисточник, стоимость и доступность из России. Подготовь заголовок, 2–3 абзаца и ссылку на демо.',
    format: '{title}\n\n{paragraphs}\n\n{action_label} → {action_url}\n\n{hashtags}\n\n{signature}',
    signature: 'ой, да куда мы лезем…\ntg | faberlab@inbox.ru\nfaberlab.tech',
    hashtags: '#faber_технологии', cover: 'faber', channel: '',
  },
  email: {
    name: 'Компания и письмо', process: 'email',
    fields: [{ key: 'additional_prompt', label: 'Дополнительный промпт', type: 'text', required: false }],
    instruction: 'Найди одну подходящую компанию. Изучи сайт, укажи источники и гипотезы, предложи услугу Faber Lab и подготовь персональное письмо. Не выдумывай контакты.',
    subject: '{email_subject}', format: '{email_body}\n\n{signature}', signature: 'Команда Faber Lab\nfaberlab.tech', sender: 'smtp',
  },
};
export const seedTemplates = defaults;
export { resultExample } from './dot-example.js';
export async function initializeDot(db) {
  for (const [kind, data] of Object.entries(defaults)) {
    await db.query('INSERT INTO dot_templates(id,data) VALUES ($1,$2) ON CONFLICT DO NOTHING',
      [kind === 'post' ? '00000000-0000-4000-8000-000000000001' : '00000000-0000-4000-8000-000000000002', JSON.stringify(data)]);
  }
}
export async function recoverDotTasks(db) {
  await db.query("UPDATE dot_tasks SET status='new',owner=NULL,attempt=NULL,lease_until=NULL WHERE status='working' AND lease_until<now()");
  await db.query("UPDATE dot_tasks SET status='unknown',delivery='Проверьте отправку' WHERE status='sending' AND updated_at<now()-interval '5 minutes'");
}
export async function createTask(db, templateId, inputs, kind, owner='Редактор', {requestId,notificationOptions}={}) {
  if(requestId!=null){
    if(typeof requestId!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId))
      fail('Некорректный ID запроса');
    const existing=await db.query('SELECT id FROM dot_tasks WHERE id=$1',[requestId]);
    if(existing.rows.length)return existing.rows[0].id;
  }
  const {makeLeadTemplate}=kind==='leads'?await import('./leads.mjs'):{};
  const template = templateId
    ? (await db.query('SELECT data FROM dot_templates WHERE id=$1', [templateId])).rows[0]?.data
    : kind==='leads'?await makeLeadTemplate(db,inputs,owner):{...structuredClone(defaults.post),channel:process.env.TARGET_CHANNEL_ID||''};
  if (!template) fail('Шаблон не найден', 404);
  if(kind==='post'&&!templateId){
    const raw=inputs??{};
    const topic=raw.topic?str(raw.topic,'тема или источник',2000):'';
    const additional_prompt=raw.additional_prompt?str(raw.additional_prompt,'дополнительные пожелания'): '';
    const post_template_id=raw.post_template_id;
    inputs={...(topic?{topic}:{}),...(additional_prompt?{additional_prompt}:{}),...(post_template_id?{post_template_id}:{})};
    if(post_template_id){
      if(typeof post_template_id!=='string'||!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(post_template_id))fail('Некорректный шаблон поста');
      const saved=(await db.query('SELECT name,document FROM workspace_post_templates WHERE id=$1',[post_template_id])).rows[0];
      if(!saved)fail('Шаблон поста не найден',404);
      const {exportMarkdown}=await import('./post-blocks.mjs');
      template.postReference={name:saved.name,markdown:saved.document.blockDocument?exportMarkdown(saved.document.blockDocument):saved.document.markdown};
    }
    if(topic||template.postReference){
      template.name=template.postReference?'Пост · '+template.postReference.name:'Подготовить пост';
      template.instruction='Подготовь черновик поста по теме или источнику в inputs.topic. Если темы нет, найди полезный ИИ-инструмент для бизнеса. Учти дополнительные пожелания. Если есть postReference, используй его структуру, тон и постоянную подпись, а факты и примеры замени по заданию. В post_markdown верни полный текст готового черновика без внешних изображений и ссылок asset:. Подтверди утверждения первоисточником. Публикацию оставь редактору.';
      template.customPost=true;
    }
  }
  for (const f of template.fields) {
    const v = inputs?.[f.key];
    if (v == null || v === '') { if (f.required) fail('Заполните ' + f.label); continue; }
    if (f.type === 'number' && !Number.isFinite(Number(v))) fail('Нужно число: ' + f.label);
    if (f.type === 'url' && !/^https:\/\//.test(String(v))) fail('Нужна HTTPS-ссылка: ' + f.label);
    if (f.type === 'select' && !f.options.includes(v)) fail('Выберите значение: ' + f.label);
  }
  const id = (requestId??randomUUID()).toLowerCase();
  if(template.process==='post') template.instruction+=template.customPost
    ? '\n\nЕсли для поста нужен скриншот, укажи tool_url и прикрепи PNG или JPG до 3 МБ в карточке до сдачи. Для поста без обложки оставь tool_url и cover_title пустыми.'
    : '\n\nОткройте инструмент в своём браузере, сделайте скриншот видимой страницы и сохраните PNG или JPG до 3 МБ. Прикрепите файл в блоке «Скриншот инструмента» до сдачи JSON. Сервер вставит его в обложку. Если скриншот сделать не удалось, укажите причину в editor_note.';
  const saved=await db.query(
    'INSERT INTO dot_tasks(id,template_id,snapshot,inputs) VALUES ($1,$2,$3,$4) ON CONFLICT(id) DO NOTHING RETURNING id',
    [id,templateId||null,JSON.stringify(template),JSON.stringify(inputs??{})]);
  if(saved.rows.length){
    try { await notifyDotOfNewTask(db,id,notificationOptions); }
    catch { console.warn('Dot notification status could not be saved'); }
  }
  return id;
}
export async function taskById(db, id) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) fail('Некорректный ID');
  const row = (await db.query('SELECT * FROM dot_tasks WHERE id=$1', [id])).rows[0];
  if (!row) fail('Задача не найдена', 404);
  return row;
}
export async function claimTask(db, id, actor) {
  await taskById(db, id);
  const attempt = randomUUID();
  const r = await db.query("UPDATE dot_tasks SET status='working',owner=$1,attempt=$2,lease_until=now()+interval '30 minutes',updated_at=now() WHERE id=$3 AND (status='new' OR (status='working' AND lease_until<now())) RETURNING *", [actor, attempt, id]);
  if (!r.rowCount) fail('Задача уже занята', 409);
  return r.rows[0];
}
export async function workAction(db, id, actor, attempt, action, question) {
  const status = { heartbeat: 'working', release: 'new', block: 'blocked' }[action];
  if (!status) fail('Неизвестное действие');
  const q = action === 'block' ? str(question, 'Вопрос') : null;
  const r = await db.query("UPDATE dot_tasks SET status=$1,question=$2,lease_until=CASE WHEN $1='working' THEN now()+interval '30 minutes' ELSE NULL END,updated_at=now() WHERE id=$3 AND owner=$4 AND attempt=$5 AND status='working' AND lease_until>now() RETURNING *", [status, q, id, actor, attempt]);
  if (!r.rowCount) fail('Срок работы истёк или задача изменилась', 409);
  return r.rows[0];
}
function validateResult(process, result, template = {}) {
  if (!result || typeof result !== 'object' || Array.isArray(result)) fail('Нужен объект ответа');
  if(process==='leads'){
    if(!Array.isArray(result.companies)||result.companies.length>(template.leadSearch?.count||10)) fail('Проверьте количество компаний');
    return;
  }
  if(process==='post'&&template.customPost){
    for(const key of ['title','source_url'])str(result[key],key);
    str(result.post_markdown,'текст поста',16000);
    for (const key of ['source_url',...(result.tool_url?['tool_url']:[])]) {
      try {const url=new URL(result[key]);if(url.protocol!=='https:'||url.username||url.password)throw Error();} catch {fail('Нужна HTTPS-ссылка: '+key);}
    }
    return;
  }
  const required = process === 'post' ? ['tool_name','title','source_url','action_url','action_label','tool_url','cover_title','checked_at'] :
    ['company_name','website','analysis','service_proposal','email_subject','email_body'];
  for (const key of required) str(result[key], key);
  if (process === 'post' && (!Array.isArray(result.paragraphs) || !result.paragraphs.length || result.paragraphs.some(p => typeof p !== 'string' || !p.trim()))) fail('Нужны абзацы');
  if (process === 'email' && (!Array.isArray(result.source_urls) || !result.source_urls.length || result.source_urls.some(x => typeof x !== 'string'))) fail('Нужны ссылки на источники');
  for (const k of process === 'post' ? ['source_url','action_url','tool_url'] : ['website']) {
    try { if (new URL(result[k]).protocol !== 'https:') throw Error(); } catch { fail('Нужна HTTPS-ссылка: ' + k); }
  }
  for (const f of template.responseFields ?? []) {
    const v = result[f.key];
    if (v == null || v === '') { if (f.required) fail('Заполните ' + f.key); continue; }
    if (f.type === 'number' && typeof v !== 'number') fail('Нужно число: ' + f.key);
    if (f.type !== 'number' && typeof v !== 'string') fail('Нужен текст: ' + f.key);
    if (f.type === 'url' && !/^https:\/\//.test(v)) fail('Нужна HTTPS-ссылка: ' + f.key);
  }
}
export async function submitTask(db, id, actor, attempt, result) {
  return inTransaction(db, async client => {
    const row = (await client.query('SELECT * FROM dot_tasks WHERE id=$1 FOR UPDATE', [id])).rows[0];
    if (!row) fail('Задача не найдена', 404);
    const digest = hash(JSON.stringify(result));
    if (row.attempt === attempt && row.owner === actor && row.result_hash === digest) return { ...row, duplicate: true };
    if (row.status !== 'working' || row.owner !== actor || row.attempt !== attempt || new Date(row.lease_until) <= new Date()) fail('Захват недействителен', 409);
    validateResult(row.snapshot.process, result, row.snapshot);
    if(row.snapshot.customPost){
      const {compileDocument,emptyDocument}=await import('./post-document.mjs');
      let compiled;
      try{compiled=compileDocument({...emptyDocument(),markdown:result.post_markdown});}catch{fail('Проверьте Markdown поста');}
      if(compiled.assetIds?.length)fail('Медиа добавляется через редактор или скриншот задачи');
      if(compiled.errors?.length)fail(compiled.errors[0]?.message||'Проверьте Markdown поста');
    }
    let report=null;
    if(['leads','email'].includes(row.snapshot.process)){
      const {ingestLeadResult}=await import('./leads.mjs');
      report=await ingestLeadResult(client,row,result);
    }
    const r = report
      ? await client.query("UPDATE dot_tasks SET result=$1,result_hash=$2,lead_report=$4,status='review',revision=revision+1,updated_at=now() WHERE id=$3 RETURNING *", [JSON.stringify(result), digest, id, JSON.stringify(report)])
      : await client.query("UPDATE dot_tasks SET result=$1,result_hash=$2,status='review',revision=revision+1,updated_at=now() WHERE id=$3 RETURNING *", [JSON.stringify(result), digest, id]);
    return { ...r.rows[0], duplicate: false };
  });
}
export function formatText(format, result, settings) {
  const values = { ...result, signature: settings.signature ?? '', hashtags: settings.hashtags ?? '' };
  return format.replace(/\{([a-z][a-z0-9_]*)\}/g, (_, key) => {
    if (!(key in values)) fail('Неизвестное поле ' + key);
    return Array.isArray(values[key]) ? values[key].join('\n\n') : String(values[key] ?? '');
  }).replace(/\n{3,}/g, '\n\n').trim();
}
export function formatted(row) {
  const settings = { ...row.snapshot, ...row.settings };
  const result = row.result ?? {};
  return {
    body: row.snapshot.customPost ? result.post_markdown||'' : formatText(settings.format, result, settings),
    subject: settings.process === 'email' ? formatText(settings.subject, result, settings) : '',
    channel: settings.channel, sender: settings.sender, cover: settings.cover,
  };
}
export async function saveReview(db, id, revision, result, settings) {
  const row = await taskById(db, id);
  if(['leads','email'].includes(row.snapshot.process))fail('Редактируйте результат в карточке лида',403);
  if (row.status !== 'review' || row.revision !== revision) fail('Карточка изменилась', 409);
  const allowed = row.snapshot.process === 'post' ? ['format','signature','hashtags','cover','channel','threads_text'] : ['format','subject','signature','sender','recipient'];
  const merged = { ...row.settings, ...Object.fromEntries(Object.entries(settings ?? {}).filter(([key]) => allowed.includes(key))) };
  if (Object.values(merged).some(v => typeof v !== 'string')) fail('Настройки должны быть строками');
  if (merged.cover && !['faber','none','upload'].includes(merged.cover)) fail('Выберите вариант обложки');
  validateResult(row.snapshot.process, result, row.snapshot);
  formatted({ ...row, result, settings: merged });
  const history = [...row.history, { revision: row.revision, result: row.result, settings: row.settings }];
  const r = await db.query("UPDATE dot_tasks SET result=$1,settings=$2,history=$3,revision=revision+1,updated_at=now() WHERE id=$4 AND revision=$5 AND status='review' RETURNING *", [JSON.stringify(result), JSON.stringify(merged), JSON.stringify(history), id, revision]);
  if (!r.rowCount) fail('Карточка изменилась', 409);
  return r.rows[0];
}
export async function reviewAction(db, id, revision, action, comment) {
  const row = await taskById(db, id);
  if (row.status !== 'review' || row.revision !== revision) fail('Карточка изменилась', 409);
  if (!['revise','close','reject'].includes(action)) fail('Неизвестное действие');
  if (action === 'revise') str(comment, 'Комментарий');
  const history = [...row.history, { revision, result: row.result, settings: row.settings, comment: comment || '', action }];
  const status = action === 'revise' ? 'new' : action === 'close' ? 'done' : 'closed';
  const r = await db.query("UPDATE dot_tasks SET status=$1,history=$2,question=$3,owner=NULL,attempt=NULL,lease_until=NULL,result=CASE WHEN $1='new' THEN NULL ELSE result END,result_hash=NULL,revision=revision+1,updated_at=now() WHERE id=$4 AND revision=$5 AND status='review' RETURNING *", [status, JSON.stringify(history), comment || null, id, revision]);
  if (!r.rowCount) fail('Карточка изменилась', 409);
  return r.rows[0];
}
export async function prepareCover(db, id, revision, uploaded) {
  const row = await taskById(db, id);
  if (row.status !== 'review' || row.revision !== revision || row.snapshot.process !== 'post') fail('Карточка изменилась', 409);
  const cover = row.settings.cover ?? row.snapshot.cover;
  if (cover === 'none') return;
  let png;
  if (uploaded) {
    png = Buffer.from(uploaded, 'base64');
    if (png.length > 9_000_000 || !(png[0] === 0xff && png[1] === 0xd8 || png.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))) fail('Нужен PNG или JPG до 9 МБ');
  } else {
    if (cover !== 'faber') fail('Загрузите изображение');
    const attachment=(await db.query('SELECT image FROM dot_screenshots WHERE task_id=$1 AND attempt=$2',[id,row.attempt])).rows[0];
    ({ png } = await renderCover({ title: row.result.cover_title, toolName: row.result.tool_name, toolUrl: row.result.tool_url, screenshot:attachment?.image }));
  }
  await db.query('INSERT INTO dot_assets(task_id,revision,image) VALUES ($1,$2,$3) ON CONFLICT(task_id) DO UPDATE SET revision=$2,image=$3', [id, revision, png]);
}
export async function deliver(db, id, revision, platform = 'telegram') {
  const row = await taskById(db, id);
  if(row.snapshot.process!=='post')fail('Отправка писем доступна только из карточки лида',403);
  if (!['review','done'].includes(row.status) || row.revision !== revision) fail('Карточка изменилась', 409);
  if (row.snapshot.process === 'post') {
    const { workspaceReady } = await import('./workspace-posts.mjs');
    if (await workspaceReady(db)) {
      const { publishSource } = await import('./publishing.mjs');
      return publishSource(db,'dot',id,platform,revision);
    }
  }
  const output = formatted(row);
  if (!['telegram','threads'].includes(platform)) fail('Выберите площадку');
  const publicationPlatform = row.snapshot.process === 'email' ? 'email' : platform;
  const existing = (await db.query('SELECT status FROM dot_publications WHERE task_id=$1 AND platform=$2',[id,publicationPlatform])).rows[0];
  if (existing) fail('Отправка на эту площадку уже выполнена или требует проверки',409);
  if (row.external_id && row.snapshot.process === 'post' && platform === 'telegram' && !(await db.query('SELECT platform FROM dot_publications WHERE task_id=$1',[id])).rows.length) fail('Пост уже отправлен в Telegram',409);
  let send;
  if (row.snapshot.process === 'post' && platform === 'threads') {
    const { mailConfig } = await import('./connections.mjs');
    const account = await mailConfig(db,'threads');
    if (!account) fail('Подключите Threads в настройках');
    const text=row.settings.threads_text||output.body;
    if ([...text].length > 500) fail('Для Threads заполните короткий текст до 500 символов в настройках поста');
    send = async () => {
      const call=async (path,body) => {
        const response=await fetch('https://graph.threads.net/v1.0/'+account.id+'/'+path,{method:'POST',headers:{Authorization:'Bearer '+account.token,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(20000)});
        const data=await response.json(); if (!response.ok||!data.id) throw Error('Threads отклонил публикацию'); return data;
      };
      const container=await call('threads',{media_type:'TEXT',text});
      const published=await call('threads_publish',{creation_id:container.id}); return published.id;
    };
  } else if (row.snapshot.process === 'post') {
    const channel = (await db.query('SELECT * FROM dot_channels WHERE id=$1', [output.channel])).rows[0];
    if (!channel) fail('Выберите подключённый канал');
    const asset = (await db.query('SELECT image FROM dot_assets WHERE task_id=$1 AND revision=$2', [id, revision])).rows[0];
    if (output.cover !== 'none' && !asset) fail('Сначала подготовьте обложку');
    if (output.body.length > (asset && output.cover !== 'none' ? 1024 : 4096)) fail('Текст превышает лимит Telegram');
    send = () => asset && output.cover !== 'none'
      ? sendPhotoBytes(channel.id, asset.image, escapeHtml(output.body)).then(photo => String(photo.message_id))
      : tg('sendMessage', { chat_id: channel.id, text: output.body, disable_web_page_preview: true }).then(m => String(m.message_id));
  } else {
    const to = row.settings.recipient ?? row.result.contact_email;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to ?? '')) fail('Укажите адрес получателя');
    if ((row.settings.sender ?? row.snapshot.sender) !== 'smtp') fail('Выберите подключение SMTP');
    if (/[\r\n]/.test(output.subject)) fail('Тема письма содержит перенос строки');
    const { mailTransport } = await import('./connections.mjs');
    const { transport, from } = await mailTransport(db);
    send = () => transport.sendMail({ from, to, subject: output.subject, text: output.body }).then(r => r.messageId);
  }
  const publication=await db.query("INSERT INTO dot_publications(task_id,platform,revision,status) VALUES ($1,$2,$3,'sending') ON CONFLICT DO NOTHING RETURNING task_id",[id,publicationPlatform,revision]);
  if (!publication.rowCount) fail('Отправка уже запущена',409);
  const claimed = await db.query("UPDATE dot_tasks SET status='sending',updated_at=now() WHERE id=$1 AND revision=$2 AND status IN ('review','done') RETURNING id", [id, revision]);
  if (!claimed.rowCount) { await db.query("DELETE FROM dot_publications WHERE task_id=$1 AND platform=$2",[id,publicationPlatform]); fail('Карточка изменилась',409); }
  try {
    const external = await send();
    await db.query("UPDATE dot_publications SET status='sent',external_id=$1 WHERE task_id=$2 AND platform=$3",[external,id,publicationPlatform]);
    await db.query("UPDATE dot_tasks SET status='done',external_id=$1,delivery='sent',updated_at=now() WHERE id=$2", [external, id]);
    return external;
  } catch {
    await db.query("UPDATE dot_publications SET status='unknown' WHERE task_id=$1 AND platform=$2",[id,publicationPlatform]);
    await db.query("UPDATE dot_tasks SET status='unknown',delivery='Проверьте отправку',updated_at=now() WHERE id=$1", [id]);
    fail('Результат отправки неизвестен. Проверьте получателя перед повтором', 502);
  }
}
export async function resolveDelivery(db, id, revision, sent, reference) {
  const { workspaceReady, sourcePost }=await import('./workspace-posts.mjs');
  if(await workspaceReady(db)) {
    const post=await sourcePost(db,'dot',id);
    if(post) {
      const delivery=(await db.query("SELECT id FROM workspace_deliveries WHERE post_id=$1 AND status='unknown' ORDER BY created_at DESC LIMIT 1",[post.id])).rows[0];
      if(!delivery) fail('Нет отправки для проверки',409);
      const {resolvePostDelivery}=await import('./publishing.mjs');
      await resolvePostDelivery(db,post.id,delivery.id,sent,reference||'');
      return taskById(db,id);
    }
  }
  if (typeof sent !== 'boolean') fail('Укажите результат проверки');
  const r = await db.query("UPDATE dot_tasks SET status=$1,delivery=$2,external_id=$3,revision=revision+1,updated_at=now() WHERE id=$4 AND revision=$5 AND status='unknown' RETURNING *",
    [sent ? 'done' : 'review', sent ? 'Подтверждено редактором' : 'Разрешён повтор', reference || null, id, revision]);
  if (!r.rowCount) fail('Карточка изменилась', 409);
  if (r.rowCount) {
    if (sent) await db.query("UPDATE dot_publications SET status='sent',external_id=$1 WHERE task_id=$2 AND status IN ('unknown','sending')",[reference||null,id]);
    else await db.query("DELETE FROM dot_publications WHERE task_id=$1 AND status IN ('unknown','sending')",[id]);
  }
  return r.rows[0];
}
export function resultKeyboard(row) {
 if(row.status!=='review') return {inline_keyboard:[]};
 const client=row.snapshot.process==='email';
 return {inline_keyboard:[
  [{text:client?'Отправить письмо':'Отправить в Telegram',callback_data:'dt:confirm:'+row.id+':'+row.revision}],
  [{text:client?'Изменить':'Изменить текст',callback_data:'dt:'+(client?'editmail':'text')+':'+row.id+':'+row.revision}],
  ...(client?[[{text:'Оставить черновиком',callback_data:'dt:draft:'+row.id+':'+row.revision}]]:[])
 ]};
}
export async function notifyReview(row, db) {
  const chat = process.env.EDITOR_CHAT_ID;
  if (!chat) return;
  const topic = db ? topicOptions(await defaultTopic(db, chat)) : {};
  if(['leads','email'].includes(row.snapshot.process)){
    const report=row.lead_report;
    const summary=report?'Новых '+report.new+' · дополнено '+report.updated+' · на проверку '+(report.pending||0)+' · ошибок '+report.invalid:'Исследование готово';
    await tg('sendMessage',{chat_id:chat,...topic,text:'Лиды · '+summary,reply_markup:{inline_keyboard:[[{text:'Открыть лиды',url:(process.env.PUBLIC_BASE_URL||'https://faberlab-telegram-bot.vercel.app')+'/dot?workspace=leads'}]]}});
    return;
  }
  const title = row.result.title ?? row.result.company_name;
  const markup = resultKeyboard(row);
  if(row.snapshot.process==='email') {
    const {clientCard,textChunks}=await import('./client-card.mjs');
    const chunks=textChunks(clientCard(row));
    for(let i=0;i<chunks.length;i++) await tg('sendMessage',{chat_id:chat,...topic,text:chunks[i],disable_web_page_preview:true,reply_markup:i===chunks.length-1?markup:undefined});
    return;
  }
  const asset = row.snapshot.process === 'post' && db && (await db.query('SELECT image FROM dot_assets WHERE task_id=$1 AND revision=$2', [row.id, row.revision])).rows[0];
  if (asset) {
    const body = formatted(row).body;
    await sendPhotoBytes(chat, asset.image, escapeHtml(body.length <= 1024 ? body : title), markup, topic.message_thread_id);
  } else await tg('sendMessage', { chat_id: chat, ...topic, text: (row.snapshot.process==='post' ? formatted(row).body : title+'\n\n'+formatted(row).subject+'\n\n'+formatted(row).body).slice(0,4096), reply_markup: markup });
}
