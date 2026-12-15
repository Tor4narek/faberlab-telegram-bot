import { getPool } from '../lib/db.mjs';
const db = getPool();
try {
  const fields = [{ key:'additional_prompt', label:'Дополнительный промпт', type:'text', required:false }];
  const result = await db.query("UPDATE dot_templates SET data=jsonb_set(data,'{fields}',$1::jsonb),updated_at=now() RETURNING id", [JSON.stringify(fields)]);
  console.log('Обновлено шаблонов: ' + result.rowCount);
} finally { await db.end(); }
