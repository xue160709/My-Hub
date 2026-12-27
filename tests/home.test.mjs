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
  assert.equal(frequentPages([[page]], bookmarks)[0].visitsInWindow, 1);
});

test('window import keeps distinct page state and excludes internal or invalid links', () => {
  assert.deepEqual(uniqueLinks(['https://EXAMPLE.org', url, url + '#a', url + '?p=1',
    'chrome://newtab', 'javascript:void(0)', '', 'https://user:pass@example.org/']),
    [url, url + '#a', url + '?p=1']);
});
