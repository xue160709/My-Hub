import { destination, hasRecentReturns, recommendationUrl, webUrl } from './home';

export const LOOKBACK = 30;
const MINUTE = 60_000;
type Window = { startTime: number; endTime: number };
export function timeWindows(now: Date) {
  const first = Math.max(0, now.getHours() - 1);
  const end = Math.min(24, now.getHours() + 2);
  const windows = Array.from({ length: LOOKBACK }, (_, age) => {
    const day = new Date(now);
    day.setDate(day.getDate() - age);
    const startTime = day.setHours(first, 0, 0, 0);
    return { startTime, endTime: Math.min(+now + 1, day.setHours(end, 0, 0, 0)) };
  });
  return { windows, label: '(' + first + ':00 – ' + end + ':00)' };
}

type Detail = chrome.history.VisitItem & { isLocal?: boolean };
type Visit = { time: number; age: number; url: string; key: string; site: string;
  item: chrome.history.HistoryItem; detail: Detail };

function by<T>(values: T[], key: (value: T) => string) {
  const result = new Map<string, T[]>();
  for (const value of values) {
    const k = key(value);
    if (!result.has(k)) result.set(k, []);
    result.get(k)!.push(value);
  }
  return result;
}

function siteOf(url: string) {
  const { host } = new URL(url);
  return host.endsWith('.bilibili.com') ? 'bilibili.com' : host;
}

// Chrome records redirects as separate visits. Count starts at least 1 s apart,
// not the number of aliases. Never throw away an entire hour or an entire day.
function automation(visits: Visit[]) {
  const excluded = new Set<Visit>();
  const manual = (v: Visit) => ['typed', 'auto_bookmark', 'keyword'].includes(v.detail.transition);

  for (const series of by(visits, v => v.url).values()) {
    let start = 0;
    for (let i = 1; i <= series.length; i++) {
      if (i < series.length && series[i].time - series[i - 1].time <= 35_000) continue;
      const run = series.slice(start, i);
      start = i;
      if (run.length < 10) continue;
      const gaps = run.slice(1).map((v, j) => v.time - run[j].time).filter(g => g >= 1000);
      if (run.length >= 20 && run[run.length - 1].time - run[0].time < 10_000) {
        for (const v of run) if (!manual(v)) excluded.add(v);
        continue;
      }
      if (gaps.length < 9) continue;
      const median = gaps.sort((a, b) => a - b)[Math.floor(gaps.length / 2)];
      const regular = gaps.filter(g => Math.abs(g - median) <= median * 0.2).length >= gaps.length * 0.8;
      if (median > 12_000 && !regular && gaps.length < 24) continue;
      for (const v of run) if (!manual(v)) excluded.add(v);
    }
  }
  // A scheduled job can rotate through many URLs. Match dense site sessions
  // starting at the same local time across dates, never a hard-coded clock hour.
  const batches: { run: Visit[]; minute: number; dense: boolean }[] = [];
  for (const series of by(visits, v => v.site).values()) {
    const runs: Visit[][] = [];
    let run: Visit[] = [];
    for (const v of series) {
      if (!run.length || v.time - run[run.length - 1].time > 10 * MINUTE || v.age !== run[0].age) {
        run = [];
        runs.push(run);
      }
      run.push(v);
    }
    for (const run of runs) {
      const d = new Date(run[0].time);
      const unlinked = run.filter(v => !manual(v) && (!v.detail.referringVisitId || v.detail.referringVisitId === '0'));
      if (!unlinked.length || manual(run[0])) continue;
      batches.push({ run, minute: d.getHours() * 60 + d.getMinutes(),
        dense: run.length >= 6 && unlinked.length >= run.length / 3 });
    }
  }
  const dense = batches.filter(b => b.dense);
  for (const { run, minute } of batches) {
    const nearby = dense.filter(b => Math.abs(b.minute - minute) <= 2);
    const dates = new Set(nearby.filter(b => b.run[0].site === run[0].site).map(b => b.run[0].age));
    // A job may have only one result on a given site. Require synchronized
    // dense activity elsewhere AND repeated starts on this site in that case.
    const synchronized = new Set(nearby.filter(b => b.run[0].age === run[0].age).map(b => b.run[0].site));
    const repeated = synchronized.size >= 3 && new Set(batches.filter(b =>
      b.run[0].site === run[0].site && Math.abs(b.minute - minute) <= 2).map(b => b.run[0].age)).size >= 5;
    if (dates.size < 4 && !repeated) continue;
    for (const v of run) {
      if (manual(v)) break;
      excluded.add(v);
    }
  }
  return excluded;
}

// Only the first distinct destination per site session votes. A direct reference
// is stronger than nearby timestamps, which can come from different tabs.
function destinationWeights(visits: Visit[], otherTimes: Map<string, number[]>) {
  const starts = new Map<string, Set<number>>();
  const flows = new Map<string, Map<string, Map<number, number>>>();
  for (const series of by(visits, v => v.site).values()) {
    let previous: Visit | undefined;
    let entry: Visit | undefined;
    for (const v of series) {
      if (!previous || v.time - previous.time > 15 * MINUTE) {
        entry = v;
        if (!starts.has(v.key)) starts.set(v.key, new Set());
        starts.get(v.key)!.add(v.age);
      } else if (entry && entry.key !== v.key) {
        const ref = v.detail.referringVisitId;
        const linked = ref && ref !== '0' && (ref === entry.detail.visitId || ref === previous.detail.visitId);
        const elapsed = v.time - entry.time;
        const start = entry.time;
        const adjacent = (!ref || ref === '0') && elapsed >= 1000 && elapsed <= 30_000
          && !otherTimes.get(v.site)?.some(t => t > start && t < v.time);
        if ((linked ? elapsed <= 120_000 : adjacent) && !['typed', 'auto_bookmark'].includes(v.detail.transition)) {
          if (!flows.has(entry.key)) flows.set(entry.key, new Map());
          const targets = flows.get(entry.key)!;
          if (!targets.has(v.key)) targets.set(v.key, new Map());
          const days = targets.get(v.key)!;
          days.set(entry.age, Math.max(days.get(entry.age) ?? 0, linked ? 1 : 0.7));
        }
        entry = undefined;
      }
      previous = v;
    }
  }
  const inbound = new Map<string, number>();
  const outbound = new Map<string, number>();
  for (const [source, targets] of flows) {
    const ranked = [...targets].sort((a, b) => b[1].size - a[1].size);
    const [target, days] = ranked[0];
    if (ranked[1]?.[1].size === days.size) continue;
    const share = days.size / starts.get(source)!.size;
    if (days.size < 3 || share < 0.45 || Math.min(...days.keys()) >= 14) continue;
    const strength = [...days.values()].reduce((a, b) => a + b, 0) / starts.get(source)!.size;
    outbound.set(source, strength);
    inbound.set(target, Math.max(inbound.get(target) ?? 0, strength));
  }
  const weights = new Map<string, number>();
  for (const key of new Set([...inbound.keys(), ...outbound.keys()])) {
    const delta = (inbound.get(key) ?? 0) - (outbound.get(key) ?? 0);
    weights.set(key, 1 + (delta < 0 ? 0.65 : 1) * delta);
  }
  return weights;
}

type VisitRecord = { item: chrome.history.HistoryItem; details: Detail[] };

export function cleanVisits(records: VisitRecord[], windows: Window[]) {
  const visits: Visit[] = [];
  for (const { item, details } of records) {
    const raw = webUrl(item.url);
    if (!raw) continue;
    const url = recommendationUrl(raw);
    const site = siteOf(url);
    const { key } = destination(url, '');
    // A tab can navigate back to itself for days. Resolve references before
    // slicing by hour: the preceding event may be outside today's window.
    const ids = new Set(details.map(d => d.visitId));
    for (const detail of details) {
      const time = detail.visitTime;
      if (!time || detail.isLocal === false || ['auto_subframe', 'manual_subframe'].includes(detail.transition)) continue;
      if (detail.referringVisitId && detail.referringVisitId !== '0' && ids.has(detail.referringVisitId)
        && (detail.transition === 'link' || detail.transition === 'reload')) continue;
      const age = windows.findIndex(w => time >= w.startTime && time < w.endTime);
      if (age >= 0) visits.push({ item, url, key, site, age, time, detail });
    }
  }
  visits.sort((a, b) => a.time - b.time || Number(a.detail.visitId) - Number(b.detail.visitId));
  const excluded = automation(visits);
  return { clean: visits.filter(v => !excluded.has(v)), filtered: excluded.size };
}

export function analyzeVisits(records: VisitRecord[], windows: Window[], otherTimes = new Map<string, number[]>()) {
  const { clean, filtered } = cleanVisits(records, windows);
  const days: chrome.history.HistoryItem[][] = windows.map(() => []);
  const seen = windows.map(() => new Set<string>());
  for (let i = clean.length - 1; i >= 0; i--) {
    const v = clean[i];
    if (seen[v.age].has(v.url)) continue;
    seen[v.age].add(v.url);
    days[v.age].push({ ...v.item, lastVisitTime: v.time });
  }
  return { days, weights: destinationWeights(clean, otherTimes), filtered };
}

// Bound extension API traffic. Only repeated destinations need
// detailed history. A prolific host must not crowd out the rest of the shortlist.
export async function readBehavior(now: Date, active: () => boolean) {
  const { windows } = timeWindows(now);
  let partial = false;
  const hits = new Map<string, { days: Set<number>; urls: Map<string, chrome.history.HistoryItem> }>();
  const records: { item: chrome.history.HistoryItem; details: Detail[] }[] = [];
  const batch = async <T>(items: T[], fn: (item: T, index: number) => Promise<void>) => {
    let cursor = 0;
    await Promise.all(Array.from({ length: 8 }, async () => {
      while (active() && cursor < items.length) {
        const index = cursor++;
        try { await fn(items[index], index); } catch { partial = true; }
      }
    }));
  };
  await batch(windows, async (window, age) => {
    const items = await chrome.history.search({ text: '', ...window, maxResults: 10000 });
    for (const item of items) {
      const raw = webUrl(item.url);
      if (!raw) continue;
      const key = recommendationUrl(raw);
      if (!hits.has(key)) hits.set(key, { days: new Set(), urls: new Map() });
      const hit = hits.get(key)!;
      hit.days.add(age);
      hit.urls.set(raw, item);
    }
  });
  const eligible = new Set([...hits].filter(([, hit]) => hasRecentReturns(hit.days)).map(([key]) => key));
  const candidates = [...hits].filter(([, hit]) => hit.days.size >= 2)
    // Keep older traffic for automation and navigation analysis, but give
    // plausible recommendations first access to the limited detail budget.
    .sort((a, b) => Number(eligible.has(b[0])) - Number(eligible.has(a[0]))
      || b[1].days.size - a[1].days.size || Math.min(...a[1].days) - Math.min(...b[1].days)
      || a[0].localeCompare(b[0]));
  const selected = [...by(candidates, ([key]) => siteOf(key)).values()]
    .flatMap(group => group.slice(0, 40).map((entry, rank) => ({ entry, rank })))
    .sort((a, b) => a.rank - b.rank).flatMap(({ entry }) => [...entry[1].urls.values()]).slice(0, 240);
  // A one-off article can sit between two regular pages. Its known timestamp
  // may disprove adjacency, but never serves as positive evidence for a visit.
  const selectedUrls = new Set(selected.map(item => item.url));
  const otherTimes = new Map<string, number[]>();
  for (const [key, hit] of hits) {
    for (const item of hit.urls.values()) {
      const time = item.lastVisitTime;
      if (!time || selectedUrls.has(item.url) || !windows.some(w => time >= w.startTime && time < w.endTime)) continue;
      const site = siteOf(key);
      if (!otherTimes.has(site)) otherTimes.set(site, []);
      otherTimes.get(site)!.push(time);
    }
  }
  await batch(selected, async item => {
    const details = await chrome.history.getVisits({ url: item.url! });
    records.push({ item, details });
  });
  return { ...analyzeVisits(records, windows, otherTimes), partial };
}
