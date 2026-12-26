import { isSameOrigin, isSecureRequest } from '../../../../lib/request-origin.mjs';
import { getPool } from '../../../../lib/db.mjs';
import { LeadError } from '../../../../lib/leads.mjs';
import { dotHandoffStatus } from '../../../../lib/dot-handoff.mjs';
import { workspaceActor, boardRole } from '../../../../lib/workspace-identity.mjs';
import { DotError, sessionFor, readSession, createTask, taskById, claimTask, workAction, saveReview, reviewAction, prepareCover, deliver, formatted, resolveDelivery, resultExample } from '../../../../lib/dot.mjs';
import { tg } from '../../../../lib/telegram.mjs';
import { mailConfig, saveMail, mailTransport, saveThreads } from '../../../../lib/connections.mjs';
import { legacyPost, legacyAction } from '../../../../lib/legacy-posts.mjs';
import {uploadScreenshot,MAX_SCREENSHOT_BYTES} from '../../../../lib/task-screenshot.mjs';
import { workspaceReady, syncSource, hydrateCover } from '../../../../lib/workspace-posts.mjs';
import { dispatchWorkspaceEvents } from '../../../../lib/workspace-dispatch.mjs';
import { requestPostCover } from '../../../../lib/workspace-cover.mjs';
import { submitDotResult } from '../../../../lib/dot-submit.mjs';
import { removeTask } from '../../../../lib/workspace-removals.mjs';
import { actorKey } from '../../../../lib/workspace-identity.mjs';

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
    const sessionRole = readSession(req.headers.get('cookie')?.split('; ').find(x => x.startsWith('dot_session='))?.slice(12));
    let role=sessionRole;
    // Keep the Telegram session identity for authorization and audit, while exposing
    // the same Workspace controls to an active owner as to the password editor.
    if(sessionRole==='workspace'){
      try{role=await boardRole(getPool(),req,sessionRole);}
      catch(error){if(resource==='me')return response({role:null});throw error;}
    }
    if (req.method === 'POST' && req.headers.get('origin') && !isSameOrigin(req)) return response({ error: 'Forbidden' }, 403);
    const multipart=req.headers.get('content-type')?.startsWith('multipart/form-data');
    const body = req.method === 'POST' && !multipart ? await req.json() : {};
    if (resource === 'login' && req.method === 'POST') {
      const token = sessionFor(body.password);
      return Response.json({ role: readSession(token) }, { headers: { 'Set-Cookie': 'dot_session=' + token + '; HttpOnly; SameSite=Strict; Path=/; Max-Age=' + (readSession(token) === 'dot' ? 2592000 : 28800) + (isSecureRequest(req) ? '; Secure' : ''), 'Cache-Control': 'no-store' } });
    }
    if (resource === 'logout') return Response.json({ ok: true }, { headers: { 'Set-Cookie': 'dot_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0' } });
    if (resource === 'me' && req.method === 'GET') return response({ role: role || null, auth:sessionRole==='workspace'?'telegram':sessionRole?'password':null });
    if (!role) return response({ error: 'Войдите в систему' }, 401);
    if (resource==='handoff') {
      const db=getPool();
      const actor=await workspaceActor(db,req);
      if (!actor.owner) return response({error:'Требуются права владельца'},403);
      if(req.method==='GET'&&!action){
        await taskById(db,id);
        return response(await dotHandoffStatus(db,id));
      }
      return response({error:'Недопустимый запрос'},403);
    }
    if(resource==='tasks'&&id&&action==='delete'&&req.method==='POST'){
      const origin=req.headers.get('origin');
      if(!isSameOrigin(req))return response({error:'Forbidden'},403);
      const db=getPool(),actor=await workspaceActor(db,req);
      if(!actor.owner)return response({error:'Требуются права владельца'},403);
      return response(await removeTask(db,id,actorKey(actor)));
    }
    if(role==='workspace'&&resource!=='me'){
      const ownerRead=resource==='tasks'&&req.method==='GET'&&(await workspaceActor(getPool(),req)).owner;
      if(!ownerRead)return response({error:'Недостаточно прав'},403);
    }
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
        const { transport } = await mailTransport(db);
        try { await transport.verify(); }
        catch (error) {
          if (error.code === 'EAUTH') throw new DotError('SMTP отклонил логин или пароль. Проверьте данные почтового ящика и пароль приложения.');
          if (['ETIMEDOUT','ECONNECTION','ESOCKET','ENOTFOUND'].includes(error.code)) throw new DotError('Не удалось подключиться к SMTP. Проверьте сервер, порт и TLS.');
          throw new DotError('SMTP не подтвердил подключение. Проверьте настройки почты.');
        }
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
        const params=new URL(req.url).searchParams;
        const summary=params.get('summary')==='1';
        const columns=summary ? `t.id,jsonb_build_object('name',snapshot->'name','process',snapshot->'process') AS snapshot,
          jsonb_build_object('topic',inputs->'topic','segment',inputs->'segment','additional_prompt',inputs->'additional_prompt') AS inputs` : 't.*';
        const rows=(await db.query(`SELECT ${columns},CASE
          WHEN status='working' AND lease_until<now() THEN 'new'
          WHEN status='sending' AND updated_at<now()-interval '5 minutes' THEN 'unknown'
          ELSE status END AS status FROM dot_tasks t WHERE deleted_at IS NULL
          AND ($1::text='' OR strpos(lower(concat_ws(' ',snapshot->>'name',inputs::text,
            CASE WHEN $2 AND snapshot->>'process' IN ('leads','email') THEN NULL ELSE result::text END)),lower($1))>0)
          ORDER BY created_at DESC,id DESC LIMIT 200`,[summary?params.get('q')||'':'',role==='dot'])).rows;
        return response({ rows:rows.map(row=>forDot(row,role)) });
      }
      if (!id && req.method === 'POST' && role === 'editor') {
        if(!body.request_id)throw new DotError('Укажите ID запроса. Для создания из Канбана обновите страницу.');
        return response({id:await createTask(db,body.template_id,body.inputs,body.kind,undefined,{requestId:body.request_id})});
      }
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
          return response(await submitDotResult(db,id,'dot',body.attempt,body.result));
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
