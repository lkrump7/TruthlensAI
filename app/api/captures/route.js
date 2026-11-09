import { requestUser } from '../../../lib/auth.mjs';
import { captureQueue } from '../../../lib/capture-queue.mjs';
import { CAPTURE_LIMITS, identifyCapture } from '../../../lib/capture-media.mjs';
import { boundedFormData, contentLengthTooLarge } from '../../../lib/media-store.mjs';
import { liveStatus } from '../../../lib/meta.mjs';
import { createBoundedLimiter } from '../../../lib/rate-limit.mjs';

const limit = createBoundedLimiter({ windowMs: 60_000, maxHits: 5, maxKeys: 1000 });
const error = (message, status) => Response.json({ error: message }, { status });

export async function POST(req) {
  const owner = requestUser(req)?.username;
  if (!owner || owner === 'demo') return error('Sign in with a personal account to save a private capture.', 401);
  if (process.env.TRUTHLENS_CAPTURE_ENABLED !== 'true' || !liveStatus().configured) {
    return error('Capture processing is unavailable on this deployment.', 503);
  }
  const kind = new URL(req.url).searchParams.get('kind');
  if (!Object.hasOwn(CAPTURE_LIMITS, kind)) return error('Choose a photo, video or audio recording.', 400);
  const max = CAPTURE_LIMITS[kind];
  const key = req.headers.get('idempotency-key');
  if (!key || !/^[a-zA-Z0-9-]{1,100}$/.test(key)) return error('A valid submission key is required.', 400);
  if (limit.check(owner)) return error('Too many submissions. Wait a minute and try again.', 429);
  const tooLarge = () => error(`Keep this capture under ${max / 1024 / 1024} MB.`, 413);
  if (contentLengthTooLarge(req, max)) return tooLarge();
  const parsed = await boundedFormData(req, max);
  const file = parsed.form?.get('file');
  if (parsed.tooLarge || file?.size > max) return tooLarge();
  if (!file?.size || typeof file.arrayBuffer !== 'function') return error('Choose a capture to submit.', 400);
  const bytes = Buffer.from(await file.arrayBuffer());
  if (!identifyCapture(kind, bytes)) return error('This capture uses an unsupported format.', 415);
  try {
    const job = await captureQueue().submit({ owner, key, kind, bytes });
    return Response.json(job, { status: 202, headers: { 'cache-control': 'no-store' } });
  } catch (err) {
    if (err.code === 'capture-conflict') return error(err.message, 409);
    console.error('[capture] could not queue submission');
    return error('Could not save the submission. Try again.', 503);
  }
}
