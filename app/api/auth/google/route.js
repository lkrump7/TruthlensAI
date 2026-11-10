import { createHash, randomBytes } from 'node:crypto';
import { googleFlowCookie, googleOAuthConfig } from '../../../../lib/google-auth.mjs';

export const dynamic = 'force-dynamic';

export async function GET() {
  const config = googleOAuthConfig();
  if (!config) return Response.json({ error: 'Google sign-in is unavailable.' }, { status: 404 });
  const state = randomBytes(32).toString('base64url');
  const verifier = randomBytes(32).toString('base64url');
  const authorize = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  authorize.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri.href,
    response_type: 'code',
    scope: 'openid',
    state,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
  }).toString();
  return new Response(null, {
    status: 302,
    headers: {
      location: authorize.href,
      'cache-control': 'no-store',
      'set-cookie': googleFlowCookie(config.redirectUri, `${state}.${verifier}`),
    },
  });
}
