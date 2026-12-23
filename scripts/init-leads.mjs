import { readFile } from 'node:fs/promises';
import { getPool } from '../lib/db.mjs';
import { migrateLegacyLeads } from '../lib/lead-migration.mjs';
const db=getPool();
try{
 await db.query(await readFile(new URL('../db/workspace-leads.sql',import.meta.url),'utf8'));
 await db.query(await readFile(new URL('../db/workspace-removals.sql',import.meta.url),'utf8'));
 console.log('Лиды готовы. Перенесено старых задач:',await migrateLegacyLeads(db));
}finally{await db.end();}
