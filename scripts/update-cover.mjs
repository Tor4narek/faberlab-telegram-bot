import { randomUUID } from 'node:crypto';
import { getPool, inTransaction } from '../lib/db.mjs';
import { validateDraft } from '../lib/validation.mjs';

const [id, title, toolUrl] = process.argv.slice(2);
if (!/^[0-9a-f-]{36}$/.test(id ?? '') || !title || !toolUrl) {
  throw new Error('Usage: update-cover.mjs <draft-uuid> <cover-title> <https-tool-url>');
}

const db = getPool();
try {
  const result = await inTransaction(db, async (client) => {
    const current = (await client.query("SELECT * FROM drafts WHERE id=$1 AND status='draft' FOR UPDATE", [id])).rows[0];
    if (!current) throw new Error('Editable draft not found');
    const payload = validateDraft({ ...current.payload, cover_title: title, tool_url: toolUrl });
    const revision = current.revision + 1;
    const jobId = randomUUID();
    await client.query("UPDATE drafts SET payload=$1,revision=$2,render_status='pending',image_file_id=NULL,preview_message_id=NULL,last_error=NULL,updated_at=now() WHERE id=$3", [JSON.stringify(payload), revision, id]);
    await client.query("INSERT INTO jobs(id,type,draft_id,input_revision) VALUES ($1,'render',$2,$3)", [jobId, id, revision]);
    await client.query('DELETE FROM edit_sessions WHERE draft_id=$1', [id]);
    await client.query('INSERT INTO audit_events(id,draft_id,action,revision,detail) VALUES ($1,$2,$3,$4,$5)', [randomUUID(), id, 'admin_cover_update', revision, `title=${title}; url=${toolUrl}`]);
    return { job_id: jobId, revision };
  });
  console.log(JSON.stringify(result));
} finally { await db.end(); }
