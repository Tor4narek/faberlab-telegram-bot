import { DocumentError } from './post-document.mjs';
import { tg } from './telegram.mjs';
import { inTransaction } from './db.mjs';
const fail=m=>{throw new DocumentError(m);};
export async function accessSettings(db,actor,input){
  if(!actor.owner)throw new DocumentError('Требуются права владельца',403);
  if(input){
    if(input.channel){
      const chat=await tg('getChat',{chat_id:String(input.channel)}),bot=await tg('getMe',{});
      const member=await tg('getChatMember',{chat_id:chat.id,user_id:bot.id});
      if(chat.type!=='channel'||!(member.can_post_messages||member.status==='creator'))fail('Боту нужны права публикации в канале');
      if((await db.query('SELECT target FROM workspace_bot_channels WHERE target=$1',['telegram:'+chat.id])).rows[0])fail('Канал подключён к партнёрскому боту');
      await db.query('INSERT INTO dot_channels(id,label) VALUES ($1,$2) ON CONFLICT(id) DO UPDATE SET label=$2',[String(chat.id),chat.title]);
    }else{
      const id=String(input.telegramId||'');
      if(!/^\d{1,15}$/.test(id)||!Array.isArray(input.targets)||input.targets.length>100)fail('Проверьте редактора и каналы');
      const role=input.role||'editor';
      if(!['editor','owner'].includes(role))fail('Некорректная роль');
      const targets=[...new Set(input.targets)];
      const channels=(await db.query('SELECT id FROM dot_channels')).rows.map(x=>'telegram:'+x.id);
      if(targets.some(t=>!channels.includes(t)))fail('Канал не подключён');
      await inTransaction(db,async c=>{
        // Serialize owner changes even when they affect different members.
        await c.query('SELECT pg_advisory_xact_lock(781245020)');
        const old=(await c.query('SELECT role FROM workspace_members WHERE telegram_id=$1 FOR UPDATE',[id])).rows[0];
        if(old?.role==='owner'&&String(actor.id||'')===id)fail('Нельзя изменить собственные права владельца');
        if(role==='owner'&&input.active===false)fail('Администратор должен иметь активный доступ');
        if(old?.role==='owner'&&(role!=='owner'||input.active===false)){
          const count=Number((await c.query("SELECT count(*) AS n FROM workspace_members WHERE role='owner' AND active=true")).rows[0].n);
          if(count<=1)fail('Нельзя отключить последнего администратора');
        }
        await c.query("INSERT INTO workspace_members(telegram_id,display_name,role,active) VALUES ($1,$2,$4,$3) ON CONFLICT(telegram_id) DO UPDATE SET display_name=$2,active=$3,role=$4,updated_at=now()",
          [id,String(input.name||'').slice(0,200),input.active!==false,role]);
        await c.query('DELETE FROM workspace_channel_grants WHERE telegram_id=$1',[id]);
        for(const target of targets)await c.query('INSERT INTO workspace_channel_grants(telegram_id,target) VALUES ($1,$2)',[id,target]);
      });
    }
  }
  return {members:(await db.query("SELECT m.*,COALESCE((SELECT json_agg(g.target) FROM workspace_channel_grants g WHERE g.telegram_id=m.telegram_id),'[]'::json) AS targets FROM workspace_members m ORDER BY m.display_name")).rows,
    channels:(await db.query('SELECT * FROM dot_channels ORDER BY label')).rows,
    discovered:(await db.query(`SELECT c.chat_id::text AS id,c.title,c.username FROM discovered_chats c
      WHERE c.chat_type='channel' AND (c.bot_status IS NULL OR c.bot_status IN ('administrator','creator'))
      AND NOT EXISTS (SELECT 1 FROM dot_channels d WHERE d.id=c.chat_id::text)
      ORDER BY c.last_seen_at DESC LIMIT 20`)).rows};
}
