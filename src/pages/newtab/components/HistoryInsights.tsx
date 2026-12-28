import { useMemo, useState } from 'react';
import { addDays, addMonths, format, getDaysInMonth, parseISO, startOfMonth } from 'date-fns';
import { Icon } from '../../../components/Icon';
import { Modal } from '../../../components/Modal';
import { dayKey, monthDays, rankSites, readDays, readJourneys, type Journey } from '../../../lib/browsing';
import { uniqueLinks } from '../../../lib/home';
import { useHistoryRead } from '../hooks/useHistoryRead';
import type { WebCombo } from '../types';
import { PageLink, ReadStatus } from './BrowsingUI';
import WebComboForm from './WebComboForm';

export const historyViews = { list: '浏览记录', calendar: '浏览日历', journeys: '浏览旅程' };
type DateProps = {
  today: string;
  date: string;
  choose: (date: string) => void;
  show: (view: keyof typeof historyViews, date: string) => void;
};

function readCalendar(key: string, signal: AbortSignal) {
  const [month, today] = key.split('/');
  return readDays(monthDays(month, parseISO(today)), signal);
}

export function Calendar({ today, date, choose, show, initialDay }: DateProps & { initialDay: boolean }) {
  const month = date.slice(0, 7);
  const first = startOfMonth(parseISO(date));
  const { data, ...status } = useHistoryRead(month + '/' + today, readCalendar);
  const [wholeMonth, setWholeMonth] = useState(!initialDay);
  const days = data ?? [];
  const active = days.filter(day => day.pages.length).length;
  const selected = days.find(day => day.date === date);
  const sites = useMemo(() => rankSites((data ?? []).filter(day => wholeMonth || day.date === date)), [data, date, wholeMonth]);
  const max = Math.max(1, ...days.map(day => day.pages.length));
  function changeMonth(offset: number) {
    setWholeMonth(true);
    choose(dayKey(addMonths(first, offset)));
  }
  const label = format(parseISO(date), 'M 月 d 日');
  return <div className="history-insights">
    <div className="browse-heading">
      <div><h2>浏览日历</h2><p>颜色越深，当天访问的不同网页越多。点击日期查看网站排行。</p></div>
      <div className="browse-actions">
        <button className="browse-action" onClick={() => changeMonth(-1)} aria-label="上个月"><Icon name="chevron_left" size={16} /></button>
        <strong>{format(first, 'yyyy 年 M 月')}</strong>
        <button className="browse-action" disabled={month >= today.slice(0, 7)} onClick={() => changeMonth(1)} aria-label="下个月"><Icon name="chevron_right" size={16} /></button>
        <button className="browse-action" onClick={() => { choose(today); setWholeMonth(false); }}>今天</button>
      </div>
    </div>
    {!data ? <ReadStatus {...status} /> : <>
      {days.some(d => d.limited) && <p role="status">部分日期达到读取上限，网页数可能偏少。</p>}
      <div className="calendar-layout">
        <section className="browse-panel month-panel">
          <div className="calendar-caption">
            <strong>有记录的天数 · {active}</strong>
            <span className="heat-key">少{[0,1,2,3,4].map(i => <i key={i} data-heat={i} />)}多</span>
          </div>
          <div className="month-grid">
            {'一二三四五六日'.split('').map(d => <span key={d}>{d}</span>)}
            {days.map((day, i) => {
              const count = day.pages.length;
              const text = day.date + ' · ' + count + ' 个网页';
              return <button key={day.date} style={!i ? { gridColumnStart: (first.getDay() + 6) % 7 + 1 } : undefined}
                title={text} aria-label={text} data-heat={Math.ceil(4 * Math.pow(count / max, 0.8))}
                aria-pressed={!wholeMonth && day.date === date} aria-current={day.date === today ? 'date' : undefined}
                onClick={() => { choose(day.date); setWholeMonth(false); }}>
                <span>{i + 1}</span><strong>{count || '–'}</strong>
              </button>;
            })}
            {Array.from({ length: getDaysInMonth(first) - days.length }, (_, i) =>
              <button disabled key={i} aria-label={days.length + i + 1 + ' 日，尚未到来'}><span>{days.length + i + 1}</span></button>)}
          </div>
          {!wholeMonth && <div className="calendar-caption day-detail">
            <strong>{label} · {selected?.pages.length ?? 0} 个网页</strong>
            <div className="browse-actions">
              <button className="browse-action" onClick={() => show('list', date)}>当天记录</button>
              <button className="primary-btn" onClick={() => show('journeys', date)}>当天旅程</button>
            </div>
          </div>}
        </section>
        <section className="browse-panel site-panel">
          <div className="calendar-caption"><h3>网站排行</h3>
            <div className="browse-actions">
              <button className="browse-action" aria-pressed={wholeMonth} onClick={() => setWholeMonth(true)}>整月</button>
              <button className="browse-action" aria-pressed={!wholeMonth} onClick={() => setWholeMonth(false)}>{label}</button>
            </div>
          </div>
          <p className="text-secondary text-xs">按所选时段内不同网页数排名，显示前 10 名</p>
          {!sites.length ? <p className="browse-empty">这段时间没有网页记录。</p> :
            <ol>{sites.slice(0, 10).map(({ host, count }, i) =>
              <li key={host}><span>{i + 1}</span><div><p title={host}>{host}</p>
                <i style={{ width: (100 * count / sites[0].count) + '%' }} /></div><strong>{count}</strong></li>)}</ol>}
        </section>
      </div>
    </>}
  </div>;
}

function Route({ item, saved, save }: { item: Journey; saved: Set<string>; save: () => void }) {
  const { steps, linked } = item;
  const [limit, setLimit] = useState(8);
  const indexes = new Map(steps.map((s, i) => [s.id, i + 1]));
  const distinct = new Set(steps.map(s => s.url)).size;
  return <section className="browse-panel journey">
    <div className="journey-heading">
      <h3>{format(steps[0].time, 'HH:mm')}{steps.length > 1 && ' – ' + format(steps.at(-1)!.time, 'HH:mm')}</h3>
      <span className="journey-kind" data-linked={linked}>{linked ? '有跳转记录' : steps.length > 1 ? '时间相近' : '单次访问'}</span>
      <span>{distinct} 个网页</span>
      <button className="browse-action" onClick={save}><Icon name="collections_bookmark" size={16} />存为网页组合</button>
    </div>
    <ol className="journey-steps">
      {steps.slice(0, limit).map((step, i) => {
        const parent = step.from && indexes.get(step.from);
        return <li key={step.id}>
          <time>{format(step.time, 'HH:mm:ss')}</time>
          <span className="step-number">{i + 1}</span>
          <PageLink page={step} subtitle={new URL(step.url).host + (parent && linked ? ' · 来自第 ' + parent + ' 步' : '')} />
          {saved.has(step.url) && <span className="step-saved"><Icon name="bookmark" size={14} />已收藏</span>}
        </li>;
      })}
    </ol>
    {steps.length > limit && <button className="browse-action m-4" onClick={() => setLimit(limit + 30)}>展开更多（剩余 {steps.length - limit} 步）</button>}
  </section>;
}

export function Journeys({ date, today, choose, show, saved }: DateProps & { saved: Set<string> }) {
  const { data, ...status } = useHistoryRead(date, readJourneys);
  const [limit, setLimit] = useState(20);
  const [draft, setDraft] = useState<WebCombo>();
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  function saveCombo(combo: Omit<WebCombo, 'id'>) {
    try {
      const current: WebCombo[] = JSON.parse(localStorage.getItem('webCombos') || '[]');
      if (!Array.isArray(current)) throw new Error('无法读取网页组合');
      localStorage.setItem('webCombos', JSON.stringify([...current, { ...combo, id: crypto.randomUUID() }]));
      setDraft(undefined);
      setMessage('已保存「' + combo.title + '」，可以在首页打开。');
    } catch { setFailed(true); }
  }
  const move = (n: number) => choose(dayKey(addDays(parseISO(date), n)));
  return <div className="history-insights">
    <div className="browse-heading">
      <div><h2>浏览旅程{data && <small>{data.items.length} 段</small>}</h2>
        <p>优先按本机跳转记录串联网页。其余访问按 15 分钟内的间隔分组，可能来自不同标签页。</p></div>
      <div className="browse-actions">
        <button className="browse-action" aria-label="前一天" onClick={() => move(-1)}><Icon name="chevron_left" size={16} /></button>
        <input className="browse-action" aria-label="旅程日期" type="date" value={date} max={today}
          onChange={e => { const v = e.target.value; if (v && v <= today && e.target.validity.valid) choose(v); }} />
        <button className="browse-action" aria-label="后一天" disabled={date >= today} onClick={() => move(1)}><Icon name="chevron_right" size={16} /></button>
        <button className="browse-action" onClick={() => show('calendar', date)}>查看日历</button>
      </div>
    </div>
    {message && <p className="mb-4" role="status">{message}</p>}
    {!data ? <ReadStatus {...status} /> : <>
      {data.partial && <p role="status">部分记录未能读取，旅程可能不完整。<button className="underline" onClick={status.retry}>重试</button></p>}
      {!data.items.length && <p className="browse-empty">当天没有可还原的本机访问记录。</p>}
      {data.items.slice(0, limit).map(item => <Route key={item.steps[0].id} item={item} saved={saved} save={() => {
        setMessage('');
        setFailed(false);
        setDraft({ id: '', title: format(item.steps[0].time, 'M 月 d 日 HH:mm') + ' · ' + new URL(item.steps[0].url).host,
          urls: uniqueLinks(item.steps.map(step => step.url)) });
      }} />)}
      {data.items.length > limit && <button className="secondary-btn" onClick={() => setLimit(limit + 20)}>显示更多旅程</button>}
    </>}
    {draft && <Modal isOpen title="存为网页组合" onClose={() => setDraft(undefined)}>
      <p className="text-secondary mb-3">保存后，清理历史仍会保留这些链接。可先移除不需要的网页。</p>
      {failed && <p role="alert" className="text-red-700">未能保存，请检查本地存储后重试。</p>}
      <WebComboForm combo={draft} onSave={saveCombo} onCancel={() => setDraft(undefined)} />
    </Modal>}
  </div>;
}
