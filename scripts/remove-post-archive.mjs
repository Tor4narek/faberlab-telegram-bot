import { getPool } from '../lib/db.mjs';
const db=getPool();
try {
 await db.query('BEGIN');
 const legacy=await db.query("UPDATE drafts SET status='draft',revision=revision+1,updated_at=now() WHERE status='archived'");
 const modern=await db.query("UPDATE dot_tasks SET status='review',revision=revision+1,updated_at=now() WHERE snapshot->>'process'='post' AND result IS NOT NULL AND status='closed'");
 await db.query('COMMIT');
 console.log('Восстановлены посты из архива',legacy.rowCount+modern.rowCount);
}catch(error){await db.query('ROLLBACK');throw error;}finally{await db.end();}
