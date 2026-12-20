import { getPool } from '../../../../lib/db.mjs';
import { LeadError } from '../../../../lib/leads.mjs';
import { connectDotGmail,dotHandoffStatus,sendDotHandoff } from '../../../../lib/dot-handoff.mjs';
import { workspaceActor } from '../../../../lib/workspace-identity.mjs';
import { DotError, sessionFor, readSession, createTask, taskById, claimTask, workAction, submitTask, notifyReview, saveReview, reviewAction, prepareCover, deliver, formatted, resolveDelivery, resultExample } from '../../../../lib/dot.mjs';
import { tg } from '../../../../lib/telegram.mjs';
import { mailConfig, saveMail, mailTransport, saveThreads } from '../../../../lib/connections.mjs';
import { legacyPost, legacyAction } from '../../../../lib/legacy-posts.mjs';
import {uploadScreenshot,MAX_SCREENSHOT_BYTES} from '../../../../lib/task-screenshot.mjs';
import { workspaceReady, syncSource, hydrateCover } from '../../../../lib/workspace-posts.mjs';
import { requestPostReview } from '../../../../lib/workspace-events.mjs';
import { dispatchWorkspaceEvents } from '../../../../lib/workspace-dispatch.mjs';
import { requestPostCover } from '../../../../lib/workspace-cover.mjs';

export const runtime = 'nodejs';
export const maxDuration = 60;
const response = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
function forDot(row,role){
  if(role!=='dot'||!['leads','email'].includes(row.snapshot?.process))return row;
  return {...row,result:null,lead_report:null,history:[],settings:{},external_id:null,delivery:null};
}
async function handle(req, context) {
  try {
    const { path } = await context.params;
    const [resource, id, action] = path;
    const role = readSession(req.headers.get('cookie')?.split('; ').find(x => x.startsWith('dot_session='))?.slice(12));
    if (req.method === 'POST' && req.headers.get('origin') && new URL(req.headers.get('origin')).host !== new URL(req.url).host) return response({ error: 'Forbidden' }, 403);
    const multipart=req.headers.get('content-type')?.startsWith('multipart/form-data');
    const body = req.method === 'POST' && !multipart ? await req.json() : {};
    if (resource === 'login' && req.method === 'POST') {
      const token = sessionFor(body.password);
      return Response.json({ role: readSession(token) }, { headers: { 'Set-Cookie': 'dot_session=' + token + '; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800' + (new URL(req.url).protocol === 'https:' ? '; Secure' : ''), 'Cache-Control': 'no-store' } });
    }
    if (resource === 'logout') return Response.json({ ok: true }, { headers: { 'Set-Cookie': 'dot_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0' } });
    if (!role) return response({ error: 'Войдите в систему' }, 401);
    if (resource==='handoff') {
      const db=getPool();
      const actor=await workspaceActor(db,req);
      if (!actor.owner) return response({error:'Требуются права владельца'},403);
      const origin=new URL(req.url).origin;
      if(req.method==='GET'&&!action)return response(await dotHandoffStatus(db,id));
      if(req.method==='POST'&&req.headers.get('origin')===origin){
        if(action==='connect'){await connectDotGmail(db,body);return response(await dotHandoffStatus(db,id));}
        if(action==='send')return response(await sendDotHandoff(db,id,origin));
      }
      return response({error:'Недопустимый запрос'},403);
    }
    if(role==='workspace'&&resource!=='me')return response({error:'Недостаточно прав'},403);
    const db = getPool();
    if (resource === 'me') return response({ role });
    if(resource==='posts'&&role==='editor') {
      if(!id&&req.method==='GET') return response({rows:(await db.query('SELECT * FROM drafts ORDER BY created_at DESC')).rows.map(legacyPost)});
      const result=await legacyAction(db,id,req.method==='GET'?(action||'get'):action,body);
      if(result.image) return new Response(result.image,{headers:{'Content-Type':result.image[0]===255?'image/jpeg':'image/png','Cache-Control':'no-store'}});
      return response(result);
    }
    if (resource === 'settings' && role === 'editor') {
      if (req.method === 'GET') {
        const config = await mailConfig(db);
        const threads = await mailConfig(db,'threads');
        const mail = config ? {host:config.host,port:config.port,user:config.user,from:config.from,secure:config.secure,configured:true} : { configured:!!process.env.SMTP_URL,from:process.env.SMTP_FROM || '' };
        return response({ mail, threads:{configured:!!threads,username:threads?.username||''},telegram: { configured:!!process.env.TELEGRAM_BOT_TOKEN,editor_chat:process.env.EDITOR_CHAT_ID } });
      }
      if (id === 'threads') return response(await saveThreads(db,body.token));
      if (action === 'test' || id === 'test') {
        const { transport } = await mailTransport(db); await transport.verify();
        return response({ ok:true });
      }
      await saveMail(db,body); return response({ok:true});
    }
    if (resource === 'channels' && role === 'editor') {
      if (req.method === 'GET') return response({ rows: (await db.query('SELECT * FROM dot_channels ORDER BY label')).rows });
      const chat = await tg('getChat', { chat_id: body.id });
      const bot = await tg('getMe', {});
      const member = await tg('getChatMember', { chat_id: chat.id, user_id: bot.id });
      if (chat.type !== 'channel' || !(member.can_post_messages || member.status === 'creator')) throw new DotError('Боту нужны права публикации в канале');
      await db.query('INSERT INTO dot_channels(id,label) VALUES ($1,$2) ON CONFLICT(id) DO UPDATE SET label=$2', [String(chat.id), chat.title]);
      return response({ id: String(chat.id), label: chat.title });
    }
    if (resource === 'tasks') {
      if (!id && req.method === 'GET') {
        const rows = (await db.query("SELECT t.*,CASE WHEN status='working' AND lease_until<now() THEN 'new' WHEN status='sending' AND updated_at<now()-interval '5 minutes' THEN 'unknown' ELSE status END AS status FROM dot_tasks t ORDER BY created_at DESC LIMIT 200")).rows;
        return response({ rows:rows.map(row=>forDot(row,role)) });
      }
      if (!id && req.method === 'POST' && role === 'editor') return response({ id: await createTask(db, body.template_id, body.inputs,body.kind) });
      if (id && req.method === 'GET') {
        const row = await taskById(db, id);
        if(action==='screenshot') {
          const attachment=(await db.query('SELECT image FROM dot_screenshots WHERE task_id=$1 AND attempt=$2',[id,row.attempt])).rows[0];
          if(!attachment) return response({error:'Скриншот не прикреплён'},404);
          return new Response(attachment.image,{headers:{'Content-Type':'image/png','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
        }
        if (action === 'image') {
          const asset = (await db.query('SELECT image FROM dot_assets WHERE task_id=$1 AND revision=$2',[id,row.revision])).rows[0];
          if (!asset) return response({error:'Обложка не готова'},404);
          const image = asset.image;
          return new Response(image,{headers:{'Content-Type':image[0] === 255 ? 'image/jpeg' : 'image/png','Cache-Control':'no-store'}});
        }
        const screenshot=(await db.query('SELECT filename FROM dot_screenshots WHERE task_id=$1 AND attempt=$2',[id,row.attempt])).rows[0];
        return response({ row:forDot(row,role), screenshot:screenshot??null,example: resultExample(row.snapshot) });
      }
      if (id && req.method === 'POST') {
        if(role==='dot'&&action==='screenshot') {
          if(!multipart) throw new DotError('Загрузите файл через форму');
          const form=await req.formData(),file=form.get('file'),attempt=form.get('attempt');
          if(!file||typeof file==='string'||file.size>MAX_SCREENSHOT_BYTES) throw new DotError('Нужен PNG или JPG до 3 МБ',413);
          return response(await uploadScreenshot(db,id,'dot',attempt,Buffer.from(await file.arrayBuffer()),file.name));
        }
        if (role === 'dot' && action === 'claim') return response({ row: await claimTask(db, id, 'dot') });
        if (role === 'dot' && ['heartbeat','release','block'].includes(action)) return response({ row: await workAction(db, id, 'dot', body.attempt, action, body.question) });
        if (role === 'dot' && action === 'result') {
          const row = await submitTask(db, id, 'dot', body.attempt, body.result);
          if (!row.duplicate) {
            if (row.snapshot.process === 'post' && row.snapshot.cover === 'faber' && !await workspaceReady(db)) {
              await prepareCover(db, id, row.revision).catch(error => console.error('Обложка Dot', error.message));
            }
            if (row.snapshot.process !== 'post' || !await workspaceReady(db))
              await notifyReview(row, db).catch(error => console.error('Уведомление Dot', error.message));
          }
          if (row.snapshot.process === 'post' && await workspaceReady(db)) {
            const post = await hydrateCover(db,await syncSource(db,'dot',id));
            await requestPostCover(db,post);
            await requestPostReview(db,post.id);
            await dispatchWorkspaceEvents(db).catch(error => console.error('Очередь Workspace',error.message));
            return response({row,post_id:post.id,version:post.revision,cover_status:post.document.cover.mode==='none'?'none':post.document.cover.assetId?'ready':'pending'});
          }
          return response({ row });
        }
        if (role === 'editor') {
          if (action === 'review') {
            const row=await saveReview(db,id,body.revision,body.result,body.settings);
            if(row.snapshot.process==='post'&&await workspaceReady(db)){
              const post=await syncSource(db,'dot',id);
              if(post){await requestPostCover(db,post);await dispatchWorkspaceEvents(db).catch(e=>console.error('Очередь Workspace',e.message));}
            }
            return response({row});
          }
          if (['revise','close','reject'].includes(action)) return response({ row: await reviewAction(db, id, body.revision, action, body.comment) });
          if (action === 'cover') { await prepareCover(db, id, body.revision, body.image); return response({ ok: true }); }
          if (action === 'send') return response({ external: await deliver(db, id, body.revision,body.platform||'telegram') });
          if (action === 'resolve') {
            const {recoverDotTasks}=await import('../../../../lib/dot.mjs');
            await recoverDotTasks(db);
            return response({ row: await resolveDelivery(db, id, body.revision, body.sent, body.reference) });
          }
          if (action === 'answer' || action === 'cancel') {
            const r = await db.query("UPDATE dot_tasks SET status=$1,question=$2,owner=NULL,attempt=NULL,lease_until=NULL,updated_at=now() WHERE id=$3 AND status=ANY($4::text[]) RETURNING *", [action === 'answer' ? 'new' : 'closed', body.comment || '', id, action === 'answer' ? ['blocked'] : ['new','working','blocked']]);
            if (!r.rowCount) throw new DotError('Статус изменился', 409);
            return response({ row: r.rows[0] });
          }
          if (action === 'preview') return response({ output: formatted(await taskById(db, id)) });

        }
      }
    }
    return response({ error: 'Действие недоступно' }, 403);
  } catch (error) {
    return response({ error: error instanceof DotError||error instanceof LeadError ? error.message : 'Ошибка обработки запроса' }, error.status || 400);
  }
}
export { handle as GET, handle as POST };
