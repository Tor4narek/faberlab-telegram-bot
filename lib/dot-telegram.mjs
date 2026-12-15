import {taskById, saveReview, reviewAction, deliver, notifyReview, formatted, resultKeyboard} from './dot.mjs';
import {tg,deleteMessage} from './telegram.mjs';
import {topicId,topicOptions} from './topics.mjs';
const base=()=>process.env.PUBLIC_BASE_URL||'https://faberlab-telegram-bot.vercel.app';
export async function handleDotTelegram(db,update){
 const m=update.message??update.callback_query?.message,actor=update.message?.from?.id??update.callback_query?.from?.id;
 if(String(m?.chat?.id)!==String(process.env.EDITOR_CHAT_ID)||!(process.env.ALLOWED_USER_IDS||'').split(',').map(x=>x.trim()).includes(String(actor))) return false;
 const command=update.message?.text?.split(' ')[0]?.split('@')[0],data=update.callback_query?.data;
 const send=(text,reply_markup)=>tg('sendMessage',{chat_id:m.chat.id,...topicOptions(topicId(m)),text,reply_markup});
 const keyboard=buttons=>({inline_keyboard:buttons});
 const state=(await db.query('SELECT data FROM dot_sessions WHERE actor=$1',[String(actor)])).rows[0]?.data;
 if(!['/tasks','/templates','/dotchannel','/dotcancel','/results','/drafts','/archive','/start'].includes(command)&&!data?.startsWith('dt:')&&!(state?.kind==='plainText'&&m.reply_to_message?.message_id===state.prompt)) return false;
 try {
  if(['/results','/drafts','/archive','/start'].includes(command)){
   const modern=(await db.query("SELECT id,result,revision,status,created_at FROM dot_tasks WHERE result IS NOT NULL AND snapshot->>'process'='post' AND status IN ('review','done','unknown') ORDER BY created_at DESC LIMIT 50")).rows.map(r=>({text:(r.status==='done'?'✓ ':'')+r.result.title,callback_data:'dt:view:'+r.id,created_at:r.created_at}));
   const legacy=(await db.query("SELECT id,payload,revision,status,created_at FROM drafts WHERE status IN ('draft','published','publication_unknown') ORDER BY created_at DESC LIMIT 50")).rows.map(r=>({text:(r.status==='published'?'✓ ':'')+r.payload.title,callback_data:'open:'+r.id+':'+r.revision,created_at:r.created_at}));
   const rows=[...modern,...legacy].sort((a,b)=>new Date(b.created_at)-new Date(a.created_at));
   await send(rows.length?'Посты · черновики и опубликованные':'Постов пока нет.',keyboard(rows.map(({text,callback_data})=>[{text,callback_data}])));return true;
  }
  if(['/tasks','/templates','/dotchannel'].includes(command)){
   await send('Задачи, шаблоны и подключения доступны в Workspace. В бот приходят готовые результаты.',keyboard([[{text:'Открыть Workspace ↗',url:base()+'/dot'}]]));return true;
  }
  if(command==='/dotcancel'){await db.query('DELETE FROM dot_sessions WHERE actor=$1',[String(actor)]);await send('Правка отменена.');return true;}
  if(data?.startsWith('dt:')){
   await tg('answerCallbackQuery',{callback_query_id:update.callback_query.id}).catch(()=>{});
   const [,action,id,revision]=data.split(':');
   if(!id){await send('Откройте готовый результат или Workspace.');return true;}
   const row=await taskById(db,id);
   if(!row.result){await send('Готового результата пока нет.');return true;}
   if(['view','preview','task'].includes(action)){await notifyReview(row,db);return true;}
   if(row.status!=='review'||row.revision!==Number(revision)){await send('Карточка уже изменилась. Откройте актуальный результат.');return true;}
   if(action==='text'||action==='result'){
    const content=row.snapshot.process==='post'?[row.result.title,...row.result.paragraphs].join('\n\n'):row.result.email_body;
    const prompt=await tg('sendMessage',{chat_id:m.chat.id,...topicOptions(topicId(m)),text:'Пришлите исправленный текст. Для поста первая строка — заголовок, далее абзацы через пустую строку. Подпись добавится автоматически. Отмена /dotcancel.\n\n'+content,reply_markup:{force_reply:true,selective:true}});
    await db.query('INSERT INTO dot_sessions(actor,data) VALUES ($1,$2) ON CONFLICT(actor) DO UPDATE SET data=$2',[String(actor),JSON.stringify({kind:'plainText',id,revision:row.revision,prompt:prompt.message_id})]);return true;
   }
   if(action==='confirm'){
    const out=formatted(row);
    await send('Отправить '+(row.snapshot.process==='post'?'в Telegram-канал '+out.channel:'письмо на '+(row.settings.recipient||row.result.contact_email))+'?\n\n'+out.body.slice(0,3200),keyboard([[{text:'Да, отправить',callback_data:'dt:send:'+id+':'+row.revision}],[{text:'← К посту',callback_data:'dt:view:'+id}]]));return true;
   }
   if(action==='send'){await deliver(db,id,row.revision);await tg('editMessageReplyMarkup',{chat_id:m.chat.id,message_id:m.message_id,reply_markup:{inline_keyboard:[]}}).catch(()=>{});await send('Отправлено.');return true;}
   if(action==='reject'||action==='close'){await send('Архив убран. Пост остаётся в общем списке.');return true;}
   await send('Настройки результата доступны в Workspace.',keyboard([[{text:'Открыть ↗',url:base()+'/dot'}]]));return true;
  }
  const row=await taskById(db,state.id),result={...row.result};
  if(row.snapshot.process==='post'){
   const [title,...parts]=(m.text||'').trim().split('\n');result.title=title.trim();result.paragraphs=parts.join('\n').trim().split(/\n\s*\n/).filter(Boolean);
  }else result.email_body=(m.text||'').trim();
  const saved=await saveReview(db,state.id,state.revision,result,row.settings);
  // Text-only changes can reuse the already reviewed image.
  await db.query('UPDATE dot_assets SET revision=$1 WHERE task_id=$2 AND revision=$3',[saved.revision,state.id,state.revision]);
  await db.query('DELETE FROM dot_sessions WHERE actor=$1',[String(actor)]);
  await deleteMessage(m.chat.id,state.prompt);
  await notifyReview(saved,db);
 }catch(error){await send('Не удалось выполнить действие. '+error.message);}
 return true;
}
