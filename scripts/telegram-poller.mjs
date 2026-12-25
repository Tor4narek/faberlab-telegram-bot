import { pollBatch } from '../lib/telegram-polling.mjs';

const config={token:process.env.TELEGRAM_BOT_TOKEN,secret:process.env.TELEGRAM_WEBHOOK_SECRET,
  apiBase:process.env.TELEGRAM_BOT_API_BASE||'https://api.telegram.org',
  internalUrl:process.env.TELEGRAM_POLLING_INTERNAL_URL||'http://web:3000/api/telegram/webhook'};
if(!config.token||!config.secret) { console.error('Telegram polling configuration missing'); process.exit(1); }
let offset,failures=0;
for (;;) {
  try { offset=await pollBatch({...config,offset}); failures=0; }
  catch(error) {
    failures++;
    const delay=Math.min(60,Math.max(error.retryAfter||0,2**Math.min(failures,5)));
    console.error('Telegram polling retry', {delaySeconds:delay});
    await new Promise(resolve=>setTimeout(resolve,delay*1000));
  }
}
