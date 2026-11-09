import { requestUser, canView } from '../../../../../lib/auth.mjs';
import { getDocument, verifyDocumentClaim } from '../../../../../lib/documents.mjs';
import { groundCaptureQuestion } from '../../../../../lib/capture-question.mjs';
import { CONFIG } from '../../../../../lib/config.mjs';

export async function POST(req, { params }) {
  const owner = requestUser(req)?.username;
  if (!owner) return Response.json({ error: 'Sign in to ask about this capture.' }, { status: 401 });
  const doc = await getDocument(params.id);
  if (!doc?.capture || !canView(doc, owner)) return Response.json({ error: 'Capture not found.' }, { status: 404 });
  const body = await req.json().catch(() => null);
  const question = typeof body?.question === 'string' ? body.question.trim() : '';
  if (!question) return Response.json({ error: 'Enter a question about this capture.' }, { status: 400 });
  if (question.length > CONFIG.MAX_CLAIM_CHARS) return Response.json({ error: 'This question is too long.' }, { status: 413 });
  const grounded = groundCaptureQuestion(doc, question);
  if (grounded.kind !== 'check') return Response.json(grounded);
  try {
    const claim = grounded.claim.status === 'verified' ? grounded.claim :
      (await verifyDocumentClaim(doc.id, grounded.claim.id, { idempotencyKey: req.headers.get('idempotency-key') || undefined }))?.claim;
    if (!claim) return Response.json({ error: 'This claim is no longer available.' }, { status: 404 });
    return Response.json({ ...grounded, claim });
  } catch {
    return Response.json({ error: 'The check could not finish. Try again.' }, { status: 503 });
  }
}
