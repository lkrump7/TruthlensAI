import { authSecret, createSessionToken, sessionCookie } from '../../../../../lib/auth.mjs';
import { googleFlowCookie, googleOAuthConfig, readGoogleFlowCookie } from '../../../../../lib/google-auth.mjs';

export const dynamic = 'force-dynamic';

export async function GET(req) {
  const config = googleOAuthConfig();
  if (!config) return Response.json({ error: 'Google sign-in is unavailable.' }, { status: 404 });

  const home = new URL('/', config.redirectUri);
  const headers = new Headers({
    'cache-control': 'no-store',
    'set-cookie': googleFlowCookie(config.redirectUri, '', 0),
  });
  function deny() {
    home.searchParams.set('auth_error', 'google');
    headers.set('location', home.href);
    return new Response(null, { status: 302, headers });
  }

  const query = new URL(req.url).searchParams;
  const code = query.get('code');
  const flow = readGoogleFlowCookie(req, config.redirectUri);
  if (query.has('error') || !code || !flow || query.get('state') !== flow.state) return deny();

  const requestOptions = { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(10000) };
  try {
    const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
      ...requestOptions,
      method: 'POST',
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        client_id: config.clientId,
        client_secret: config.clientSecret,
        redirect_uri: config.redirectUri.href,
        code_verifier: flow.verifier,
      }),
    });
    if (!tokenResponse.ok) return deny();
    const tokens = await tokenResponse.json();
    if (typeof tokens?.access_token !== 'string' || !tokens.access_token) return deny();

    const profileResponse = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      ...requestOptions,
      headers: { Authorization: `Bearer ${tokens.access_token}` },
    });
    if (!profileResponse.ok) return deny();
    const profile = await profileResponse.json();
    if (typeof profile?.sub !== 'string' || !/^[!-~]{1,255}$/.test(profile.sub)) return deny();

    const token = createSessionToken(`google:${profile.sub}`, authSecret());
    headers.append('set-cookie', sessionCookie(token));
    headers.set('location', home.href);
    return new Response(null, { status: 302, headers });
  } catch {
    return deny();
  }
}
