import { authEnabled } from './auth.mjs';

export function googleOAuthConfig() {
  const { AUTH_SECRET, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_OAUTH_REDIRECT_URI } = process.env;
  if (!authEnabled() || !AUTH_SECRET || !GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) return null;
  const redirectUri = URL.canParse(GOOGLE_OAUTH_REDIRECT_URI) ? new URL(GOOGLE_OAUTH_REDIRECT_URI) : null;
  if (!redirectUri || redirectUri.pathname !== '/api/auth/google/callback' ||
      redirectUri.username || redirectUri.password || redirectUri.search || redirectUri.hash) return null;
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(redirectUri.hostname);
  if (redirectUri.protocol !== 'https:' && !(loopback && redirectUri.protocol === 'http:')) return null;
  return { clientId: GOOGLE_CLIENT_ID, clientSecret: GOOGLE_CLIENT_SECRET, redirectUri };
}

function flowCookieName(redirectUri) {
  return redirectUri.protocol === 'https:' ? '__Host-tl_google_flow' : 'tl_google_flow';
}

export function googleFlowCookie(redirectUri, value, maxAge = 600) {
  const secure = redirectUri.protocol === 'https:';
  const path = secure ? '/' : redirectUri.pathname;
  return `${flowCookieName(redirectUri)}=${value}; HttpOnly; Path=${path}; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
}

export function readGoogleFlowCookie(req, redirectUri) {
  const name = flowCookieName(redirectUri);
  const pattern = new RegExp(`(?:^|;\\s*)${name}=([\\w-]{43})\\.([\\w-]{43})(?=;|$)`);
  const match = req.headers.get('cookie')?.match(pattern);
  return match ? { state: match[1], verifier: match[2] } : null;
}
