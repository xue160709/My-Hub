import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { EnhancedBookmark, BookmarkOrganization } from '../../../types/bookmarks';
import { getAllBookmarkTags, addBookmarkTag, deleteBookmarkTag, appendBookmarkTags } from '../../../db/indexedDB';
import { SortOrder } from '../types';
import { applyFolderPlan, type FolderPlan } from '../../../lib/folderPlan';

const STORAGE_KEY = 'bookmark_sort_order';
const DEFAULT_SORT_ORDER: SortOrder = { key: 'dateAdded', order: 'desc' };

const getSortOrderFromStorage = (): SortOrder => {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) {
      return JSON.parse(stored);
    }
  } catch (error) {
    console.error('Error reading sort order from localStorage:', error);
  }
  return DEFAULT_SORT_ORDER;
};

const setSortOrderInStorage = (sortOrder: SortOrder) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sortOrder));
  } catch (error) {
    console.error('Error saving sort order to localStorage:', error);
  }
};

const mergeTagsIntoBookmarks = (
  nodes: chrome.bookmarks.BookmarkTreeNode[],
  tagsMap: Map<string, string[]>
): EnhancedBookmark[] => {
  return nodes.map(node => {
    const enhancedNode: EnhancedBookmark = {
      ...node,
      // 使用 URL 作为主键匹配标签，只有书签（有URL）才有标签
      tags: node.url ? (tagsMap.get(node.url) || []) : [],
    };
    if (node.children) {
      enhancedNode.children = mergeTagsIntoBookmarks(node.children, tagsMap);
    }
    return enhancedNode;
  });
};

const sortBookmarksRecursively = (
  nodes: EnhancedBookmark[],
  sortOrder: SortOrder
): EnhancedBookmark[] => {
  const sortedNodes = [...nodes].sort((a, b) => {
    const aIsFolder = !a.url;
    const bIsFolder = !b.url;

    if (aIsFolder !== bIsFolder) {
      return aIsFolder ? -1 : 1;
    }

    const { key, order } = sortOrder;
    
    if (key === 'title') {
      const titleA = a.title.toLowerCase();
      const titleB = b.title.toLowerCase();
      if (titleA === titleB) return 0;
      const result = titleA.localeCompare(titleB);
      return order === 'asc' ? result : -result;
    }
    
    let valA = 0;
    let valB = 0;

    if (key === 'dateLastUsed') {
      valA = a.dateLastUsed || 0;
      valB = b.dateLastUsed || 0;
    } else {
      valA = a.dateAdded || 0;
      valB = b.dateAdded || 0;
    }

    if (valA === valB) return 0;

    return order === 'asc' ? valA - valB : valB - valA;
  });

  return sortedNodes.map(node => {
    if (node.children && node.children.length > 0) {
      return { ...node, children: sortBookmarksRecursively(node.children, sortOrder) };
    }
    return node;
  });
};

export function useBookmarks() {
  const [loadError, setLoadError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [sortOrder, setSortOrder] = useState<SortOrder>(getSortOrderFromStorage);
  const [rawBookmarks, setRawBookmarks] = useState<EnhancedBookmark[]>([]);
  const bookmarks = useMemo(() => sortBookmarksRecursively(rawBookmarks, sortOrder), [rawBookmarks, sortOrder]);
  // 多选模式状态管理
  const [isMultiSelectMode, setIsMultiSelectMode] = useState(false);
  const [selectedBookmarkIds, setSelectedBookmarkIds] = useState<string[]>([]);
  const [isBulkUpdating, setIsBulkUpdating] = useState(false);
  const isBulkUpdatingRef = useRef(isBulkUpdating);

  useEffect(() => {
    isBulkUpdatingRef.current = isBulkUpdating;
  }, [isBulkUpdating]);

  const fetchId = useRef(0);
  const fetchData = useCallback(async () => {
    const id = ++fetchId.current;
    try {
      const [bookmarkTree, allTags] = await Promise.all([chrome.bookmarks.getTree(), getAllBookmarkTags()]);
      // 使用 URL 作为主键构建映射表
      const tagsMap = new Map(allTags.map(bt => [bt.url, bt.tags]));

      const mergedBookmarks = mergeTagsIntoBookmarks(bookmarkTree[0].children || [], tagsMap);
      // Chrome includes dateLastUsed in the tree. Avoid a history request per bookmark.
      if (id === fetchId.current) { setRawBookmarks(mergedBookmarks); setLoadError(false); }
    } catch (error) {
      if (id === fetchId.current) setLoadError(true);
      console.error('Error fetching bookmarks:', error);
    } finally {
      if (id === fetchId.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();

    let timer: ReturnType<typeof setTimeout>;
    const listener = () => {
      clearTimeout(timer);
      if (!isBulkUpdatingRef.current) timer = setTimeout(fetchData, 75);
    };
    chrome.bookmarks.onChanged.addListener(listener);
    chrome.bookmarks.onCreated.addListener(listener);
    chrome.bookmarks.onMoved.addListener(listener);
    chrome.bookmarks.onRemoved.addListener(listener);

    return () => {
      clearTimeout(timer);
      fetchId.current++;
      chrome.bookmarks.onChanged.removeListener(listener);
      chrome.bookmarks.onCreated.removeListener(listener);
      chrome.bookmarks.onMoved.removeListener(listener);
      chrome.bookmarks.onRemoved.removeListener(listener);
    };
  }, [fetchData]);

  const updateSortOrder = useCallback((newSortOrder: SortOrder) => {
    setSortOrderInStorage(newSortOrder);
    setSortOrder(newSortOrder);
  }, []);

  const updateBookmarkTags = async (id: string, tags: string[]) => {
    // 首先获取书签的 URL
    const bookmarkNodes = await chrome.bookmarks.get(id);
    const bookmarkUrl = bookmarkNodes[0]?.url;
    
    if (!bookmarkUrl) {
      throw new Error('未找到书签网址。');
    }
    
    if (tags.length > 0) {
      await addBookmarkTag({ url: bookmarkUrl, tags });
    } else {
      await deleteBookmarkTag(bookmarkUrl);
    }
    await fetchData(); // Re-fetch to update state
  };

  const deleteBookmark = async (id: string) => {
    try {
      const node = await chrome.bookmarks.get(id);
      if (node[0].children) {
        await chrome.bookmarks.removeTree(id);
      } else {
        await chrome.bookmarks.remove(id);
      }
      // Listener will auto-refresh
    } catch (error) {
      console.error(`Error deleting bookmark ${id}:`, error);
    }
  };

  const updateBookmark = async (id: string, changes: { title?: string, url?: string }) => {
    await chrome.bookmarks.update(id, changes);
  };

  // 文件夹管理函数
  const createFolder = async (parentId: string, title: string) => {
    try {
      await chrome.bookmarks.create({ parentId, title });
      // Listener will auto-refresh
    } catch (error) {
      console.error(`Error creating folder:`, error);
    }
  };

  const renameFolder = async (id: string, newTitle: string) => {
    try {
      await chrome.bookmarks.update(id, { title: newTitle });
      // Listener will auto-refresh
    } catch (error) {
      console.error(`Error renaming folder ${id}:`, error);
    }
  };

  const deleteFolder = async (id: string, strategy: 'deleteAll' | 'moveContents') => {
    try {
      if (strategy === 'deleteAll') {
        await chrome.bookmarks.removeTree(id);
      } else {
        // 获取文件夹的子项
        const children = await chrome.bookmarks.getChildren(id);
        // 默认移动到书签栏（通常是 '1'）
        const bookmarkBar = await chrome.bookmarks.getTree();
        const bookmarkBarId = bookmarkBar[0].children?.find(child => child.title === '书签栏' || child.title === 'Bookmarks bar')?.id || '1';
        
        // 移动所有子项到书签栏
        for (const child of children) {
          await chrome.bookmarks.move(child.id, { parentId: bookmarkBarId });
        }
        
        // 删除空文件夹
        await chrome.bookmarks.remove(id);
      }
      // Listener will auto-refresh
    } catch (error) {
      console.error(`Error deleting folder ${id}:`, error);
    }
  };

  const moveBookmark = async (id: string, newParentId: string) => {
    await chrome.bookmarks.move(id, { parentId: newParentId });
  };

  // 批量操作函数
  const moveBookmarks = async (ids: string[], targetParentId: string) => {
    isBulkUpdatingRef.current = true;
    setIsBulkUpdating(true);
    try {
      for (const id of ids) await chrome.bookmarks.move(id, { parentId: targetParentId });
    } finally {
      isBulkUpdatingRef.current = false;
      setIsBulkUpdating(false);
      await fetchData();
    }
  };

  const addTagsToBookmarks = async (ids: string[], tags: string[]) => {
    if (!ids.length || !tags.length) return;
    const nodes = await chrome.bookmarks.get([ids[0], ...ids.slice(1)]);
    const rows = nodes.flatMap(node => node.url ? [{ url: node.url, tags }] : []);
    await appendBookmarkTags(rows);
    await fetchData();
  };

  const deleteBookmarks = async (ids:string[]) => {
    setIsBulkUpdating(true);
    try {
      for (const id of ids) {
        await chrome.bookmarks.remove(id);
      }
      await fetchData();
    } catch (error) {
      console.error(`Error deleting bookmarks:`, error);
    } finally {
      setIsBulkUpdating(false);
    }
  };

  const applyBookmarkOrganization = async (tree: FolderPlan[]) => {
    isBulkUpdatingRef.current = true;
    setIsBulkUpdating(true);
    try {
      await applyFolderPlan(tree);
    } finally {
      isBulkUpdatingRef.current = false;
      setIsBulkUpdating(false);
      await fetchData();
    }
  };

  const applyBookmarkOrganizationBatch = async (plan: BookmarkOrganization[]) => {
    if (!plan.length) return;
    isBulkUpdatingRef.current = true;
    setIsBulkUpdating(true);
    try {
      const ids = new Set<string>();
      for (const entry of plan) {
        ids.add(entry.bookmarkId);
        if (entry.newParentId) ids.add(entry.newParentId);
      }
      const [first, ...rest] = ids;
      const live = await chrome.bookmarks.get([first, ...rest]);
      const byId = new Map(live.map(node => [node.id, node]));
      const updates: { url: string; tags: string[] }[] = [];
      for (const item of plan) {
        const bookmark = byId.get(item.bookmarkId);
        if (!item.url || bookmark?.url !== item.url || bookmark.unmodifiable) {
          throw new Error('书签已变化，请重新生成建议。');
        }
        if (item.newParentId) {
          const target = byId.get(item.newParentId);
          if (!target || target.url || target.unmodifiable) throw new Error('目标文件夹已变化，请重新生成建议。');
        }
        if (item.tags?.length) updates.push({ url: item.url, tags: item.tags });
      }
      for (const { bookmarkId, newParentId } of plan) {
        if (newParentId && byId.get(bookmarkId)?.parentId !== newParentId) {
          await chrome.bookmarks.move(bookmarkId, { parentId: newParentId });
        }
      }
      await appendBookmarkTags(updates);
    } finally {
      isBulkUpdatingRef.current = false;
      setIsBulkUpdating(false);
    }
  };

  // 多选模式管理
  const toggleMultiSelectMode = () => {
    setIsMultiSelectMode(!isMultiSelectMode);
    if (isMultiSelectMode) {
      setSelectedBookmarkIds([]);
    }
  };

  const toggleBookmarkSelection = (id: string) => {
    setSelectedBookmarkIds(prev => 
      prev.includes(id) 
        ? prev.filter(bookmarkId => bookmarkId !== id)
        : [...prev, id]
    );
  };

  const clearSelection = () => {
    setSelectedBookmarkIds([]);
  };

  const reorderBookmarksInChrome = async (orderedIds: string[]) => {
    setIsBulkUpdating(true);
    try {
      for (let i = 0; i < orderedIds.length; i++) {
        await chrome.bookmarks.move(orderedIds[i], { index: i });
      }
      await fetchData();
    } catch (error) {
      console.error('Error reordering bookmarks in Chrome:', error);
    } finally {
      setIsBulkUpdating(false);
    }
  };

  return {
    bookmarks,
    loading, loadError,
    isBulkUpdating,
    sortOrder,
    updateSortOrder,
    updateBookmarkTags,
    deleteBookmark,
    updateBookmark,
    refreshBookmarks: fetchData,
    // 多选模式
    isMultiSelectMode,
    selectedBookmarkIds,
    toggleMultiSelectMode,
    toggleBookmarkSelection,
    clearSelection,
    // 文件夹管理
    createFolder,
    renameFolder,
    deleteFolder,
    moveBookmark,
    // 批量操作
    moveBookmarks,
    addTagsToBookmarks,
    deleteBookmarks,
    reorderBookmarksInChrome,
    applyBookmarkOrganization,
    applyBookmarkOrganizationBatch,
  };
}
