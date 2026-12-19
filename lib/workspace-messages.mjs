import { randomUUID } from 'node:crypto';
import { inTransaction } from './db.mjs';
import { DocumentError } from './post-document.mjs';
import { requireId } from './workspace-posts.mjs';
import { previewPost, adapters } from './publishing.mjs';
import { tg, TelegramError } from './telegram.mjs';
import { partnerToken } from './workspace-partners.mjs';
const fail=(m,s=400)=>{throw new DocumentError(m,s);};
async function applyReceipt(c,d,op) {
  if(op.action==='delete')await c.query('UPDATE workspace_deliveries SET deleted_at=now(),updated_at=now() WHERE id=$1',[d.id]);
  else await c.query('UPDATE workspace_deliveries SET revision=$1,plan_hash=$2,snapshot=$3,updated_at=now() WHERE id=$4',
    [op.revision,op.snapshot.planHash,JSON.stringify(op.snapshot.plan),d.id]);
}
export async function operateMessage(db,postId,deliveryId,{action,revision,planHash}) {
  requireId(postId);requireId(deliveryId);
  if(!['update','delete'].includes(action))fail('Неизвестное действие');
  const d=(await db.query('SELECT * FROM workspace_deliveries WHERE id=$1 AND post_id=$2',[deliveryId,postId])).rows[0];
  if(!d||d.status!=='sent'||d.deleted_at||d.platform!=='telegram'||!/^\d+$/.test(d.external_id||'')||!d.snapshot?.method)
    fail('Исходное сообщение недоступно для этого бота');
  if(action==='delete'&&Date.now()-new Date(d.created_at).getTime()>=48*3600000)fail('Telegram ограничивает удаление 48 часами');
  if(action==='update'&&d.snapshot.method==='sendMediaGroup')fail('Альбом нельзя обновить целиком. Создайте копию поста.');
  if(action==='delete'&&d.snapshot.method==='sendMediaGroup'&&!d.snapshot.checkpoint?.messageIds?.length)
    fail('Нет ID всех сообщений альбома. Удалите их в Telegram вручную.');
  const adapter=adapters.telegram;await adapter.checkAccess(db,d.target);
  let view=null;
  if(action==='update'){
    view=await previewPost(db,postId,revision,d.target,{existingDelivery:deliveryId});
    if(view.planHash!==planHash||view.plan.errors.length)fail('План изменился или содержит ошибки',409);
    if(d.snapshot.method!==view.plan.method)fail('Тип сообщения изменился. Создайте копию поста.',409);
  }
  const op=await inTransaction(db,async c=>{
    const current=(await c.query('SELECT revision,removed_at FROM workspace_posts WHERE id=$1 FOR UPDATE',[postId])).rows[0];
    if(!current||current.removed_at)fail('Пост не найден',404);
    await c.query('SELECT id FROM workspace_deliveries WHERE id=$1 FOR UPDATE',[deliveryId]);
    const active=(await c.query("SELECT id FROM workspace_message_operations WHERE delivery_id=$1 AND status IN ('working','unknown')",[deliveryId])).rows[0];
    if(active)fail('Предыдущая операция требует проверки',409);
    if(action==='update'){
      if(current.revision!==revision)fail('Пост изменился',409);
      if(d.revision===revision&&d.plan_hash===planHash)return null;
    }
    const snapshot=view?{planHash,plan:{...view.plan,document:(await c.query('SELECT document FROM workspace_posts WHERE id=$1',[postId])).rows[0].document}}:{};
    return (await c.query("INSERT INTO workspace_message_operations(id,delivery_id,revision,action,status,snapshot) VALUES ($1,$2,$3,$4,'working',$5) RETURNING *",
      [randomUUID(),deliveryId,revision||d.revision,action,JSON.stringify(snapshot)])).rows[0];
  });
  if(!op)return {status:'done'};
  try{
    if(action==='delete'){
      const options={botToken:await partnerToken(db,d.target)};
      if(d.snapshot.method==='sendMediaGroup')await tg('deleteMessages',{chat_id:d.target.slice(9),message_ids:d.snapshot.checkpoint.messageIds},options);
      else await tg('deleteMessage',{chat_id:d.target.slice(9),message_id:Number(d.external_id)},options);
    }
    else await adapter.publish(db,view.plan,d.target,async()=>{}, {
      method:d.snapshot.method,coverId:d.snapshot.coverId,coverSpoiler:d.snapshot.coverSpoiler,messageId:d.external_id
    });
  }catch(e){
    const status=e instanceof TelegramError&&[400,403,429].includes(e.errorCode)?'rejected':'unknown';
    await db.query('UPDATE workspace_message_operations SET status=$1,error=$2,updated_at=now() WHERE id=$3',[status,String(e.message).slice(0,500),op.id]);
    fail(status==='unknown'?'Результат неизвестен. Проверьте сообщение в Telegram.':e.message,status==='unknown'?502:400);
  }
  await inTransaction(db,async c=>{
    await applyReceipt(c,d,op);
    await c.query("UPDATE workspace_message_operations SET status='done',updated_at=now() WHERE id=$1",[op.id]);
  });
  return {status:'done'};
}
export async function resolveMessageOperation(db,postId,deliveryId,applied) {
  requireId(postId);requireId(deliveryId);if(typeof applied!=='boolean')fail('Укажите результат проверки');
  return inTransaction(db,async c=>{
    const d=(await c.query('SELECT * FROM workspace_deliveries WHERE id=$1 AND post_id=$2 FOR UPDATE',[deliveryId,postId])).rows[0];
    if(!d)fail('Публикация не найдена',404);
    const op=(await c.query("SELECT * FROM workspace_message_operations WHERE delivery_id=$1 AND (status='unknown' OR (status='working' AND updated_at<now()-interval '5 minutes')) ORDER BY created_at DESC LIMIT 1 FOR UPDATE",[deliveryId])).rows[0];
    if(!op)fail('Нет операции для сверки',409);
    if(applied)await applyReceipt(c,d,op);
    await c.query('UPDATE workspace_message_operations SET status=$1,updated_at=now() WHERE id=$2',[applied?'done':'rejected',op.id]);
    return {status:applied?'done':'rejected'};
  });
}
