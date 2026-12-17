function validMessageId(value){
  return /^[1-9]\d*$/.test(value)&&Number.isSafeInteger(Number(value));
}

export function parseTelegramPostReference(reference){
  const value=String(reference||'').trim();
  if(validMessageId(value))return {messageId:value,channel:null};
  let url;
  try {url=new URL(value);} catch {return null;}
  if(url.origin!=='https://t.me'||url.username||url.password||url.searchParams.has('comment'))return null;
  const path=url.pathname.replace(/\/$/,'');
  const privateLink=/^\/c\/([1-9]\d*)\/([1-9]\d*)$/.exec(path);
  const publicLink=/^\/(?:s\/)?([a-z][a-z0-9_]{2,31})\/([1-9]\d*)$/i.exec(path);
  const match=privateLink||publicLink;
  if(!match||!validMessageId(match[2]))return null;
  return {messageId:match[2],channel:privateLink?'-100'+match[1]:'@'+match[1].toLowerCase()};
}

export function telegramPostLink(target,externalId){
  if(!target?.startsWith('telegram:'))return null;
  const channel=target.slice(9).toLowerCase(),reference=parseTelegramPostReference(externalId);
  if(!reference||(reference.channel&&reference.channel!==channel))return null;
  if(/^-100[1-9]\d*$/.test(channel))return 'https://t.me/c/'+channel.slice(4)+'/'+reference.messageId;
  if(/^@[a-z][a-z0-9_]{2,31}$/.test(channel))return 'https://t.me/'+channel.slice(1)+'/'+reference.messageId;
  return null;
}
