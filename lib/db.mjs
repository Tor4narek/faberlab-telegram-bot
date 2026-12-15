import pg from 'pg';
import { randomUUID, createHash } from 'node:crypto';

let pool;
export function getPool() {
  if (!pool) {
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not configured');
    pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 3, connectionTimeoutMillis: 5000 });
  }
  return pool;
}

export async function insertDraft(db, key, payload) {
  const hash = createHash('sha256').update(JSON.stringify(payload)).digest('hex');
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const existing = (await client.query('SELECT * FROM drafts WHERE idempotency_key=$1', [key])).rows[0];
    if (existing) {
      await client.query('COMMIT');
      return existing.payload_hash === hash ? { row: existing, created: false } : { conflict: true };
    }
    const id = randomUUID();
    const result = await client.query('INSERT INTO drafts(id,idempotency_key,payload_hash,payload) VALUES ($1,$2,$3,$4) ON CONFLICT (idempotency_key) DO NOTHING RETURNING *', [id, key, hash, JSON.stringify(payload)]);
    const created = result.rowCount === 1;
    const row = created ? result.rows[0] : (await client.query('SELECT * FROM drafts WHERE idempotency_key=$1', [key])).rows[0];
    if (!row) throw new Error('Could not resolve idempotency key');
    if (row.payload_hash !== hash) { await client.query('ROLLBACK'); return { conflict: true }; }
    if (created) {
      await client.query('INSERT INTO jobs(id,type,draft_id,input_revision) VALUES ($1,$2,$3,$4)', [randomUUID(), 'render', id, 1]);
      await client.query('INSERT INTO audit_events(id,draft_id,action,revision) VALUES ($1,$2,$3,$4)', [randomUUID(), id, 'created', 1]);
    }
    await client.query('COMMIT');
    return { row, created };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}

export async function getDraft(db, id) {
  const result = await db.query('SELECT * FROM drafts WHERE id=$1', [id]);
  return result.rows[0] ?? null;
}

export async function listDrafts(db, status = 'draft', offset = 0) {
  const result = await db.query('SELECT id,payload,status,render_status,revision,created_at,last_error,publication_message_id FROM drafts WHERE status=$1 ORDER BY created_at DESC LIMIT 5 OFFSET $2', [status, offset]);
  return result.rows;
}

export async function listLibrary(db, filter, offset = 0) {
  const statuses = { a: ['draft', 'published'], d: ['draft'], r: ['archived'], p: ['published'], u: ['publication_unknown'] }[filter];
  if (!statuses) return [];
  const result = await db.query(
    'SELECT id,payload,status,render_status,revision,created_at,publication_message_id FROM drafts WHERE status = ANY($1::text[]) ORDER BY created_at DESC,id DESC LIMIT 6 OFFSET $2',
    [statuses, offset],
  );
  return result.rows;
}

export async function inTransaction(db, action) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await action(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}

export async function countIngestRequest(db, key) {
  const hash = createHash('sha256').update(key).digest('hex');
  const windowStart = new Date(Math.floor(Date.now() / 3_600_000) * 3_600_000).toISOString();
  const result = await db.query('INSERT INTO api_usage(key_hash,window_start,hits) VALUES ($1,$2,1) ON CONFLICT (key_hash,window_start) DO UPDATE SET hits=api_usage.hits+1 RETURNING hits', [hash, windowStart]);
  return result.rows[0].hits;
}
