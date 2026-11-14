import { test } from 'node:test';
import assert from 'node:assert/strict';
import { challengeStage, gateStage } from '../lib/stages.mjs';

const cited = [{ id: 'ev-1', passage: 'Water boils at 100C at sea level.', source: 'example.com' }];
const currentOf = () => ({
  cited: [...cited],
  gated: { verdict: 'Supported', supporting: [...cited], contradicting: [], unclassified: [], limitations: [] },
  result: { verdict: 'Supported', citedIds: ['ev-1'], explanation: 'ok' },
});

test('a throwing revision judge keeps the pre-challenge verdict instead of failing', async () => {
  const out = await challengeStage('Water boils at 100C.', currentOf(), cited, {
    challenge: async () => ({ material: true, points: ['check this'] }),
    judge: async () => { throw new Error('revision judge down'); },
    nli: null,
  });
  assert.equal(out.gated.verdict, 'Supported');
  assert.equal(out.challenge, undefined);
});

test('gateStage stamps the judge stance onto cited items', () => {
  const evidence = [{ id: 'ev-web-11', passage: 'It is a myth.', source: 'factscheck.co.uk', stance: 'unknown' }];
  const result = { verdict: 'Contradicted', citedIds: ['ev-web-11'], stances: { 'ev-web-11': 'contradicts' }, explanation: 'myth' };
  const { gated } = gateStage(result, evidence, { runs: 3, verdicts: ['Contradicted', 'Contradicted', 'Contradicted'], agreed: true, majority: 'Contradicted' });
  assert.equal(gated.verdict, 'Contradicted');
  assert.equal(gated.contradicting.length, 1);
  assert.equal(gated.contradicting[0].stance, 'contradicts');
});

test('a counter-source does not corroborate the supporting verdict', () => {
  const evidence = [cited[0], { id: 'ev-2', source: 'lab.example', passage: 'At standard pressure, water in this test boiled at 101C.' }];
  const { gated } = gateStage({
    verdict: 'Supported',
    citedIds: ['ev-1', 'ev-2'],
    stances: { 'ev-1': 'supports', 'ev-2': 'contradicts' },
  }, evidence);

  assert.equal(gated.verdict, 'Partially supported');
  assert.equal(gated.contradicting.length, 1);
});

test('a decisive verdict with no matching citation stance abstains and keeps the citations visible', () => {
  for (const [verdict, stance] of [['Supported', 'contradicts'], ['Contradicted', 'misleading'], ['Supported', undefined]]) {
    const { gated } = gateStage({ verdict, citedIds: ['ev-1'], stances: { 'ev-1': stance } }, cited);

    assert.equal(gated.verdict, 'Unverifiable');
    assert.deepEqual([...gated.supporting, ...gated.contradicting, ...gated.unclassified].map((e) => e.id), ['ev-1']);
    assert.ok(gated.limitations.some((note) => /no cited passage backs/i.test(note)));
  }
});

test('repeating a citation ID counts as one passage', () => {
  const { cited: accepted, gated } = gateStage({
    verdict: 'Supported', citedIds: ['ev-1', 'ev-1'], stances: { 'ev-1': 'supports' },
  }, cited);

  assert.deepEqual(accepted.map((e) => e.id), ['ev-1']);
  assert.deepEqual(gated.supporting.map((e) => e.id), ['ev-1']);
});

test('a successful revision still replaces the verdict', async () => {
  const out = await challengeStage('Water boils at 100C.', currentOf(), cited, {
    challenge: async () => ({ material: true, points: ['check this'] }),
    judge: async () => ({ verdict: 'Partially supported', citedIds: ['ev-1'], explanation: 'revised' }),
    nli: null,
  });
  assert.equal(out.gated.verdict, 'Partially supported');
  assert.equal(out.preChallengeVerdict, 'Supported');
});
