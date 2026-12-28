import { addDays, eachDayOfInterval, endOfMonth, format, parseISO, startOfDay, subDays } from 'date-fns';
import { cleanVisits } from './behavior';
import { webUrl } from './home';
import type { EnhancedBookmark } from '../types/bookmarks';

export const dayKey = (date: Date | number) => format(date, 'yyyy-MM-dd');
export type Page = { url: string; title: string };
export type Saved = Page & { node: EnhancedBookmark; folder: string };
export type Day = { date: string; pages: Page[]; limited: boolean };

export function savedPages(tree: EnhancedBookmark[]) {
  const pages: Saved[] = [];
  function walk(nodes: EnhancedBookmark[], path: string[]) {
    for (const node of nodes) {
      const url = webUrl(node.url);
      if (url) pages.push({ url, title: node.title || url, node, folder: path.join(' / ') });
      if (node.children) walk(node.children, [...path, node.title]);
    }
  }
  walk(tree, []);
  return pages;
}

export function duplicateGroups(pages: Saved[]) {
  const groups = new Map<string, Saved[]>();
  for (const page of pages) {
    if (!groups.has(page.url)) groups.set(page.url, []);
    groups.get(page.url)!.push(page);
  }
  return [...groups.values()].filter(group => group.length > 1).sort((a, b) => b.length - a.length);
}

// Missing history is not proof that a bookmark was never used. Only flag a full
// window without evidence, and respect the browser's separate bookmark use date.
export function inactivePages(pages: Saved[], period: { cutoff: number; urls: Set<string>; limited: boolean }) {
  if (period.limited) return [];
  const { cutoff } = period;
  const recent = new Set(period.urls);
  for (const { url, node } of pages) if ((node.dateLastUsed ?? 0) >= cutoff) recent.add(url);
  return pages.filter(({ node, url }) => node.dateAdded && node.dateAdded < cutoff && !recent.has(url))
    .sort((a, b) => (a.node.dateLastUsed || a.node.dateAdded!) - (b.node.dateLastUsed || b.node.dateAdded!));
}

export function rediscover(pages: Saved[], cutoff: number, previous: string[] = [], random = Math.random, kept: string[] = []) {
  const old = new Map<string, Saved>();
  for (const page of pages) {
    const added = page.node.dateAdded;
    const prior = old.get(page.url);
    if (added ? added < cutoff && added < (prior?.node.dateAdded ?? Infinity) : !prior && cutoff === Infinity) {
      old.set(page.url, page);
    }
  }
  const pool = [...old.values()];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  // Prefer unseen links even if the pool is too small for two disjoint draws.
  const priority = (page: Saved) => {
    const index = kept.indexOf(page.node.id);
    return index >= 0 ? index : kept.length + Number(previous.includes(page.url));
  };
  pool.sort((a, b) => priority(a) - priority(b));
  return { total: pool.length, picks: pool.slice(0, 6) };
}

export function frequentUnlisted(days: Day[], saved: Set<string>) {
  const hits = new Map<string, Page & { days: number; last: string }>();
  for (const day of days) {
    for (const page of day.pages) {
      if (saved.has(page.url)) continue;
      const prior = hits.get(page.url);
      hits.set(page.url, { ...page, days: (prior?.days ?? 0) + 1, last: day.date });
    }
  }
  return [...hits.values()].filter(hit => hit.days >= 3)
    .sort((a, b) => b.days - a.days || b.last.localeCompare(a.last) || a.title.localeCompare(b.title));
}

export function rankSites(days: Day[]) {
  const sites = new Map<string, Set<string>>();
  for (const day of days) {
    for (const { url } of day.pages) {
      const host = new URL(url).host;
      if (!sites.has(host)) sites.set(host, new Set());
      sites.get(host)!.add(url);
    }
  }
  return [...sites].map(([host, urls]) => ({ host, count: urls.size }))
    .sort((a, b) => b.count - a.count || a.host.localeCompare(b.host));
}

export function recentDays(now: Date, count: number) {
  return eachDayOfInterval({ start: subDays(now, count - 1), end: now });
}

export function monthDays(month: string, now = new Date()) {
  const start = parseISO(month + '-01');
  return eachDayOfInterval({ start, end: Math.min(+endOfMonth(start), +now) });
}

// Daily searches count distinct web pages. HistoryItem.visitCount spans the
// browser's entire retained history, even when the search is date constrained.
const MAX_RESULTS = 10000;
function searchRange(startTime: number, endTime: number) {
  return chrome.history.search({ text: '', startTime, endTime, maxResults: MAX_RESULTS });
}

// For inactivity only the presence of a URL matters. Request the whole range
// once, splitting saturated ranges until the local day boundary.
export async function readRecentUrls(key: string, signal: AbortSignal) {
  const [today, count] = key.split('/');
  const dates = recentDays(parseISO(today), Number(count));
  const urls = new Set<string>();
  let limited = false;
  async function scan(start: number, end: number): Promise<void> {
    if (signal.aborted || limited) return;
    const rows = await searchRange(+dates[start], +addDays(dates[end - 1], 1));
    if (rows.length >= MAX_RESULTS) {
      if (end - start === 1) { limited = true; return; }
      const mid = Math.floor((start + end) / 2);
      await scan(start, mid);
      await scan(mid, end);
      return;
    }
    for (const row of rows) {
      const url = webUrl(row.url);
      if (url) urls.add(url);
    }
  }
  await scan(0, dates.length);
  return { cutoff: +dates[0], urls, limited };
}

export async function readDay(date: Date): Promise<Day> {
  const start = startOfDay(date);
  const rows = await searchRange(+start, +addDays(start, 1));
  const pages = new Map<string, Page>();
  for (const row of rows) {
    const url = webUrl(row.url);
    if (url && !pages.has(url)) pages.set(url, { url, title: row.title || url });
  }
  return { date: dayKey(date), pages: [...pages.values()], limited: rows.length >= MAX_RESULTS };
}

async function parallel<T, R>(items: T[], signal: AbortSignal, read: (item: T) => Promise<R>) {
  let cursor = 0;
  const result: R[] = [];
  let failed = false;
  async function worker() {
    while (cursor < items.length && !failed && !signal.aborted) {
      const index = cursor++;
      try { result[index] = await read(items[index]); }
      catch (error) { failed = true; throw error; }
    }
  }
  await Promise.all(Array.from({ length: Math.min(6, items.length) }, worker));
  return result;
}

export function readDays(dates: Date[], signal: AbortSignal) {
  return parallel(dates, signal, readDay);
}

// Only inspect details for repeat candidates. Use the same automation filter
// as the home page, but retain exact URLs (including hash routes) for bookmarks.
export async function readFrequentDays(today: string, signal: AbortSignal) {
  const dates = recentDays(parseISO(today), 30);
  const days = await readDays(dates, signal);
  signal.throwIfAborted();
  const candidates = frequentUnlisted(days, new Set());
  const records = await parallel(candidates, signal, async ({ url, title }) => ({
    item: { url, title, id: url }, details: await chrome.history.getVisits({ url }),
  }));
  signal.throwIfAborted();
  const windows = dates.map(d => ({ startTime: +d, endTime: +addDays(d, 1) }));
  const { clean } = cleanVisits(records, windows);
  const active = dates.map(() => new Set<string>());
  for (const v of clean) active[v.age].add(v.item.url!);
  return days.map((day, i) => ({ ...day, pages: day.pages.filter(p => active[i].has(p.url)) }));
}

type Detail = chrome.history.VisitItem & { isLocal?: boolean };
function visibleVisit(detail: Detail): detail is Detail & { visitTime: number } {
  return !!detail.visitTime && detail.isLocal !== false && !['auto_subframe', 'manual_subframe'].includes(detail.transition);
}

export function visitStats(visits: Detail[], now: Date) {
  const times = visits.filter(visibleVisit).map(v => v.visitTime).filter(t => t <= +now).sort((a, b) => b - a);
  const counts = new Map(recentDays(now, 30).map(date => [dayKey(date), 0]));
  for (const time of times) {
    const date = dayKey(time);
    if (counts.has(date)) counts.set(date, counts.get(date)! + 1);
  }
  return { times, trend: [...counts].map(([date, count]) => ({ date, count })) };
}

export type Step = Page & { time: number; id: string; from?: string };
export type Journey = { steps: Step[]; linked: boolean };
const GAP = 15 * 60_000;

// Keep branches with their recorded parent, even with interleaved tabs.
// Only pool isolated events by proximity. Never invent a referrer.
export function journeys(steps: Step[]): Journey[] {
  const byId = new Map<string, Journey>();
  const groups: Journey[] = [];
  for (const step of [...steps].sort((a, b) => a.time - b.time || Number(a.id) - Number(b.id))) {
    const parent = step.from && step.from !== '0' ? byId.get(step.from) : undefined;
    const group = parent ?? { steps: [], linked: false };
    if (!parent) groups.push(group);
    group.steps.push(step);
    if (parent) group.linked = true;
    byId.set(step.id, group);
  }
  const result: Journey[] = [];
  for (const group of groups) {
    const prev = result.at(-1);
    if (prev && !prev.linked && !group.linked && group.steps[0].time - prev.steps.at(-1)!.time <= GAP) {
      prev.steps.push(group.steps[0]);
    } else result.push(group);
  }
  return result.sort((a, b) => b.steps.at(-1)!.time - a.steps.at(-1)!.time);
}

export async function readJourneys(date: string, signal: AbortSignal) {
  const start = parseISO(date);
  const end = +addDays(start, 1);
  const day = await readDay(start);
  let partial = day.limited;
  let errors = 0;
  const records = await parallel(day.pages, signal, async page => {
    try {
      const visits = await chrome.history.getVisits({ url: page.url });
      return visits.filter(visibleVisit).filter(v => v.visitTime >= +start && v.visitTime < end)
        .map(v => ({ ...page, time: v.visitTime, id: v.visitId, from: v.referringVisitId }));
    } catch {
      partial = true;
      errors++;
      return [];
    }
  });
  if (errors && errors === day.pages.length) throw new Error('无法读取访问详情');
  return { items: journeys(records.flat()), partial };
}
