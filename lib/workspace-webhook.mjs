import { tg } from './telegram.mjs';
import { DocumentError } from './post-document.mjs';

export async function ensureWorkspaceWebhook(){
  if(process.env.TELEGRAM_TRANSPORT==='polling'){
    const info=await tg('getWebhookInfo',{});
    if(info.url)throw new DocumentError('Для polling нужно отключить webhook',409);
    return {updated:false,mode:'polling'};
  }
  const base=process.env.PUBLIC_BASE_URL,secret=process.env.TELEGRAM_WEBHOOK_SECRET;
  if(!base||!secret||!process.env.TELEGRAM_BOT_TOKEN)throw new DocumentError('Webhook не настроен',503);
  const url=new URL('/api/telegram/webhook',base);
  if(url.protocol!=='https:')throw new DocumentError('Нужен HTTPS-адрес');
  const info=await tg('getWebhookInfo',{});
  if(info.url!==url.href)throw new DocumentError('Адрес текущего webhook отличается. Проверьте подключение бота',409);
  const required=['message','callback_query','channel_post','my_chat_member','inline_query'];
  if(info.allowed_updates&&required.every(t=>info.allowed_updates.includes(t)))return {updated:false};
  await tg('setWebhook',{url:url.href,secret_token:secret,allowed_updates:[...new Set([...(info.allowed_updates||[]),...required])]});
  return {updated:true};
}
