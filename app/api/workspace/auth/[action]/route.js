import { getPool } from '../../../../../lib/db.mjs';
import { beginOAuth, finishOAuth, oauthConfig, validateMiniApp, allowTelegramUser, sessionCookie } from '../../../../../lib/workspace-identity.mjs';
export const runtime='nodejs';
const cookie=(value,req)=>'workspace_oauth='+value+'; HttpOnly; Path=/api/workspace/auth; Max-Age=600; SameSite=Lax'+(new URL(req.url).protocol==='https:'?'; Secure':'');
export async function GET(req,{params}){
  try{
    const {action}=await params;
    if(action==='config')return Response.json({telegramLogin:!!oauthConfig()});
    if(action==='telegram'){
      const {url,cookie:state}=beginOAuth();
      return new Response(null,{status:302,headers:{Location:url,'Set-Cookie':cookie(state,req),'Cache-Control':'no-store'}});
    }
    if(action==='callback'){
      const token=await finishOAuth(getPool(),req),headers=new Headers({Location:'/dot?workspace=posts','Cache-Control':'no-store'});
      headers.append('Set-Cookie',sessionCookie(token,req));headers.append('Set-Cookie','workspace_oauth=; HttpOnly; Path=/api/workspace/auth; Max-Age=0; SameSite=Lax');
      return new Response(null,{status:302,headers});
    }
    return Response.json({error:'Не найдено'},{status:404});
  }catch(e){return Response.json({error:e.message||'Ошибка входа'},{status:e.status||400});}
}
export async function POST(req,{params}){
  try{
    if(new URL(req.headers.get('origin')||'https://invalid.invalid').host!==new URL(req.url).host)
      return Response.json({error:'Forbidden'},{status:403});
    if((await params).action!=='miniapp')return Response.json({error:'Не найдено'},{status:404});
    const {initData}=await req.json(),user=validateMiniApp(initData);
    const token=await allowTelegramUser(getPool(),user.id,[user.first_name,user.last_name].filter(Boolean).join(' '));
    return Response.json({ok:true},{headers:{'Set-Cookie':sessionCookie(token,req),'Cache-Control':'no-store'}});
  }catch(e){return Response.json({error:e.message||'Ошибка входа'},{status:e.status||400});}
}
