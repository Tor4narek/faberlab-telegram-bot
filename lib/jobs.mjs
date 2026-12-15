import { getDraft } from './db.mjs';
import { renderCover } from './cover.mjs';
import { postHtml } from './post.mjs';
import { sendPhotoBytes, deleteMessage } from './telegram.mjs';
import { finishPreview, showDraft } from './bot.mjs';
import { defaultTopic } from './topics.mjs';

export async function processRenderJob(db, jobId) {
  const claimed = await db.query(`UPDATE jobs SET status='running',attempts=attempts+1,lease_until=now()+interval '2 minutes',updated_at=now() WHERE id=$1 AND type='render' AND (status='pending' OR (status='running' AND lease_until<now())) AND next_attempt_at<=now() RETURNING *`, [jobId]);
  if (!claimed.rowCount) return { skipped: true };
  const job = claimed.rows[0];
  const threadId = job.editor_thread_id ?? await defaultTopic(db, process.env.EDITOR_CHAT_ID);
  const row = await getDraft(db, job.draft_id);
  if (!row || row.status !== 'draft' || row.revision !== job.input_revision || row.render_status === 'ready') {
    await db.query("UPDATE jobs SET status='done',lease_until=NULL,updated_at=now() WHERE id=$1", [jobId]);
    return { stale: true };
  }
  let sendingPreview = false;
  try {
    const { png, fallback, screenshotError } = await renderCover({ title: row.payload.cover_title, toolName: row.payload.tool_name, toolUrl: row.payload.tool_url });
    const current = await getDraft(db, row.id);
    if (!current || current.revision !== job.input_revision || current.status !== 'draft') {
      await db.query("UPDATE jobs SET status='done',lease_until=NULL,updated_at=now() WHERE id=$1", [jobId]);
      return { stale: true };
    }
    sendingPreview = true;
    const preview = await sendPhotoBytes(process.env.EDITOR_CHAT_ID, png, postHtml(current.payload), undefined, threadId);
    const fileId = preview.photo?.at(-1)?.file_id;
    if (!fileId) throw new Error('Telegram did not return photo file_id');
    const saved = await db.query('UPDATE drafts SET image_file_id=$1,preview_message_id=$2,render_status=$3,cover_revision=$4,last_error=$5,updated_at=now() WHERE id=$6 AND revision=$4 AND status=\'draft\' RETURNING id', [fileId, preview.message_id, fallback ? 'fallback' : 'ready', job.input_revision, screenshotError, row.id]);
    await db.query("UPDATE jobs SET status='done',lease_until=NULL,updated_at=now() WHERE id=$1", [jobId]);
    if (saved.rowCount) {
      if (row.preview_message_id && row.preview_message_id !== preview.message_id) await deleteMessage(process.env.EDITOR_CHAT_ID, row.preview_message_id);
      try { await finishPreview(db, row.id, threadId); }
      catch (error) {
        console.error('Could not attach preview controls', { draftId: row.id, error: String(error.message) });
        try { await showDraft(db, row.id, { skipPhoto: true, threadId }); }
        catch (fallbackError) { console.error('Could not send service card', { draftId: row.id, error: String(fallbackError.message) }); }
      }
    }
    return { ready: !!saved.rowCount, fallback };
  } catch (error) {
    console.error('Render job failed', {
      jobId,
      stage: sendingPreview ? 'telegram_preview' : 'render',
      message: String(error.message).slice(0, 250),
      causeCode: error.cause?.code ?? null,
      nestedCodes: error.cause?.errors?.map((nested) => nested.code).filter(Boolean) ?? [],
    });
    // Once upload starts, a timeout may mean Telegram accepted the preview.
    // Require a human-triggered retry instead of risking duplicate cards.
    const retry = job.attempts < 3 && !sendingPreview;
    await db.query("UPDATE jobs SET status=$1,next_attempt_at=now()+interval '1 minute',lease_until=NULL,last_error=$2,updated_at=now() WHERE id=$3", [retry ? 'pending' : 'failed', String(error.message).slice(0, 500), jobId]);
    if (!retry) await db.query("UPDATE drafts SET render_status='failed',last_error=$1,updated_at=now() WHERE id=$2 AND revision=$3 AND image_file_id IS NULL", [(sendingPreview ? 'Результат отправки предпросмотра неясен: ' : '') + String(error.message).slice(0, 400), row.id, job.input_revision]);
    return { retry, error: String(error.message).slice(0, 500) };
  }
}
