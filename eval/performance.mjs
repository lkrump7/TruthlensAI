import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { deflateSync } from 'node:zlib';
import { chunkDocument } from '../lib/chunk.mjs';
import { extractClaimsFromPages } from '../lib/claims.mjs';
import { clearResearchCache, extractPassages, htmlToText, pageWindows, researchClaim } from '../lib/evidence.mjs';
import { verifyResearchedClaim } from '../lib/pipeline.mjs';
import { extractPdfPages } from '../lib/pdf.mjs';
import { FileRepository } from '../lib/repositories.mjs';
import { VectorIndex } from '../lib/vector.mjs';

const args = process.argv.slice(2);
const json = args.includes('--json');
const filters = args.filter((arg) => arg !== '--json');
const samples = 20;
const results = [];
const screenTexts = async (texts) => texts.map(() => ({ action: 'allow' }));
const temp = await mkdtemp(join(tmpdir(), 'truthlens-perf-'));

async function measure(name, run, check, { units = 1, prepare } = {}) {
  if (filters.length && !filters.some((filter) => name.includes(filter))) return;
  const warmups = 3;
  const times = [];
  for (let i = 0; i < warmups + samples; i++) {
    if (prepare) await prepare();
    const start = performance.now();
    const result = await run();
    const elapsed = performance.now() - start;
    check(result);
    if (i >= warmups) times.push(elapsed);
  }
  times.sort((a, b) => a - b);
  const percentile = (p) => times[Math.ceil(times.length * p) - 1];
  const medianMs = percentile(0.5);
  results.push({ name, medianMs, p95Ms: percentile(0.95), unitsPerSecond: units * 1000 / medianMs });
}

const claim = 'The treatment reduced symptoms during the clinical trial.';
const pages = Array.from({ length: 300 }, (_, i) => ({
  page: i + 1,
  text: `The treatment reduced symptoms by ${20 + i} percent in trial cohort ${9000 + i}. Water boils at 100 degrees Celsius at sea level.`,
}));
const pdf = Buffer.from('%PDF-1.4\n' + pages.map(({ text }) => {
  const body = deflateSync(`BT /F1 12 Tf (${text}) Tj ET`);
  return `<< /Length ${body.length} /Filter /FlateDecode >>\nstream\n${body.toString('latin1')}\nendstream\n`;
}).join('') + '%%EOF', 'latin1');

const corpus = Array.from({ length: 650 }, (_, i) => {
  const text = `Clinical trial report ${20000 + i} tracked treatment symptoms in cohort ${50000 + i}. Registry ${80000 + i} lists endpoint ${110000 + i}.`;
  return { id: `p${i}`, text: i === 649 ? claim : text };
});
const index = new VectorIndex();
for (const { id, text } of corpus) index.add(id, text);

const article = (i, paragraphs) => '<html><body>' + Array.from({ length: paragraphs }, (_, j) =>
  `<p>Trial report ${i * 1000 + j} describes how treatment reduced symptoms. Clinical trial researchers recorded ${40 + i} patients and tracked sleep, appetite, and pain for several weeks. The regional hospital published the data and described its methods in full.</p>`,
).join('') + '</body></html>';

const urls = new Map(Array.from({ length: 8 }, (_, i) => [
  `https://hospital-${i}.example/trial`, article(i, 60),
]));
const searchResult = { queries: [claim], sources: [...urls.keys()].map((url) => ({ title: 'Clinical trial', url })) };
let searches = 0;
const fixtureResearch = {
  search: async () => { searches++; return searchResult; },
  fetchText: async (url) => urls.get(url),
  screenTexts,
  embedTexts: async (texts) => texts.map(() => [1, 0]),
  rerankTexts: async (_claim, texts) => texts.map((_, i) => texts.length - i),
};
const checkResearch = (result) => {
  assert.equal(result.fetchedSources, urls.size);
  assert.ok(result.evidence.length > 0);
  assert.ok(result.evidence.every((item) => urls.has(item.url) && item.passage.includes('treatment reduced symptoms')));
};

try {
  await measure('pdf.extract / 300 deflated streams', () => extractPdfPages(pdf), (out) => assert.deepEqual(out, pages));
  await measure('document.chunk / 300 pages', () => chunkDocument(pages), (out) => {
    assert.equal(out.length, pages.length);
    assert.equal(out.at(-1).text, pages.at(-1).text);
  });
  await measure('document.claims / 300 pages, 300 claims', () => extractClaimsFromPages(pages, { limit: 400, screenTexts }), (out) => {
    assert.equal(out.length, 301);
    assert.match(out.at(-1).text, /319 percent/);
  });
  await measure('search.tfidf / 650 overlapping passages', () => index.search(claim, 5), (out) => {
    assert.equal(out.length, 5);
    assert.equal(out[0].id, 'p649');
  });
  await measure('search.tfidf / no matching terms', () => index.search('zygomorphic quartz', 5), (out) => {
    assert.deepEqual(out.map(({ id, score }) => [id, score]), corpus.slice(0, 5).map(({ id }) => [id, 0]));
  });
  await measure('search.bm25 / 650 passages', () => index.searchBM25(claim, 5), (out) => {
    assert.equal(out.length, 5);
    assert.equal(out[0].id, 'p649');
  });
  const html = article(0, 900);
  await measure(`web.passages / ${Math.round(html.length / 1000)} KB article`, () => extractPassages(html, claim, 4), (out) => {
    assert.equal(out.length, 4);
    assert.ok(out.every((passage) => passage.includes('treatment reduced symptoms')));
  });
  const malformedHtml = 'lead ' + '<'.repeat(8000) + ' end';
  await measure('web.html / 8 KB unclosed tags', () => htmlToText(malformedHtml), (out) => assert.equal(out, malformedHtml));
  const noPunctuation = 'unpunctuated transcript '.repeat(350).trimEnd();
  await measure('web.windows / 8 KB without punctuation', () => pageWindows(noPunctuation, false), (out) => {
    assert.deepEqual(out, [noPunctuation]);
  });
  await measure('research.cold / 8 HTML sources and semantic ranking', () => researchClaim(claim, { ...fixtureResearch, cache: false }), checkResearch);
  await researchClaim(claim, fixtureResearch);
  const searchesAfterPriming = searches;
  await measure('research.warm / same sources', () => researchClaim(claim, fixtureResearch), (out) => {
    checkResearch(out);
    assert.equal(searches, searchesAfterPriming);
  });
  const verify = (text) => verifyResearchedClaim(text, {
    ...fixtureResearch, challenge: null, stabilityRuns: 1, cache: false, maxSources: 2, nli: null,
    judge: async ({ evidence }) => ({
      verdict: 'Supported',
      citedIds: evidence.map(({ id }) => id),
      stances: Object.fromEntries(evidence.map(({ id }) => [id, 'supports'])),
      explanation: 'The trial sources support the claim.',
    }),
  });
  const concurrent = 6;
  await measure('pipeline.verify / 6 concurrent investigations', () => Promise.all(Array.from({ length: concurrent }, () => verify(claim))), (out) => {
    assert.equal(out.length, concurrent);
    for (const result of out) {
      assert.equal(result.verdict, 'Supported');
      assert.ok(result.supporting.length > 0);
      assert.deepEqual(result.trajectory, ['triage', 'researchNode', 'judge', 'gates', 'challengeNode', 'assemble']);
    }
  }, { units: concurrent });

  const storeFile = join(temp, 'documents.json');
  process.env.TRUTHLENS_STORE_FILE = storeFile;
  delete process.env.DATABASE_URL;
  const { verifyClaimBatch } = await import('../lib/history.mjs');
  const { verifyClaim } = await import('../lib/demo.mjs');
  const texts = pages.slice(0, 10).map(({ text }) => text.split('. ')[0]);
  await measure('batch.verify / 10 claims with file persistence', () => verifyClaimBatch(texts, { verifyOne: (text) => verifyClaim(text) }), (out) => {
    assert.deepEqual(out.map(({ text }) => text), texts);
    assert.ok(out.every(({ ok, claimId }) => ok && claimId));
    assert.equal(new Set(out.map(({ claimId }) => claimId)).size, texts.length);
  }, { units: texts.length, prepare: () => writeFile(storeFile, '[]') });

  const docs = pages.map(({ page, text }) => ({
    id: `doc-${page}`, owner: 'benchmark', title: `Trial ${page}`,
    chunks: [{ page: 1, text: text.repeat(40) }], claims: [],
  }));
  const readFile = join(temp, 'read-fixture.json');
  await writeFile(readFile, JSON.stringify(docs));
  const repo = new FileRepository(readFile);
  await measure('store.read / 8 concurrent reads of 300 documents', () => Promise.all(Array.from({ length: 8 }, () => repo.loadAll())), (out) => {
    assert.ok(out.every((snapshot) => snapshot.length === docs.length && snapshot.at(-1).id === docs.at(-1).id));
  }, { units: 8 });
} finally {
  clearResearchCache();
  await rm(temp, { recursive: true, force: true });
}

assert.ok(results.length, 'No performance scenarios matched the filters');
const metadata = { node: process.version, platform: `${process.platform}/${process.arch}`, availableCPUs: availableParallelism(), samples };
if (json) {
  console.log(JSON.stringify({ ...metadata, results }, null, 2));
} else {
  console.log(`Node ${metadata.node} on ${metadata.platform}, ${metadata.availableCPUs} CPUs available, ${samples} samples per scenario`);
  console.log('Median ms    p95 ms     units/s   Scenario');
  for (const { name, medianMs, p95Ms, unitsPerSecond } of results) {
    console.log(`${medianMs.toFixed(2).padStart(9)}  ${p95Ms.toFixed(2).padStart(8)}  ${unitsPerSecond.toFixed(1).padStart(10)}   ${name}`);
  }
}
