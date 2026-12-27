import { useEffect, useMemo, useState } from 'react';
import { getAllBookmarkTags } from '../../../db/indexedDB';
import { frequentPages, indexBookmarks } from '../../../lib/home';
import { readBehavior, timeWindows } from '../../../lib/behavior';

export function useMomentInHistory(hidden: string[]) {
  const [bookmarks, setBookmarks] = useState<ReturnType<typeof indexBookmarks>>(new Map());
  const [behavior, setBehavior] = useState<Awaited<ReturnType<typeof readBehavior>>>();
  const [ready, setReady] = useState(false);
  const [warning, setWarning] = useState('');
  const [now] = useState(() => new Date());
  const timeRange = useMemo(() => timeWindows(now).label, [now]);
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
    }).catch(() => { if (active) setWarning('书签暂时无法加载。'); }).finally(() => { if (active) setReady(true); });
    return () => {
      active = false;
      clearTimeout(timer);
      events.forEach(event => event.removeListener(reload));
    };
  }, [revision]);

  useEffect(() => {
    let active = true;
    if (!ready) return;
    readBehavior(now, bookmarks, () => active).then(result => {
      if (active) setBehavior(result);
    }).catch(() => {
      if (active) setWarning('历史记录暂时无法加载。');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [ready, now, bookmarks]);

  const recommendations = useMemo(() => frequentPages(behavior?.days ?? [], bookmarks, hidden, behavior?.weights),
    [behavior, bookmarks, hidden]);
  return { recommendations, timeRange, bookmarks, refresh, loading,
    warning: warning || (behavior?.partial ? '部分历史记录暂时无法加载。' : '') };
}
