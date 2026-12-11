import { getPool } from '../lib/db.mjs';

const id = process.argv[2];
if (!/^[0-9a-f-]{36}$/.test(id ?? '')) throw new Error('Usage: draft-status.mjs <draft-uuid>');
const db = getPool();
try {
  const draft = await db.query('SELECT id,status,render_status,revision,cover_revision,image_file_id IS NOT NULL AS has_image,preview_message_id,editor_message_id,last_error FROM drafts WHERE id=$1', [id]);
  const jobs = await db.query('SELECT id,status,attempts,last_error,lease_until FROM jobs WHERE draft_id=$1', [id]);
  const sessions = await db.query('SELECT user_id,prompt_message_id,base_revision,kind,expires_at FROM edit_sessions WHERE draft_id=$1', [id]);
  const audit = await db.query('SELECT action,revision,created_at FROM audit_events WHERE draft_id=$1 ORDER BY created_at DESC LIMIT 10', [id]);
  console.log(JSON.stringify({ draft: draft.rows[0] ?? null, jobs: jobs.rows, sessions: sessions.rows, audit: audit.rows }));
} finally { await db.end(); }
