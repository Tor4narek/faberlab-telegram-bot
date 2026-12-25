import { createHash } from 'node:crypto';
import { createTask } from './dot.mjs';
import { addLeadByWebsite, getLeadProfile, LeadError } from './leads.mjs';
import { tg } from './telegram.mjs';
import { notificationTopic, topicId, topicOptions } from './topics.mjs';
import { actorKey, telegramActor } from './workspace-identity.mjs';

export const editorBotCommands = [
  { command:'post', description:'Создать черновик поста' },
  { command:'leads', description:'Запустить поиск клиентов' }
];

const base = () => process.env.PUBLIC_BASE_URL || 'https://faberlab-telegram-bot.vercel.app';
const addClientButton = { text:'Добавить клиента', callback_data:'lead:add' };
const keyboard = (...buttons) => ({ inline_keyboard:[buttons] });

function taskRequestId(chat, messageId) {
  const hex = createHash('sha256').update('telegram-task/'+chat+'/'+messageId).digest('hex');
  return hex.replace(/^(.{8})(.{4}).(.{3}).(.{3})(.{12}).*$/, '$1-$2-4$3-8$4-$5');
}

function ownerLabel(user) {
  return [user.first_name,user.last_name].filter(Boolean).join(' ').slice(0,100) || 'Редактор';
}

export async function showLeadActions() {
  const chat = process.env.EDITOR_CHAT_ID;
  const thread = notificationTopic('leads');
  if (!chat || !thread) throw new LeadError('Тема «Клиенты» не настроена',503);
  return tg('sendMessage',{
    chat_id:chat,...topicOptions(thread),
    text:'Добавьте компанию по ссылке или запустите поиск командой /leads.',
    reply_markup:keyboard(addClientButton,{text:'Открыть лиды',url:base()+'/dot?workspace=leads'})
  });
}

export async function handleEditorTelegram(db, update) {
  const callback = update.callback_query;
  const message = update.message || callback?.message;
  const [commandToken='', argument=''] = (update.message?.text || '').trim().match(/^(\S+)\s*([\s\S]*)$/)?.slice(1) || [];
  const [rawCommand, username] = commandToken.toLowerCase().split('@');
  if (username && username !== (process.env.TELEGRAM_BOT_USERNAME || 'faberlabbot').toLowerCase()) return;
  if (rawCommand === '/id' && update.message?.from?.id) {
    await tg('sendMessage',{chat_id:message.chat.id,...topicOptions(topicId(message)),text:'Ваш Telegram ID: '+message.from.id+'\nID этого чата: '+message.chat.id});
    return;
  }
  if (['/start','/help'].includes(rawCommand) && update.message) {
    await tg('sendMessage',{chat_id:message.chat.id,...topicOptions(topicId(message)),text:'Команды Faber Lab\n/post — создать задачу на пост\n/leads — поиск клиентов\n/id — узнать Telegram ID\nЗадачи запускаются в редакционной группе.'});
    return;
  }
  const chat = process.env.EDITOR_CHAT_ID;
  if (!chat || String(message?.chat?.id) !== chat) return;
  const command = rawCommand === '/lead' ? '/leads' : rawCommand;
  const startTask = ['/post','/leads'].includes(command) &&
    (!username || username === (process.env.TELEGRAM_BOT_USERNAME || 'faberlabbot').toLowerCase());
  const adding = callback?.data === addClientButton.callback_data && topicId(message) === notificationTopic('leads');
  const replying = !command.startsWith('/') && !!update.message?.text && !!message.reply_to_message?.from?.is_bot;
  if (!startTask && !adding && !replying) {
    if (callback) await tg('answerCallbackQuery',{callback_query_id:callback.id,text:'Откройте Workspace для работы с результатом.'}).catch(()=>{});
    return;
  }
  const user = callback?.from || message.from;
  const actor = await telegramActor(db,user?.id,{legacy:true});
  // Preserve explicitly authorized legacy bot operators without granting Workspace ownership.
  const legacyOperator=(process.env.ALLOWED_USER_IDS||'').split(',').map(s=>s.trim()).includes(String(user?.id));
  if (!actor || (!actor.owner && !legacyOperator)) {
    if (callback) await tg('answerCallbackQuery',{callback_query_id:callback.id,text:'Нужен доступ редактора.'});
    return;
  }
  const send = (text, reply_markup, thread = topicId(message), extra = {}) => tg('sendMessage',{
    chat_id:chat,...topicOptions(thread),text,reply_markup,...extra
  });

  if (adding) {
    await tg('answerCallbackQuery',{callback_query_id:callback.id});
    const prompt = await send('Пришлите ссылку на сайт компании ответом на это сообщение.',
      {force_reply:true,input_field_placeholder:'https://example.com'});
    await db.query('INSERT INTO dot_sessions(actor,data) VALUES ($1,$2) ON CONFLICT(actor) DO UPDATE SET data=$2',
      [actor.id,JSON.stringify({kind:'addLeadByWebsite',chat,thread:topicId(message),prompt:prompt.message_id,expires:Date.now()+30*60_000})]);
    return;
  }

  if (replying && !startTask) {
    const promptId = message.reply_to_message.message_id;
    const session = (await db.query('SELECT data FROM dot_sessions WHERE actor=$1',[actor.id])).rows[0]?.data;
    if (session?.kind !== 'addLeadByWebsite' || session.chat !== chat ||
      session.thread !== topicId(message) || session.prompt !== promptId || session.expires < Date.now()) return;
    let lead;
    try {
      lead = await addLeadByWebsite(db,message.text.trim(),ownerLabel(user),actorKey(actor));
    } catch (error) {
      if (!(error instanceof LeadError)) throw error;
      await send('Пришлите полную ссылку, например https://example.com, ответом на исходную подсказку.',undefined,topicId(message),
        {link_preview_options:{is_disabled:true}});
      return;
    }
    await send((lead.created?'Клиент добавлен · ':'Клиент уже есть · ')+lead.domain,
      keyboard({text:'Открыть карточку',url:base()+'/dot?workspace=leads&lead='+lead.id}));
    await db.query("DELETE FROM dot_sessions WHERE actor=$1 AND data->>'kind'='addLeadByWebsite' AND data->>'prompt'=$2",
      [actor.id,String(promptId)]);
    return;
  }

  const kind = command === '/post' ? 'post' : 'leads';
  const thread = notificationTopic(kind) ?? topicId(message);
  let inputs = argument ? {topic:argument} : {};
  if (kind === 'leads') {
    const {document} = await getLeadProfile(db);
    inputs = {
      segment:argument || document.segments,
      signal:document.signals,
      service:document.services.split('\n').find(line=>line.trim()),
      count:5
    };
    if (!inputs.segment.trim() || !inputs.signal.trim() || !inputs.service) {
      await send('Заполните сегмент, признаки и услуги в профиле студии. Сегмент можно указать после /leads.',
        keyboard({text:'Открыть лиды',url:base()+'/dot?workspace=leads'}));
      return;
    }
  }
  let id;
  try {
    id = await createTask(db,null,inputs,kind,ownerLabel(user),{requestId:taskRequestId(chat,message.message_id)});
  } catch (error) {
    if (!(error instanceof LeadError) && error.status !== 400) throw error;
    await send(error.message);
    return;
  }
  await send(kind === 'post'?'Задача на пост добавлена в Канбан.':'Поиск клиентов добавлен в Канбан.',
    kind === 'post'
      ? keyboard({text:'Открыть задачу',url:base()+'/dot?task='+id})
      : keyboard({text:'Открыть задачу',url:base()+'/dot?task='+id},addClientButton),thread);
}
