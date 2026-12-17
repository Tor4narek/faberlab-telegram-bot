import { tg } from './telegram.mjs';
import { telegramActor } from './workspace-identity.mjs';
import { listPosts } from './workspace-posts.mjs';
import { compileDocument, telegramRichBlocks } from './post-document.mjs';
import { plainInline } from './post-blocks.mjs';
import { publicationSettings } from './publishing.mjs';
import { importEmojiPack } from './workspace-emoji.mjs';

export async function handleWorkspaceInline(db,update,scope=null){
  if(update.inline_query){
    const q=update.inline_query,actor=await telegramActor(db,q.from?.id,{legacy:!scope});
    const results=[];
    if(actor){
      const targets=scope?scope.targets.filter(t=>actor.owner||actor.targets.includes(t)):actor.targets;
      const {rows}=await listPosts(db,{search:String(q.query||'').slice(0,200),targets,workspaceId:scope?.id||null,limit:20});
      const richEnabled=(await publicationSettings(db,scope?.id)).richEnabled;
      for(const row of rows){
        try{
          const doc=row.document,plan=compileDocument(doc,doc.target);
          if(plan.errors.length||doc.cover.mode!=='none'||plan.assetIds.length||!['sendMessage','sendRichMessage'].includes(plan.method)||
            plan.method==='sendRichMessage'&&!richEnabled)continue;
          const input_message_content=plan.method==='sendMessage'?{message_text:plan.text,entities:plan.entities,
            link_preview_options:{is_disabled:!doc.options.linkPreview}}:{rich_message:{blocks:telegramRichBlocks(plan.blocks,()=>{throw Error('Медиа недоступно');})}};
          const buttons=doc.buttons.reduce((r,b)=>{if(!b.text||!/^https:\/\//.test(b.url))return r;(r[b.row]||=[]).push({text:b.text,url:b.url});return r;},[]).filter(Boolean);
          const title=doc.blockDocument?.blocks.map(b=>plainInline(b.text)).find(Boolean)||doc.markdown.split('\n').find(x=>x.trim()&&!x.startsWith('<!--'))||'Без названия';
          results.push({type:'article',id:row.id,title:title.replace(/^[#*\s]+/,'').slice(0,100),description:'Пост Workspace',input_message_content,
            ...(buttons.length?{reply_markup:{inline_keyboard:buttons}}:{})});
        }catch{}
      }
    }
    await tg('answerInlineQuery',{inline_query_id:q.id,results,cache_time:0,is_personal:true},{botToken:scope?.token});return true;
  }
  if(scope)return false;
  const m=update.message,command=m?.text?.split(/\s+/)[0]?.split('@')[0];
  if(command!=='/emoji')return false;
  if(m.chat?.type!=='private'&&String(m.chat?.id)!==String(process.env.EDITOR_CHAT_ID))return false;
  const actor=await telegramActor(db,m.from?.id,{legacy:true});
  if(!actor?.owner)return true;
  let text;
  try{const pack=await importEmojiPack(db,m.text.split(/\s+/)[1]);text='Импортирован пак «'+pack.title+'» · '+pack.items.length+' эмодзи.';}
  catch(e){text='Не удалось импортировать. '+e.message;}
  await tg('sendMessage',{chat_id:m.chat.id,text,...(m.message_thread_id?{message_thread_id:m.message_thread_id}:{})});return true;
}
