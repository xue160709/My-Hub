import { useEffect, useState } from 'react';
import { dayKey } from '../../../lib/browsing';
import { addDays, startOfDay } from 'date-fns';

export function useToday() {
  const [today, setToday] = useState(() => dayKey(new Date()));
  useEffect(() => {
    const next = +addDays(startOfDay(new Date()), 1);
    const timer = setTimeout(() => setToday(dayKey(new Date())), next - Date.now() + 50);
    return () => clearTimeout(timer);
  }, [today]);
  return today;
}

// Only keep the current view in memory. A deleted history entry must disappear
// without waiting for a reload, even when a previous read is still in flight.
export function useHistoryRead<T>(key: string, read: (key: string, signal: AbortSignal) => Promise<T>) {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ key: string; revision: number; data?: T; error?: boolean }>();
  const retry = () => setRevision(n => n + 1);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    read(key, signal).then(
      data => { if (!signal.aborted) setResult({ key, revision, data }); },
      () => { if (!signal.aborted) setResult({ key, revision, error: true }); },
    );
    let dirty = false;
    const onVisited = () => { dirty = true; };
    const refresh = () => { if (dirty && !document.hidden) retry(); };
    chrome.history.onVisitRemoved.addListener(retry);
    chrome.history.onVisited.addListener(onVisited);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      controller.abort();
      chrome.history.onVisitRemoved.removeListener(retry);
      chrome.history.onVisited.removeListener(onVisited);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [key, revision, read]);
  const current = result?.key === key && result.revision === revision ? result : undefined;
  return { data: current?.data, error: current?.error, retry };
}
