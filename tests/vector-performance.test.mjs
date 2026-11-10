import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VectorIndex, cosine } from '../lib/vector.mjs';

function buildIndex(items) {
  const index = new VectorIndex();
  for (const [id, text] of items) index.add(id, text);
  return index;
}

function denseSearch(index, items, query, k) {
  const vector = index.embed(query);
  return [...items].map(([id, text]) => ({ id, text, score: cosine(vector, index.embed(text)) }))
    .sort((a, b) => b.score - a.score).slice(0, k);
}

test('TF-IDF search matches dense scores and stable ties as the corpus changes', () => {
  const items = new Map([
    ['one', 'rainfall amounts during winter winter'],
    ['two', 'winter winter rainfall amounts'],
    ['tie', 'winter winter rainfall amounts'],
    ['empty', ''],
    ['other', 'unrelated orchard fruit'],
  ]);
  const index = buildIndex(items);
  function checkQueries() {
    for (const query of ['winter rainfall amounts', 'unrelated orchard', 'just unknown words', '']) {
      for (const k of [0, 1, 3, 20, -1]) {
        assert.deepEqual(index.search(query, k), denseSearch(index, items, query, k));
      }
    }
  }
  checkQueries();
  items.set('one', 'winter snowfall amounts changed during winter');
  index.add('one', items.get('one'));
  checkQueries();
  items.set('late', 'record orchard rainfall and snowfall amounts');
  index.add('late', items.get('late'));
  checkQueries();
});

test('TF-IDF search avoids dense work when matching a high-vocabulary corpus', () => {
  const items = Array.from({ length: 650 }, (_, i) => [
    `p${i}`,
    `Clinical trial report ${20000 + i} tracked treatment symptoms in cohort ${50000 + i}. Registry ${80000 + i} lists endpoint ${110000 + i}.`,
  ]);
  const index = buildIndex(items);
  const query = 'clinical trial treatment symptoms';
  const search = () => index.search(query, 5);
  const dense = () => denseSearch(index, items, query, 5);
  assert.deepEqual(search(), dense());

  const bestCpuMs = (run) => {
    const times = Array.from({ length: 3 }, () => {
      const start = process.cpuUsage();
      run();
      const { user, system } = process.cpuUsage(start);
      return (user + system) / 1000;
    });
    return Math.min(...times);
  };
  const sparseMs = bestCpuMs(search);
  const denseMs = bestCpuMs(dense);
  assert.ok(sparseMs * 3 < denseMs, `search used ${sparseMs.toFixed(1)} ms CPU against ${denseMs.toFixed(1)} ms for dense scoring`);
});
