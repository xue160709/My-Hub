import { useEffect, useMemo, useState } from 'react';
import { rankResults } from '../lib/home';
import type { SearchResultItem } from '../types/search';

export function useGlobalSearch(input: string, bookmarks: Map<string, SearchResultItem>) {
  const query = input.trim();
  const [response, setResponse] = useState<{ query: string; items: chrome.history.HistoryItem[]; failed: boolean }>();
  useEffect(() => {
    if (!query) {
      setResponse(undefined);
      return;
    }
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const items = await chrome.history.search({ text: query, startTime: 0, maxResults: 1000 });
        if (active) setResponse({ query, items, failed: false });
      } catch {
        if (active) setResponse({ query, items: [], failed: true });
      }
    }, 200);
    return () => { active = false; clearTimeout(timer); };
  }, [query]);
  const current = response?.query === query ? response : undefined;
  const results = useMemo(() => query ? rankResults(query, bookmarks, current?.items ?? []) : [],
    [query, bookmarks, current]);
  return { results, loading: !!query && !current, failed: current?.failed, limited: current?.items.length === 1000 };
}
