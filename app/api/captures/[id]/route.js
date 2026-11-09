import { requestUser } from '../../../../lib/auth.mjs';
import { captureQueue } from '../../../../lib/capture-queue.mjs';

export const dynamic = 'force-dynamic';

export async function GET(req, { params }) {
  const owner = requestUser(req)?.username;
  if (!owner) return Response.json({ error: 'Sign in to open this capture.' }, { status: 401 });
  const job = await captureQueue().status(params.id, owner);
  if (!job) return Response.json({ error: 'Capture submission not found.' }, { status: 404 });
  return Response.json(job, { headers: { 'cache-control': 'no-store' } });
}
