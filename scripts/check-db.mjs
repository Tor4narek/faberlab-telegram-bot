import { getPool } from '../lib/db.mjs';

const pool = getPool();
try {
  const result = await pool.query(`SELECT count(*)::int AS tables FROM information_schema.tables WHERE table_schema='public' AND table_name IN ('drafts','jobs','publications','edit_sessions','telegram_updates','audit_events','api_usage','discovered_chats')`);
  console.log(`Tables ready: ${result.rows[0].tables}/8`);
} finally { await pool.end(); }
