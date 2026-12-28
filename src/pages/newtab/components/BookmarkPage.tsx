import { useDismissMenu } from '../../../hooks/useDismissMenu';
import ActiveModel from '../../../components/ActiveModel';
import { useBookmarkAI } from '../hooks/useBookmarkAI';
import { Modal } from '../../../components/Modal';
import { Icon } from '../../../components/Icon';
import React, { useState, useMemo, useRef, useEffect } from 'react';
import { useBookmarks } from '../hooks/useBookmarks';
import { ReviewPlan } from './ReviewPlan';
import { EnhancedBookmark, BookmarkOrganization } from '../../../types/bookmarks';
import { SortOrder } from '../types';
import { BookmarkFolderTree } from './BookmarkFolderTree';
import TagInput, { useTagInput } from '../../../components/TagInput';
import { ItemCard } from './ItemCard';
import { formatDate } from '../utils';
import BookmarkTree from '../../../components/BookmarkTree';
import { SelectionActionBar, ActionItem } from '../../../components/SelectionActionBar';
import { AutoOrganizeModal } from './AutoOrganizeModal';
import { OrganizeBookmarksModal } from '../../../components/OrganizeBookmarksModal';
import { OrganizeProgressModal } from '../../../components/OrganizeProgressModal';
import { exportBookmarksToHTML } from '../../../lib/bookmarkExport';
import { organizeBookmarksBatch, OrganizeProgress } from '../../../services/bookmarkOrganizeService';
import UnifiedSearchBar from '../../../components/UnifiedSearchBar';
import { BookmarkInsights, bookmarkViews } from './BookmarkInsights';
import { StatsButton, ViewSwitch, VisitDetails } from './BrowsingUI';
import type { Page } from '../../../lib/browsing';
import { webUrl } from '../../../lib/home';

const PAGE_SIZE = 60;


const ReorderConfirmModal: React.FC<{
    onClose: () => void;
    onConfirm: () => void;
    sortOrderText: string;
    isLoading: boolean;
}> = ({ onClose, onConfirm, sortOrderText, isLoading }) => {
    return (
        <Modal isOpen onClose={onClose} widthClass="max-w-lg" title="确认更新顺序">
                <p>是否要按照 「{sortOrderText}」 的顺序更新当前文件夹下的书签显示顺序？</p>
                <p className="text-sm text-gray-500 mt-2">此操作会真实改变浏览器中的书签顺序，且不可撤销。</p>
                <div className="flex justify-end space-x-4 mt-8">
                    <button onClick={onClose} className="px-5 py-2 rounded-full text-main bg-secondary hover:bg-gray-200 transition" disabled={isLoading}>取消</button>
                    <button onClick={onConfirm} className="px-5 py-2 rounded-full text-white bg-black hover:bg-gray-800 transition disabled:opacity-50" disabled={isLoading}>
                        {isLoading ? '更新中...' : '确认'}
                    </button>
                </div>
        </Modal>
    );
};

// =================================================================================
// Helper Functions
// =================================================================================

const findFolder = (nodes: EnhancedBookmark[], id: string): EnhancedBookmark | null => {
  for (const node of nodes) {
    if (node.id === id) return node;
    if (node.children) {
      const found = findFolder(node.children, id);
      if (found) return found;
    }
  }
  return null;
};

const flattenBookmarks = (nodes: EnhancedBookmark[], flat: EnhancedBookmark[] = []): EnhancedBookmark[] => {
  for (const node of nodes) {
    if (node.url) { // It's a bookmark
        flat.push(node);
    }
    if (node.children) {
        flattenBookmarks(node.children, flat);
    }
  }
  return flat;
};

// =================================================================================
// Sub-components
// =================================================================================

function BulkActionDialog({ onClose, onSubmit, title, action, disabled, children }: {
  onClose: () => void;
  onSubmit: () => Promise<void>;
  title: string;
  action: string;
  disabled: boolean;
  children: React.ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function submit() {
    setBusy(true);
    setFailed(false);
    try { await onSubmit(); }
    catch {
      setFailed(true);
      setBusy(false);
    }
  }
  return (
    <Modal isOpen onClose={() => { if (!busy) onClose(); }} widthClass="max-w-lg" title={title}>
      <fieldset disabled={busy} className="min-w-0">{children}</fieldset>
      {failed && <p role="alert" className="text-red-700 mt-3">未能全部完成，请检查所选书签后重试。</p>}
      <div className="flex justify-end gap-3 mt-6">
        <button disabled={busy} onClick={onClose} className="secondary-btn">取消</button>
        <button disabled={busy || disabled} onClick={submit} className="primary-btn">{busy ? '处理中…' : action}</button>
      </div>
    </Modal>
  );
}

function AddTagsModal({ onClose, onSave }: { onClose: () => void; onSave: (tags: string[]) => Promise<void> }) {
  const tagInput = useTagInput();
  return (
    <BulkActionDialog title="添加标签" onClose={onClose} action="保存" disabled={!tagInput.allTags.length}
      onSubmit={() => onSave(tagInput.allTags)}>
      <TagInput {...tagInput} />
    </BulkActionDialog>
  );
}

function MoveBookmarksModal({ onClose, onMove }: { onClose: () => void; onMove: (id: string) => Promise<void> }) {
  const [targetId, setTargetId] = useState('');
  return (
    <BulkActionDialog title="移动到文件夹" onClose={onClose} action="移动" disabled={!targetId}
      onSubmit={() => onMove(targetId)}>
      <BookmarkTree selectedFolder={targetId} setSelectedFolder={setTargetId} />
    </BulkActionDialog>
  );
}

const EditModal: React.FC<{
    item: EnhancedBookmark;
    onClose: () => void;
    onSave: (id: string, newTitle: string, newUrl: string, newTags: string[], newParentId: string) => Promise<void>;
}> = ({ item, onClose, onSave }) => {
    const [title, setTitle] = useState(item.title);
    const [url, setUrl] = useState(item.url || '');
    const tagInput = useTagInput(item.tags);
    const [parentId, setParentId] = useState(item.parentId || '');
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const { isGenerating, originalTags, statusMessage, cancel, generate } = useBookmarkAI(tagInput.setTags);

    const handleSave = async () => {
        if (!title.trim() || !URL.canParse(url)) return setError('请填写标题和有效的网址。');
        cancel();
        setSaving(true);
        setError('');
        try {
            await onSave(item.id, title.trim(), url.trim(), tagInput.allTags, parentId);
            onClose();
        } catch {
            setError('未能全部保存，请检查书签和文件夹后重试。');
            setSaving(false);
        }
    };
    
    return (
        <Modal isOpen onClose={() => { if (!saving) onClose(); }} widthClass="max-w-lg" title="编辑书签">
                <ActiveModel />
                <fieldset disabled={saving} className="min-w-0 space-y-4">
                    <div>
                        <label htmlFor="edit-title" className="text-sm font-medium text-gray-600">标题</label>
                        <input id="edit-title" type="text" value={title} onChange={e => { cancel(); setError(''); setTitle(e.target.value); }} className="w-full mt-1 px-4 py-2 bg-secondary rounded-lg focus:outline-none focus:ring-2 focus:ring-gray-300"/>
                    </div>
                    <div>
                        <label htmlFor="edit-url" className="text-sm font-medium text-gray-600">网址</label>
                        <input id="edit-url" type="url" value={url} onChange={e => { cancel(); setError(''); setUrl(e.target.value); }} className="w-full mt-1 px-4 py-2 bg-secondary rounded-lg focus:outline-none focus:ring-2 focus:ring-gray-300"/>
                    </div>
                <div>
                    <div className="flex items-center justify-between mb-2">
                        <label className="text-sm font-medium text-gray-600">标签</label>
                        {isGenerating ? (
                            <button
                                onClick={cancel}
                                className="px-3 py-1 text-xs bg-red-500 text-white rounded-md hover:bg-red-600 transition-colors"
                            >
                                取消
                            </button>
                        ) : (
                            <button
                                onClick={() => generate(title, url)}
                                disabled={!title || !url}
                                className="px-3 py-1 text-xs bg-black text-white rounded-md hover:bg-gray-800 disabled:bg-gray-300 disabled:cursor-not-allowed transition-colors"
                            >
                                AI 生成标签
                            </button>
                        )}
                    </div>
                    <TagInput {...tagInput} />
                    {originalTags.length > 0 && <details className="mt-2 text-xs text-gray-600">
                      <summary className="cursor-pointer">查看英文原词</summary>
                      <p className="mt-1 break-words">{originalTags.join(' · ')}</p>
                    </details>}
                    {statusMessage && (
                        <p className="mt-2 text-xs text-gray-600" role="status">{statusMessage}</p>
                    )}
                </div>
                    <div>
                        <label className="text-sm font-medium text-gray-600">保存文件夹</label>
                        <BookmarkTree selectedFolder={parentId} setSelectedFolder={setParentId} />
                    </div>
                </fieldset>
                {error && <p role="alert" className="text-sm text-red-700 mt-3">{error}</p>}
                <div className="flex justify-end space-x-4 mt-8">
                    <button disabled={saving} onClick={onClose} className="secondary-btn">取消</button>
                    <button disabled={saving} onClick={handleSave} className="primary-btn">{saving ? '保存中…' : '保存'}</button>
                </div>
        </Modal>
    )
}

// =================================================================================
// Main Component
// =================================================================================

export const BookmarkPage: React.FC = () => {
  const { 
    bookmarks,
    loading, loadError,
    deleteBookmark, 
    updateBookmark, 
    updateBookmarkTags, 
    sortOrder, 
    updateSortOrder,
    createFolder,
    renameFolder,
    deleteFolder,
    moveBookmark,
    isMultiSelectMode,
    selectedBookmarkIds,
    toggleMultiSelectMode,
    toggleBookmarkSelection,
    moveBookmarks,
    addTagsToBookmarks,
    deleteBookmarks,
    clearSelection,
    reorderBookmarksInChrome,
    isBulkUpdating,
    refreshBookmarks,
    applyBookmarkOrganization,
    applyBookmarkOrganizationBatch
  } = useBookmarks();

  const [view, setView] = useState<keyof typeof bookmarkViews>('library');
  const [inspect, setInspect] = useState<Page>();
  const [selectedFolderId, setSelectedFolderId] = useState('1');
  const [foldersOpen, setFoldersOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [limit, setLimit] = useState(PAGE_SIZE);
  const listRef = useRef<HTMLElement>(null);
  const selectedIds = useMemo(() => new Set(selectedBookmarkIds), [selectedBookmarkIds]);
  useEffect(() => {
    setLimit(PAGE_SIZE);
    listRef.current?.scrollTo({ top: 0 });
  }, [selectedFolderId, searchTerm, sortOrder, view]);
  const [editingItem, setEditingItem] = useState<EnhancedBookmark | null>(null);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement>(null);
  useDismissMenu(moreMenuRef, showMoreMenu, setShowMoreMenu);
  const [isMoveModalOpen, setIsMoveModalOpen] = useState(false);
  const [isAddTagsModalOpen, setIsAddTagsModalOpen] = useState(false);
  const [showReorderConfirm, setShowReorderConfirm] = useState(false);
  const [isAutoOrganizeModalOpen, setIsAutoOrganizeModalOpen] = useState(false);
  const [organizeMenuOpen, setOrganizeMenuOpen] = useState(false);
  const organizeMenuRef = useRef<HTMLDivElement>(null);
  useDismissMenu(organizeMenuRef, organizeMenuOpen, setOrganizeMenuOpen);
  
  // AI整理书签相关状态
  const [isOrganizeModalOpen, setIsOrganizeModalOpen] = useState(false);
  const [isOrganizeProgressModalOpen, setIsOrganizeProgressModalOpen] = useState(false);
  const [organizeFailed, setOrganizeFailed] = useState(false);
  const [organizeProgress, setOrganizeProgress] = useState<OrganizeProgress>({
    currentBatch: 0,
    totalBatches: 0,
    processedCount: 0,
    totalCount: 0,
    currentStatus: ''
  });
  const [pendingPlan, setPendingPlan] = useState<BookmarkOrganization[]>([]);
  const [organizeAbortController, setOrganizeAbortController] = useState<AbortController | null>(null);

  const handleAutoOrganizeModalClose = (refresh?: boolean) => {
    setIsAutoOrganizeModalOpen(false);
    if (refresh) {
      refreshBookmarks();
    }
  };

  // AI整理书签处理函数
  // Every batch belongs to one user action. Closing cancels pending work and discards the preview.
  useEffect(() => () => organizeAbortController?.abort(), [organizeAbortController]);

  const handleOrganizeConfirm = async (action: 'export' | 'organize') => {
    setIsOrganizeModalOpen(false);
    if (action === 'export') {
      exportBookmarksToHTML(bookmarks);
      return;
    }

    setOrganizeFailed(false);
    setOrganizeProgress({ currentBatch: 0, totalBatches: 0, processedCount: 0, totalCount: 0, currentStatus: '正在准备书签…' });
    setIsOrganizeProgressModalOpen(true);
    const controller = new AbortController();
    setOrganizeAbortController(controller);
    const plan: BookmarkOrganization[] = [];
    try {
      await organizeBookmarksBatch(
        bookmarks, bookmarks,
        progress => { if (!controller.signal.aborted) setOrganizeProgress(progress); },
        async batch => { plan.push(...batch); },
        controller.signal
      );
      if (controller.signal.aborted) return;
      if (plan.length) {
        setIsOrganizeProgressModalOpen(false);
        setPendingPlan(plan);
      } else {
        setOrganizeProgress(prev => ({ ...prev, currentStatus: prev.totalCount ? '没有可应用的整理建议。' : '根目录没有待整理的书签。' }));
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      setOrganizeFailed(true);
      setOrganizeProgress(prev => ({ ...prev, currentStatus: error instanceof Error ? error.message : '生成建议失败，请重试。' }));
    } finally {
      setOrganizeAbortController(prev => prev === controller ? null : prev);
    }
  };

  const handleOrganizeProgressClose = () => {
    organizeAbortController?.abort();
    setOrganizeAbortController(null);
    setIsOrganizeProgressModalOpen(false);
  };

  const handleSortChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const [key, order] = e.target.value.split('-') as [SortOrder['key'], SortOrder['order']];
    updateSortOrder({ key, order });
  };

  const selectedFolder = useMemo(() => findFolder(bookmarks, selectedFolderId) ?? bookmarks.find(node => !node.url), [bookmarks, selectedFolderId]);
  const allBookmarksFlat = useMemo(() => flattenBookmarks(bookmarks), [bookmarks]);
  
  const searchResults = useMemo(() => {
    if (!searchTerm) return [];
    const term = searchTerm.toLowerCase();
    return allBookmarksFlat.filter(
      item =>
        item.title.toLowerCase().includes(term) ||
        (item.url && item.url.toLowerCase().includes(term)) ||
        (item.tags && item.tags.some(tag => tag.toLowerCase().includes(term)))
    );
  }, [searchTerm, allBookmarksFlat]);

  const handleDelete = (id: string) => {
      if(window.confirm("确定删除这个书签吗？")) {
          deleteBookmark(id);
      }
  }

  const handleSaveEdit = async (id: string, newTitle: string, newUrl: string, newTags: string[], newParentId: string) => {
    const originalItem = findFolder(bookmarks, id);
    if (!originalItem) throw new Error('找不到要编辑的书签。');

    // Update title/url if changed
    if (originalItem.title !== newTitle || originalItem.url !== newUrl) {
      await updateBookmark(id, { title: newTitle, url: newUrl });
    }

    // Update tags if changed
    const tagsChanged = JSON.stringify(originalItem.tags ?? []) !== JSON.stringify(newTags);
    if (tagsChanged) {
        await updateBookmarkTags(id, newTags);
    }

    // Move if folder changed
    if (originalItem.parentId !== newParentId) {
        await moveBookmark(id, newParentId);
    }
  }

  const handleConfirmReorder = async () => {
    if (!selectedFolder || !selectedFolder.children) return;

    // 复制并排序子项目，文件夹优先
    const sortedChildren = [...selectedFolder.children].sort((a, b) => {
      const aIsFolder = !a.url;
      const bIsFolder = !b.url;

      if (aIsFolder && !bIsFolder) return -1;
      if (!aIsFolder && bIsFolder) return 1;

      // 如果两者都是文件夹或都是书签，则按当前排序规则排序
      const aVal = a[sortOrder.key] || 0;
      const bVal = b[sortOrder.key] || 0;

      if (aVal < bVal) return sortOrder.order === 'asc' ? -1 : 1;
      if (aVal > bVal) return sortOrder.order === 'asc' ? 1 : -1;
      
      return 0;
    });

    const reorderedIds = sortedChildren.map(item => item.id);
    await reorderBookmarksInChrome(reorderedIds);
    setShowReorderConfirm(false);
  };

  const handleBulkMove = async (targetParentId: string) => {
    await moveBookmarks(selectedBookmarkIds, targetParentId);
    setIsMoveModalOpen(false);
    toggleMultiSelectMode(); // also clears selection
  };

  const handleBulkAddTags = async (tags: string[]) => {
      if (tags.length > 0) {
          await addTagsToBookmarks(selectedBookmarkIds, tags);
      }
      setIsAddTagsModalOpen(false);
      toggleMultiSelectMode(); // also clears selection
  };

  const handleBulkDelete = () => {
    if (window.confirm(`确认删除所选的 ${selectedBookmarkIds.length} 个书签吗？`)) {
      deleteBookmarks(selectedBookmarkIds);
      toggleMultiSelectMode();
    }
  };

  const bookmarkPageActions: ActionItem[] = [
    {
      label: '移动到文件夹',
      onClick: () => setIsMoveModalOpen(true),
      className: "text-main hover:text-gray-600",
      disabled: selectedBookmarkIds.length === 0,
    },
    {
      label: '添加标签',
      onClick: () => setIsAddTagsModalOpen(true),
      className: "text-main hover:text-gray-600",
      disabled: selectedBookmarkIds.length === 0,
    },
    {
      label: '删除',
      onClick: handleBulkDelete,
      className: 'text-red-600 hover:text-red-800',
      disabled: selectedBookmarkIds.length === 0,
    },
  ];

  const bookmarksToDisplay = useMemo(() => {
    if (searchTerm) {
      return searchResults;
    }
    if (selectedFolder) {
      const flatBookmarks = flattenBookmarks(selectedFolder.children || []);
      // Re-sort the flattened bookmarks
      return flatBookmarks.sort((a, b) => {
        const aVal = a[sortOrder.key] || 0;
        const bVal = b[sortOrder.key] || 0;

        if (aVal < bVal) {
          return sortOrder.order === 'asc' ? -1 : 1;
        }
        if (aVal > bVal) {
          return sortOrder.order === 'asc' ? 1 : -1;
        }
        return 0;
      });
    }
    return [];
  }, [searchTerm, searchResults, selectedFolder, sortOrder]);

  const bookmarkActions = (item: EnhancedBookmark) => [
    {
      label: '编辑',
      icon: 'edit',
      onClick: () => setEditingItem(item),
    },
    {
      label: '删除',
      icon: 'delete',
      onClick: () => handleDelete(item.id),
    },
  ];

  if (loadError) return <p className="browse-empty" role="alert">读取书签失败。<button className="underline" onClick={refreshBookmarks}>重试</button></p>;
  if (loading) {
    return <p className="text-center text-secondary">正在加载书签…</p>;
  }

  return (
    <div className="bookmarks-page">
      <aside className="folder-panel">
        <div className="flex justify-between items-center gap-2">
            <h2 className="folder-heading font-semibold text-lg">文件夹</h2>
            <button className="folder-toggle" aria-expanded={foldersOpen} aria-controls="folder-list"
              onClick={() => setFoldersOpen(!foldersOpen)}>
              <Icon name="folder" />{foldersOpen ? '收起文件夹' : '选择文件夹'}
            </button>
            <div className="relative" ref={organizeMenuRef}>
                <button aria-expanded={organizeMenuOpen} onClick={() => setOrganizeMenuOpen(!organizeMenuOpen)} className="px-3 py-2 bg-white text-sm font-medium border border-gray-200 rounded-xl">
                    AI 整理
                </button>
                {organizeMenuOpen && (
                    <div className="absolute right-0 mt-2 w-48 bg-white rounded-xl shadow-lg z-30 border border-gray-200">
                        <div className="py-1">
                            <button onClick={() => {
                                    setIsAutoOrganizeModalOpen(true);
                                    setOrganizeMenuOpen(false);
                                }}
                                className="flex w-full items-center px-4 py-2 text-sm text-gray-700 hover:bg-gray-100 cursor-pointer"
                            >
                                生成文件夹结构
                            </button>
                            <button onClick={() => {
                                    setIsOrganizeModalOpen(true);
                                    setOrganizeMenuOpen(false);
                                }}
                                className="flex w-full items-center px-4 py-2 text-sm text-gray-700 hover:bg-gray-100 cursor-pointer"
                            >
                                整理书签与标签
                            </button>
                        </div>
                    </div>
                )}
            </div>
        </div>
        <div id="folder-list" className={foldersOpen ? 'folder-list expanded' : 'folder-list'}>
        <BookmarkFolderTree 
          nodes={bookmarks} 
          selectedFolderId={view === 'library' ? selectedFolder?.id ?? selectedFolderId : ''}
          onSelectFolder={id => { setView('library'); setSelectedFolderId(id); setSearchTerm(''); setFoldersOpen(false); }}
          createFolder={createFolder}
          renameFolder={renameFolder}
          deleteFolder={deleteFolder}
        />
        </div>
      </aside>
      
      <main className="bookmark-list scroll-list" ref={listRef} onScroll={event => {
        const list = event.currentTarget;
        if (view === 'library' && limit < bookmarksToDisplay.length && list.scrollTop + list.clientHeight >= list.scrollHeight - 300) {
          setLimit(limit + PAGE_SIZE);
        }
      }}>
        <div className="bookmark-views">
          <ViewSwitch label="书签视图" options={bookmarkViews} value={view} onChange={next => {
            if (next === view) return;
            if (isMultiSelectMode) toggleMultiSelectMode();
            setFoldersOpen(false);
            setView(next);
          }} />
        </div>
        {view !== 'library' ? <BookmarkInsights tree={bookmarks} view={view} inspect={setInspect} edit={setEditingItem} /> : <>
        <header className="bookmark-header">
          <h2 className="text-xl font-bold text-main">
            {isMultiSelectMode ? `已选 ${selectedBookmarkIds.length} 项` : (searchTerm ? `“${searchTerm}” 的搜索结果` : selectedFolder?.title || '书签')}
          </h2>
          <div className="bookmark-controls">
            <div className="bookmark-search">
                <UnifiedSearchBar
                    mode="bookmark"
                    value={searchTerm}
                    onChange={setSearchTerm}
                    placeholder="搜索所有书签"
                    loading={loading}
                />
            </div>
            <div className="relative">
                <select aria-label="书签排序"
                    value={`${sortOrder.key}-${sortOrder.order}`}
                    onChange={handleSortChange}
                    className="bg-white border border-gray-200 rounded-xl px-3 py-2.5 text-sm"
                >
                    <option value="dateAdded-desc">按添加日期(降序)</option>
                    <option value="dateAdded-asc">按添加日期(升序)</option>
                    <option value="dateLastUsed-desc">按最近使用(降序)</option>
                    <option value="dateLastUsed-asc">按最近使用(升序)</option>
                    <option value="title-asc">按名称(A-Z)</option>
                    <option value="title-desc">按名称(Z-A)</option>
                </select>
            </div>
            <div className="relative" ref={moreMenuRef}>
                <button aria-label="书签操作" aria-expanded={showMoreMenu} onClick={() => setShowMoreMenu(!showMoreMenu)} className="p-2 rounded-full bg-secondary hover:bg-gray-200 transition">
                    <Icon name="more" />
                </button>
                {showMoreMenu && (
                    <div className="absolute right-0 mt-2 w-48 bg-white rounded-xl shadow-lg z-30 border border-gray-200">
                        <div className="py-1">
                            <button onClick={() => {
                                    toggleMultiSelectMode();
                                    setShowMoreMenu(false);
                                }}
                                className="flex w-full items-center px-4 py-2 text-sm text-gray-700 hover:bg-gray-100 cursor-pointer"
                            >
                                选择书签
                            </button>
                            <button onClick={() => {
                                    setShowReorderConfirm(true);
                                    setShowMoreMenu(false);
                                }}
                                className="flex w-full items-center px-4 py-2 text-sm text-gray-700 hover:bg-gray-100 cursor-pointer"
                            >
                                更新浏览器书签顺序
                            </button>
                        </div>
                    </div>
                )}
            </div>
          </div>
        </header>

        <div className="hub-grid">
            {bookmarksToDisplay.length > 0 ? bookmarksToDisplay.slice(0, limit).map(item => {
              const dateToDisplay = sortOrder.key === 'dateLastUsed' ? item.dateLastUsed : item.dateAdded;
              
              return (
                <ItemCard
                    key={item.id}
                    href={item.url!}
                    title={item.title}
                    hostname={URL.canParse(item.url!) ? new URL(item.url!).hostname : item.url!}
                    tags={item.tags}
                    actions={bookmarkActions(item)}
                    footer={!isMultiSelectMode && webUrl(item.url) && <StatsButton
                      page={{ url: item.url!, title: item.title || item.url! }} open={setInspect} />}
                    timeLabel={dateToDisplay ? formatDate(dateToDisplay) : undefined}
                    isMultiSelectMode={isMultiSelectMode}
                    isSelected={selectedIds.has(item.id)}
                    onSelect={() => toggleBookmarkSelection(item.id)}
                />
              );
            }) : (
                <p className="text-center text-secondary pt-10 col-span-full">
                    {searchTerm ? "没有找到符合条件的书签。" : "此文件夹为空。"}
                </p>
            )}
        </div>
        {bookmarksToDisplay.length > limit && (
          <button className="secondary-btn block mx-auto mt-6" onClick={() => setLimit(limit + PAGE_SIZE)}>
            显示更多书签（已显示 {limit} / {bookmarksToDisplay.length}）
          </button>
        )}
        </>}
      </main>

      {inspect && <VisitDetails page={inspect} close={() => setInspect(undefined)} />}
      {editingItem && (
        <EditModal 
            item={editingItem} 
            onClose={() => setEditingItem(null)} 
            onSave={handleSaveEdit}
        />
      )}

      {isMoveModalOpen && <MoveBookmarksModal onClose={() => setIsMoveModalOpen(false)} onMove={handleBulkMove} />}
      {isAddTagsModalOpen && <AddTagsModal onClose={() => setIsAddTagsModalOpen(false)} onSave={handleBulkAddTags} />}
      
      {showReorderConfirm && (() => {
        const sortOrderOptions: { [key: string]: string } = {
            'dateAdded-desc': '按添加日期(降序)',
            'dateAdded-asc': '按添加日期(升序)',
            'dateLastUsed-desc': '按最近使用(降序)',
            'dateLastUsed-asc': '按最近使用(升序)',
            'title-asc': '按名称(A-Z)',
            'title-desc': '按名称(Z-A)',
        };
        const currentSortText = sortOrderOptions[`${sortOrder.key}-${sortOrder.order}`];

        return (
            <ReorderConfirmModal
                onClose={() => setShowReorderConfirm(false)}
                onConfirm={handleConfirmReorder}
                sortOrderText={currentSortText}
                isLoading={isBulkUpdating}
            />
        )
      })()}

      {isAutoOrganizeModalOpen && (
        <AutoOrganizeModal
          isOpen={isAutoOrganizeModalOpen}
          onClose={handleAutoOrganizeModalClose}
          bookmarks={bookmarks}
          isBulkUpdating={isBulkUpdating}
          applyBookmarkOrganization={applyBookmarkOrganization}
        />
      )}

      {isOrganizeModalOpen && (
        <OrganizeBookmarksModal
          onClose={() => setIsOrganizeModalOpen(false)}
          onConfirm={handleOrganizeConfirm}
          isLoading={isOrganizeProgressModalOpen}
        />
      )}

      {pendingPlan.length > 0 && <ReviewPlan plan={pendingPlan} bookmarks={bookmarks}
        close={() => setPendingPlan([])}
        apply={async items => {
          try { await applyBookmarkOrganizationBatch(items); }
          finally { await refreshBookmarks(); }
        }} />}

      {isOrganizeProgressModalOpen && (
        <OrganizeProgressModal
          isOpen={isOrganizeProgressModalOpen}
          onClose={handleOrganizeProgressClose}
          progress={(organizeProgress.processedCount / Math.max(organizeProgress.totalCount, 1)) * 100}
          currentBatch={organizeProgress.currentBatch}
          totalBatches={organizeProgress.totalBatches}
          processedCount={organizeProgress.processedCount}
          totalCount={organizeProgress.totalCount}
          currentStatus={organizeProgress.currentStatus}
          busy={organizeAbortController !== null}
          retry={organizeFailed ? () => handleOrganizeConfirm('organize') : undefined}
        />
      )}

      <SelectionActionBar
        selectionCount={selectedBookmarkIds.length}
        actions={bookmarkPageActions}
        onCancel={toggleMultiSelectMode}
      />
    </div>
  );
};
