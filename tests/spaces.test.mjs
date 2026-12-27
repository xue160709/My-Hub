import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const bundle = await build({ entryPoints: ['src/lib/spaces.ts'], bundle: true, write: false, format: 'esm' });
const { readPlacements, pageCard, cardKey, placeCard } =
  await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));

const video = { title: '视频', url: 'https://example.org/video' };
const notes = { title: '笔记', url: 'https://example.org/notes' };
const combo = { comboId: 'morning' };

test('intentional placement, moving and removal are per card and never mutate input', () => {
  const initial = placeCard(placeCard([], video, 'rest'), notes, 'work');
  const rows = placeCard(initial, combo, 'work');
  assert.equal(placeCard(rows, { ...video, title: '改名' }, 'rest'), rows);
  assert.equal(placeCard(rows, { comboId: 'other' }), rows);
  assert.deepEqual(placeCard(rows, combo), initial);
  const moved = placeCard(rows, video, 'work');
  assert.equal(moved.length, 3);
  assert.ok(moved.every(row => row.space === 'work'));
  assert.equal(rows[2].space, 'rest');
  assert.deepEqual(readPlacements(JSON.stringify(moved)), moved);
});

test('a section survives changes of leading URL without absorbing its individual search hits', () => {
  const subpages = ['love', 'reply'].map(title => ({
    title, url: 'https://message.bilibili.com/#/' + title, visitsInWindow: 2,
  }));
  const card = pageCard({ url: subpages[0].url, title: '消息', subpages, lastVisitTime: 42, tags: ['test'] });
  assert.equal(cardKey(card), cardKey({ ...card, url: subpages[1].url }));
  assert.notEqual(cardKey(card), cardKey(subpages[0]));
  assert.deepEqual(Object.keys(card.subpages[0]), ['url', 'title']);
  assert.ok(!('lastVisitTime' in card || 'tags' in card));
  assert.equal(cardKey({ url: 'https://x.com/' }), cardKey({ url: 'https://x.com/home' }));
});

test('invalid storage cannot become an openable card or silently replace a saved space', () => {
  assert.deepEqual(readPlacements(null), []);
  for (const card of [{ url: 'javascript:alert(1)', title: 'bad' }, null,
    { ...video, subpages: [{ ...video, url: 'file:///local' }] }, { comboId: '' }]) {
    assert.throws(() => readPlacements(JSON.stringify([{ card, space: 'work' }])));
  }
  assert.throws(() => readPlacements('bad'));
  assert.throws(() => readPlacements(JSON.stringify([{ card: video, space: 'other' }])));
});
