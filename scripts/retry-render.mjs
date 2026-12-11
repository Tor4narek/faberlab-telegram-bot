import { getPool, inTransaction } from '../lib/db.mjs';

const [id, confirmation] = process.argv.slice(2);
if (!/^[0-9a-f-]{36}$/.test(id ?? '') || confirmation !== '--confirmed-no-preview') {
  throw new Error('Usage: retry-render.mjs <draft-uuid> --confirmed-no-preview');
}
const db = getPool();
try {
  const result = await inTransaction(db, async (client) => {
    const draft = await client.query("UPDATE drafts SET render_status='pending',last_error=NULL,updated_at=now() WHERE id=$1 AND status='draft' AND render_status='failed' AND image_file_id IS NULL RETURNING revision", [id]);
    if (!draft.rowCount) throw new Error('Draft is not a failed render without an image');
    const jobs = await client.query("UPDATE jobs SET status='pending',attempts=0,next_attempt_at=now(),lease_until=NULL,last_error=NULL,updated_at=now() WHERE draft_id=$1 AND type='render' AND status='failed' AND input_revision=$2 RETURNING id", [id, draft.rows[0].revision]);
    if (jobs.rowCount !== 1) throw new Error('Expected exactly one failed render job');
    return jobs.rows[0].id;
  });
  console.log(JSON.stringify({ job_id: result, status: 'pending' }));
} finally { await db.end(); }
