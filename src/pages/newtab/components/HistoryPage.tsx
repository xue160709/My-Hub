import React, { useState, useMemo, useCallback, useRef, useEffect } from 'react';
import { useEnhancedHistory } from '../hooks/useEnhancedHistory';
import { HistoryItem } from '../types';
import { ItemCard } from './ItemCard';
import { DateNavigator } from '../../../components/DateNavigator';
import { SelectionActionBar, ActionItem } from '../../../components/SelectionActionBar';
import { format, parseISO, endOfDay } from 'date-fns';
import { Modal } from '../../../components/Modal';
import AddBookmarkForm from './AddBookmarkForm';
import UnifiedSearchBar from '../../../components/UnifiedSearchBar';
import { Calendar, Journeys, historyViews } from './HistoryInsights';
import { ViewSwitch, VisitDetails } from './BrowsingUI';
import { dayKey, type Page } from '../../../lib/browsing';
import { indexBookmarks } from '../../../lib/home';
import { useToday } from '../hooks/useHistoryRead';

// Reusable Confirmation Modal
const ConfirmationModal: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: string;
}> = ({ isOpen, onClose, onConfirm, title, message }) => {
  if (!isOpen) return null;
  return (
    <Modal isOpen onClose={onClose} widthClass="max-w-sm" title={title}>
        <p className="text-gray-600 mb-6">{message}</p>
        <div className="flex justify-end space-x-4">
          <button onClick={onClose} className="px-4 py-2 rounded-full bg-gray-100 hover:bg-gray-200 transition">取消</button>
          <button onClick={() => { onConfirm(); onClose(); }} className="px-4 py-2 rounded-full bg-red-600 text-white hover:bg-red-700 transition">删除</button>
        </div>
    </Modal>
  );
};

export const HistoryPage: React.FC = () => {
  const {
    historyItems,
    error, retry, deleting, deleteError, dismissDeleteError,
    isLoading,
    filters,
    setFilters,
    deleteHistory,
    hasMore,
    loadMore,
    availableDates,
  } = useEnhancedHistory();

  const today = useToday();
  const [view, setView] = useState<keyof typeof historyViews>('list');
  const [day, setDay] = useState('');
  const [saved, setSaved] = useState(new Set<string>());
  const [inspect, setInspect] = useState<Page>();
  useEffect(() => {
    let revision = 0;
    const refresh = async () => {
      const id = ++revision;
      try {
        const tree = await chrome.bookmarks.getTree();
        if (id === revision) setSaved(new Set(indexBookmarks(tree, []).keys()));
      } catch { if (id === revision) setSaved(new Set()); }
    };
    const events = [chrome.bookmarks.onChanged, chrome.bookmarks.onCreated, chrome.bookmarks.onRemoved];
    events.forEach(event => event.addListener(refresh));
    void refresh();
    return () => { revision++; events.forEach(event => event.removeListener(refresh)); };
  }, []);

  const [isMultiSelectMode, setIsMultiSelectMode] = useState(false);
  const [selectedItems, setSelectedItems] = useState<string[]>([]);
  const [confirmModal, setConfirmModal] = useState<{ isOpen: boolean; title: string; message: string; onConfirm: () => void }>({ isOpen: false, title: '', message: '', onConfirm: () => {} });
  const [isBookmarkModalOpen, setIsBookmarkModalOpen] = useState(false);
  const [itemToAddBookmark, setItemToAddBookmark] = useState<HistoryItem | null>(null);

  const mainContentRef = useRef<HTMLElement | null>(null);

  const handleScroll = useCallback(() => {
    const element = mainContentRef.current;
    if (element) {
        const { scrollTop, scrollHeight, clientHeight } = element;
        if (scrollTop + clientHeight >= scrollHeight - 300 && hasMore && !isLoading) {
            loadMore();
        }
    }
  }, [hasMore, isLoading, loadMore]);

  useEffect(() => {
    if (view !== 'list') return;
    const element = mainContentRef.current;
    if (element) {
        element.addEventListener('scroll', handleScroll);
        return () => {
            element.removeEventListener('scroll', handleScroll);
        };
    }
  }, [handleScroll, view]);


  const handleDateChange = useCallback(({ startTime, endTime }: { startTime: number; endTime: number }) => {
    setDay(startTime ? dayKey(startTime) : '');
    setFilters(prev => ({ ...prev, startTime, endTime }));
  }, [setFilters]);
  
  useEffect(() => {
    mainContentRef.current?.scrollTo({ top: 0 });
    setSelectedItems([]);
    setIsMultiSelectMode(false);
  }, [filters]);

  const toggleSelection = (url: string) => {
    setSelectedItems(prev =>
      prev.includes(url) ? prev.filter(u => u !== url) : [...prev, url]
    );
  };

  const groupedHistory = useMemo(() => {
    const isAllMode = filters.startTime === 0;
    return historyItems.reduce((acc, item) => {
      const date = new Date(item.lastVisitTime);
      const key = isAllMode 
        ? format(date, 'yyyy-MM-dd HH:00') // 显示日期和小时
        : format(date, 'HH:00'); // 只显示小时
      if (!acc[key]) {
        acc[key] = [];
      }
      acc[key].push(item);
      return acc;
    }, {} as Record<string, HistoryItem[]>);
  }, [historyItems, filters.startTime]);

  const handleDeleteSingleItem = (url: string) => {
    setConfirmModal({
      isOpen: true,
      title: '删除历史记录',
      message: '确定删除此网址的所有访问记录吗？',
      onConfirm: () => deleteHistory([url]),
    });
  };

  const handleOpenBookmarkModal = (item: HistoryItem) => {
    setItemToAddBookmark(item);
    setIsBookmarkModalOpen(true);
  };

  const handleDeleteSelected = () => {
    setConfirmModal({
      isOpen: true,
      title: '删除所选记录',
      message: `确定删除这 ${selectedItems.length} 个网址的全部访问记录吗？此操作无法撤销。`,
      onConfirm: () => {
        void deleteHistory(selectedItems);
        setIsMultiSelectMode(false);
        setSelectedItems([]);
      },
    });
  };

  const itemActions = (item: HistoryItem) => [saved.has(item.url) ? {
    label: '访问统计',
    icon: 'history',
    onClick: () => setInspect(item),
  } : {
    label: '添加书签',
    icon: 'bookmark_add',
    onClick: () => handleOpenBookmarkModal(item),
  }, {
    label: '删除',
    icon: 'delete',
    onClick: () => handleDeleteSingleItem(item.url),
  }];

  const handleCancelSelection = () => {
    setIsMultiSelectMode(false);
    setSelectedItems([]);
  };

  const historyActions: ActionItem[] = [
    {
      label: '删除所选',
      onClick: handleDeleteSelected,
      className: 'text-red-600 hover:text-red-800',
    },
  ];

  function show(next: keyof typeof historyViews, date?: string) {
    if (next === view) return;
    handleCancelSelection();
    if (next === 'list' && !date) retry();
    if (date) {
      setDay(date);
      if (next === 'list') setFilters({ search: '', startTime: +parseISO(date), endTime: +endOfDay(parseISO(date)) });
    }
    setView(next);
    mainContentRef.current?.scrollTo({ top: 0 });
  }
  const dateProps = { date: day || today, today, choose: setDay, show };

  return (
    <div className="history-page h-full flex flex-col">
      <header className="history-tools">
        <ViewSwitch label="历史视图" options={historyViews} value={view} onChange={next => show(next)} />
        {view === 'list' && <div className="history-controls">
          <DateNavigator selected={filters.startTime ? dayKey(filters.startTime) : ''} onDateChange={handleDateChange} availableDates={availableDates} />
          <div className="history-search">
            <div className="flex-1 min-w-0">
              <UnifiedSearchBar
                mode="history"
                value={filters.search}
                onChange={value => setFilters(prev => ({...prev, search: value}))}
                placeholder="搜索历史记录"
                loading={isLoading}
              />
            </div>
            <button disabled={deleting || isLoading || !historyItems.length} onClick={() => isMultiSelectMode ? handleCancelSelection() : setIsMultiSelectMode(true)} className={`px-4 py-2 text-sm font-semibold rounded-full ${isMultiSelectMode ? 'bg-black text-white' : 'bg-gray-100 hover:bg-gray-200'}`}>
              {isMultiSelectMode ? '取消' : '选择'}
            </button>
          </div>
        </div>}
      </header>
      
      <main ref={mainContentRef} className="scroll-list flex-1 overflow-y-auto">
        {view === 'calendar' ? <Calendar {...dateProps} initialDay={!!day} /> :
          view === 'journeys' ? <Journeys key={dateProps.date} {...dateProps} saved={saved} /> : <>
        {deleteError && <div role="alert" className="flex gap-2 justify-between mb-4 text-red-700">
          {deleteError}<button className="shrink-0 underline" onClick={dismissDeleteError}>知道了</button>
        </div>}
        {error ? <p role="alert" className="text-center">{error} <button className="text-link" onClick={retry}>重试</button></p>
          : deleting ? <p role="status" className="text-center">正在删除…</p>
          : isLoading ? (
          <p className="text-center text-gray-500">正在加载历史记录…</p>
        ) : historyItems.length > 0 ? (
          <div className="space-y-8">
            {Object.entries(groupedHistory).sort(([a], [b]) => b.localeCompare(a)).map(([timeKey, items]) => {
              const isAllMode = filters.startTime === 0;
              const displayTitle = isAllMode 
                ? (() => {
                    const [dateStr, hourStr] = timeKey.split(' ');
                    const date = parseISO(dateStr);
                    const today = new Date();
                    const yesterday = new Date(today);
                    yesterday.setDate(today.getDate() - 1);
                    
                    let dateLabel;
                    if (format(date, 'yyyy-MM-dd') === format(today, 'yyyy-MM-dd')) {
                      dateLabel = '今天';
                    } else if (format(date, 'yyyy-MM-dd') === format(yesterday, 'yyyy-MM-dd')) {
                      dateLabel = '昨天';
                    } else {
                      dateLabel = format(date, 'yyyy年M月d日');
                    }
                    return `${dateLabel} ${hourStr}`;
                  })()
                : timeKey;
              
              return (
                <div key={timeKey}>
                  <h3 className="font-bold text-gray-800 mb-4 text-lg">{displayTitle}</h3>
                  <div className="hub-grid">
                    {items.map(item => (
                      <ItemCard
                        key={item.url}
                        href={item.url}
                        title={item.title}
                        hostname={new URL(item.url).hostname}
                        actions={itemActions(item)}
                        device={saved.has(item.url) ? '已收藏' : undefined}
                        visitCount={item.visitCount}
                        timeLabel={format(new Date(item.lastVisitTime), 'HH:mm')}
                        isMultiSelectMode={isMultiSelectMode}
                        isSelected={selectedItems.includes(item.url)}
                        onSelect={() => toggleSelection(item.url)}
                      />
                    ))}
                  </div>
                </div>
              );
            })}
            {hasMore && <button className="secondary-btn block mx-auto" onClick={loadMore}>加载更多记录</button>}
          </div>
        ) : (
          <p className="text-center text-gray-500 pt-16">没有符合条件的浏览记录。</p>
        )}
        </>}
      </main>
      {inspect && <VisitDetails page={inspect} close={() => setInspect(undefined)} />}

      <SelectionActionBar
        selectionCount={selectedItems.length}
        actions={historyActions}
        onCancel={handleCancelSelection}
      />

      <ConfirmationModal {...confirmModal} onClose={() => setConfirmModal(prev => ({ ...prev, isOpen: false }))} />
      
      <Modal isOpen={isBookmarkModalOpen} onClose={() => setIsBookmarkModalOpen(false)} title="添加书签">
        {itemToAddBookmark && (
          <AddBookmarkForm
            initialUrl={itemToAddBookmark.url}
            initialTitle={itemToAddBookmark.title}
            onSuccess={() => {
              setIsBookmarkModalOpen(false);
            }}
          />
        )}
      </Modal>
    </div>
  );
};
