import { isSameOrigin } from '../../../../../lib/request-origin.mjs';
import { getPool } from '../../../../../lib/db.mjs';
import { workspaceActor, actorKey } from '../../../../../lib/workspace-identity.mjs';
import { LeadError,getLeadProfile,saveLeadProfile,listLeads,getLead,updateLead } from '../../../../../lib/leads.mjs';
import { saveContact,saveMessage,sendLeadMessage,resolveMessage,addLeadNote,pendingMatches,resolveMatch,dismissMatch } from '../../../../../lib/lead-actions.mjs';
import { createTask } from '../../../../../lib/dot.mjs';
import { mailConfig } from '../../../../../lib/connections.mjs';
import { removeLead } from '../../../../../lib/workspace-removals.mjs';
export const runtime='nodejs';
export const maxDuration=60;
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
async function handle(req,{params}){
 try{
  const {path=[]}=await params;
  if(req.method!=='GET'){
   const origin=req.headers.get('origin');
   if(!isSameOrigin(req))return json({error:'Forbidden'},403);
  }
  const db=getPool(),actor=await workspaceActor(db,req);
  if(!actor.owner)return json({error:'Нужен доступ владельца Workspace'},403);
  const who=actorKey(actor),[id,action,sub]=path;
  const member=actor.id?(await db.query('SELECT display_name FROM workspace_members WHERE telegram_id=$1',[actor.id])).rows[0]:null;
  const ownerLabel=member?.display_name||'Редактор';
  if(req.method==='GET'){
   if(!id)return json({...await listLeads(db,new URL(req.url).searchParams),currentOwner:ownerLabel});
   if(id==='profile'){
    let config=null,mailError=false;try{config=await mailConfig(db);}catch{mailError=true;}
    return json({...await getLeadProfile(db),mail:{configured:!mailError&&(!!config||!!(process.env.SMTP_URL&&process.env.SMTP_FROM)),from:config?.from||process.env.SMTP_FROM||'',error:mailError}});
   }
   if(id==='matches')return json({rows:await pendingMatches(db)});
   return json(await getLead(db,id));
  }
  const body=await req.json();
  if(id==='profile')return json(await saveLeadProfile(db,body.document,body.revision));
  if(id==='task'){
   const {request_id,...inputs}=body;
   if(!request_id)throw new LeadError('Укажите ID запроса. Для создания из Канбана обновите страницу.');
   return json({id:await createTask(db,null,inputs,'leads',ownerLabel,{requestId:request_id})});
  }
  if(id==='matches'&&action&&sub==='resolve')return json(await resolveMatch(db,action,body.lead_id,who));
  if(id==='matches'&&action&&sub==='dismiss')return json(await dismissMatch(db,action));
  if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id||''))return json({error:'Лид не найден'},404);
  if(action==='delete')return json(await removeLead(db,id,who));
  if(action==='update')return json(await updateLead(db,id,body.revision,body.document,who));
  if(action==='contact')return json(await saveContact(db,id,body,who));
  if(action==='message')return json(await saveMessage(db,id,body,who));
  if(action==='note')return json(await addLeadNote(db,id,body,who));
  if(action==='send')return json(await sendLeadMessage(db,id,body.id,body.revision,who,{expectedFrom:body.from,expectedTo:body.to}));
  if(action==='resolve')return json(await resolveMessage(db,id,body.id,body.sent,who));
  return json({error:'Действие не найдено'},404);
 }catch(e){
  if(e instanceof LeadError||e.status)return json({error:e.message},e.status||400);
  console.error('Leads request failed',e.code||e.name);
  return json({error:'Не удалось выполнить действие. Проверьте подключение и повторите.'},503);
 }
}
export {handle as GET,handle as POST};
