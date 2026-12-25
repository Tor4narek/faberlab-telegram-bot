export const UPDATE_TYPES = ['message','callback_query','channel_post','my_chat_member','inline_query'];

// Confirm updates with Telegram only after the application has accepted them.
export async function pollBatch({ token, secret, apiBase='https://api.telegram.org', internalUrl, offset, fetchImpl=fetch }) {
  if (!token || !secret || !internalUrl) throw new Error('Polling configuration missing');
  const response=await fetchImpl(`${apiBase.replace(/\/$/,'')}/bot${token}/getUpdates`, {
    method:'POST', headers:{'content-type':'application/json'},
    body:JSON.stringify({offset,timeout:25,limit:50,allowed_updates:UPDATE_TYPES}),
    signal:AbortSignal.timeout(40000)
  });
  const data=await response.json();
  if (!response.ok || !data.ok || !Array.isArray(data.result)) {
    const error=new Error('Telegram polling failed');
    error.retryAfter=Number(data.parameters?.retry_after)||0;
    throw error;
  }
  let next=offset;
  for (const update of data.result) {
    if (!Number.isSafeInteger(update.update_id)) throw new Error('Invalid update');
    const delivered=await fetchImpl(internalUrl, {
      method:'POST',headers:{'content-type':'application/json','x-telegram-bot-api-secret-token':secret},
      body:JSON.stringify(update),signal:AbortSignal.timeout(90000)
    });
    if (!delivered.ok) throw new Error('Update delivery failed');
    next=update.update_id+1;
  }
  return next;
}
