import { useDismissMenu } from '../../../hooks/useDismissMenu';
import { Icon } from '../../../components/Icon';
import { SpaceBar } from './SpaceBar';
import { useSpaces } from '../hooks/useSpaces';
import { cardKey, pageCard, viewNames, type HomeView, type SavedPage } from '../../../lib/spaces';
import { useMomentInHistory } from '../hooks/useMomentInHistory';
import { recommendationUrl, uniqueLinks } from '../../../lib/home';

import React, { useState, useRef, useEffect } from 'react';
import { RecommendationItem, WebCombo } from '../types';
import { timeAgo } from '../utils';
import { ItemCard } from './ItemCard';
import { Modal } from '../../../components/Modal';
import AddBookmarkForm from './AddBookmarkForm';
import WebComboForm from './WebComboForm';
import WebComboCard from './WebComboCard';
import { v4 as uuidv4 } from 'uuid';
import UnifiedSearchBar from '../../../components/UnifiedSearchBar';
import { useGlobalSearch } from '../../../hooks/useGlobalSearch';
import { SearchResultItem } from '../../../types/search';


export const HomePage = () => {
  const [visiblePages, setVisiblePages] = useState(24);
  const [limit, setLimit] = useState(48);
  const [clipboardMessage, setClipboardMessage] = useState('');
  const [noMoreDisplayed, setNoMoreDisplayed] = useState<string[]>(() => {
    const stored = localStorage.getItem('noMoreDisplayed');
    return stored ? JSON.parse(stored) : [];
  });
  const { recommendations, timeRange, bookmarks, refresh, warning, loading } = useMomentInHistory(noMoreDisplayed);
  const [expanded, setExpanded] = useState<RecommendationItem | SavedPage | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const { results: searchResults, loading: searchLoading, failed, limited } = useGlobalSearch(searchTerm, bookmarks);

  const [isBookmarkModalOpen, setIsBookmarkModalOpen] = useState(false);
  const [itemToAddBookmark, setItemToAddBookmark] = useState<SavedPage | null>(null);
  const [clipboardItems, setClipboardItems] = useState<RecommendationItem[]>([]);

  // Web Combo state
  const [webCombos, setWebCombos] = useState<WebCombo[]>(() => {
    const stored = localStorage.getItem('webCombos');
    return stored ? JSON.parse(stored) : [];
  });
  const spaceModel = useSpaces(webCombos);
  const homeRef = useRef<HTMLDivElement>(null);
  const selectView = (view: HomeView) => {
    setSearchTerm('');
    setClipboardMessage('');
    spaceModel.select(view);
    homeRef.current?.scrollIntoView({ block: 'start' });
  };
  const [isComboModalOpen, setIsComboModalOpen] = useState(false);
  const [editingCombo, setEditingCombo] = useState<WebCombo | null>(null);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement>(null);
  useDismissMenu(moreMenuRef, showMoreMenu, setShowMoreMenu);

  const readLinks = async () => {
    setShowMoreMenu(false);
    selectView('overview');
    try {
      const text = await navigator.clipboard.readText();
      const links = uniqueLinks(text.match(/https?:\/\/[^\s<>"']+/gi) ?? []);
      setClipboardItems(links.map(url => ({
        url, title: bookmarks.get(url)?.title || url, lastVisitTime: Date.now(),
        visitsInWindow: 0, isBookmark: bookmarks.has(url), tags: bookmarks.get(url)?.tags,
      })));
      setClipboardMessage(links.length ? '' : '剪贴板中没有网页链接。');
    } catch {
      setClipboardMessage('无法访问剪贴板，请检查权限。');
    }
  };

  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === 'webCombos') setWebCombos(JSON.parse(event.newValue || '[]'));
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);
  const saveCombos = (next: WebCombo[]) => {
    localStorage.setItem('webCombos', JSON.stringify(next));
    setWebCombos(next);
  };

  const handleAddToNoMoreDisplayed = (url: string) => {
    const updatedList = [...noMoreDisplayed, url];
    setNoMoreDisplayed(updatedList);
    localStorage.setItem('noMoreDisplayed', JSON.stringify(updatedList));
  };

  const handleOpenBookmarkModal = (item: SavedPage) => {
    setItemToAddBookmark(item);
    setIsBookmarkModalOpen(true);
  };
  
  const handleSaveCombo = (comboData: Omit<WebCombo, 'id'> & { id?: string }) => {
    if (comboData.id) { // Editing existing combo
      saveCombos(webCombos.map(c => c.id === comboData.id ? { ...c, ...comboData } : c));
    } else { // Creating new combo
      saveCombos([...webCombos, { ...comboData, id: uuidv4() }]);
      selectView('overview');
    }
    setIsComboModalOpen(false);
    setEditingCombo(null);
  };

  const handleDeleteCombo = (id: string) => {
    if (window.confirm("确定删除这个网页组合吗？")) {
        saveCombos(webCombos.filter(c => c.id !== id));
        spaceModel.forgetCombo(id);
    }
  };

  const handleOpenCreateComboModal = () => {
    setEditingCombo(null);
    setIsComboModalOpen(true);
    setShowMoreMenu(false);
  };

  const handleOpenEditComboModal = (combo: WebCombo) => {
    setEditingCombo(combo);
    setIsComboModalOpen(true);
  };

  const itemActions = (item: RecommendationItem | SearchResultItem | SavedPage) => {
    const actions = [];
    
    const isBookmark = 'type' in item ? item.type === 'bookmark' : 'isBookmark' in item && item.isBookmark;

    if (!isBookmark && !bookmarks.has(item.url)) {
      actions.push({
        label: '添加书签',
        icon: 'bookmark_add',
        onClick: () => handleOpenBookmarkModal('subpages' in item && item.subpages
          ? { ...item, title: item.title + ' · ' + item.subpages[0].title } : item),
      });
    }
    
    if (!searchTerm.trim() && spaceModel.view === 'overview') actions.push({
      label: '不再推荐',
      icon: 'visibility_off',
      onClick: () => handleAddToNoMoreDisplayed(('recommendationKey' in item && item.recommendationKey) || item.url),
    });
    
    return actions;
  };

  const clipboardUrls = new Set(clipboardItems.map(item => item.url));
  const clipboardKeys = new Set(clipboardItems.map(item => recommendationUrl(item.url)));
  const allItems: RecommendationItem[] = [
    ...clipboardItems.filter(item => !noMoreDisplayed.includes(item.url)),
    ...recommendations.filter(item => !clipboardKeys.has(item.url)),
  ];

  const spaceCards = spaceModel.view === 'overview' ? [] : spaceModel.cards[spaceModel.view];
  const comboCard = (combo: WebCombo) => (
    <WebComboCard key={combo.id} combo={combo} space={spaceModel.controls({ comboId: combo.id }, spaceModel.view === 'overview')}
      onEdit={handleOpenEditComboModal} onDelete={handleDeleteCombo} />
  );

  return (
    <div className="hub-home relative" ref={homeRef}>
      <div className="hub-toolbar">
          <div className="flex-1 min-w-48">
            <UnifiedSearchBar
              mode="global"
              value={searchTerm}
              onChange={value => { setSearchTerm(value); setLimit(48); }}
              loading={searchLoading}
              placeholder="搜索历史记录、书签或标签"
            />
          </div>
          <button className="rounded-full bg-black text-white px-4 py-2" onClick={handleOpenCreateComboModal}>＋ 网页组合</button>
          <div className="relative" ref={moreMenuRef}>
              <button aria-label="更多选项" onClick={() => setShowMoreMenu(!showMoreMenu)} className="p-2 rounded-full hover:bg-gray-200 transition">
                  <Icon name="more" />
              </button>
              {showMoreMenu && (
                  <div className="absolute right-0 mt-2 w-48 bg-white rounded-xl shadow-lg z-30 border border-gray-200">
                      <div className="py-1">
                          <button className="w-full p-3 hover:bg-gray-100" onClick={readLinks}>显示剪贴板中的链接</button>
                          {noMoreDisplayed.length > 0 && <button className="w-full p-3 hover:bg-gray-100" onClick={() => {
                            setNoMoreDisplayed([]);
                            localStorage.removeItem('noMoreDisplayed');
                            setShowMoreMenu(false);
                          }}>恢复隐藏链接 ({noMoreDisplayed.length})</button>}
                      </div>
                  </div>
              )}
          </div>
      </div>

      <SpaceBar model={spaceModel} searching={!!searchTerm.trim()} onSelect={selectView} />
      <div role="status">{warning || clipboardMessage}</div>
      {searchTerm.trim() ? (
        <div className="mt-6">
          <h2 className="text-xl font-bold text-main mb-6">搜索结果 · {searchLoading ? '搜索中…' : searchResults.length}</h2>
          {failed && <p>历史记录暂不可用，仅显示匹配的书签。</p>}
          {limited && <p>仅展示前 1,000 条匹配的历史记录，请尝试更具体的关键词。</p>}
          {!failed && !searchLoading && !searchResults.length && <p>没有找到结果，试试更短的标题、域名或标签。</p>}
          <div className="hub-grid">
            {searchResults.slice(0, limit).map(item => (
              <ItemCard
                key={item.url}
                space={spaceModel.controls(pageCard(item))}
                href={item.url}
                title={item.title}
                hostname={item.url ? new URL(item.url).hostname : ''}
                visitCount={item.visitCount}
                timeLabel={[item.type === 'bookmark' && '已收藏', (item.lastVisitTime || item.dateAdded) && timeAgo(item.lastVisitTime || item.dateAdded!)].filter(Boolean).join(' · ')}
                tags={item.tags}
                actions={itemActions(item)}
                type={item.type}
              />
            ))}
          </div>
          {searchResults.length > limit && <button className="mt-6 underline" onClick={() => setLimit(n => n + 48)}>显示更多</button>}
        </div>
      ) : spaceModel.view !== 'overview' ? (
        spaceCards.length ? (
          <div className="hub-grid space-grid">
            {spaceCards.map(card => {
              if ('comboId' in card) {
                const combo = webCombos.find(combo => combo.id === card.comboId);
                return combo && comboCard(combo);
              }
              const bookmark = bookmarks.get(card.url);
              return (
                <ItemCard key={cardKey(card)} space={spaceModel.controls(card, false)}
                  href={card.url} title={bookmark && !card.subpages ? bookmark.title : card.title}
                  hostname={new URL(card.url).hostname} tags={bookmark?.tags}
                  pageCount={card.subpages?.length} onShowPages={() => setExpanded(card)}
                  actions={itemActions(card)} />
              );
            })}
          </div>
        ) : (
          <div className="space-empty">
            <Icon name={spaceModel.view} size={30} />
            <h2>「{viewNames[spaceModel.view]}」里还没有卡片</h2>
            <p>从总览或搜索结果中，把卡片拖到上方的「{viewNames[spaceModel.view]}」。</p>
            <button onClick={() => selectView('overview')}>去总览挑选</button>
          </div>
        )
      ) : (
        <>
          {webCombos.length > 0 && (
            <div className="mb-5">
              <div className="flex items-center mb-5">
                <Icon name="collections_bookmark" className="mr-2" />
                <h2 className="text-xl font-bold text-main">网页组合</h2>
              </div>
              <div className="hub-grid">{webCombos.map(comboCard)}</div>
            </div>
          )}
          <div className="mb-5">
            <div className="flex items-center mb-2">
              <Icon name="schedule" className="mr-2" />
              <h2 className="text-xl font-bold text-main">此时常看</h2>
            </div>
            <p className="text-secondary ml-7">
              推荐最近几天常用或近 30 天定期回访的网页
              <span className="inline-block ml-1 tabular-nums">{timeRange}</span>
            </p>
          </div>
          {!allItems.length && <p className="mb-6 text-gray-500">{loading ? '正在加载…' : '暂无常看网页。你可以搜索浏览记录，或把当前窗口保存为网页组合。'}</p>}
          <div className="hub-grid">
            {allItems.slice(0, visiblePages).map(item => (
              <ItemCard
                key={item.url}
                space={spaceModel.controls(pageCard(item))}
                href={item.url}
                title={item.title}
                hostname={new URL(item.url).hostname}
                visitDays={item.visitsInWindow || undefined}
                pageCount={item.subpages?.length}
                onShowPages={() => setExpanded(item)}
                timeLabel={clipboardUrls.has(item.url) ? '来自剪贴板' : timeAgo(item.lastVisitTime)}
                tags={item.tags}
                actions={itemActions(item)}
              />
            ))}
          </div>

          {allItems.length > visiblePages && <button className="mt-6 underline" onClick={() => setVisiblePages(n => n + 24)}>显示更多</button>}
        </>
      )}

      <Modal isOpen={!!expanded} onClose={() => setExpanded(null)} title={expanded?.title ?? ''}>
        {expanded?.subpages?.map(page => (
          <a key={page.url} href={page.url} target="_blank" rel="noopener noreferrer" title={page.url}
            className="flex items-center gap-3 py-3 px-2 rounded-lg hover:bg-gray-100 focus-visible:underline">
            <span className="min-w-0 flex-1 break-all text-sm text-main">{page.title}</span>
            {'visitsInWindow' in page && <span className="shrink-0 text-xs text-secondary">{page.visitsInWindow} 天</span>}
          </a>
        ))}
      </Modal>

      <Modal isOpen={isBookmarkModalOpen} onClose={() => setIsBookmarkModalOpen(false)} title="添加书签">

        {itemToAddBookmark && (
          <AddBookmarkForm
            initialUrl={itemToAddBookmark.url!}
            initialTitle={itemToAddBookmark.title!}
            onSuccess={() => {
              refresh();
              setIsBookmarkModalOpen(false);
            }}
          />
        )}
      </Modal>

      <Modal isOpen={isComboModalOpen} onClose={() => setIsComboModalOpen(false)} title={editingCombo ? "编辑网页组合" : "新建网页组合"}>
        <WebComboForm
            combo={editingCombo}
            onSave={handleSaveCombo}
            onCancel={() => {
                setIsComboModalOpen(false);
                setEditingCombo(null);
            }}
        />
      </Modal>
    </div>
  )
};
