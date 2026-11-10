import assert from 'node:assert/strict';
import { test } from 'node:test';
import { htmlToText, pageWindows, researchClaim } from '../lib/evidence.mjs';
import { VectorIndex } from '../lib/vector.mjs';

function cpuMsSince(start) {
  const { user, system } = process.cpuUsage(start);
  return (user + system) / 1000;
}

test('page windows handle long text without punctuation in bounded CPU time', () => {
  const text = 'unpunctuated transcript '.repeat(1500).trimEnd();
  const start = process.cpuUsage();
  const windows = pageWindows(text, false);
  const elapsed = cpuMsSince(start);
  assert.deepEqual(windows, [text]);
  assert.ok(elapsed < 150, `page windowing used ${elapsed.toFixed(1)} ms CPU`);
});

test('page windows preserve the existing punctuation and trailing-fragment rules', () => {
  assert.deepEqual(pageWindows('?! First sentence!? Second sentence. Partial ending', false), ['First sentence!? Second sentence.']);
  assert.deepEqual(pageWindows('?! No complete sentence', false), ['?! No complete sentence']);
  assert.deepEqual(pageWindows('?!', false), ['?!']);
});

test('HTML conversion handles unclosed tags in bounded CPU time', () => {
  const text = 'before ' + '<'.repeat(32000) + ' after';
  const start = process.cpuUsage();
  const plain = htmlToText(text);
  const elapsed = cpuMsSince(start);
  assert.equal(plain, text);
  assert.ok(elapsed < 150, `HTML conversion used ${elapsed.toFixed(1)} ms CPU`);
});

test('HTML conversion handles repeated opening script and style tags without closers', () => {
  const html = '<script>'.repeat(6000) + '<style>'.repeat(6000) + 'visible text';
  const start = process.cpuUsage();
  const plain = htmlToText(html);
  const elapsed = cpuMsSince(start);
  assert.equal(plain, 'visible text');
  assert.ok(elapsed < 150, `HTML conversion used ${elapsed.toFixed(1)} ms CPU`);
});

test('HTML conversion preserves text around tags and removes complete script and style blocks', () => {
  const html = 'before<SCRIPT type="text/javascript">invisible<style>bad</script><STYLE>bad</STYLE><p>after &amp; text</p><> end <unfinished';
  assert.equal(htmlToText(html), 'before after & text <> end <unfinished');
});

test('research shares a page ranking between lexical and semantic passage selection', async (t) => {
  const url = 'https://research.example/trial';
  const text = 'Clinical trial results found that the treatment reduced symptoms in patients during the first month.';
  const alternate = 'The group recovered faster and felt better after the first dose.';
  const page = `<p>${text.repeat(5)}</p><p>${alternate.repeat(5)}</p>`;
  const rank = t.mock.method(VectorIndex.prototype, 'searchBM25');
  const embedded = [];
  const result = await researchClaim('The treatment reduced symptoms in the clinical trial.', {
    search: async () => ({ sources: [{ url, title: 'Clinical trial' }], queries: [] }),
    fetchText: async () => page,
    screenTexts: async (texts) => texts.map(() => ({ action: 'allow' })),
    embedTexts: async (texts) => {
      embedded.push(...texts);
      return texts.map(() => [1, 0]);
    },
    rerankTexts: async () => null,
    cache: false,
  });
  assert.equal(result.fetchedSources, 1);
  assert.ok(result.evidence.some(({ passage }) => passage.startsWith(text)));
  assert.ok(embedded.some((passage) => passage.includes(alternate)), 'semantic search still sees nonlexical candidates');
  const pageRankings = rank.mock.calls.filter(({ arguments: [, k] }) => k === pageWindows(page).length);
  assert.equal(pageRankings.length, 1, 'BM25 should rank the page once');
});
