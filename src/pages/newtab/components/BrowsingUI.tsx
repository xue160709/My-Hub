import { useState } from 'react';
import { format, parseISO } from 'date-fns';
import { Modal } from '../../../components/Modal';
import { Icon } from '../../../components/Icon';
import { visitStats, type Page } from '../../../lib/browsing';
import { useHistoryRead } from '../hooks/useHistoryRead';
import './browsing.css';

export function ViewSwitch<T extends string>({ label, options, value, onChange }: {
  label: string; options: Record<T, string>; value: T; onChange: (view: T) => void;
}) {
  return <div className="view-switch" role="group" aria-label={label}>
    {(Object.keys(options) as T[]).map(id => <button key={id} aria-pressed={value === id}
      onClick={() => onChange(id)}>{options[id]}</button>)}
  </div>;
}

export function ReadStatus({ error, retry }: { error?: boolean; retry: () => void }) {
  return error ? <p className="browse-empty" role="alert">无法读取浏览记录，请检查历史权限。<button className="underline" onClick={retry}>重试</button></p>
    : <p className="browse-empty" role="status">正在读取浏览记录…</p>;
}

export function PageLink({ page, subtitle }: { page: Page; subtitle?: string }) {
  return <a className="browse-link" href={page.url} target="_blank" rel="noopener noreferrer" title={page.url}>
    <strong>{page.title}</strong>
    <span>{subtitle || new URL(page.url).host}</span>
  </a>;
}

async function readStats(url: string) {
  return visitStats(await chrome.history.getVisits({ url }), new Date());
}

export function VisitDetails({ page, close }: { page: Page; close: () => void }) {
  const { data, ...status } = useHistoryRead(page.url, readStats);
  const [limit, setLimit] = useState(10);
  const max = Math.max(1, ...(data?.trend.map(day => day.count) ?? []));
  return <Modal isOpen title="访问统计" widthClass="max-w-xl" onClose={close}>
    <PageLink page={page} subtitle={page.url} />
    {!data ? <ReadStatus {...status} /> : !data.times.length ? <p className="browse-empty">浏览器中没有这个网址的本机访问记录。</p> :
      <>
        <div className="visit-summary">
          <div>可查访问<strong>{data.times.length} 次</strong></div>
          <div>近 30 天<strong>{data.trend.reduce((sum, day) => sum + day.count, 0)} 次</strong></div>
          <div>最近访问<strong>{format(data.times[0], 'yyyy-MM-dd HH:mm')}</strong></div>
        </div>
        <h4 className="font-semibold">近 30 天访问趋势</h4>
        <p className="text-xs text-secondary mt-1">按网址统计本机可查记录，包括收藏前的访问和刷新。</p>
        <div className="visit-trend">
          {data.trend.map(({ date, count }) => <div key={date} title={date + ' · ' + count + ' 次'}>
            <span className="sr-only">{date}，{count} 次</span>
            <i style={{ height: Math.max(3, count / max * 100) + '%' }} data-empty={!count} />
          </div>)}
        </div>
        <div className="flex justify-between text-secondary text-xs">
          {data.trend.filter((_, i) => [0, 9, 19, 29].includes(i)).map(day =>
            <span key={day.date}>{format(parseISO(day.date), 'M/d')}</span>)}
        </div>
        <h4 className="font-semibold mt-6 mb-2">本机访问记录</h4>
        <ol className="visit-times">{data.times.slice(0, limit).map((time, i) =>
          <li key={i}>{format(time, 'yyyy-MM-dd HH:mm:ss')}</li>)}</ol>
        {limit < data.times.length && <button className="browse-action mt-3" onClick={() => setLimit(limit + 30)}>更多记录</button>}
      </>}
  </Modal>;
}

export function StatsButton({ page, open }: { page: Page; open: (page: Page) => void }) {
  return <button aria-haspopup="dialog" aria-label={'访问统计 · ' + page.title} className="stats-button" onClick={() => open(page)}>
    <Icon name="history" size={14} />访问统计
  </button>;
}
