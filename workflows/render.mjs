import { sleep } from 'workflow';
import { getPool } from '../lib/db.mjs';
import { processRenderJob } from '../lib/jobs.mjs';

export async function renderJobWorkflow(jobId) {
  'use workflow';
  for (let attempt = 0; attempt < 3; attempt++) {
    const result = await renderJobStep(jobId);
    if (!result.retry) return result;
    if (attempt < 2) await sleep('1 minute');
  }
  return { failed: true };
}

async function renderJobStep(jobId) {
  'use step';
  return processRenderJob(getPool(), jobId);
}
