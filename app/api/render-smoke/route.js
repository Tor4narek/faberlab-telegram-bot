import { timingSafeEqual } from 'node:crypto';
import { renderCover } from '../../../lib/cover.mjs';

export const runtime = 'nodejs';
export const maxDuration = 60;

export async function POST(request) {
  const expected = process.env.INTERNAL_JOB_KEY;
  const actual = request.headers.get('authorization')?.replace(/^Bearer /, '');
  if (!expected || !actual || Buffer.byteLength(actual) !== Buffer.byteLength(expected) || !timingSafeEqual(Buffer.from(actual), Buffer.from(expected))) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const result = await renderCover({ title: 'Проверка обложки', toolName: 'Example', toolUrl: 'https://example.com/', screenshotEnabled: true });
    return Response.json({ bytes: result.png.length, fallback: result.fallback, error: result.screenshotError });
  } catch (error) { return Response.json({ error: String(error.message) }, { status: 503 }); }
}
