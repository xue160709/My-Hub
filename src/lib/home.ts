import type { SearchResultItem } from '../types/search';
import type { BookmarkTag } from '../types/bookmarks';

export function webUrl(input?: string) {
  if (!input) return;
  try {
    const url = new URL(input);
    if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) return url.href;
  } catch { return; }
}

export function uniqueLinks(inputs: string[]) {
  return [...new Set(inputs.map(webUrl).filter((url): url is string => !!url))];
}

export function indexBookmarks(tree: chrome.bookmarks.BookmarkTreeNode[], tags: BookmarkTag[]) {
  const byUrl = new Map(tags.map(entry => [entry.url, entry.tags]));
  const index = new Map<string, SearchResultItem>();
  function visit(node: chrome.bookmarks.BookmarkTreeNode) {
    const url = webUrl(node.url);
    if (url && node.url) {
      const prior = index.get(url);
      index.set(url, {
        type: 'bookmark', url, title: prior?.title || node.title || url,
        tags: byUrl.get(node.url) ?? prior?.tags,
        dateAdded: Math.max(prior?.dateAdded ?? 0, node.dateAdded ?? 0),
      });
    }
    node.children?.forEach(visit);
  }
  tree.forEach(visit);
  return index;
}

export function rankResults(query: string, bookmarks: Map<string, SearchResultItem>, history: chrome.history.HistoryItem[]) {
  const text = query.trim().toLowerCase();
  const terms = text.split(/\s+/);
  const hits = new Map<string, SearchResultItem>();
  for (const item of history) {
    const url = webUrl(item.url);
    if (!url || (hits.has(url) && (hits.get(url)?.lastVisitTime ?? 0) >= (item.lastVisitTime ?? 0))) continue;
    hits.set(url, { type: 'history', url, title: item.title || url,
      visitCount: item.visitCount, lastVisitTime: item.lastVisitTime });
  }
  for (const bookmark of bookmarks.values()) {
    const haystack = [bookmark.title, bookmark.url, ...(bookmark.tags ?? [])].join(' ').toLowerCase();
    const prior = hits.get(bookmark.url);
    if (prior || terms.every(term => haystack.includes(term))) {
      hits.set(bookmark.url, { ...prior, ...bookmark });
    }
  }
  return Array.from(hits.values(), item => {
    const title = item.title.toLowerCase();
    const score = (title === text ? 100 : title.startsWith(text) ? 60 : title.includes(text) ? 40 : 0)
      + (item.tags?.some(tag => tag.toLowerCase() === text) ? 50 : 0)
      + (item.type === 'bookmark' ? 12 : 0) + Math.min(10, Math.log2(1 + (item.visitCount ?? 0)));
    return { item, score, time: item.lastVisitTime || item.dateAdded || 0 };
  }).sort((a, b) => b.score - a.score || b.time - a.time).map(hit => hit.item);
}

// Only rewrite known equivalents. Unknown query strings and hash routes can identify content.
export function recommendationUrl(raw: string) {
  const u = new URL(raw);
  if (u.href === 'https://twitter.com/') return 'https://x.com/home';
  if (u.origin === 'https://x.com' && u.pathname === '/' && !u.search && !u.hash) u.pathname = '/home';
  if (u.pathname === '/' && ['https://www.bilibili.com', 'https://message.bilibili.com'].includes(u.origin)
      && u.searchParams.has('spm_id_from')) u.searchParams.delete('spm_id_from');
  return u.href;
}

export function destination(url: string, fallback: string) {
  const { origin, pathname, hash } = new URL(url);
  if (origin === 'https://message.bilibili.com' && pathname === '/') {
    const labels: Record<string, string> = {
      '': '消息首页', '#/love': '收到的赞', '#/whisper': '私信列表',
      '#/reply': '回复我的', '#/at': '@ 我的', '#/system': '系统通知',
    };
    const label = labels[hash] || (hash.startsWith('#/whisper/mid') ? '私信会话 · ' + hash.slice(10) : hash.slice(1));
    return { key: 'group:bilibili:messages', title: 'B 站消息中心', label };
  }
  if (origin === 'https://appstoreconnect.apple.com') {
    const app = pathname.match(/^\/teams\/([^/]+)\/apps\/([^/]+)\/testflight(?:\/(.*))?$/);
    if (app) {
      const [, team, id, path = ''] = app;
      const group = path.match(/^groups\/([^/]+)(\/settings)?$/);
      const label = group ? (group[2] ? '测试组设置' : '测试组') + ' · ' + group[1].slice(0, 8)
        : path === 'macos' ? 'macOS 版本' : path === 'assets' ? '测试资源' : path || 'TestFlight 首页';
      return { key: 'group:testflight:' + team + '/' + id, title: 'TestFlight · ' + id, label };
    }
    if (/^\/business(?:\/|$)/.test(pathname)) {
      const path = pathname.slice('/business/'.length);
      return { key: 'group:apple:business', title: 'App Store Connect · 商务管理',
        label: path.startsWith('atb/') ? '商务详情 · ' + path.slice(4, 12) : path || '商务首页' };
    }
  }
  return { key: url, title: fallback, label: fallback };
}

type Activity = { days: Set<number>; lastVisitTime: number };
// Ages are local calendar days, with today at zero. A short project expires
// quickly. Slower routines need two separated returns, anchored at the latest
// visit, so an isolated visit cannot revive a long-expired burst.
export function hasRecentReturns(days: Set<number>) {
  const ages = [...days].sort((a, b) => a - b);
  if (ages.length < 2 || ages[0] > 7) return false;
  if (ages[1] <= 3) return true;
  return ages.some(middle => {
    const gap = middle - ages[0];
    if (gap < 3 || gap > 14) return false;
    return ages.some(older => {
      const previous = older - middle;
      return previous >= 3 && previous <= 14 && Math.max(gap, previous) <= 2 * Math.min(gap, previous);
    });
  });
}

function score({ days }: Activity) {
  // Daily queries are newest first. Halve the weight every four days.
  let total = 0;
  for (const age of days) total += 2 ** (-age / 4);
  return total;
}
function compareActivity(a: Activity, b: Activity) {
  return score(b) - score(a) || b.lastVisitTime - a.lastVisitTime;
}

export function frequentPages(days: chrome.history.HistoryItem[][], bookmarks: Map<string, SearchResultItem>,
  hidden: string[] = [], weights = new Map<string, number>()) {
  const blocked = new Set(hidden.map(key => webUrl(key) ? recommendationUrl(key) : key));
  const saved = new Map<string, SearchResultItem>();
  for (const [url, bookmark] of bookmarks) {
    const key = recommendationUrl(url);
    if (!saved.has(key) || key === url) saved.set(key, bookmark);
  }
  type Page = Activity & { url: string; title: string; isBookmark: boolean; tags?: string[] };
  const pages = new Map<string, Page>();
  days.forEach((items, age) => {
    for (const item of items) {
      const raw = webUrl(item.url);
      if (!raw) continue;
      const url = recommendationUrl(raw);
      if (blocked.has(url)) continue;
      let page = pages.get(url);
      if (!page) {
        const bookmark = saved.get(url);
        page = { url, title: bookmark?.title || item.title || url, tags: bookmark?.tags,
          isBookmark: !!bookmark, days: new Set(), lastVisitTime: 0 };
        pages.set(url, page);
      }
      page.days.add(age);
      page.lastVisitTime = Math.max(page.lastVisitTime, item.lastVisitTime ?? 0);
    }
  });

  const groups = new Map<string, Activity & { key: string; title: string; members: Page[] }>();
  for (const page of pages.values()) {
    if (!hasRecentReturns(page.days)) continue;
    const { key, title, label } = destination(page.url, page.title);
    if (blocked.has(key)) continue;
    let group = groups.get(key);
    if (!group) {
      group = { key, title, days: new Set(), members: [], lastVisitTime: 0 };
      groups.set(key, group);
    }
    group.members.push({ ...page, title: label });
    page.days.forEach(day => group.days.add(day));
    group.lastVisitTime = Math.max(group.lastVisitTime, page.lastVisitTime);
  }

  // Prefer two results per host in the first twelve, then backfill without losing links.
  const slots = new Map<string, number>();
  const priority = (group: Activity & { key: string }) => score(group) * (weights.get(group.key) ?? 1);
  const ranked = [...groups.values()].sort((a, b) => priority(b) - priority(a) || b.lastVisitTime - a.lastVisitTime);
  const first: typeof ranked = [], rest: typeof ranked = [];
  for (const group of ranked) {
    const host = new URL(group.members[0].url).host;
    const count = slots.get(host) ?? 0;
    if (first.length < 12 && count < 2) {
      first.push(group);
      slots.set(host, count + 1);
    } else rest.push(group);
  }
  return first.concat(rest).map(group => {
    const members = group.members.sort(compareActivity);
    const main = members[0];
    const singleSection = members.length === 1 && group.key !== main.url;
    return { url: main.url, recommendationKey: group.key,
      title: singleSection ? group.title + ' · ' + main.title : group.title,
      lastVisitTime: group.lastVisitTime, visitsInWindow: group.days.size,
      isBookmark: main.isBookmark, tags: main.tags,
      subpages: members.length === 1 ? undefined : members.map(p => ({
        url: p.url, title: p.title, visitsInWindow: p.days.size,
      })) };
  });
}
