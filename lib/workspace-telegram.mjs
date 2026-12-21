import { tg } from './telegram.mjs';
import { notificationTopic, topicOptions } from './topics.mjs';

export async function notifyWorkspacePost(db,post,{force=false}={}) {
  if(post.removed_at||post.workspace_id)return;
  const chat = process.env.EDITOR_CHAT_ID;
  const thread=notificationTopic('post');
  if (!chat || !thread) return;
  await db.query("INSERT INTO workspace_notifications(post_id,chat_id,topic_id,status) VALUES ($1,$2,$3,'pending') ON CONFLICT DO NOTHING",
    [post.id,String(chat),thread]);
  // One worker owns a card at a time. An expired external call is reconciled manually.
  await db.query("UPDATE workspace_notifications SET status='unknown',error='Предыдущая отправка прервалась' WHERE post_id=$1 AND status='working' AND lease_until<now()",[post.id]);
  const claim=await db.query("UPDATE workspace_notifications SET status='working',lease_until=now()+interval '2 minutes' WHERE post_id=$1 AND status IN ('pending','ready') AND (revision<$2 OR $3) RETURNING *",[post.id,post.revision,force]);
  if(!claim.rowCount) return;
  const old=claim.rows[0];
  try {
    const deliveries=(await db.query("SELECT status FROM workspace_deliveries WHERE post_id=$1",[post.id])).rows;
    const published=deliveries.some(row=>row.status==='sent');
    const uncertain=deliveries.some(row=>row.status==='unknown');
    const title=post.document.markdown.split('\n').find(line=>line.trim())?.replace(/^#+\s+/,'').slice(0,200)||'Без названия';
    const status=published?'Опубликовано':uncertain?'Проверьте публикацию':'Черновик готов';
    const base=process.env.PUBLIC_BASE_URL||'https://faberlab-telegram-bot.vercel.app';
    const payload={chat_id:chat,text:status+' · '+title,link_preview_options:{is_disabled:true},
      reply_markup:{inline_keyboard:[[{text:'Открыть пост',url:base+'/dot/posts/'+post.id}]]}};
    let messageId=old.message_id;
    if(messageId&&!old.media_id&&String(old.topic_id)===String(thread)&&String(old.chat_id)===String(chat)){
      await tg('editMessageText',{...payload,message_id:Number(messageId)}).catch(error=>{
        if(error.errorCode!==400||!/message is not modified/i.test(error.message))throw error;
      });
    }else{
      const message=await tg('sendMessage',{...payload,...topicOptions(thread)});
      messageId=message.message_id;
      if(old.message_id&&String(old.chat_id)===String(chat))
        await tg('editMessageReplyMarkup',{chat_id:chat,message_id:Number(old.message_id),reply_markup:{inline_keyboard:[]}}).catch(()=>{});
    }
    await db.query("UPDATE workspace_notifications SET status='ready',chat_id=$1,topic_id=$2,message_id=$3,media_id=NULL,revision=$4,lease_until=NULL,error=NULL WHERE post_id=$5",
      [String(chat),thread,messageId,post.revision,post.id]);
  } catch(e) {
    await db.query("UPDATE workspace_notifications SET status='unknown',error=$1,lease_until=NULL WHERE post_id=$2",[String(e.message).slice(0,500),post.id]);
    throw e;
  }
}
