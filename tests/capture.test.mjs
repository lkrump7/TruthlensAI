import test from 'node:test';
import assert from 'node:assert/strict';
import { canView, canEdit, canDelete } from '../lib/auth.mjs';

test('private captures stay owner-only even in open workspace mode', () => {
  const doc = { owner: 'alice', capture: true };
  for (const check of [canView, canEdit, canDelete]) {
    assert.equal(check(doc), false);
    assert.equal(check(doc, 'bob'), false);
    assert.equal(check(doc, 'alice'), true);
  }
});

test('the shared demo identity cannot access private captures', () => {
  const doc = { owner: 'demo', capture: true };
  for (const check of [canView, canEdit, canDelete]) {
    assert.equal(check(doc, 'demo'), false);
  }
});

test('capture jobs survive a worker restart and replay a submission once', async () => {
  const { mkdtemp, rm, readFile, writeFile } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { captureQueue } = await import('../lib/capture-queue.mjs');
  const dir = await mkdtemp(join(tmpdir(), 'capture-test-'));
  try {
    const submission = { owner: 'alice', key: 'one', kind: 'audio', bytes: Buffer.from('sample') };
    const first = await captureQueue(dir).submit(submission);
    assert.equal(first.status, 'queued');
    const queue = captureQueue(dir);
    assert.equal(await queue.status(first.id, 'bob'), null);
    assert.equal((await queue.submit(submission)).id, first.id);
    await assert.rejects(queue.submit({ ...submission, bytes: Buffer.from('other') }), { code: 'capture-conflict' });
    const manifest = join(dir, first.id, 'job.json');
    const interrupted = JSON.parse(await readFile(manifest, 'utf8'));
    await writeFile(manifest, JSON.stringify({ ...interrupted, status: 'processing' }));
    await queue.processNext(async (job, file) => {
      assert.equal((await queue.status(job.id, 'alice')).status, 'processing');
      assert.equal(await readFile(file, 'utf8'), 'sample');
      return 'capture-doc';
    });
    assert.deepEqual(await queue.status(first.id, 'alice'), { id: first.id, status: 'ready', documentId: 'capture-doc' });
    assert.equal(await queue.processNext(() => assert.fail('processed twice')), false);
    await assert.rejects(readFile(join(dir, first.id, 'media')), { code: 'ENOENT' });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('capture extraction rejects mislabeled bytes and samples the end of a long clip', async () => {
  const { identifyCapture, captureFrameTimes } = await import('../lib/capture-media.mjs');
  assert.equal(identifyCapture('image', Buffer.from('not a photo')), null);
  assert.equal(identifyCapture('image', Buffer.from([255, 216, 255, 224])), 'image/jpeg');
  assert.equal(identifyCapture('audio', Buffer.from([26, 69, 223, 163])), 'audio/webm');
  const times = captureFrameTimes(600);
  assert.equal(times.length, 12);
  assert.equal(times[0], 0);
  assert.ok(times.at(-1) >= 590 && times.at(-1) < 600);
});

test('capture submission requires an account before reading media', async () => {
  const { POST } = await import('../app/api/captures/route.js');
  const response = await POST(new Request('http://localhost/api/captures?kind=audio', { method: 'POST' }));
  assert.equal(response.status, 401);
});

test('capture questions quote timestamped speech and ask which ambiguous claim to check', async () => {
  const { groundCaptureQuestion } = await import('../lib/capture-question.mjs');
  const document = {
    kind: 'audio',
    sourcePages: [
      { page: 1, text: '[00:00–00:50] Speech: The budget is R500.' },
      { page: 2, text: '[00:50–01:40] Speech: The deadline is Friday.' },
    ],
    claims: [
      { id: 'a', source: 'auto', page: 1, text: 'The budget is R500.' },
      { id: 'b', source: 'auto', page: 2, text: 'The deadline is Friday.' },
    ],
  };
  assert.deepEqual(groundCaptureQuestion(document, 'What did the speaker say about the deadline?').excerpts, [
    { page: 2, text: 'The deadline is Friday.', atSec: 50 },
  ]);
  assert.equal(groundCaptureQuestion(document, 'Is what they said true?').kind, 'choose');
  assert.equal(groundCaptureQuestion(document, 'Is the deadline Friday?').claim.id, 'b');
  assert.equal(groundCaptureQuestion(document, 'Is the Moon smaller than Earth?').kind, 'unclear');
});

test('recorder picks a supported format and closes tracks on cleanup', async () => {
  const { recorderType, stopCaptureTracks } = await import('../lib/capture-browser.mjs');
  assert.equal(recorderType('audio', (type) => type === 'audio/mp4'), 'audio/mp4');
  assert.equal(recorderType('video', () => false), undefined);
  const stopped = [];
  stopCaptureTracks({ getTracks: () => [{ stop: () => stopped.push('camera') }, { stop: () => stopped.push('mic') }] });
  stopCaptureTracks(null);
  assert.deepEqual(stopped, ['camera', 'mic']);
});

test('a follow-up can find a verified capture claim without grounding in reader submissions', async () => {
  const { groundCaptureQuestion } = await import('../lib/capture-question.mjs');
  const text = 'The deadline is Friday.';
  const doc = {
    kind: 'audio',
    sourcePages: [{ page: 1, text: `[00:50–01:40] Speech: ${text}` }],
    claims: [
      { id: 'checked', source: 'reader-pick', status: 'verified', page: 1, text },
      { id: 'submitted', source: 'reader-submitted', page: 1, text },
    ],
  };
  const result = groundCaptureQuestion(doc, 'Is the deadline Friday?');
  assert.equal(result.kind, 'check');
  assert.equal(result.claim.id, 'checked');
  assert.equal(result.excerpts[0].atSec, 50);
});

test('reading a sign returns visible words without checking a claim', async () => {
  const { groundCaptureQuestion } = await import('../lib/capture-question.mjs');
  const doc = { kind: 'image', sourcePages: [{ page: 1, text: 'Visible text: The museum opened in 2005.\nOpen on Sundays.\nScene: A sign at an entrance.' }] };
  assert.deepEqual(groundCaptureQuestion(doc, 'What does this sign say?'), {
    kind: 'quote', excerpts: [{ page: 1, text: 'The museum opened in 2005.\nOpen on Sundays.' }],
  });
});

test('meeting capture can transcribe 30 minutes while ordinary audio keeps its shorter limit', async () => {
  const { audioToPages } = await import('../lib/audio.mjs');
  const { CAPTURE_AUDIO_SECONDS } = await import('../lib/capture-media.mjs');
  const bytes = Buffer.from('audio');
  const deps = {
    probeDuration: async () => 1800,
    extractAudioChunk: async () => Buffer.from('speech'),
    transcribeChunk: async () => ({ transcript: 'The deadline is Friday.' }),
  };
  await assert.rejects(audioToPages(bytes, deps), /too long/);
  const result = await audioToPages(bytes, { ...deps, maxSeconds: CAPTURE_AUDIO_SECONDS });
  assert.equal(result.pages.length, 36);
  assert.match(result.pages.at(-1).text, /29:10.*30:00/);
});
