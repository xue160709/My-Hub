import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const bundle = await build({ stdin: { contents: "export * from './src/lib/browsing'; export * from './src/lib/bookmarkRemoval';", resolveDir: process.cwd() }, bundle: true, write: false, format: 'esm' });
const { duplicatePlan, removeCopies, dayKey, monthDays, recentDays, savedPages, duplicateGroups, frequentUnlisted, inactivePages,
  rankSites, rediscover, readDay, readDays, readFrequentDays, readRecentUrls, visitStats, journeys, readJourneys } =
  await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));

const now = new Date(2026, 0, 5, 12);
const before = +new Date(2025, 9, 10);
const url = 'https://example.org/';
const page = (suffix = '') => ({ title: '链接 ' + suffix, url: url + suffix });
const saved = (id, suffix = '', fields = {}) => ({ id, ...page(suffix), dateAdded: before, ...fields });
const day = (n, ...pages) => ({ date: dayKey(new Date(2026, 0, n)), pages, limited: false });

test('bookmark checks preserve folder paths, distinct query/hash routes and duplicate ids', () => {
  const pages = savedPages([{ title: '学习', children: [saved('1'), { title: '项目', children: [saved('2'), saved('3', '#route')] }] },
    saved('4', '?test'), saved('5', '', { url: 'javascript:alert(1)' }), saved('6', '', { url: 'https://me:pw@example.org' })]);
  assert.equal(pages.length, 4);
  assert.deepEqual(duplicateGroups(pages).map(group => group.map(p => [p.folder, p.node.id])), [[['学习','1'], ['学习 / 项目','2']]]);
});

test('do not report inactive when new, recently opened, missing creation date, bookmarked elsewhere with recent use, or partial', () => {
  const pages = savedPages([saved('1'), saved('2','new',{ dateAdded: +now }), saved('3','used',{ dateLastUsed: +now }),
    saved('4','used'), saved('5','unknown',{ dateAdded: undefined }), saved('6','active')]);
  const period = { cutoff: +new Date(2026,0,1), urls: new Set([url + 'active']), limited: false };
  assert.deepEqual(inactivePages(pages, period).map(p => p.node.id), ['1']);
  assert.deepEqual(inactivePages(pages, { ...period, limited: true }), []);
});

test('rediscovery excludes recent bookmarks, uses oldest duplicate, favors fresh picks', () => {
  const pages = savedPages([saved('1','a'), saved('2','a',{ dateAdded: +now }), saved('3','b',{ dateAdded: +now }),
    ...Array.from({ length: 11 }, (_, i) => saved(String(i + 4), String(i)))]);
  const first = rediscover(pages, +now, [], () => .2);
  const previous = first.picks.map(p => p.url);
  const next = rediscover(pages, +now, previous, () => .2);
  assert.equal(first.total, 12);
  assert.equal(new Set([...previous, ...next.picks.map(p => p.url)]).size, 12);
  assert.equal(rediscover(pages.slice(0, 2), +now).picks[0].node.id, '1');
});

test('daily counts use distinct pages and monthly rank deduplicates repeat visits', async t => {
  t.after(() => { delete globalThis.chrome; });
  const rows = [page(), page(), page('a'), { url: 'chrome://newtab' }, { url: 'file:///home' }, { url: 'broken' }];
  globalThis.chrome = { history: { search: async query => {
    assert.equal(query.startTime, +new Date(2026, 0, 5));
    assert.equal(query.endTime, +new Date(2026, 0, 6));
    return rows.map(r => ({ ...r, visitCount: 500 }));
  } } };
  const today = await readDay(now);
  assert.deepEqual(today.pages, [page(), page('a')]);
  const days = [day(1, page(), page('a'), page('b')), day(2, page(), page('a')), day(3, page()), today];
  assert.deepEqual(rankSites(days), [{ host: 'example.org', count: 3 }]);
  assert.deepEqual(frequentUnlisted(days, new Set([url])), [{ ...page('a'), days: 3, last: '2026-01-05' }]);
  assert.equal(frequentUnlisted(days, new Set())[0].days, 4);
});

test('date windows use local boundaries, include leap day and stop at today', () => {
  assert.equal(monthDays('2024-02', now).length, 29);
  assert.equal(monthDays('2026-01', now).length, 5);
  assert.equal(dayKey(recentDays(now, 30)[0]), '2025-12-07');
  assert.equal(dayKey(recentDays(now, 30).at(-1)), '2026-01-05');
});

test('bounded daily reads stop scheduling after cancellation and do not turn errors into empty history', async t => {
  t.after(() => { delete globalThis.chrome; });
  const ctl = new AbortController();
  let calls = 0;
  globalThis.chrome = { history: { search: async () => { calls++; await Promise.resolve(); ctl.abort(); return []; } } };
  await readDays(recentDays(now, 90), ctl.signal);
  assert.equal(calls, 6);
  chrome.history.search = async () => { throw new Error('denied'); };
  await assert.rejects(readDays(recentDays(now, 30), new AbortController().signal), /denied/);
});

test('statistics count retained local visits, including older visits outside the 30-day trend', () => {
  const record = (visitTime, props) => ({ visitTime, ...props });
  const data = visitStats([record(before),record(+now),record(+now - 1),record(+now + 1),record(+now,{ isLocal:false }),
    record(+now,{transition:'manual_subframe'}),record(undefined)], now);
  assert.deepEqual(data.times, [+now, +now - 1, before]);
  assert.equal(data.trend.length, 30);
  assert.equal(data.trend.at(-1).count, 2);
  assert.equal(data.trend.reduce((sum, d) => sum + d.count, 0), 2);
});

test('journeys keep interleaved branches and time-only groups distinct and newest first', () => {
  const step = (id, minutes, from = '0') => ({ ...page(id), id, from, time: +now + minutes * 60000 });
  const result = journeys([step('4', 6, '1'), step('3', 5, '2'), step('1', 0), step('2', 1), step('5', 8, '1'),
    step('6', 9, 'missing'), step('7', 24), step('8', 40)]);
  assert.deepEqual(result.map(g => [g.linked, g.steps.map(s => s.id)]), [
    [false, ['8']], [false, ['6','7']], [true,['1','4','5']], [true,['2','3']],
  ]);
});

test('journey details exclude next-day visits and surface partial reads', async t => {
  t.after(() => { delete globalThis.chrome; });
  globalThis.chrome = { history: {
    search: async () => [page(), page('bad')],
    getVisits: async ({ url: link }) => {
      if (link !== url) throw new Error('unavailable');
      return [+now, +new Date(2026,0,6), before].map((visitTime, i) => ({ visitTime, visitId: String(i+1) }));
    },
  } };
  const result = await readJourneys(dayKey(now), new AbortController().signal);
  assert.equal(result.partial, true);
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].steps.length, 1);
  chrome.history.getVisits = async () => { throw new Error('denied'); };
  await assert.rejects(readJourneys(dayKey(now), new AbortController().signal));
});

test('inactivity reads split saturated windows and never infer absence from a capped day', async t => {
  t.after(() => { delete globalThis.chrome; });
  let calls = 0;
  globalThis.chrome = { history: { search: async ({ maxResults }) => {
    calls++;
    return calls === 1 ? Array(maxResults).fill(page('x')) : [page(String(calls))];
  } } };
  const period = await readRecentUrls('2026-01-05/90', new AbortController().signal);
  assert.equal(calls, 3);
  assert.deepEqual([...period.urls], [url + '2', url + '3']);
  assert.equal(period.limited, false);
  chrome.history.search = async ({ maxResults }) => Array(maxResults).fill(page());
  assert.equal((await readRecentUrls('2026-01-05/30', new AbortController().signal)).limited, true);
});

test('frequent suggestions exclude automated reloads, remote visits and do not fetch singletons', async t => {
  t.after(() => { delete globalThis.chrome; });
  const days = recentDays(now, 30);
  const lookups = [];
  globalThis.chrome = { history: {
    search: async ({ startTime }) => [page('good'), page('poll'), page('remote'), ...(startTime === +days[0] ? [page('one')] : [])],
    getVisits: async ({ url: link }) => {
      lookups.push(link);
      return days.flatMap((day, i) => Array.from({ length: link.endsWith('poll') ? 15 : 1 }, (_, j) => ({
        visitId: String(i * 100 + j + 1), visitTime: +day + 5000 * j, isLocal: !link.endsWith('remote'),
        transition: link.endsWith('good') ? 'typed' : 'link',
      })));
    },
  } };
  const result = await readFrequentDays(dayKey(now), new AbortController().signal);
  assert.equal(lookups.length, 3);
  assert.deepEqual(frequentUnlisted(result, new Set()), [{ ...page('good'), days: 30, last: dayKey(now) }]);
});

test('one confirmation covers 305 groups, retains newest regardless of order and skips protected groups', () => {
  const groups = Array.from({ length: 305 }, (_, i) => savedPages([
    saved('a' + i, String(i)), saved('b' + i, String(i), { dateAdded: +now }), saved('c' + i, String(i)),
  ]));
  groups.push(savedPages([saved('p', 'protected', { unmodifiable: 'managed' }), saved('q','protected')]));
  const plan = duplicatePlan(groups);
  assert.equal(plan.length, 305);
  assert.ok(plan.every(({ keep, remove }, i) => keep.node.id === 'b' + i && remove.length === 2));
});

test('bulk deletion skips changed targets and missing keepers, continues after failures', async t => {
  t.after(() => { delete globalThis.chrome; });
  const pages = savedPages(['a','b','c','d'].flatMap(key => [
    saved(key, key), saved(key + 'keep', key, { dateAdded: +now }),
  ]));
  const plan = duplicatePlan(duplicateGroups(pages));
  const nodes = new Map(pages.map(p => [p.node.id, { ...p.node }]));
  nodes.delete('akeep');
  nodes.get('b').parentId = 'moved';
  globalThis.chrome = { bookmarks: {
    get: async ids => ids.map(id => nodes.get(id)).filter(Boolean).reverse(),
    remove: async id => { if (id === 'c') throw new Error('read-only'); nodes.delete(id); },
  } };
  const progress = [];
  assert.deepEqual(await removeCopies(plan, n => progress.push(n)), { removed: 1, skipped: 3 });
  assert.deepEqual(progress, [1,2,3,4]);
  assert.deepEqual([...nodes.keys()], ['a','b','bkeep','c','ckeep','dkeep']);
});
