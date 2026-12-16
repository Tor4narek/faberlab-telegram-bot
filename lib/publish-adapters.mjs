import { compileDocument, telegramRichBlocks, plainBlocks, DocumentError } from './post-document.mjs';
import { mediaById } from './workspace-posts.mjs';
import { tg } from './telegram.mjs';
import { mailConfig } from './connections.mjs';
const error = (message,status=400) => { throw new DocumentError(message,status); };
export const adapters = {
  telegram: {
    capabilities:{formats:['text','photo','rich'],buttons:true,preview:true},
    async listDestinations(db) {
      const channels=(await db.query('SELECT id,label FROM dot_channels ORDER BY label')).rows;
      const fallback=process.env.TARGET_CHANNEL_ID;
      if(fallback&&!channels.some(c=>c.id===fallback)) channels.push({id:fallback,label:'Канал по умолчанию'});
      return channels.map(c=>({id:'telegram:'+c.id,label:c.label,platform:'telegram'}));
    },
    async checkAccess(db,target) {
      const id = target.slice('telegram:'.length);
      const channel = (await db.query('SELECT * FROM dot_channels WHERE id=$1',[id])).rows[0];
      if (!channel && id!==process.env.TARGET_CHANNEL_ID && id!==process.env.TELEGRAM_TEST_CHANNEL_ID) error('Подключите канал Telegram');
      const me = await tg('getMe',{});
      const member = await tg('getChatMember',{chat_id:id,user_id:me.id});
      if (!(member.can_post_messages || member.status === 'creator')) error('У бота нет права публикации');
      return channel;
    },
    prepare(doc,target) {
      return {...compileDocument(doc,target),coverId:doc.cover.assetId,coverSpoiler:!!doc.cover.spoiler,
        coverBelow:!!doc.cover.below,buttons:doc.buttons,options:doc.options};
    },
    async publish(db,plan,target,checkpoint) {
      const chat_id = target.slice(9);
      const rows = new Map();
      for (const id of new Set([...plan.assetIds, ...(plan.coverId ? [plan.coverId] : [])])) rows.set(id,await mediaById(db,id));
      const keyboard = plan.buttons.length ? {inline_keyboard:plan.buttons.reduce((r,b)=>{ (r[b.row] ||= []).push({text:b.text,url:b.url}); return r; },[]).filter(Boolean)} : undefined;
      const common = {chat_id,disable_notification:plan.options.silent,protect_content:plan.options.protect,reply_markup:keyboard};
      if (plan.method === 'sendMessage') return String((await tg('sendMessage',{...common,text:plan.text,entities:plan.entities,link_preview_options:{is_disabled:!plan.options.linkPreview}})).message_id);
      const form = new FormData();
      for (const [k,v] of Object.entries(common)) if (v !== undefined) form.set(k,typeof v === 'object' ? JSON.stringify(v) : String(v));
      const attach = id => {
        const name = 'media_' + id.replaceAll('-','');
        const row = rows.get(id);
        if (!row) error('Изображение не найдено');
        if (!form.has(name)) form.set(name,new Blob([row.content],{type:row.mime}),name+'.png');
        return 'attach://' + name;
      };
      if (plan.method === 'sendPhoto') {
        const row = rows.get(plan.coverId);
        form.set('photo',new Blob([row.content],{type:row.mime}),'cover.png');
        form.set('caption',plan.text);
        form.set('caption_entities',JSON.stringify(plan.entities));
        if (plan.coverSpoiler) form.set('has_spoiler','true');
        if (plan.coverBelow) form.set('show_caption_above_media','true');
      } else {
        const blocks = telegramRichBlocks(plan.blocks,attach);
        form.set('rich_message',JSON.stringify({blocks}));
      }
      const result = await tg('send' + (plan.method === 'sendPhoto' ? 'Photo' : 'RichMessage'),form,{multipart:true});
      return String(result.message_id);
    }
  },
  threads: {
    capabilities:{formats:['text'],buttons:false,preview:false},
    async listDestinations() { return [{id:'threads:default',label:'Threads',platform:'threads'}]; },
    async checkAccess(db) { if (!await mailConfig(db,'threads')) error('Подключите Threads'); },
    prepare(doc,target) {
      const compiled = compileDocument({...doc,cover:{mode:'none'},buttons:[]},target);
      const text = plainBlocks(compiled.blocks);
      const errors = [...compiled.errors];
      if ([...text].length > 500) errors.push('Threads поддерживает до 500 символов');
      return {method:'threads',text,entities:[],blocks:[],assetIds:[],errors,warnings:doc.cover.mode !== 'none' || doc.buttons.length || compiled.assetIds.length ? ['В Threads будет отправлен текст без обложки и кнопок'] : [],options:doc.options,buttons:[]};
    },
    async publish(db,plan,target,checkpoint) {
      const account = await mailConfig(db,'threads');
      const call = async (path,body) => {
        const r = await fetch('https://graph.threads.net/v1.0/'+account.id+'/'+path,{method:'POST',
          headers:{Authorization:'Bearer '+account.token,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(20000)});
        const data = await r.json();
        if (!r.ok || !data.id) throw new Error('Threads отклонил запрос');
        return data.id;
      };
      const container = await call('threads',{media_type:'TEXT',text:plan.text});
      await checkpoint({container});
      return await call('threads_publish',{creation_id:container});
    }
  }
};
export function platformOf(target) {
  if (typeof target !== 'string' || !/^[a-z][a-z0-9_-]*:[^\s:]{1,100}$/.test(target)) error('Выберите площадку');
  const platform = target.split(':')[0];
  if (!Object.hasOwn(adapters,platform)) error('Площадка не поддерживается');
  return platform;
}
export async function listDestinations(db) {
  return (await Promise.all(Object.entries(adapters).map(async ([platform,adapter])=>
    (await adapter.listDestinations(db)).map(d=>({...d,capabilities:adapter.capabilities,platform}))))).flat();
}
