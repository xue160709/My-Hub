import { useEffect, useMemo, useState, type DragEvent } from 'react';
import {
  cardKey, placeCard, readPlacements, spaces, viewNames,
  type HomeView, type Placement, type Space, type SpaceCard,
} from '../../../lib/spaces';
import type { WebCombo } from '../types';

const storageKey = 'homeSpaces.v1';
const viewKey = 'homeView';
const read = () => readPlacements(localStorage.getItem(storageKey));

export type CardSpaceControls = {
  label?: Space;
  placed?: Space;
  onMove: (to?: Space) => void;
  onDragStart: (event: DragEvent<HTMLDivElement>) => void;
  onDragEnd: () => void;
};

type Notice = {
  message: string;
  error?: boolean;
  undo?: { card: SpaceCard; from?: Space; to?: Space };
};

export function useSpaces(combos: WebCombo[]) {
  const [view, setView] = useState<HomeView>(() => {
    const saved = localStorage.getItem(viewKey);
    return spaces.find(space => space === saved) ?? 'overview';
  });
  const [notice, setNotice] = useState<Notice>();
  const [rows, setRows] = useState<Placement[] | null>(() => {
    try { return read(); } catch { return null; }
  });
  const [dragging, setDragging] = useState<SpaceCard>();
  const [target, setTarget] = useState<Space>();

  useEffect(() => {
    function sync(event: StorageEvent) {
      if (event.key !== null && event.key !== storageKey) return;
      try {
        setRows(read());
        setNotice(undefined);
      } catch { setRows(null); }
    }
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);
  useEffect(() => {
    if (!notice || notice.error) return;
    const id = window.setTimeout(() => setNotice(undefined), 6500);
    return () => clearTimeout(id);
  }, [notice]);

  const { membership, cards } = useMemo(() => {
    const ids = new Set(combos.map(combo => combo.id));
    const membership = new Map<string, Space>();
    const cards: Record<Space, SpaceCard[]> = { work: [], rest: [] };
    for (const { card, space } of rows ?? []) {
      if ('comboId' in card && !ids.has(card.comboId)) continue;
      membership.set(cardKey(card), space);
      cards[space].push(card);
    }
    return { membership, cards };
  }, [rows, combos]);

  function select(next: HomeView) {
    setView(next);
    // Other open tabs keep their own view. A new tab follows the last explicit choice.
    try { localStorage.setItem(viewKey, next); }
    catch { setNotice({ message: '无法记住当前空间，仅在本页切换。', error: true }); }
  }

  function move(card: SpaceCard, to?: Space, undo = false) {
    try {
      const current = read();
      const key = cardKey(card);
      const previous = current.find(row => cardKey(row.card) === key);
      const from = previous?.space;
      if (undo && from !== notice?.undo?.to) {
        setRows(current);
        setNotice({ message: '卡片归属已更改，已同步最新位置。' });
        return;
      }
      const next = placeCard(current, card, to);
      if (next === current) {
        setRows(current);
        setNotice({ message: to ? '卡片已在「' + viewNames[to] + '」中' : '卡片已移出空间' });
        return;
      }
      localStorage.setItem(storageKey, JSON.stringify(next));
      setRows(next);
      const message = to ? (from ? '已移至' : '已加入') + '「' + viewNames[to] + '」'
        : '已移出空间';
      setNotice(undo ? { message: '已撤销' } : { message, undo: { card: previous?.card ?? card, from, to } });
    } catch {
      setNotice({ error: true, message: '未能保存空间，请检查本机存储后重试。' });
    }
  }

  function forgetCombo(id: string) {
    setNotice(undefined);
    try {
      const current = read();
      const next = placeCard(current, { comboId: id });
      if (current !== next) localStorage.setItem(storageKey, JSON.stringify(next));
      setRows(next);
    } catch {
      // The original combo is gone. Orphan references are ignored when building cards.
      setNotice({ error: true, message: '组合已删除，但未能清理本机空间记录。' });
    }
  }

  function endDrag() {
    setDragging(undefined);
    setTarget(undefined);
  }

  function controls(card: SpaceCard, showLabel = true): CardSpaceControls {
    const placed = membership.get(cardKey(card));
    return {
      label: showLabel ? placed : undefined,
      placed,
      onMove: (to?: Space) => move(card, to),
      onDragStart(event) {
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('application/x-myhub-card', 'card');
        setDragging(card);
      },
      onDragEnd: endDrag,
    };
  }

  function dropProps(space: Space) {
    return {
      onDragOver(event: DragEvent<HTMLButtonElement>) {
        if (!dragging) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        setTarget(space);
      },
      onDragLeave(event: DragEvent<HTMLButtonElement>) {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setTarget(undefined);
      },
      onDrop(event: DragEvent<HTMLButtonElement>) {
        if (!dragging) return;
        event.preventDefault();
        move(dragging, space);
        endDrag();
      },
    };
  }

  const change = notice?.undo;
  return {
    view, cards, select, controls, dropProps, forgetCombo, target, dragging: !!dragging,
    notice: rows === null ? { error: true, message: '无法读取空间，请检查本机存储后刷新。原记录已保留。' } : notice,
    undo: rows && change ? () => move(change.card, change.from, true) : undefined,
  };
}
