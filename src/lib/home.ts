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

// Each query covers a separate local calendar day. lastVisitTime may refer to a later visit.
export function frequentPages(days: chrome.history.HistoryItem[][], bookmarks: Map<string, SearchResultItem>) {
  const counts = new Map<string, number>();
  const latest = new Map<string, chrome.history.HistoryItem>();
  for (const day of days) {
    const seen = new Set<string>();
    for (const item of day) {
      const url = webUrl(item.url);
      if (!url || seen.has(url)) continue;
      seen.add(url);
      counts.set(url, (counts.get(url) ?? 0) + 1);
      if (!latest.has(url)) latest.set(url, item);
    }
  }
  return Array.from(latest, ([url, item]) => {
    const bookmark = bookmarks.get(url);
    return { url, title: bookmark?.title || item.title || url,
      lastVisitTime: item.lastVisitTime ?? 0, visitsInWindow: counts.get(url)!,
      isBookmark: !!bookmark, tags: bookmark?.tags };
  }).filter(item => item.isBookmark || item.visitsInWindow >= 2)
    .sort((a, b) => b.visitsInWindow - a.visitsInWindow || b.lastVisitTime - a.lastVisitTime);
}
