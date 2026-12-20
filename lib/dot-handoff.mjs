import nodemailer from 'nodemailer';
import { DotError } from './dot.mjs';
import { mailConfig, saveConnection } from './connections.mjs';

const connectionId = 'gmail-dot';
const taskIdPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const dotAddressPattern = /^[a-z0-9._+%-]+@(?:[a-z0-9-]+\.)*dotmail\.com$/i;
const gmailPattern = /^[a-z0-9._+%-]+@gmail\.com$/i;
const createTransport = ({sender,password}) => nodemailer.createTransport({
  host:'smtp.gmail.com', port:465, secure:true,
  auth:{user:sender,pass:password},
  connectionTimeout:8000, greetingTimeout:8000, socketTimeout:18000,
});

export async function connectDotGmail(db, body, transportFactory=createTransport) {
  const sender = String(body.sender??'').trim();
  const recipient = String(body.recipient??'').trim();
  const password = String(body.password??'').replace(/\s/g,'');
  if (!gmailPattern.test(sender) || !dotAddressPattern.test(recipient) || !/^[a-z]{16}$/i.test(password))
    throw new DotError('Проверьте Gmail, адрес Dot и пароль приложения из 16 букв');
  const config = {sender,recipient,password};
  const transport = transportFactory(config);
  try { await transport.verify(); }
  catch { throw new DotError('Не удалось войти в Gmail. Проверьте адрес и пароль приложения',422); }
  finally { transport.close(); }
  await saveConnection(db,connectionId,config);
}

export async function dotHandoffStatus(db,id) {
  if (!taskIdPattern.test(id)) throw new DotError('Некорректный ID задачи');
  const config = await mailConfig(db,connectionId);
  const row = (await db.query('SELECT status,updated_at FROM dot_handoffs WHERE task_id=$1',[id])).rows[0];
  return {
    configured:!!config, sender:config?.sender, recipient:config?.recipient,
    status:row?.status==='sending'&&Date.now()-new Date(row.updated_at).getTime()>60_000?'unknown':row?.status,
  };
}

export async function sendDotHandoff(db,id,origin,transportFactory=createTransport) {
  if (!taskIdPattern.test(id)) throw new DotError('Некорректный ID задачи');
  const config = await mailConfig(db,connectionId);
  if (!config) throw new DotError('Сначала подключите Gmail');
  const url = new URL('/dot',process.env.PUBLIC_BASE_URL || origin);
  url.searchParams.set('task',id);
  const reserved = await db.query(
    `INSERT INTO dot_handoffs(task_id,status) SELECT id,'sending' FROM dot_tasks WHERE id=$1 AND status='new'
     ON CONFLICT(task_id) DO UPDATE SET status='sending',updated_at=now() WHERE dot_handoffs.status='failed'
     RETURNING task_id`,[id]);
  if (!reserved.rows.length) throw new DotError('Задача уже взята или для неё зарегистрирована отправка',409);
  let transport;
  let messageId;
  try {
    transport = transportFactory(config);
    const info = await transport.sendMail({
      from:config.sender, to:config.recipient,
      subject:'Faber Lab · задача Канбана',
      text:['Открой эту карточку в своём облачном браузере: '+url.href,
        'Войди в Workspace под ролью Dot, если нужно. Нажми «Взять» именно в этой карточке, выполни её инструкцию и сдай результат там же.',
        'Публикацию и письма клиентам оставь редактору. Если доступ к Канбану закрыт, сообщи владельцу.'].join('\n\n'),
    });
    if (!info.accepted?.length) throw Object.assign(new Error(),{code:'EENVELOPE'});
    messageId = info.messageId;
  } catch (error) {
    const rejected = ['EAUTH','EENVELOPE'].includes(error?.code);
    await db.query('UPDATE dot_handoffs SET status=$2,updated_at=now() WHERE task_id=$1',[id,rejected?'failed':'unknown']);
    throw new DotError(rejected?'Gmail отклонил отправку. Проверьте подключение':'Gmail не подтвердил результат. Проверьте папку «Отправленные»',502);
  } finally { transport?.close(); }
  await db.query("UPDATE dot_handoffs SET status='sent',message_id=$2,updated_at=now() WHERE task_id=$1",[id,messageId]);
  return {status:'sent'};
}
