import nodemailer from 'nodemailer';

const sender = 'faberlab@inbox.ru';
const recipient = 'pld-faberlab@dotmail.com';
const subject = 'Faber Lab: проверить доску';

export function dotNotificationsEnabled(env = process.env) {
  return env.DOT_NOTIFICATION_ENABLED === '1' && !!env.DOT_NOTIFICATION_SMTP_PASSWORD?.trim();
}

function createTransport(password) {
  return nodemailer.createTransport({
    host:'smtp.mail.ru', port:465, secure:true,
    auth:{user:sender,pass:password},
    connectionTimeout:8000, greetingTimeout:8000, socketTimeout:18000,
  });
}

export async function dotHandoffStatus(db,id) {
  const {rows:[row]} = await db.query('SELECT status,updated_at FROM dot_handoffs WHERE task_id=$1',[id]);
  const status = row?.status==='sending' && Date.now()-new Date(row.updated_at).getTime()>60_000
    ? 'unknown' : row?.status;
  return {configured:dotNotificationsEnabled(),status};
}

// Keep the reservation even on an SMTP error. A dropped connection can occur
// after the provider has accepted the message.
export async function notifyDotOfNewTask(db,id,{env=process.env,transportFactory=createTransport}={}) {
  if (!dotNotificationsEnabled(env)) return;
  const reservation = await db.query(
    "INSERT INTO dot_handoffs(task_id,status) VALUES ($1,'sending') ON CONFLICT(task_id) DO UPDATE SET status='sending',updated_at=now() WHERE dot_handoffs.status='pending' RETURNING task_id",
    [id]);
  if (!reservation.rows.length) return;

  let transport;
  let status='sent';
  let messageId=null;
  try {
    transport=transportFactory(env.DOT_NOTIFICATION_SMTP_PASSWORD.trim());
    const info=await transport.sendMail({from:sender,to:recipient,subject,text:id});
    if (info.accepted?.length) messageId=info.messageId??null;
    else status='failed';
  } catch (error) {
    status=['EAUTH','EENVELOPE','ECONNECTION'].includes(error?.code)||error?.responseCode>=400
      ? 'failed' : 'unknown';
  } finally {
    transport?.close();
  }
  await db.query('UPDATE dot_handoffs SET status=$2,message_id=$3,updated_at=now() WHERE task_id=$1',
    [id,status,messageId]);
}
