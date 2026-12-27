import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

// Load the pure TypeScript helpers without a browser or extension profile.
const bundle = await build({ entryPoints: ['src/lib/home.ts'], bundle: true, write: false, format: 'esm' });
const { frequentPages, indexBookmarks, rankResults, uniqueLinks } =
  await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));

const url = 'https://example.org/';
const page = { url, id: '1', title: 'Notes', lastVisitTime: 100, visitCount: 8 };
const bookmarks = indexBookmarks([{ id: '0', title: '', children: [page, { ...page, id: '2' }] }],
  [{ url, tags: ['Design'] }]);

test('merge duplicate history and saved links, retaining visits and tags', () => {
  const hits = rankResults('Notes', bookmarks, [page, { ...page, lastVisitTime: 50 }]);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].type, 'bookmark');
  assert.equal(hits[0].lastVisitTime, 100);
  assert.equal(hits[0].visitCount, 8);
  assert.deepEqual(hits[0].tags, ['Design']);
});

test('match across title and tags, and rank exact title ahead of frequent partial hits', () => {
  assert.equal(rankResults('design NOTES', bookmarks, []).length, 1);
  const other = { ...page, url: 'https://other.test', title: 'Notes archive', visitCount: 2000 };
  assert.equal(rankResults('notes', bookmarks, [other])[0].url, url);
});

test('count distinct daily queries even when lastVisitTime is identical', () => {
  assert.equal(frequentPages([[page, page]], new Map()).length, 0);
  assert.equal(frequentPages([[page, page], [page]], new Map())[0].visitsInWindow, 2);
  assert.equal(frequentPages([[page]], bookmarks).length, 0);
});

test('window import keeps distinct page state and excludes internal or invalid links', () => {
  assert.deepEqual(uniqueLinks(['https://EXAMPLE.org', url, url + '#a', url + '?p=1',
    'chrome://newtab', 'javascript:void(0)', '', 'https://user:pass@example.org/']),
    [url, url + '#a', url + '?p=1']);
});

const recommend = (days, hidden = [], saved = new Map()) =>
  frequentPages(days.map(day => day.map(url => ({ ...page, url }))), saved, hidden);

test('merge equivalent URLs before threshold and count overlapping dates once', () => {
  const x = 'https://x.com/', home = x + 'home';
  const b = 'https://www.bilibili.com/', tracked = b + '?spm_id_from=333.40164.0.0';
  const result = recommend([[x, home, b], [home, tracked], ['https://twitter.com/']]);
  assert.deepEqual(result.map(r => [r.url, r.visitsInWindow]), [[home, 3], [b, 2]]);
  assert.equal(recommend([[x, home, b, tracked]]).length, 0);
  assert.equal(recommend([[home, b], [home, b]], [x, tracked]).length, 0);
  assert.deepEqual(recommend([[b], [b]], [], new Map([[tracked, { title: '收藏', tags: ['视频'] }]]))[0].tags, ['视频']);
});

test('message sections retain deep links, union dates and hide together across primary changes', () => {
  const base = 'https://message.bilibili.com/';
  const love = base + '?spm_id_from=123#/love', chat = base + '#/whisper', thread = chat + '/mid42';
  const [card] = recommend([[love, chat], [love, thread], [chat, thread]]);
  assert.equal(card.visitsInWindow, 3);
  assert.equal(card.url, base + '#/love');
  assert.deepEqual(card.subpages.map(p => p.url), [card.url, chat, thread]);
  assert.equal(recommend([[chat], [chat]], [card.recommendationKey]).length, 0);
  assert.equal(recommend([[chat, love], [chat, love]], [love])[0].url, chat);
});

test('Apple sections keep teams and apps separate even with identical titles', () => {
  const host = 'https://appstoreconnect.apple.com';
  const root = host + '/teams/t/apps/1/testflight/';
  const pages = ['macos', 'assets', 'groups/g/settings', 'groups/g'].map(path => root + path);
  const business = [host + '/business', host + '/business/atb/id'];
  const all = [...pages, ...business, root.replace('/1/', '/2/'), root.replace('/t/', '/z/')];
  const result = recommend([all, all]);
  assert.equal(result.length, 4);
  assert.deepEqual(result[0].subpages.map(p => p.url), pages);
  assert.deepEqual(result[1].subpages.map(p => p.url), business);
  assert.ok(result.every(r => r.visitsInWindow === 2));
});

test('keep meaningful query, fragment, port and project distinctions; diversify without dropping results', () => {
  const urls = ['https://example.org/?p=1', 'https://example.org/?p=2', 'https://example.org/#route',
    'http://localhost:3000/', 'http://localhost:3001/', 'https://github.com/a/b', 'https://github.com/a/c'];
  const result = recommend([urls, urls]).map(r => r.url);
  assert.deepEqual(new Set(result), new Set(urls));
  assert.equal(result[2], urls[3]);
});

test('stale bursts disappear even with empty slots', () => {
  const old = 'https://old.test/';
  const result = recommend([[url], [url], ...Array(9).fill([]), [old], [old], [old]]);
  assert.deepEqual(result.map(r => [r.url, r.visitsInWindow]), [[url, 2]]);
});

test('recent use expires quickly unless spaced returns support a slower routine', () => {
  const shown = ages => frequentPages(Array.from({ length: 30 }, (_, age) =>
    ages.includes(age) ? [page] : []), bookmarks, [], new Map([[url, 2]])).length > 0;
  for (const ages of [[0], [12, 13], [4, 5, 6], [0, 18, 19, 20], [8, 15, 22], [0, 4, 18]]) {
    assert.equal(shown(ages), false, String(ages));
  }
  for (const ages of [[0, 3], [1, 2], [7, 14, 21], [2, 12, 22], [3, 14, 25], [1, 15, 29], [2, 3, 4, 7, 10]]) {
    assert.equal(shown(ages), true, String(ages));
  }
});

test('an expired deep link cannot become the primary page of a current group', () => {
  const base = 'https://message.bilibili.com/';
  const chat = base + '#/whisper', old = base + '#/love';
  const [card] = recommend([[chat], [chat], [], [], [old], [old], [old]]);
  assert.equal(card.url, chat);
  assert.equal(card.visitsInWindow, 2);
  assert.equal(card.subpages, undefined);
});
