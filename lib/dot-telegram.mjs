import {taskById, saveReview, reviewAction, deliver, notifyReview, formatted, resultKeyboard} from './dot.mjs';
import {tg,deleteMessage} from './telegram.mjs';
import {topicId,topicOptions} from './topics.mjs';
import {clientCard,textChunks} from './client-card.mjs';
const base=()=>process.env.PUBLIC_BASE_URL||'https://faberlab-telegram-bot.vercel.app';
export async function handleDotTelegram(db,update){
 const m=update.message??update.callback_query?.message,actor=update.message?.from?.id??update.callback_query?.from?.id;
 if(String(m?.chat?.id)!==String(process.env.EDITOR_CHAT_ID)||!(process.env.ALLOWED_USER_IDS||'').split(',').map(x=>x.trim()).includes(String(actor))) return false;
 const command=update.message?.text?.split(' ')[0]?.split('@')[0],data=update.callback_query?.data;
 const send=(text,reply_markup)=>tg('sendMessage',{chat_id:m.chat.id,...topicOptions(topicId(m)),text,reply_markup});
 const keyboard=buttons=>({inline_keyboard:buttons});
 const state=(await db.query('SELECT data FROM dot_sessions WHERE actor=$1',[String(actor)])).rows[0]?.data;
 if(!['/tasks','/templates','/dotchannel','/dotcancel','/results','/drafts','/archive','/start','/clients'].includes(command)&&!data?.startsWith('dt:')&&!(['plainText','clientField'].includes(state?.kind)&&m.reply_to_message?.message_id===state.prompt)) return false;
 try {
  if(command==='/clients'){
   const clients=(await db.query("SELECT id,result,status,external_id FROM dot_tasks WHERE snapshot->>'process'='email' AND result IS NOT NULL ORDER BY updated_at DESC LIMIT 50")).rows;
   await send(clients.length?'Клиенты · письма':'Готовых писем пока нет.',keyboard(clients.map(r=>[{text:r.result.company_name+' · '+(r.status==='done'&&r.external_id?'Отправлено':'Черновик'),callback_data:'dt:view:'+r.id}])));return true;
  }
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
   const [,action,id,revision,field]=data.split(':');
   if(!id){await send('Откройте готовый результат или Workspace.');return true;}
   const row=await taskById(db,id);
   if(!row.result){await send('Готового результата пока нет.');return true;}
   if(['view','preview','task'].includes(action)){await notifyReview(row,db);return true;}
   if(row.status!=='review'||row.revision!==Number(revision)){await send('Карточка уже изменилась. Откройте актуальный результат.');return true;}
   if(action==='draft'&&row.snapshot.process==='email'){
    const saved=await db.query("UPDATE dot_tasks SET delivery='draft',revision=revision+1,updated_at=now() WHERE id=$1 AND revision=$2 AND status='review' RETURNING *",[id,row.revision]);
    if(!saved.rowCount) throw Error('Карточка изменилась');
    await tg('editMessageReplyMarkup',{chat_id:m.chat.id,message_id:m.message_id,reply_markup:{inline_keyboard:[]}}).catch(()=>{});
    await send('Письмо сохранено черновиком. Вернуться к нему можно через /clients. Ничего не отправлено.');return true;
   }
   if(action==='editmail'&&row.snapshot.process==='email'){
    const fields=[['Компания','company_name'],['Сайт','website'],['Анализ','analysis'],['Почта','recipient'],['Тема письма','email_subject'],['Текст письма','email_body']];
    await send('Что изменить?',keyboard([...fields.map(([label,key])=>[{text:label,callback_data:'dt:field:'+id+':'+row.revision+':'+key}]),[{text:'← Карточка клиента',callback_data:'dt:view:'+id}]]));return true;
   }
   if(action==='field'&&row.snapshot.process==='email'){
    const labels={company_name:'Название компании',website:'Сайт компании',analysis:'Анализ сайта',recipient:'Email получателя',email_subject:'Тема письма',email_body:'Полный текст письма'};
    if(!labels[field]) throw Error('Поле недоступно');
    const out=formatted(row);
    const current=field==='recipient'?(row.settings.recipient??row.result.contact_email??''):field==='email_body'?out.body:field==='email_subject'?out.subject:row.result[field];
    const prompt=await tg('sendMessage',{chat_id:m.chat.id,...topicOptions(topicId(m)),text:labels[field]+'\nПришлите новое значение ответом на это сообщение. Отмена /dotcancel.\n\n'+String(current).slice(0,3200),reply_markup:{force_reply:true,selective:true}});
    await db.query('INSERT INTO dot_sessions(actor,data) VALUES ($1,$2) ON CONFLICT(actor) DO UPDATE SET data=$2',[String(actor),JSON.stringify({kind:'clientField',field,id,revision:row.revision,prompt:prompt.message_id})]);return true;
   }
   if(action==='text'||action==='result'){
    const content=row.snapshot.process==='post'?[row.result.title,...row.result.paragraphs].join('\n\n'):row.result.email_body;
    const prompt=await tg('sendMessage',{chat_id:m.chat.id,...topicOptions(topicId(m)),text:'Пришлите исправленный текст. Для поста первая строка — заголовок, далее абзацы через пустую строку. Подпись добавится автоматически. Отмена /dotcancel.\n\n'+content,reply_markup:{force_reply:true,selective:true}});
    await db.query('INSERT INTO dot_sessions(actor,data) VALUES ($1,$2) ON CONFLICT(actor) DO UPDATE SET data=$2',[String(actor),JSON.stringify({kind:'plainText',id,revision:row.revision,prompt:prompt.message_id})]);return true;
   }
   if(action==='confirm'){
    const out=formatted(row);
    if(row.snapshot.process==='email'){
     const recipient=row.settings.recipient??row.result.contact_email;
     if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient||'')) throw Error('Укажите почту получателя через «Изменить»');
     const chunks=textChunks('Проверьте письмо перед отправкой.\n\n'+clientCard(row));
     for(let i=0;i<chunks.length;i++) await send(chunks[i],i===chunks.length-1?keyboard([[{text:'Да, отправить письмо',callback_data:'dt:send:'+id+':'+row.revision}],[{text:'← Карточка клиента',callback_data:'dt:view:'+id}]]):undefined);
     return true;
    }
    await send('Отправить '+(row.snapshot.process==='post'?'в Telegram-канал '+out.channel:'письмо на '+(row.settings.recipient||row.result.contact_email))+'?\n\n'+out.body.slice(0,3200),keyboard([[{text:'Да, отправить',callback_data:'dt:send:'+id+':'+row.revision}],[{text:'← К посту',callback_data:'dt:view:'+id}]]));return true;
   }
   if(action==='send'){await deliver(db,id,row.revision);await tg('editMessageReplyMarkup',{chat_id:m.chat.id,message_id:m.message_id,reply_markup:{inline_keyboard:[]}}).catch(()=>{});await send('Отправлено.');return true;}
   if(action==='reject'||action==='close'){await send('Архив убран. Пост остаётся в общем списке.');return true;}
   await send('Настройки результата доступны в Workspace.',keyboard([[{text:'Открыть ↗',url:base()+'/dot'}]]));return true;
  }
  const row=await taskById(db,state.id),result={...row.result};
  if(state.kind==='clientField'){
   const value=(m.text||'').trim();
   if(!value) throw Error('Пришлите непустое значение');
   const settings={...row.settings};
   if(state.field==='recipient'){
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) throw Error('Нужен корректный email');
    settings.recipient=value;
   }else if(state.field==='email_body'){result.email_body=value;settings.format='{email_body}';}
   else if(state.field==='email_subject'){result.email_subject=value;settings.subject='{email_subject}';}
   else result[state.field]=value;
   const saved=await saveReview(db,state.id,state.revision,result,settings);
   await db.query('DELETE FROM dot_sessions WHERE actor=$1',[String(actor)]);
   await deleteMessage(m.chat.id,state.prompt);
   await notifyReview(saved,db);return true;
  }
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
