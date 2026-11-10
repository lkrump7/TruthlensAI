import { createHash } from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';

const callback = 'https://truthlens.example/api/auth/google/callback';

function configure(t) {
  for (const [key, value] of Object.entries({
    AUTH_ENABLED: 'true',
    AUTH_SECRET: 'test-google-session-secret',
    GOOGLE_CLIENT_ID: 'test-client',
    GOOGLE_CLIENT_SECRET: 'test-client-secret',
    GOOGLE_OAUTH_REDIRECT_URI: callback,
  })) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }
}

test('Google login starts only with accounts enabled and binds authorization to the browser', async (t) => {
  configure(t);
  const { GET } = await import('../app/api/auth/google/route.js').catch((error) => {
    assert.fail(`Google sign-in route is missing: ${error.code}`);
  });
  const request = new Request('https://truthlens.example/api/auth/google');
  delete process.env.AUTH_ENABLED;
  assert.equal((await GET(request)).status, 404);
  process.env.AUTH_ENABLED = 'true';
  const response = await GET(request);
  assert.equal(response.status, 302);
  const location = new URL(response.headers.get('location'));
  assert.equal(location.origin + location.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(location.searchParams.get('client_id'), 'test-client');
  assert.equal(location.searchParams.get('redirect_uri'), callback);
  assert.equal(location.searchParams.get('response_type'), 'code');
  assert.match(location.searchParams.get('state'), /^[\w-]{43}$/);
  assert.equal(location.searchParams.get('code_challenge_method'), 'S256');
  assert.match(location.searchParams.get('code_challenge'), /^[\w-]{43}$/);
  const cookie = response.headers.get('set-cookie');
  assert.match(cookie, /^__Host-tl_google_flow=/);
  assert.match(cookie, /HttpOnly.*Path=\/;.*SameSite=Lax.*Secure/);
  assert.doesNotMatch(cookie, /;\s*Domain=/i);
});

test('Google callback checks browser state and signs in under the stable Google subject', async (t) => {
  configure(t);
  const { GET: start } = await import('../app/api/auth/google/route.js');
  const { GET: finish } = await import('../app/api/auth/google/callback/route.js');
  const { currentUser } = await import('../lib/auth.mjs');
  const startResponse = await start();
  const authorize = new URL(startResponse.headers.get('location'));
  const state = authorize.searchParams.get('state');
  const cookie = startResponse.headers.get('set-cookie').split(';')[0];
  const fetchMock = t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url === 'https://oauth2.googleapis.com/token') {
      assert.equal(options.body.get('code'), 'google-code');
      assert.equal(options.body.get('redirect_uri'), callback);
      assert.equal(options.body.get('client_secret'), 'test-client-secret');
      const challenge = createHash('sha256').update(options.body.get('code_verifier')).digest('base64url');
      assert.equal(challenge, authorize.searchParams.get('code_challenge'));
      return Response.json({ access_token: 'google-access' });
    }
    assert.equal(url, 'https://openidconnect.googleapis.com/v1/userinfo');
    assert.equal(options.headers.Authorization, 'Bearer google-access');
    return Response.json({ sub: '123456789', email: 'existing@example.com' });
  });

  const finishRequest = (value) => new Request(`${callback}?code=google-code&state=${value}`, { headers: { cookie } });
  const denied = await finish(finishRequest('wrong-state'));
  assert.equal(new URL(denied.headers.get('location')).searchParams.get('auth_error'), 'google');
  assert.match(denied.headers.get('set-cookie'), /Max-Age=0/);
  assert.equal(fetchMock.mock.callCount(), 0);

  const signedIn = await finish(finishRequest(state));
  assert.equal(signedIn.headers.get('location'), 'https://truthlens.example/');
  const session = signedIn.headers.getSetCookie().find((value) => value.startsWith('tl_session='));
  assert.deepEqual(currentUser(new Request(callback, { headers: { cookie: session.split(';')[0] } })), {
    username: 'google:123456789',
  });
});
