import { start } from 'workflow/api';
import { getPool } from '../../../lib/db.mjs';
import { makeHandler } from '../../../lib/http.mjs';
import { renderJobWorkflow } from '../../../workflows/render.mjs';
import { syncLegacyIfReady } from '../../../lib/workspace-posts.mjs';

export const runtime = 'nodejs';
export const maxDuration = 60;

async function kickJobs(db, draftId = null) {
  const rows = await db.query(`SELECT id FROM jobs WHERE type='render' AND (status='pending' OR (status='running' AND lease_until<now())) AND next_attempt_at<=now() AND ($1::uuid IS NULL OR draft_id=$1) ORDER BY created_at LIMIT 3`, [draftId]);
  for (const row of rows.rows) await start(renderJobWorkflow, [row.id]);
}

async function handle(request) {
  const url = new URL(request.url);
  if (url.pathname === '/api/health') return Response.json({ ok: true, database_configured: !!process.env.DATABASE_URL });
  const db = getPool();
  const body = request.method === 'POST' ? await request.json().catch(() => undefined) : undefined;
  const req = { method: request.method, url: request.url, headers: Object.fromEntries(request.headers), body };
  let status = 200, headers = {}, output = '';
  const res = { writeHead(code, fields) { status = code; headers = fields; }, end(chunk) { output = chunk ?? ''; } };
  const checkDraft=async id=>{await syncLegacyIfReady(db,id);await kickJobs(db,id);};
  const handler = makeHandler({ db, onDraftCreated:checkDraft, onDraftChecked:checkDraft });
  await handler(req, res);
  if (status < 400 && url.pathname === '/api/telegram/webhook') {
    try {
      await db.query("UPDATE drafts SET status='publication_unknown',last_error='Публикация прервана до подтверждения результата',updated_at=now() WHERE status='publishing' AND publication_started_at<now()-interval '2 minutes'");
      await db.query("UPDATE publications SET status='unknown',error='Публикация прервана до подтверждения результата',updated_at=now() FROM drafts WHERE drafts.publication_attempt_id=publications.id AND drafts.status='publication_unknown' AND publications.status='sending'");
      // An authorized editor request recovers jobs persisted before workflow start.
      await kickJobs(db);
    } catch (error) { console.error('Job recovery failed', error); }
  }
  return new Response(output, { status, headers });
}

export { handle as GET, handle as POST };
