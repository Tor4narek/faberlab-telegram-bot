import {readFile} from 'node:fs/promises';
import {getPool} from '../lib/db.mjs';
const db=getPool();
try {
 await db.query(await readFile(new URL('../db/workspace-removals.sql',import.meta.url),'utf8'));
 console.log('Card removal migration applied.');
} finally {await db.end();}
