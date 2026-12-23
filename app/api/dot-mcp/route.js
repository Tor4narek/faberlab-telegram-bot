import { getPool } from '../../../lib/db.mjs';
import { taskById, claimTask, workAction, resultExample } from '../../../lib/dot.mjs';
import { agentForAuthorization } from '../../../lib/mcp-auth.mjs';
import { resultSchemaFor } from '../../../lib/task-result-schema.mjs';
import { submitDotResult } from '../../../lib/dot-submit.mjs';

export const runtime='nodejs';
export const maxDuration=60;
const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
const publicTask=(row,actor)=>({
  id:row.id,status:row.status,inputs:row.inputs,instruction:row.snapshot.instruction,
  template:row.snapshot, result_schema:resultSchemaFor(row.snapshot),
  result_example:resultExample(row.snapshot),
  attempt:row.owner===actor?row.attempt:undefined, lease_until:row.lease_until
});

export async function POST(req) {
  const actor=agentForAuthorization(req.headers.get('authorization')||'',process.env.MCP_AGENT_TOKENS);
  if(!actor)return reply({error:'Unauthorized'},401);
  try {
    const raw=await req.text();
    if(Buffer.byteLength(raw)>100000) return reply({error:'Request too large'},413);
    const {action,id,attempt,result,question}=JSON.parse(raw);
    const db=getPool();
    if(action==='list_tasks'){
      const rows=(await db.query("SELECT id,snapshot,inputs,created_at FROM dot_tasks WHERE deleted_at IS NULL AND (status='new' OR (status='working' AND lease_until<now())) ORDER BY created_at LIMIT 100")).rows;
      return reply({tasks:rows.map(row=>({id:row.id,name:row.snapshot.name,process:row.snapshot.process,created_at:row.created_at}))});
    }
    if(action==='claim_task')return reply({task:publicTask(await claimTask(db,id,actor),actor)});
    if(action==='get_task'){
      const row=await taskById(db,id);
      if(row.status!=='working'||row.owner!==actor||!row.lease_until||new Date(row.lease_until)<=new Date())return reply({error:'Claim required'},409);
      return reply({task:publicTask(row,actor)});
    }
    if(action==='renew_task')return reply({task:publicTask(await workAction(db,id,actor,attempt,'heartbeat'),actor)});
    if(action==='request_data')return reply({task:publicTask(await workAction(db,id,actor,attempt,'block',question),actor)});
    if(action==='submit_result'){
      const submission=await submitDotResult(db,id,actor,attempt,result);
      return reply({id:submission.row.id,status:submission.row.status,duplicate:submission.row.duplicate,post_id:submission.post_id});
    }
    return reply({error:'Unknown action'},400);
  }catch(error){
    if(error instanceof SyntaxError)return reply({error:'Invalid JSON'},400);
    if(error.status)return reply({error:error.message},error.status);
    console.error('Dot MCP API error',error.name);
    return reply({error:'Request failed'},500);
  }
}
