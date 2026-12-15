import { initializeDot, saveTemplate, createTask, taskById, saveReview, reviewAction, prepareCover, deliver, formatted, seedTemplates, resolveDelivery } from './dot.mjs';
import { tg, deleteMessage, downloadBotFile, sendPhotoBytes } from './telegram.mjs';
import { escapeHtml } from './post.mjs';
import { topicId, topicOptions } from './topics.mjs';

const keyboard = rows => ({ inline_keyboard: rows.map(row => row.map(([text, data]) => ({ text, callback_data: 'dt:' + data }))) });
const session = async (db, actor, data) => db.query('INSERT INTO dot_sessions(actor,data) VALUES ($1,$2) ON CONFLICT(actor) DO UPDATE SET data=$2', [actor, JSON.stringify(data)]);
const clear = (db, actor) => db.query('DELETE FROM dot_sessions WHERE actor=$1', [actor]);
export async function handleDotTelegram(db, update) {
  const m = update.message ?? update.callback_query?.message;
  const actor = update.message?.from?.id ?? update.callback_query?.from?.id;
  const command = update.message?.text?.split(' ')[0]?.split('@')[0];
  const data = update.callback_query?.data;
  const allowed = String(m?.chat?.id) === String(process.env.EDITOR_CHAT_ID) &&
    (process.env.ALLOWED_USER_IDS ?? '').split(',').map(s => s.trim()).includes(String(actor));
  if (!allowed) return false;
  if (!['/tasks','/templates','/dotcancel','/dotchannel'].includes(command) && !data?.startsWith('dt:')) {
    if (!update.message) return false;
    const state = (await db.query('SELECT data FROM dot_sessions WHERE actor=$1', [String(actor)])).rows[0]?.data;
    if (!state || update.message.reply_to_message?.message_id !== state.prompt) return false;
  }
  await initializeDot(db);
  const target = { chat_id: m.chat.id, ...topicOptions(topicId(m)) };
  const send = (text, rows) => tg('sendMessage', { ...target, text, reply_markup: rows ? keyboard(rows) : undefined });
  const prompt = async (text, state) => {
    const msg = await tg('sendMessage', { ...target, text: text + '\nОтветьте на это сообщение. Отмена /dotcancel.', reply_markup: { force_reply: true, selective: true } });
    await session(db, String(actor), { ...state, prompt: msg.message_id });
  };
  const list = async (type) => {
    const rows = type === 'templates' ? (await db.query('SELECT id,data FROM dot_templates ORDER BY updated_at DESC LIMIT 50')).rows :
      (await db.query('SELECT id,snapshot,status FROM dot_tasks ORDER BY created_at DESC LIMIT 30')).rows;
    return send(type === 'templates' ? 'Шаблоны задач' : 'Задачи Dot', [
      ...rows.map(r => [[type === 'templates' ? r.data.name : r.snapshot.name + ' · ' + r.status, (type === 'templates' ? 'template:' : 'task:') + r.id]]),
      ...(type === 'templates' ? [[['+ Шаблон поста','new:post'], ['+ Шаблон письма','new:email']]] : [[['+ Задача','templates']]]),
      [['Шаблоны','templates'], ['Задачи','tasks']],
    ]);
  };
  try {
    if (command === '/dotcancel') { await clear(db, String(actor)); await send('Ввод отменён.'); return true; }
    if (command === '/dotchannel') { await prompt('Пришлите @имя или ID Telegram-канала', { kind: 'channel' }); return true; }
    if (command === '/tasks' || command === '/templates') { await list(command.slice(1)); return true; }
    if (data?.startsWith('dt:')) {
      await tg('answerCallbackQuery', { callback_query_id: update.callback_query.id }).catch(() => {});
      const [, action, id, rev] = data.split(':');
      if (['templates','tasks'].includes(action)) { await list(action); return true; }
      if (action === 'new') {
        if (!seedTemplates[id]) throw Error('Неизвестный процесс');
        await prompt('Название нового шаблона', { kind: 'new', process: id }); return true;
      }
      if (action === 'template' || action === 'edit' || action === 'run' || action === 'runprompt') {
        const row = (await db.query('SELECT data FROM dot_templates WHERE id=$1', [id])).rows[0];
        if (!row) throw Error('Шаблон не найден');
        const t = row.data;
        if (action === 'edit') {
          const fields = [['Название','name'], ['Инструкция','instruction'], ['Входные поля (JSON)','fields'], ['Дополнительные поля ответа (JSON)','responseFields'], ['Текстовый шаблон','format'], ['Подпись','signature'],
            ...(t.process === 'post' ? [['Хэштеги','hashtags'], ['Обложка','cover'], ['Канал','channel']] : [['Тема письма','subject'], ['Отправитель','sender']])];
          await send('Настройки · ' + t.name, [...fields.map(([label, key]) => [[label, 'field:' + id + ':' + key]]), [['← Шаблон','template:' + id]]]);
        }
        else if (action === 'run' || action === 'runprompt') {
          if (action === 'run' && !t.fields.some(f => f.required)) { await createTask(db, id, {}); await send('Задача создана.', [[['Задачи','tasks']]]); }
          else if (!t.fields.length) { await createTask(db, id, {}); await send('Задача создана.'); }
          else await prompt(t.fields[0].label + (t.fields[0].required ? ' · обязательно' : ' · можно пропустить точкой'), { kind: 'taskField', id, index: 0, inputs: {} });
        }
        else await send(t.name + '\n' + t.instruction, [[['Поставить задачу','run:' + id], ['Добавить промпт','runprompt:' + id]], [['Изменить шаблон','edit:' + id]], [['← Шаблоны','templates']]]);
        return true;
      }
      if (action === 'field') {
        const key = rev;
        if (!['name','instruction','fields','responseFields','format','signature','hashtags','cover','channel','subject','sender'].includes(key)) throw Error('Поле недоступно');
        const t = (await db.query('SELECT data FROM dot_templates WHERE id=$1', [id])).rows[0]?.data;
        if (!t) throw Error('Шаблон не найден');
        await prompt('Новое значение · ' + key + '\nСейчас\n' + (typeof t[key] === 'object' ? JSON.stringify(t[key], null, 2) : t[key] ?? ''), { kind: 'field', id, key });
        return true;
      }
      if (action === 'view' || action === 'task' || action === 'preview') {
        const row = await taskById(db, id);
        const text = row.snapshot.name + '\nСтатус — ' + row.status + '\n' +
          (row.result ? JSON.stringify(formatted(row), null, 2) : JSON.stringify(row.inputs, null, 2));
        const rows = row.status === 'review' ? [
          [['Предпросмотр','preview:' + id]],
          [['Изменить ответ','result:' + id + ':' + row.revision], ['Настройки','settings:' + id + ':' + row.revision]],
          ...(row.snapshot.process === 'post' ? [[['Собрать обложку','cover:' + id + ':' + row.revision], ['Загрузить','upload:' + id + ':' + row.revision]]] : []),
          [['На доработку','revise:' + id + ':' + row.revision], ['Отклонить','reject:' + id + ':' + row.revision]],
          [['Проверить отправку','confirm:' + id + ':' + row.revision], ['Завершить без отправки','close:' + id + ':' + row.revision]],
        ] : row.status === 'blocked' ? [[['Ответить Dot','answer:' + id + ':' + row.revision], ['Отменить','cancel:' + id]]] :
          row.status === 'unknown' ? [[['Отправлено','sent:' + id + ':' + row.revision], ['Разрешить повтор','unsent:' + id + ':' + row.revision]]] :
          ['new','working'].includes(row.status) ? [[['Отменить задачу','cancel:' + id]]] : [];
        await send(text.slice(0, 3900), [...rows, [['← Задачи','tasks']]]); return true;
      }
      if (action === 'preview') {
        const row = await taskById(db, id), output = formatted(row);
        const asset = (await db.query('SELECT image FROM dot_assets WHERE task_id=$1 AND revision=$2', [id, row.revision])).rows[0];
        const back = keyboard([[['← Карточка','view:' + id]]]);
        if (row.snapshot.process === 'post' && asset && output.body.length <= 1024) await sendPhotoBytes(m.chat.id, asset.image, escapeHtml(output.body), back, topicId(m));
        else await tg('sendMessage', { ...target, text: (output.subject ? output.subject + '\n\n' : '') + output.body.slice(0, 3900), reply_markup: back });
        return true;
      }
      if (action === 'answer') {
        await prompt('Ответ на вопрос Dot', { kind:'answer', id }); return true;
      }
      if (action === 'cancel') {
        await db.query("UPDATE dot_tasks SET status='closed',owner=NULL,attempt=NULL,lease_until=NULL,updated_at=now() WHERE id=$1 AND status IN ('new','working','blocked')", [id]);
        await send('Задача закрыта.'); return true;
      }
      if (action === 'sent' || action === 'unsent') {
        await resolveDelivery(db, id, Number(rev), action === 'sent');
        await send('Результат проверки сохранён.', [[['Карточка','view:' + id]]]); return true;
      }
      if (['result','settings','revise','upload'].includes(action)) {
        const row = await taskById(db, id);
        if (row.status !== 'review' || row.revision !== Number(rev)) throw Error('Карточка изменилась');
        const text = action === 'result' ? JSON.stringify(row.result, null, 2) : action === 'settings' ? JSON.stringify({ ...row.snapshot, ...row.settings }, null, 2) : action === 'upload' ? 'Пришлите PNG или JPG файлом' : 'Что нужно исправить?';
        await prompt(text, { kind: action, id, rev: Number(rev) }); return true;
      }
      if (action === 'cover') { await prepareCover(db, id, Number(rev)); await send('Обложка готова.', [[['Карточка','view:' + id]]]); return true; }
      if (action === 'confirm') {
        const row = await taskById(db, id);
        if (row.status !== 'review' || row.revision !== Number(rev)) throw Error('Карточка изменилась');
        await send('Подтвердите отправку.\n' + JSON.stringify(formatted(row), null, 2).slice(0, 3500), [[['Да, отправить','send:' + id + ':' + rev]], [['← Карточка','view:' + id]]]); return true;
      }
      if (action === 'send') { await deliver(db, id, Number(rev)); await send('Отправлено.'); return true; }
      if (['close','reject'].includes(action)) { await reviewAction(db, id, Number(rev), action); await send('Статус обновлён.'); return true; }
      return true;
    }
    const state = (await db.query('SELECT data FROM dot_sessions WHERE actor=$1', [String(actor)])).rows[0]?.data;
    if (!state) return true;
    const text = update.message.text ?? '';
    if (state.kind === 'channel') {
      const chat = await tg('getChat', { chat_id: text.trim() });
      const bot = await tg('getMe', {});
      const member = await tg('getChatMember', { chat_id: chat.id, user_id: bot.id });
      if (chat.type !== 'channel' || !(member.can_post_messages || member.status === 'creator')) throw Error('Нужны права публикации в канале');
      await db.query('INSERT INTO dot_channels(id,label) VALUES ($1,$2) ON CONFLICT(id) DO UPDATE SET label=$2', [String(chat.id), chat.title]);
      await clear(db, String(actor)); await send('Канал подключён · ' + chat.title + '\nID · ' + chat.id); return true;
    }
    if (state.kind === 'field') {
      const t = (await db.query('SELECT data FROM dot_templates WHERE id=$1', [state.id])).rows[0]?.data;
      if (!t) throw Error('Шаблон не найден');
      await saveTemplate(db, state.id, { ...t, [state.key]: ['fields','responseFields'].includes(state.key) ? JSON.parse(text) : text.trim() });
      await clear(db, String(actor)); await send('Сохранено.', [[['← Настройки','edit:' + state.id]]]); return true;
    }
    if (state.kind === 'taskField') {
      const t = (await db.query('SELECT data FROM dot_templates WHERE id=$1', [state.id])).rows[0]?.data;
      if (!t) throw Error('Шаблон не найден');
      const f = t.fields[state.index];
      if (!f) throw Error('Шаблон изменился. Начните заново');
      if (f.required && !text.trim()) throw Error('Заполните поле');
      const inputs = { ...state.inputs, [f.key]: text.trim() === '.' && !f.required ? '' : text.trim() };
      const next = t.fields[state.index + 1];
      if (next) await prompt(next.label + (next.required ? ' · обязательно' : ' · можно пропустить точкой'), { ...state, index: state.index + 1, inputs });
      else {
        await createTask(db, state.id, inputs);
        await clear(db, String(actor)); await send('Задача создана.', [[['Задачи','tasks']]]);
      }
      return true;
    }
    if (state.kind === 'new') {
      const id = await saveTemplate(db, null, { ...seedTemplates[state.process], name: text });
      await clear(db, String(actor)); await send('Шаблон создан.', [[['Открыть','template:' + id]]]); return true;
    }
    if (state.kind === 'template') await saveTemplate(db, state.id, JSON.parse(text));
    if (state.kind === 'task') await createTask(db, state.id, JSON.parse(text));
    if (state.kind === 'result' || state.kind === 'settings') {
      const row = await taskById(db, state.id);
      await saveReview(db, state.id, state.rev, state.kind === 'result' ? JSON.parse(text) : row.result,
        state.kind === 'settings' ? JSON.parse(text) : row.settings);
    }
    if (state.kind === 'revise') await reviewAction(db, state.id, state.rev, 'revise', text);
    if (state.kind === 'answer') await db.query("UPDATE dot_tasks SET status='new',question=$1,owner=NULL,attempt=NULL,lease_until=NULL,updated_at=now() WHERE id=$2 AND status='blocked'", [text, state.id]);
    if (state.kind === 'upload') {
      const file = update.message.document?.file_id ?? update.message.photo?.at(-1)?.file_id;
      if (!file) throw Error('Пришлите изображение');
      const bytes = await downloadBotFile(file);
      await prepareCover(db, state.id, state.rev, bytes.toString('base64'));
    }
    await clear(db, String(actor));
    await send('Сохранено.', state.kind === 'task' ? [[['Задачи','tasks']]] : state.kind === 'template' ? [[['Шаблоны','templates']]] : [[['Карточка','view:' + state.id]]]);
  } catch (error) { await send('Не удалось выполнить действие. ' + error.message); }
  return true;
}
