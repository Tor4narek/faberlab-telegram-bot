import { readFile } from 'node:fs/promises';
import { getPool } from '../lib/db.mjs';
const sql = await readFile(new URL('../db/schema.sql', import.meta.url), 'utf8');
await getPool().query(sql);
await getPool().end();
console.log('Database schema ready');
