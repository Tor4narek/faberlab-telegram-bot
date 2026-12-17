import { getPool } from '../lib/db.mjs';
import { processAsset } from '../lib/workspace-assets.mjs';

export async function assetWorkflow(id) {
  'use workflow';
  return process(id);
}
async function process(id) {
  'use step';
  await processAsset(getPool(),id);
}
