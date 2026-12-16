import { getPost, updatePost, hydrateCover, mediaById, workspaceReady } from './workspace-posts.mjs';
import { compileDocument, documentText } from './post-document.mjs';
import { previewPost, approvePost } from './publishing.mjs';
import { tg, deleteMessage } from './telegram.mjs';
import { topicId, topicOptions, defaultTopic } from './topics.mjs';
import { retryPostCover } from './workspace-cover.mjs';

const base = () => process.env.PUBLIC_BASE_URL || 'https://faberlab-telegram-bot.vercel.app';
const keyboard = rows => ({inline_keyboard:rows});
const url = id => base() + '/dot/posts/' + id;
async function postCard(db,post,chat,topic,previous=null) {
  post = await hydrateCover(db,post);
  const doc = post.document;
  const deliveries = (await db.query('SELECT target,status FROM workspace_deliveries WHERE post_id=$1 ORDER BY created_at DESC',[post.id])).rows;
  const sent = deliveries.filter(d=>d.status==='sent').map(d=>d.target);
  const uncertain = deliveries.some(d=>['unknown','sending'].includes(d.status));
  const buttons = [
    [{text:'Открыть в Workspace ↗',url:url(post.id)}],
    ...(!sent.length ? [[{text:'Изменить текст',callback_data:'wp:edit:'+post.id+':'+post.revision}]] : []),
    ...(post.origin==='dot'&&doc.cover.mode==='faber'&&!doc.cover.assetId?[[{text:'Повторить обложку',callback_data:'wp:cover:'+post.id+':'+post.revision}]]:[]),
    ...(!uncertain && doc.target && !sent.includes(doc.target) ? [[{text:'Проверить публикацию',callback_data:'wp:check:'+post.id+':'+post.revision}]] : []),
    [{text:'← К списку',callback_data:'wp:list:0'}]
  ];
  let plan;
  try { plan = compileDocument(doc,doc.target); } catch {}
  const markup = keyboard(buttons);
  const asset = doc.cover?.assetId && (await mediaById(db,doc.cover.assetId));
  const photo = !!(asset && plan?.method === 'sendPhoto' && plan.text.length <= 1024);
  let text = photo || (plan && plan.method!=='sendRichMessage') ? plan.text : documentText(doc,doc.target);
  if(post.origin==='dot'&&doc.cover.mode==='faber'&&!doc.cover.assetId)text+='\n\nОбложка готовится или требует проверки.';
  const common = {chat_id:chat,reply_markup:markup};
  if (previous?.message_id && previous.photo === photo) {
    try {
      if (photo) {
        const form=new FormData();
        form.set('chat_id',String(chat));form.set('message_id',String(previous.message_id));
        form.set('photo',new Blob([asset.content],{type:asset.mime}),'cover.png');
        form.set('media',JSON.stringify({type:'photo',media:'attach://photo',caption:plan.text,caption_entities:plan.entities}));
        form.set('reply_markup',JSON.stringify(markup));
        await tg('editMessageMedia',form,{multipart:true});
      } else {
        await tg('editMessageText',{...common,message_id:Number(previous.message_id),text:(text||'Пост без текста').slice(0,4096),
          ...(plan && plan.method!=='sendRichMessage' && text.length<=4096 ? {entities:plan.entities} : {}),
          link_preview_options:{is_disabled:true}});
      }
      return {messageId:previous.message_id,photo,mediaId:photo?doc.cover?.assetId:null};
    } catch (e) {
      if (e.errorCode===400 && /message is not modified/i.test(e.message))
        return {messageId:previous.message_id,photo,mediaId:photo?doc.cover?.assetId:null};
      throw e;
    }
  }
  let message;
  if (photo) {
    const form = new FormData();
    form.set('chat_id',String(chat)); if(topic.message_thread_id) form.set('message_thread_id',String(topic.message_thread_id));
    form.set('photo',new Blob([asset.content],{type:asset.mime}),'cover.png');
    form.set('caption',plan.text); form.set('caption_entities',JSON.stringify(plan.entities)); form.set('reply_markup',JSON.stringify(markup));
    message=await tg('sendPhoto',form,{multipart:true});
  } else {
    message=await tg('sendMessage',{...common,...topic,text:(text || 'Пост без текста').slice(0,4096),
      ...(plan && plan.method!=='sendRichMessage' && text.length<=4096 ? {entities:plan.entities} : {}),
      disable_web_page_preview:true});
  }
  if (previous?.message_id) await deleteMessage(chat,previous.message_id);
  if (sent.length || uncertain) await tg('sendMessage',{chat_id:chat,...topic,text:uncertain?'Проверьте результат отправки в Workspace.':'Опубликовано · '+sent.join(', ')});
  return {messageId:message.message_id,photo,mediaId:photo?doc.cover?.assetId:null};
}
async function list(db,chat,topic,offset) {
  offset = Math.max(0,Math.min(100000,Number(offset)||0));
  const rows = (await db.query(`SELECT p.*, EXISTS(SELECT 1 FROM workspace_deliveries d WHERE d.post_id=p.id AND d.status='sent') AS published
    FROM workspace_posts p ORDER BY updated_at DESC,id DESC LIMIT 9 OFFSET $1`,[offset])).rows;
  const buttons = rows.slice(0,8).map(p=>[{text:(p.published?'✓ ':'')+(p.document.markdown.split('\n').find(Boolean)||'Без названия').slice(0,48),
    callback_data:'wp:view:'+p.id}]);
  const nav = [];
  if(offset) nav.push({text:'← Назад',callback_data:'wp:list:'+Math.max(0,offset-8)});
  if(rows.length>8) nav.push({text:'Дальше →',callback_data:'wp:list:'+(offset+8)});
  if(nav.length) buttons.push(nav);
  await tg('sendMessage',{chat_id:chat,...topic,text:rows.length?'Посты · выберите карточку':'Постов пока нет.',reply_markup:keyboard(buttons)});
}
export async function notifyWorkspacePost(db,post,{force=false}={}) {
  const chat = process.env.EDITOR_CHAT_ID;
  if (!chat) return;
  const topic=topicOptions(await defaultTopic(db,chat));
  await db.query("INSERT INTO workspace_notifications(post_id,chat_id,topic_id,status) VALUES ($1,$2,$3,'pending') ON CONFLICT DO NOTHING",
    [post.id,String(chat),topic.message_thread_id||null]);
  // One worker owns a card at a time. An expired external call is reconciled manually.
  await db.query("UPDATE workspace_notifications SET status='unknown',error='Предыдущая отправка прервалась' WHERE post_id=$1 AND status='working' AND lease_until<now()",[post.id]);
  const claim=await db.query("UPDATE workspace_notifications SET status='working',lease_until=now()+interval '2 minutes' WHERE post_id=$1 AND status IN ('pending','ready') AND (revision<$2 OR $3) RETURNING *",[post.id,post.revision,force]);
  if(!claim.rowCount) return;
  const old=claim.rows[0];
  try {
    const result=await postCard(db,post,chat,topic,old.message_id?{message_id:old.message_id,photo:!!old.media_id}:null);
    // Hydrating a cover may advance the revision.
    const current=await getPost(db,post.id);
    await db.query("UPDATE workspace_notifications SET status='ready',message_id=$1,media_id=$2,revision=$3,lease_until=NULL,error=NULL WHERE post_id=$4",
      [result.messageId,result.mediaId,current.revision,post.id]);
  } catch(e) {
    await db.query("UPDATE workspace_notifications SET status='unknown',error=$1,lease_until=NULL WHERE post_id=$2",[String(e.message).slice(0,500),post.id]);
    throw e;
  }
}
export async function handleWorkspaceTelegram(db,update) {
  const m=update.message??update.callback_query?.message, actor=update.message?.from?.id??update.callback_query?.from?.id;
  if(String(m?.chat?.id)!==String(process.env.EDITOR_CHAT_ID) ||
    !(process.env.ALLOWED_USER_IDS||'').split(',').map(x=>x.trim()).includes(String(actor))) return false;
  const data=update.callback_query?.data, command=update.message?.text?.split(' ')[0]?.split('@')[0];
  if(command!=='/drafts' && !data?.startsWith('wp:') && (!update.message?.text || command?.startsWith('/'))) return false;
  if(!await workspaceReady(db)) return false;
  const state=(await db.query('SELECT data FROM dot_sessions WHERE actor=$1',[String(actor)])).rows[0]?.data;
  const reply=state?.kind==='workspaceText' && update.message && (m.reply_to_message?.message_id===state.prompt || (!m.text?.startsWith('/') && state.chat===String(m.chat.id)));
  if(command!=='/drafts' && !data?.startsWith('wp:') && !reply) return false;
  const chat=m.chat.id, topic=topicOptions(topicId(m));
  const send=(text,markup)=>tg('sendMessage',{chat_id:chat,...topic,text,reply_markup:markup});
  try {
    if(command==='/drafts') {await list(db,chat,topic,0);return true;}
    if(data?.startsWith('wp:')) {
      await tg('answerCallbackQuery',{callback_query_id:update.callback_query.id}).catch(()=>{});
      const [,action,id,rev]=data.split(':');
      if(action==='list'){await list(db,chat,topic,id);return true;}
      const post=await getPost(db,id);
      if(action==='view'){await postCard(db,post,chat,topic);return true;}
      if(post.revision!==Number(rev)) throw Error('Пост изменился. Откройте актуальную карточку.');
      if(action==='edit'){
        const prompt=await send('Ответьте новым текстом в Markdown. Подпись и хэштеги сохранятся.',{force_reply:true,selective:true});
        await db.query('INSERT INTO dot_sessions(actor,data) VALUES ($1,$2) ON CONFLICT(actor) DO UPDATE SET data=$2',
          [String(actor),JSON.stringify({kind:'workspaceText',id,revision:post.revision,prompt:prompt.message_id,chat:String(chat)})]);
      } else if(action==='cover'){
        await retryPostCover(db,post);
        const {dispatchWorkspaceEvents}=await import('./workspace-dispatch.mjs');
        await dispatchWorkspaceEvents(db).catch(()=>{});
        await send('Подготовка обложки запущена.');
      } else if(action==='check'){
        const view=await previewPost(db,id,post.revision,post.document.target);
        await send('Канал: '+view.target+'\n'+view.markdown.slice(0,3000)+'\n'+view.plan.errors.join('\n'),keyboard([
          ...(!view.plan.errors.length?[[{text:'Да, опубликовать',callback_data:'wp:send:'+id+':'+post.revision}]]:[]),
          [{text:'← К посту',callback_data:'wp:view:'+id}]
        ]));
      } else if(action==='send'){
        const view=await previewPost(db,id,post.revision,post.document.target);
        const result=await approvePost(db,id,post.revision,view.target,view.planHash);
        const {dispatchWorkspaceEvents}=await import('./workspace-dispatch.mjs');
        await dispatchWorkspaceEvents(db).catch(e=>console.error('Очередь Workspace',e.message));
        await tg('editMessageReplyMarkup',{chat_id:chat,message_id:m.message_id,reply_markup:keyboard([])}).catch(()=>{});
        await send('Публикация поставлена в очередь · '+result.id);
      }
      return true;
    }
    if(reply){
      const post=await getPost(db,state.id);
      if(!m.text?.trim()) throw Error('Пришлите текст');
      const saved=await updatePost(db,post.id,state.revision,{...post.document,markdown:m.text.trim()});
      await db.query('DELETE FROM dot_sessions WHERE actor=$1',[String(actor)]);
      await deleteMessage(chat,state.prompt);await postCard(db,saved,chat,topic);return true;
    }
  } catch(e){await send('Не удалось выполнить действие. '+e.message);}
  return true;
}
