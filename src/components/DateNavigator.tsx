import React, { useEffect, useRef } from 'react';
import { differenceInCalendarDays, endOfDay, format, parseISO, startOfDay } from 'date-fns';
import { Icon } from './Icon';

interface DateNavigatorProps {
  onDateChange: (range: { startTime: number; endTime: number }) => void;
  availableDates: string[];
  selected: string;
}

export function DateNavigator({ onDateChange, availableDates, selected }: DateNavigatorProps) {
  const strip = useRef<HTMLDivElement>(null);
  const dates = ['', ...(selected && !availableDates.includes(selected) ? [...availableDates, selected].sort().reverse() : availableDates)];
  const index = dates.indexOf(selected);

  function choose(key: string) {
    const date = key ? parseISO(key) : null;
    onDateChange(date ? { startTime: startOfDay(date).getTime(), endTime: endOfDay(date).getTime() }
      : { startTime: 0, endTime: Date.now() });
  }

  useEffect(() => {
    const element = strip.current?.querySelector('[aria-pressed="true"]');
    element?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [selected]);

  return <div className="date-nav">
    <button aria-label="较新日期" onClick={() => choose(dates[index - 1])} disabled={index <= 0}><Icon name="chevron_left" /></button>
    <div className="date-strip" ref={strip}>
      {dates.map(key => {
        const date = key && parseISO(key);
        const days = date && differenceInCalendarDays(new Date(), date);
        return <button key={key} aria-pressed={key === selected} title={key || '所有日期'} onClick={() => choose(key)}>
          {!date ? '全部' : days === 0 ? '今天' : days === 1 ? '昨天' : format(date, 'M月d日')}
        </button>;
      })}
    </div>
    <button aria-label="更早日期" onClick={() => choose(dates[index + 1])} disabled={index >= dates.length - 1}><Icon name="chevron_right" /></button>
  </div>;
}
