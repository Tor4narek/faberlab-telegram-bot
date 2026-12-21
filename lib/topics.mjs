// Telegram omits the topic ID for General. Sending to General also works
// without message_thread_id.
export function topicId(message) {
  const id = message?.message_thread_id;
  return (message?.is_topic_message || message?.chat?.is_forum) &&
    Number.isSafeInteger(id) && id > 1 ? id : undefined;
}

export function topicOptions(id) {
  const value = Number(id);
  return Number.isSafeInteger(value) && value > 1 ? { message_thread_id: value } : {};
}

export async function defaultTopic(db, chatId) {
  const result = await db.query('SELECT topic_id FROM editor_topics WHERE chat_id=$1', [chatId]);
  return result.rows[0]?.topic_id ?? undefined;
}

export async function setDefaultTopic(db, chatId, id) {
  await db.query('INSERT INTO editor_topics(chat_id,topic_id) VALUES ($1,$2) ON CONFLICT (chat_id) DO UPDATE SET topic_id=$2', [chatId, id ?? null]);
}

export function notificationTopic(kind) {
  const id = kind === 'leads' ? process.env.EDITOR_LEADS_TOPIC_ID : process.env.EDITOR_POSTS_TOPIC_ID;
  return topicOptions(id).message_thread_id;
}
