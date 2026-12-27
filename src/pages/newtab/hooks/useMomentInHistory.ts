import { useEffect, useMemo, useState } from 'react';
import { getAllBookmarkTags } from '../../../db/indexedDB';
import { frequentPages, indexBookmarks } from '../../../lib/home';

export function useMomentInHistory() {
  const [bookmarks, setBookmarks] = useState<ReturnType<typeof indexBookmarks>>(new Map());
  const [days, setDays] = useState<chrome.history.HistoryItem[][]>([]);
  const [warning, setWarning] = useState('');
  const [timeRange, setTimeRange] = useState('');
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const refresh = () => setRevision(n => n + 1);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const reload = () => { clearTimeout(timer); timer = setTimeout(refresh, 200); };
    const events = [chrome.bookmarks.onCreated, chrome.bookmarks.onChanged, chrome.bookmarks.onRemoved];
    events.forEach(event => event.addListener(reload));
    Promise.all([chrome.bookmarks.getTree(), getAllBookmarkTags()]).then(([tree, tags]) => {
      if (active) setBookmarks(indexBookmarks(tree, tags));
    }).catch(() => { if (active) setWarning('书签暂时无法加载。'); });
    return () => {
      active = false;
      clearTimeout(timer);
      events.forEach(event => event.removeListener(reload));
    };
  }, [revision]);

  useEffect(() => {
    let active = true;
    const now = new Date();
    const first = Math.max(0, now.getHours() - 1);
    const end = Math.min(24, now.getHours() + 2);
    setTimeRange('(' + first + ':00 – ' + end + ':00)');
    const queries = Array.from({ length: 14 }, (_, i) => {
      const date = new Date(now);
      date.setDate(now.getDate() - i);
      const startTime = date.setHours(first, 0, 0, 0);
      const endTime = Math.min(now.getTime(), date.setHours(end, 0, 0, 0));
      return chrome.history.search({ text: '', startTime, endTime, maxResults: 10000 });
    });
    Promise.allSettled(queries).then(results => {
      if (!active) return;
      if (results.some(r => r.status === 'rejected')) setWarning('部分历史记录暂时无法加载。');
      setDays(results.map(r => r.status === 'fulfilled' ? r.value : []));
      setLoading(false);
    });
    return () => { active = false; };
  }, []);

  const recommendations = useMemo(() => frequentPages(days, bookmarks), [days, bookmarks]);
  return { recommendations, timeRange, bookmarks, refresh, warning, loading };
}
