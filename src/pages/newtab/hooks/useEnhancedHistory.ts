import { useState, useMemo, useEffect, useCallback } from 'react';
import type { HistoryItem } from '../types';
import { formatDate } from '../utils';

const PAGE_SIZE = 50;
type Filters = { search: string; startTime: number; endTime: number };
type Result = { filters: Filters; items: HistoryItem[]; error?: string };

function prepareHistory(rows: chrome.history.HistoryItem[]): HistoryItem[] {
  const seen = new Map<string, HistoryItem>();
  for (const row of rows) {
    const { url, lastVisitTime } = row;
    if (!url || !lastVisitTime || !URL.canParse(url) || /^(chrome|chrome-extension|moz-extension|about|javascript|data):/i.test(url)) continue;
    if ((seen.get(url)?.lastVisitTime ?? 0) >= lastVisitTime) continue;
    seen.set(url, { url, title: row.title || url, visitCount: row.visitCount || 1, lastVisitTime });
  }
  return [...seen.values()].sort((a, b) => b.lastVisitTime - a.lastVisitTime);
}

export function useEnhancedHistory() {
  const [filters, setFilters] = useState<Filters>(() => ({ search: '', startTime: 0, endTime: Date.now() }));
  const [result, setResult] = useState<Result>();
  const [availableDates, setAvailableDates] = useState<string[]>([]);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  // Changing the query invalidates the old result immediately, even if the browser is still searching.
  useEffect(() => {
    let active = true;
    const search = filters.search.trim();
    const timer = setTimeout(async () => {
      try {
        const rows = await chrome.history.search({
          text: search, startTime: filters.startTime, endTime: filters.endTime, maxResults: 10000,
        });
        if (!active) return;
        const items = prepareHistory(rows);
        if (!filters.startTime && !search) {
          // The first query already contains the dates needed by the navigator.
          setAvailableDates([...new Set(items.map(item => formatDate(item.lastVisitTime)))]);
        }
        setResult({ filters, items });
      } catch {
        if (active) setResult({ filters, items: [], error: '无法读取历史记录，请检查浏览器权限。' });
      }
    }, search ? 160 : 0);
    setLimit(PAGE_SIZE);
    return () => { active = false; clearTimeout(timer); };
  }, [filters]);

  const retry = useCallback(() => setFilters(prev => ({ ...prev, endTime: prev.startTime ? prev.endTime : Date.now() })), []);
  const deleteHistory = async (urls: string[]) => {
    if (deleting || !urls.length) return;
    setDeleting(true);
    setDeleteError('');
    try {
      const results = await Promise.allSettled([...new Set(urls)].map(url => chrome.history.deleteUrl({ url })));
      const failed = results.filter(result => result.status === 'rejected').length;
      if (failed) setDeleteError('有 ' + failed + ' 个网址未能删除，请重新选择后重试。');
    } catch {
      setDeleteError('未能删除全部记录，请检查浏览器权限。');
    } finally {
      setDeleting(false);
      retry();
    }
  };

  const current = result?.filters === filters ? result : undefined;
  const historyItems = useMemo(() => current?.items.slice(0, limit) ?? [], [current, limit]);
  const loadMore = useCallback(() => setLimit(n => n + PAGE_SIZE), []);
  return {
    historyItems, hasMore: (current?.items.length ?? 0) > limit, loadMore,
    availableDates, filters, setFilters, isLoading: !current, error: current?.error,
    retry, deleting, deleteError, deleteHistory, dismissDeleteError: () => setDeleteError(''),
  };
}
