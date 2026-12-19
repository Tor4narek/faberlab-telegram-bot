import { readFile } from 'node:fs/promises';
import { getPool } from '../lib/db.mjs';
import { initializeDot } from '../lib/dot.mjs';
const db = getPool();
await db.query(await readFile(new URL('../db/dot.sql', import.meta.url), 'utf8'));
await db.query(await readFile(new URL('../db/workspace-leads.sql', import.meta.url), 'utf8'));
await initializeDot(db);
await db.end();
console.log('Dot: таблицы и стартовые шаблоны готовы');
