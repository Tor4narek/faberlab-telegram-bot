import { readFile } from 'node:fs/promises';
import { getPool } from '../lib/db.mjs';
import { syncAllSources } from '../lib/workspace-posts.mjs';
import { initializeDot } from '../lib/dot.mjs';
const db = getPool();
try {
  await db.query(await readFile(new URL('../db/workspace.sql',import.meta.url),'utf8'));
  await db.query(await readFile(new URL('../db/workspace-post-templates.sql',import.meta.url),'utf8'));
  await db.query(await readFile(new URL('../db/workspace-post-removal.sql',import.meta.url),'utf8'));
  await db.query(await readFile(new URL('../db/workspace-leads.sql',import.meta.url),'utf8'));
  await db.query(await readFile(new URL('../db/workspace-removals.sql',import.meta.url),'utf8'));
  await db.query(await readFile(new URL('../db/dot-handoff.sql',import.meta.url),'utf8'));
  await initializeDot(db);
  await syncAllSources(db);
  console.log('Workspace: таблицы созданы, существующие посты сопоставлены');
} finally { await db.end(); }
