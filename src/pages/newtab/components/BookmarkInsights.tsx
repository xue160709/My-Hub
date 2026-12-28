import { useMemo, useState } from 'react';
import { parseISO, subDays } from 'date-fns';
import { Modal } from '../../../components/Modal';
import { Icon } from '../../../components/Icon';
import {
  dayKey, duplicateGroups, frequentUnlisted, inactivePages, readFrequentDays, readRecentUrls, rediscover,
  savedPages, type Page, type Saved,
} from '../../../lib/browsing';
import type { EnhancedBookmark } from '../../../types/bookmarks';
import { useHistoryRead, useToday } from '../hooks/useHistoryRead';
import { PageLink, ReadStatus, StatsButton } from './BrowsingUI';
import AddBookmarkForm from './AddBookmarkForm';
import { duplicatePlan, removeChecked, removeCopies } from '../../../lib/bookmarkRemoval';
import { ItemCard } from './ItemCard';

export const bookmarkViews = { library: '我的书签', frequent: '隐形书签', check: '书签体检', past: '书签考古' };
type Props = {
  pages: Saved[];
  inspect: (page: Page) => void;
};

function Unlisted({ pages, inspect }: Props) {
  const { data, ...status } = useHistoryRead(useToday(), readFrequentDays);
  const [adding, setAdding] = useState<Page>();
  const [limit, setLimit] = useState(30);
  const hits = useMemo(() => frequentUnlisted(data ?? [], new Set(pages.map(p => p.url))), [data, pages]);
  return <>
    <div className="browse-heading">
      <div><h2>常去但还没收藏{data && <small>{hits.length} 个网页</small>}</h2>
        <p>近 30 天在本机访问过至少 3 天。每天只算一次，过滤疑似自动刷新。</p></div>
    </div>
    {!data ? <ReadStatus {...status} /> : <>
      {data.some(day => day.limited) && <p role="status">部分日期达到读取上限，访问天数可能偏少。</p>}
      {!hits.length ? <p className="browse-empty">暂时没有符合条件的网页。</p> :
        <div className="browse-panel">
          {hits.slice(0, limit).map(hit => <div key={hit.url} className="browse-row">
            <div className="freq-days">{hit.days}<span> 天</span></div>
            <PageLink page={hit} subtitle={new URL(hit.url).host + ' · 最近 ' + hit.last} />
            <div className="browse-actions">
              <StatsButton page={hit} open={inspect} />
              <button className="browse-action" onClick={() => setAdding(hit)}><Icon name="bookmark_add" size={16} />添加书签</button>
            </div>
          </div>)}
        </div>}
      {limit < hits.length && <button className="secondary-btn mt-4" onClick={() => setLimit(limit + 30)}>显示更多网页</button>}
    </>}
    {adding && <Modal isOpen title="添加书签" onClose={() => setAdding(undefined)}>
      <AddBookmarkForm initialTitle={adding.title} initialUrl={adding.url} onSuccess={() => setAdding(undefined)} />
    </Modal>}
  </>;
}

function DeleteOne({ target, duplicate, close, deleted }: {
  target: Saved; duplicate?: boolean; close: () => void; deleted?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function remove() {
    setBusy(true);
    try {
      if (duplicate && !(await chrome.bookmarks.search({ url: target.url })).some(n => n.id !== target.node.id && n.url === target.node.url))
        throw new Error('已没有其他副本');
      await removeChecked(target);
      deleted?.();
      close();
    } catch { setFailed(true); setBusy(false); }
  }
  return (
    <Modal isOpen title="删除这条书签？" onClose={() => { if (!busy) close(); }}>
      <PageLink page={target} subtitle={target.url} />
      <p className="my-4">只删除「{target.folder}」中的这一条，无法撤销。</p>
      {failed && <p role="alert" className="text-red-700">未能删除，书签可能已变化或受保护。请关闭后重新核对。</p>}
      <div className="flex justify-end gap-3">
        <button className="secondary-btn" disabled={busy} onClick={() => close()}>取消</button>
        <button className="rounded-full bg-red-700 px-4 py-2 text-white" disabled={busy || failed}
          onClick={() => remove()}>确认删除</button>
      </div>
    </Modal>
  );
}

function Past({ pages, inspect }: Props) {
  const today = useToday();
  const [age, setAge] = useState(30);
  const cutoff = age ? +subDays(parseISO(today), age - 1) : Infinity;
  const [previous, setPrevious] = useState<string[]>([]);
  const [target, setTarget] = useState<Saved>();
  const [kept, setKept] = useState<string[]>([]);
  const draw = useMemo(() => rediscover(pages, cutoff, previous, Math.random, kept), [pages, cutoff, previous, kept]);
  function changeAge(value: number) {
    setAge(value);
    setKept([]);
    setPrevious([]);
  }
  return <>
    <div className="browse-heading">
      <div><h2>重温旧收藏<small>共 {draw.total} 个网页</small></h2><p>从所有文件夹随机抽取，重复的网址只出现一次。</p></div>
      <div className="browse-actions">
        <select className="browse-action" aria-label="收藏时间" value={age} onChange={e => changeAge(Number(e.target.value))}>
          <option value={30}>30 天前收藏</option><option value={90}>90 天前收藏</option>
          <option value={365}>一年前收藏</option><option value={0}>全部时间</option>
        </select>
        <button className="primary-btn" disabled={draw.total <= draw.picks.length}
          onClick={() => { setKept([]); setPrevious(draw.picks.map(p => p.url)); }}>换一批</button>
      </div>
    </div>
    {!draw.picks.length ? <p className="browse-empty">这段时间没有可重温的书签。{age > 0 &&
      <button className="underline" onClick={() => changeAge(0)}>从全部时间抽取</button>}</p> :
      <div className="hub-grid past-grid">
        {draw.picks.map(page => <ItemCard key={page.url} href={page.url} title={page.title}
          hostname={new URL(page.url).host} tags={page.node.tags?.slice(0, 3)} device={page.folder}
          timeLabel={page.node.dateAdded ? dayKey(page.node.dateAdded) + ' 收藏' : '收藏时间未知'}
          footer={<div className="past-actions">
            <StatsButton page={page} open={inspect} />
            {!page.node.unmodifiable && <button className="past-delete" aria-label={'删除书签 · ' + page.title}
              onClick={() => setTarget(page)}><Icon name="delete" size={14} />删除</button>}
          </div>} />)}
      </div>}
    {target && <DeleteOne target={target} close={() => setTarget(undefined)} deleted={() => {
      setKept(draw.picks.filter(p => p !== target).map(p => p.node.id));
      setPrevious([target.url]);
    }} />}
  </>;
}

function DeleteCopies({ plan, close, done }: {
  plan: ReturnType<typeof duplicatePlan>; close: () => void; done: (message: string) => void;
}) {
  const [progress, setProgress] = useState<number>();
  const busy = progress !== undefined;
  const total = plan.reduce((n, group) => n + group.remove.length, 0);
  async function confirm() {
    setProgress(0);
    const { removed, skipped } = await removeCopies(plan, setProgress);
    done('已删除 ' + removed + ' 条重复书签。' + (skipped ? '另有 ' + skipped + ' 条已变化或无法删除，请重新核对。' : ''));
  }
  return <Modal isOpen title="删除重复书签？" onClose={() => { if (!busy) close(); }} widthClass="max-w-xl">
    <p>将处理全部 {plan.length} 组，每组保留最新收藏的一份，共删除 <strong>{total}</strong> 条。包括尚未展开的分组，删除后无法撤销。</p>
    <details className="my-4">
      <summary className="cursor-pointer">核对保留和删除的书签</summary>
      <div className="max-h-[36vh] overflow-auto">
        {plan.map(({ keep, remove }) => <div key={keep.node.id} className="border-b border-gray-200 py-3 text-sm">
          <strong>{keep.url}</strong>
          {[keep, ...remove].map(p => <p key={p.node.id} className="mt-1">
            <span className={p === keep ? 'text-green-800' : 'text-red-700'}>{p === keep ? '保留' : '删除'}</span>
            {' · '}{p.folder} · {p.title} {p.node.dateAdded && dayKey(p.node.dateAdded)}
          </p>)}
        </div>)}
      </div>
    </details>
    <div className="flex justify-end gap-3">
      <button className="secondary-btn" disabled={busy} onClick={close}>取消</button>
      <button className="rounded-full bg-red-700 px-4 py-2 text-white" disabled={busy} onClick={confirm}>
        {busy ? '正在处理 ' + progress + ' / ' + total : '确认删除 ' + total + ' 条'}
      </button>
    </div>
  </Modal>;
}

function Checkup({ pages, inspect, edit }: Props & { edit: (node: EnhancedBookmark) => void }) {
  const [inactive, setInactive] = useState(false);
  const groups = useMemo(() => duplicateGroups(pages), [pages]);
  const [limit, setLimit] = useState(20);
  const [target, setTarget] = useState<Saved>();
  const [pending, setPending] = useState<ReturnType<typeof duplicatePlan>>();
  const [report, setReport] = useState('');
  const plan = useMemo(() => duplicatePlan(groups), [groups]);
  function row(page: Saved) {
    const { node, folder } = page;
    return <div key={node.id} className="browse-row">
      <PageLink page={page} subtitle={[folder, node.dateAdded && dayKey(node.dateAdded) + ' 收藏',
        node.dateLastUsed && dayKey(node.dateLastUsed) + ' 使用'].filter(Boolean).join(' · ')} />
      <div className="browse-actions">
        <StatsButton page={page} open={inspect} />
        {!node.unmodifiable && <>
          <button className="browse-action" onClick={() => edit(node)}>编辑</button>
          <button className="browse-action" onClick={() => setTarget(page)}>删除</button>
        </>}
      </div>
    </div>;
  }

  return <>
    <div className="browse-heading">
      <div><h2>书签体检</h2><p>检查所有文件夹中的网页书签。只列出建议，由你决定是否删除。</p></div>
      <div className="browse-actions">
        <button className="browse-action" aria-pressed={!inactive} onClick={() => setInactive(false)}>重复网址 · {groups.length} 组</button>
        <button className="browse-action" aria-pressed={inactive} onClick={() => setInactive(true)}>长期未访问</button>
      </div>
    </div>
    {inactive ? <Inactive pages={pages} row={row} /> : <>
      {groups.length > 0 && <div className="dedup-tools">
        <span>每组保留最新收藏的一份。{groups.length > plan.length && '跳过含受保护书签的分组。'}</span>
        <button className="browse-action" disabled={!plan.length} onClick={() => { setReport(''); setPending(plan); }}>
          <Icon name="delete" size={16} />一键删除重复书签
        </button>
      </div>}
      {report && <p role="status" className="mb-4">{report}</p>}
      {pending && <DeleteCopies plan={pending} close={() => setPending(undefined)}
        done={message => { setReport(message); setPending(undefined); }} />}
      {!groups.length && <p className="browse-empty">没有发现重复网址。</p>}
      {groups.slice(0, limit).map(group => <section key={group[0].url} className="browse-panel">
        <h3 className="duplicate-heading"><strong>{group.length} 份</strong><span>{group[0].url}</span></h3>
        {group.map(row)}
      </section>)}
      {limit < groups.length && <button className="secondary-btn" onClick={() => setLimit(limit + 20)}>显示更多重复网址</button>}
    </>}
    {target && <DeleteOne target={target} duplicate={!inactive} close={() => setTarget(undefined)} />}
  </>;
}

function Inactive({ pages, row }: { pages: Saved[]; row: (page: Saved) => React.ReactNode }) {
  const [period, setPeriod] = useState(30);
  const { data, ...status } = useHistoryRead(useToday() + '/' + period, readRecentUrls);
  const [limit, setLimit] = useState(40);
  const hits = useMemo(() => data ? inactivePages(pages, data) : [], [pages, data]);
  return <>
    <div className="browse-note">
      <select className="browse-action" aria-label="未访问时长" value={period} onChange={e => setPeriod(Number(e.target.value))}>
        {[30, 60, 90].map(d => <option key={d} value={d}>近 {d} 天</option>)}
      </select>
      <span>仅显示此前已收藏、期间无访问或使用记录的书签。清理过历史可能影响结果。</span>
    </div>
    {!data ? <ReadStatus {...status} /> : data.limited ?
      <p className="browse-empty">部分日期达到读取上限，无法可靠判断。请缩短时间范围。</p> :
      !hits.length ? <p className="browse-empty">没有符合条件的书签。</p> : <>
        <p className="text-secondary mb-3">共 {hits.length} 条书签</p>
        <div className="browse-panel">{hits.slice(0, limit).map(row)}</div>
        {limit < hits.length && <button className="secondary-btn" onClick={() => setLimit(limit + 40)}>显示更多书签</button>}
      </>}
  </>;
}

export function BookmarkInsights({ tree, view, inspect, edit }: {
  tree: EnhancedBookmark[]; view: Exclude<keyof typeof bookmarkViews, 'library'>;
  inspect: Props['inspect']; edit: (node: EnhancedBookmark) => void;
}) {
  const pages = useMemo(() => savedPages(tree), [tree]);
  if (view === 'frequent') return <Unlisted pages={pages} inspect={inspect} />;
  if (view === 'past') return <Past pages={pages} inspect={inspect} />;
  return <Checkup pages={pages} inspect={inspect} edit={edit} />;
}
