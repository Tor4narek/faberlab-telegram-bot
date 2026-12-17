import { compileDocument, telegramRichBlocks, plainBlocks, DocumentError } from './post-document.mjs';
import { mediaById, mediaBytes } from './workspace-posts.mjs';
import { tg } from './telegram.mjs';
import { mailConfig } from './connections.mjs';
import { signedAssetUrl } from './workspace-assets.mjs';
import { partnerToken } from './workspace-partners.mjs';
const error = (message,status=400) => { throw new DocumentError(message,status); };
export const adapters = {
  telegram: {
    capabilities:{formats:['text','photo','rich'],buttons:true,preview:true},
    async listDestinations(db) {
      const channels=(await db.query('SELECT id,label FROM dot_channels ORDER BY label')).rows;
      const partners=new Map((await db.query('SELECT target,bot_id FROM workspace_bot_channels')).rows.map(r=>[r.target,r.bot_id]));
      const fallback=process.env.TARGET_CHANNEL_ID;
      if(fallback&&!channels.some(c=>c.id===fallback)) channels.push({id:fallback,label:'Канал по умолчанию'});
      return channels.map(c=>({id:'telegram:'+c.id,label:c.label,platform:'telegram',workspaceId:partners.get('telegram:'+c.id)||null}));
    },
    async checkAccess(db,target) {
      const id = target.slice('telegram:'.length);
      const channel = (await db.query('SELECT * FROM dot_channels WHERE id=$1',[id])).rows[0];
      if (!channel && id!==process.env.TARGET_CHANNEL_ID && id!==process.env.TELEGRAM_TEST_CHANNEL_ID) error('Подключите канал Telegram');
      const botToken=await partnerToken(db,target);
      const me = await tg('getMe',{},{botToken});
      const member = await tg('getChatMember',{chat_id:id,user_id:me.id},{botToken});
      if (!(member.can_post_messages || member.status === 'creator')) error('У бота нет права публикации');
      return channel;
    },
    prepare(doc,target) {
      return {...compileDocument(doc,target),coverId:doc.cover.assetId,coverSpoiler:!!doc.cover.spoiler,
        coverBelow:!!doc.cover.below,buttons:doc.buttons,options:doc.options};
    },
    async publish(db,plan,target,checkpoint,editing=null) {
      const chat_id = target.slice(9);
      const botToken=await partnerToken(db,target);
      const send=(method,data,options={})=>tg(method,data,{...options,botToken});
      const rows = new Map();
      for (const id of new Set([...plan.assetIds, ...(plan.coverId ? [plan.coverId] : [])])) rows.set(id,await mediaById(db,id));
      const keyboard = plan.buttons.length ? {inline_keyboard:plan.buttons.reduce((r,b)=>{ (r[b.row] ||= []).push({text:b.text,url:b.url}); return r; },[]).filter(Boolean)} : undefined;
      if(editing&&editing.method!==plan.method)error('Тип сообщения изменился. Создайте копию поста.');
      const common = editing?{chat_id,message_id:Number(editing.messageId),reply_markup:keyboard}:
        {chat_id,disable_notification:plan.options.silent,protect_content:plan.options.protect,reply_markup:keyboard};
      if (plan.method === 'sendMessage') return String((await send(editing?'editMessageText':'sendMessage',{...common,text:plan.text,entities:plan.entities,link_preview_options:{is_disabled:!plan.options.linkPreview}})).message_id);
      if(editing&&plan.method==='sendPhoto'&&editing.coverId===plan.coverId&&!!editing.coverSpoiler===!!plan.coverSpoiler)
        return String((await send('editMessageCaption',{...common,caption:plan.text,caption_entities:plan.entities,show_caption_above_media:plan.coverBelow})).message_id);
      const form = new FormData();
      for (const [k,v] of Object.entries(common)) if (v !== undefined) form.set(k,typeof v === 'object' ? JSON.stringify(v) : String(v));
      const thumbnails=new Map();
      const collect=b=>{if(b.audioCoverId)thumbnails.set(b.audioCoverId,null);(b.blocks||[]).forEach(collect);(b.items||[]).forEach(i=>(i.blocks||[]).forEach(collect));};
      plan.blocks.forEach(collect);
      for(const id of thumbnails.keys()){
        const {default:sharp}=await import('sharp'),bytes=await sharp(await mediaBytes(rows.get(id))).rotate().resize(320,320,{fit:'inside',withoutEnlargement:true}).jpeg({quality:75}).toBuffer();
        if(bytes.length>200000)error('Обложка аудио превышает лимит Telegram');
        const name='thumb_'+id.replaceAll('-','');form.set(name,new Blob([bytes],{type:'image/jpeg'}),name+'.jpg');thumbnails.set(id,name);
      }
      const attach = (id,options={}) => {
        const name = 'media_' + id.replaceAll('-','');
        const row = rows.get(id);
        if (!row) error('Изображение не найдено');
        if(options.thumbnail){
          return 'attach://'+thumbnails.get(id);
        }
        if(row.pathname)return signedAssetUrl(id);
        if (!form.has(name)) form.set(name,new Blob([row.content],{type:row.mime}),name+'.png');
        return 'attach://' + name;
      };
      if(plan.method==='sendMediaGroup'){
        if(editing)error('Альбом нельзя обновить целиком. Создайте копию поста.');
        const media=plan.album.map(item=>({type:item.type,media:attach(item.assetId),caption:item.caption,
          caption_entities:item.entities,...(item.spoiler?{has_spoiler:true}:{})}));
        form.delete('reply_markup');form.set('media',JSON.stringify(media));
        const messages=await send('sendMediaGroup',form,{multipart:true});
        await checkpoint({messageIds:messages.map(m=>m.message_id)});
        return String(messages[0].message_id);
      }
      if (plan.method === 'sendPhoto') {
        const row = rows.get(plan.coverId);
        if(editing){
          const media={type:'photo',media:row.pathname?signedAssetUrl(row.id):attach(row.id),caption:plan.text,
            caption_entities:plan.entities,...(plan.coverSpoiler?{has_spoiler:true}:{}),show_caption_above_media:plan.coverBelow};
          form.set('media',JSON.stringify(media));
          return String((await send('editMessageMedia',form,{multipart:true})).message_id);
        }
        if(row.pathname)form.set('photo',signedAssetUrl(row.id));
        else form.set('photo',new Blob([row.content],{type:row.mime}),'cover.png');
        form.set('caption',plan.text);
        form.set('caption_entities',JSON.stringify(plan.entities));
        if (plan.coverSpoiler) form.set('has_spoiler','true');
        if (plan.coverBelow) form.set('show_caption_above_media','true');
        return String((await send('sendPhoto',form,{multipart:true})).message_id);
      }
      const blocks = telegramRichBlocks(plan.blocks,attach);
      form.set('rich_message',JSON.stringify({blocks}));
      const result = await send(editing?'editMessageText':'sendRichMessage',form,{multipart:true});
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
