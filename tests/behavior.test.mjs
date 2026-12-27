import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const bundle = await build({ stdin: { contents: "export * from './src/lib/behavior';export * from './src/lib/home';",
  resolveDir: process.cwd() }, bundle: true, write: false, format: 'esm' });
const { analyzeVisits, timeWindows, readBehavior, frequentPages } =
  await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const now = new Date(2026, 11, 27, 21, 30);
const { windows } = timeWindows(now);
const home = 'https://www.bilibili.com/';
const inbox = 'https://message.bilibili.com/#/love';
const visit = (age, seconds, overrides = {}) => ({
  visitTime: windows[age].startTime + seconds * 1000, visitId: String(age * 100000 + seconds),
  referringVisitId: '0', transition: 'link', ...overrides,
});
const row = (url, details) => ({ item: { url, lastVisitTime: +now }, details });
const days = [0, 1, 2, 3, 4, 5];
const analyze = (...records) => analyzeVisits(records, windows);
const cards = r => frequentPages(r.days, new Map(), [], r.weights);

test('30 calendar windows exclude future, other devices, subframes and other hours', () => {
  assert.equal(windows.length, 30);
  assert.equal(new Date(windows[1].startTime).getHours(), 20);
  const r = analyze(row(home, [visit(0, 5401), visit(1, 10800), visit(2, 1, { isLocal: false }),
    visit(3, 1, { transition: 'auto_subframe' }), visit(1, 1), visit(2, 1)]));
  assert.equal(cards(r)[0].visitsInWindow, 2);
  assert.equal(cards(r)[0].lastVisitTime, visit(1, 1).visitTime);
});

test('repeated rapid arrivals boost the message group, without altering day counts', () => {
  const r = analyze(row(home, days.map(d => visit(d, 1))), row(inbox, days.slice(0, 4).map(d => visit(d, 8))));
  assert.deepEqual(cards(r).map(c => [c.url, c.visitsInWindow]), [[inbox, 4], [home, 6]]);
  assert.equal(r.weights.size, 2);
});

test('confirmed referrer supports longer transitions, contradictory or isolated evidence does not', () => {
  const from = row(home, days.map(d => visit(d, 1)));
  const targets = (delay, ref) => row(inbox, days.map(d => visit(d, delay, { referringVisitId: ref(d) })));
  assert.equal(analyze(from, targets(60, d => visit(d, 1).visitId)).weights.get('group:bilibili:messages'), 2);
  assert.equal(analyze(from, targets(60, () => '0')).weights.size, 0);
  assert.equal(analyze(from, targets(5, () => '99999')).weights.size, 0);
  assert.equal(analyze(from, row(inbox, [visit(1, 4), visit(2, 5)])).weights.size, 0);
  assert.equal(analyze(from, row('https://elsewhere.test/', days.map(d => visit(d, 5)))).weights.size, 0);
});

test('different posts and tied destinations do not turn a feed into a transit page', () => {
  const x = row('https://x.com/', days.map(d => visit(d, 2)));
  const posts = days.map(d => row('https://x.com/u/status/' + d, [visit(d, 8)]));
  assert.equal(analyze(x, ...posts).weights.size, 0);
  assert.equal(analyze(x, row('https://x.com/a', days.slice(0, 3).map(d => visit(d, 6))),
    row('https://x.com/b', days.slice(3).map(d => visit(d, 6)))).weights.size, 0);
});

test('filter paired alias polling while preserving typed visits, ordinary returns and last clean time', () => {
  const burst = Array.from({ length: 24 }, (_, i) => visit(0, 100 + i * 6));
  const r = analyze(row('https://x.com/', [...burst, visit(1, 60)]),
    row('https://x.com/home', [...burst, visit(0, 119, { transition: 'typed' })]));
  assert.equal(r.filtered, 48);
  assert.equal(cards(r)[0].visitsInWindow, 2);
  assert.equal(cards(r)[0].lastVisitTime, visit(0, 119).visitTime);
  assert.equal(analyze(row(home, days.flatMap(d => [visit(d, 1), visit(d, 2)]))).filtered, 0);
});

test('scheduled rotations and high-speed bursts disappear, including their transition votes', () => {
  const runs = Array.from({ length: 7 }, (_, i) => row(home + i, days.map(d => visit(d, 120 + i * 12))));
  const r = analyze(...runs);
  assert.equal(r.filtered, 42);
  assert.equal(r.weights.size, 0);
  assert.equal(cards(r).length, 0);
  assert.equal(analyze(row(home, Array.from({ length: 30 }, (_, i) => visit(0, 1 + i / 10)))).filtered, 30);
});

test('detail failures never reintroduce unchecked traffic and single-day bookmarks skip detail lookup', async t => {
  const saved = 'https://example.org/';
  const calls = [];
  globalThis.chrome = { history: {
    search: async ({ startTime }) => [{ url: home }, ...(startTime === windows[0].startTime ? [{ url: saved }] : [])],
    getVisits: async ({ url }) => {
      calls.push(url);
      if (url === home) throw Error('unavailable');
      return [visit(0, 100)];
    },
  } };
  t.after(() => { delete globalThis.chrome; });
  const bookmarks = new Map([[saved, { url: saved, title: '收藏' }]]);
  const r = await readBehavior(now, () => true);
  assert.equal(r.partial, true);
  assert.deepEqual(calls, [home]);
  assert.deepEqual(frequentPages(r.days, bookmarks).map(x => x.url), []);
});

test('known intervening articles block timestamp-only inference', () => {
  const records = [row(home, days.map(d => visit(d, 1))), row(inbox, days.map(d => visit(d, 10)))];
  const other = new Map([['bilibili.com', days.map(d => visit(d, 5).visitTime)]]);
  assert.equal(analyzeVisits(records, windows, other).weights.size, 0);
});

test('a self-linked tab across days is not a return, but an explicit visit is', () => {
  const outside = visit(2, 12000);
  const link = visit(1, 1, { referringVisitId: outside.visitId });
  const reload = visit(0, 1, { referringVisitId: link.visitId, transition: 'reload' });
  assert.equal(cards(analyze(row(home, [reload, link, outside]))).length, 0);
  const typed = { ...reload, transition: 'typed' };
  assert.equal(cards(analyze(row(home, [typed, link, outside, visit(1, 60)])))[0].visitsInWindow, 2);
});
