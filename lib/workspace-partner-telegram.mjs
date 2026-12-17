import { tg } from './telegram.mjs';
import { telegramActor, assertPost } from './workspace-identity.mjs';
import { getPost, listPosts, mediaById } from './workspace-posts.mjs';
import { compileDocument, telegramRichBlocks, documentText } from './post-document.mjs';
import { plainInline } from './post-blocks.mjs';
import { signedAssetUrl } from './workspace-assets.mjs';
import { handleWorkspaceInline } from './workspace-inline.mjs';
import { publicationSettings } from './publishing.mjs';

export async function handlePartnerUpdate(db,scope,update){
  if(update.inline_query)return handleWorkspaceInline(db,update,scope);
  const callback=update.callback_query,m=callback?.message||update.message;
  const user=callback?.from?.id||m?.from?.id;
  if(!m||m.chat?.type!=='private'||String(m.chat.id)!==String(user))return;
  const actor=await telegramActor(db,user);if(!actor)return;
  const targets=scope.targets.filter(t=>actor.owner||actor.targets.includes(t));
  const scoped={...actor,owner:false,targets};
  const send=(method,data,options={})=>tg(method,data,{...options,botToken:scope.token});
  if(callback)await send('answerCallbackQuery',{callback_query_id:callback.id});
  const command=m.text?.split(/\s+/)[0]?.split('@')[0];
  if(command==='/id')return send('sendMessage',{chat_id:m.chat.id,text:'Telegram ID: '+user});
  const list=async()=>{
    const {rows}=await listPosts(db,{targets,workspaceId:scope.id,limit:10});
    const buttons=rows.map(p=>[{text:((p.document.blockDocument?.blocks||[]).map(b=>plainInline(b.text||[])).find(Boolean)||p.document.markdown.split('\n').find(Boolean)||'Без названия').slice(0,60),callback_data:'partner:view:'+p.id}]);
    return send('sendMessage',{chat_id:m.chat.id,text:rows.length?'Выберите пост':'Доступных постов пока нет',...(rows.length?{reply_markup:{inline_keyboard:buttons}}:{})});
  };
  if(command==='/start'||command==='/drafts'||callback?.data==='partner:list')return list();
  const match=/^partner:view:([0-9a-f-]{36})$/i.exec(callback?.data||'');if(!match)return;
  const post=await getPost(db,match[1]);
  if(post.workspace_id!==scope.id)return;
  await assertPost(db,scoped,post);
  const doc=post.document,plan=compileDocument(doc,doc.target);
  const url=(process.env.PUBLIC_BASE_URL||'').replace(/\/$/,'')+'/dot/posts/'+post.id;
  const markup={inline_keyboard:[[{text:'Открыть в Workspace',url}],[{text:'← К списку',callback_data:'partner:list'}]]};
  const form=new FormData();form.set('chat_id',String(m.chat.id));form.set('reply_markup',JSON.stringify(markup));
  const attach=async id=>{
    const a=await mediaById(db,id);if(a.pathname)return signedAssetUrl(id);
    const name='media_'+id.replaceAll('-','');if(!form.has(name))form.set(name,new Blob([a.content],{type:a.mime}),name);
    return 'attach://'+name;
  };
  if(!plan.errors.length&&plan.method==='sendPhoto'){
    form.set('photo',await attach(doc.cover.assetId));form.set('caption',plan.text);form.set('caption_entities',JSON.stringify(plan.entities));
    return send('sendPhoto',form,{multipart:true});
  }
  if(!plan.errors.length&&plan.method==='sendRichMessage'&&(await publicationSettings(db,scope.id)).richEnabled){
    const files=new Map();for(const id of plan.assetIds)files.set(id,await attach(id));
    form.set('rich_message',JSON.stringify({blocks:telegramRichBlocks(plan.blocks,(id,options)=>options?.thumbnail?undefined:files.get(id))}));
    return send('sendRichMessage',form,{multipart:true});
  }
  const text=plan.method==='sendMessage'&&!plan.errors.length?plan.text:documentText(doc,doc.target);
  return send('sendMessage',{chat_id:m.chat.id,text:(text||'Пустой пост').slice(0,4096),reply_markup:markup,
    ...(plan.method==='sendMessage'&&text.length<=4096?{entities:plan.entities}:{})});
}
