import { getPool } from '../../../../../lib/db.mjs';
import { partnerWebhook } from '../../../../../lib/workspace-partners.mjs';
import { handlePartnerUpdate } from '../../../../../lib/workspace-partner-telegram.mjs';
import { DocumentError } from '../../../../../lib/post-document.mjs';
export const runtime='nodejs';
export async function POST(req,context){
  const db=getPool();let claimed=null;
  try{
    const {id}=await context.params;
    const scope=await partnerWebhook(db,id,req.headers.get('x-telegram-bot-api-secret-token'));
    const update=await req.json();
    if(!Number.isSafeInteger(update.update_id))return new Response('Bad request',{status:400});
    const r=await db.query('INSERT INTO workspace_bot_updates(bot_id,update_id) VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING update_id',[id,update.update_id]);
    if(!r.rowCount)return Response.json({ok:true});
    claimed=[id,update.update_id];await handlePartnerUpdate(db,scope,update);
    return Response.json({ok:true});
  }catch(e){
    if(claimed)await db.query('DELETE FROM workspace_bot_updates WHERE bot_id=$1 AND update_id=$2',claimed).catch(()=>{});
    return new Response('Request failed',{status:e instanceof DocumentError&&e.status===403?403:500});
  }
}
