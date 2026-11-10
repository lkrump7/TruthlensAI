import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { chromium, devices } from '@playwright/test';

const require = createRequire(import.meta.url);
const temp = await mkdtemp(join(tmpdir(), 'truthlens-browser-perf-'));
const server = spawn(process.execPath, [require.resolve('next/dist/bin/next'), 'start', '-H', '127.0.0.1', '-p', '0'], {
  env: {
    ...process.env,
    DATABASE_URL: '',
    AUTH_ENABLED: 'false',
    META_MODEL_API_URL: '',
    META_MODEL_API_KEY: '',
    FAISS_SERVICE_URL: '',
    SIDECAR_URL: '',
    TRUTHLENS_STORE_FILE: join(temp, 'documents.json'),
    TRUTHLENS_USERS_FILE: join(temp, 'users.json'),
    TRUTHLENS_CAPTURE_DIR: join(temp, 'captures'),
    NEXT_TELEMETRY_DISABLED: '1',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
const exited = once(server, 'exit');
let output = '';
const origin = new Promise((resolve, reject) => {
  server.stdout.on('data', (chunk) => {
    output += chunk;
    const address = output.match(/http:\/\/(?:127\.0\.0\.1|localhost):(\d+)/);
    if (address) resolve(`http://127.0.0.1:${address[1]}`);
  });
  server.stderr.on('data', (chunk) => { output += chunk; });
  exited.then(() => reject(new Error(`Next.js did not start. Run npm run build first.\n${output}`)), reject);
});

const metrics = new Map();
function record(name, value) {
  if (!metrics.has(name)) metrics.set(name, []);
  metrics.get(name).push(value);
}

const claim = 'Humans only use 10% of their brains.';
let browser;
let startupTimeout;
try {
  const baseURL = await Promise.race([
    origin,
    new Promise((_, reject) => {
      startupTimeout = setTimeout(() => reject(new Error(`Next.js startup timed out.\n${output}`)), 30000);
    }),
  ]);
  clearTimeout(startupTimeout);
  // Warm server routes and confirm that this process has no live providers.
  const warm = await fetch(`${baseURL}/api/documents`, { signal: AbortSignal.timeout(30000) });
  assert.equal(warm.status, 200);
  assert.equal((await warm.json()).mode, 'demo');

  browser = await chromium.launch();
  for (const device of ['Desktop Chrome', 'Pixel 7']) {
    for (let i = 0; i < 6; i++) {
      const context = await browser.newContext({ ...devices[device], baseURL });
      try {
        const page = await context.newPage();
        // Isolate app timings from third-party font DNS and network variance.
        await page.route('**/*', (route) => new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort());
        const start = performance.now();
        const navigation = await page.goto('/', { waitUntil: 'load' });
        assert.equal(navigation.status(), 200);
        const composer = page.getByLabel('Claim to verify. Type or dictate with the mic.');
        await composer.waitFor({ state: 'visible', timeout: 10000 });
        record(`${device} / composer visible (ms)`, performance.now() - start);
        const timings = await page.evaluate(() => ({
          ttfb: performance.getEntriesByType('navigation')[0].responseStart,
          jsBytes: performance.getEntriesByType('resource')
            .filter((resource) => resource.initiatorType === 'script')
            .reduce((bytes, resource) => bytes + resource.transferSize, 0),
        }));
        record(`${device} / navigation TTFB (ms)`, timings.ttfb);
        record(`${device} / transferred scripts (bytes)`, timings.jsBytes);

        await composer.fill(claim);
        const submitted = performance.now();
        await page.getByRole('button', { name: 'Verify claim', exact: true }).click({ timeout: 10000 });
        const panel = page.locator('[data-verdict-panel]');
        await panel.getByText('Contradicted').first().waitFor({ state: 'visible', timeout: 10000 });
        await panel.locator('[data-evidence-card]').first().waitFor({ state: 'visible', timeout: 10000 });
        record(`${device} / click to cited verdict (ms)`, performance.now() - submitted);
      } finally {
        await context.close();
      }
    }
  }

  const waveSize = 6;
  for (let wave = 0; wave < 8; wave++) {
    const waveStart = performance.now();
    const verdicts = await Promise.all(Array.from({ length: waveSize }, async (_, client) => {
      const start = performance.now();
      const response = await fetch(`${baseURL}/api/verify/stream`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': `192.0.2.${client + 1}` },
        body: JSON.stringify({ claim }),
        signal: AbortSignal.timeout(10000),
      });
      assert.equal(response.status, 200);
      assert.match(response.headers.get('content-type'), /^text\/event-stream/);
      record('SSE / response headers under concurrent load (ms)', performance.now() - start);
      const lines = (await response.text()).split('\n').filter((line) => line.startsWith('data: '));
      const verdict = lines.map((line) => JSON.parse(line.slice(6))).find(({ kind }) => kind === 'verdict');
      assert.equal(verdict?.result.mode, 'demo');
      assert.equal(verdict?.result.verdict, 'Contradicted');
      assert.ok(verdict.result.contradicting.length);
      record('SSE / response complete under concurrent load (ms)', performance.now() - start);
      return verdict.result.historyClaimId;
    }));
    assert.ok(verdicts.every(Boolean));
    assert.equal(new Set(verdicts).size, waveSize);
    record('SSE / completed claims per second across each wave', waveSize * 1000 / (performance.now() - waveStart));
  }
} finally {
  clearTimeout(startupTimeout);
  try {
    await browser?.close();
  } finally {
    server.kill();
    await exited.catch(() => {});
    await rm(temp, { recursive: true, force: true });
  }
}

console.log('Median      p95    Samples   Metric');
for (const [name, values] of metrics) {
  values.sort((a, b) => a - b);
  const at = (p) => values[Math.ceil(values.length * p) - 1].toFixed(1).padStart(7);
  console.log(`${at(0.5)}  ${at(0.95)}  ${String(values.length).padStart(7)}   ${name}`);
}
