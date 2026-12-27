// A simple utility to format time difference
export function timeAgo(timestamp: number): string {
  const now = Date.now();
  const seconds = Math.floor((now - timestamp) / 1000);

  let interval = seconds / 31536000;
  if (interval >= 1) {
    return Math.floor(interval) + ' 年前';
  }
  interval = seconds / 2592000;
  if (interval >= 1) {
    return Math.floor(interval) + ' 个月前';
  }
  interval = seconds / 86400;
  if (interval >= 1) {
    return Math.floor(interval) + ' 天前';
  }
  interval = seconds / 3600;
  if (interval >= 1) {
    return Math.floor(interval) + ' 小时前';
  }
  interval = seconds / 60;
  if (interval >= 1) {
    return Math.floor(interval) + ' 分钟前';
  }
  return Math.floor(seconds) + ' 秒前';
}

export const formatDate = (timestamp: number): string => {
    if (!timestamp) return '';
    const date = new Date(timestamp);
    const year = date.getFullYear();
    const month = (date.getMonth() + 1).toString().padStart(2, '0');
    const day = date.getDate().toString().padStart(2, '0');
    return `${year}-${month}-${day}`;
};

import { EnhancedBookmark } from '../../types/bookmarks';

// Type for folder structure sent to LLM
type LlmFolder = {
  title: string;
  children?: LlmFolder[];
};

// Extracts bookmarks into a structured object for the LLM prompt.
export const extractBookmarksForLlm = (nodes: EnhancedBookmark[]): Record<string, string[]> => {
  const bookmarksByFolder: Record<string, string[]> = {};

  const traverse = (node: EnhancedBookmark, path: string[]) => {
    if (node.children) {
      const currentPath = [...path, node.title].join(' > ');
      const bookmarkTitles = node.children.filter(child => child.url).map(child => child.title);
      if (bookmarkTitles.length > 0) {
        bookmarksByFolder[currentPath] = bookmarkTitles;
      }
      node.children.filter(child => !child.url).forEach(subfolder => traverse(subfolder, [...path, node.title]));
    }
  };

  // Start traversal from top-level nodes (e.g., Bookmarks Bar, Other Bookmarks)
  nodes.forEach(node => {
    if (!node.url) { // It's a folder
      traverse(node, []);
    }
  });

  return bookmarksByFolder;
};

// Extracts only bookmark titles (items with URLs) into a flat list for the LLM.
export const extractBookmarks = (nodes: EnhancedBookmark[]): string[] => {
  const bookmarkTitles: string[] = [];
  const traverse = (node: EnhancedBookmark) => {
    if (node.url) {
      bookmarkTitles.push(node.title);
    }
    if (node.children) {
      node.children.forEach(traverse);
    }
  };
  nodes.forEach(traverse);
  return bookmarkTitles;
};

// Extracts only the folder structure for the LLM's context.
export const extractFolderStructure = (nodes: EnhancedBookmark[]): LlmFolder[] => {
  const buildFolderTree = (nodes: EnhancedBookmark[]): LlmFolder[] => {
    return nodes
      .filter(node => !node.url) // Only consider folders
      .map(node => {
        const folder: LlmFolder = { title: node.title };
        if (node.children && node.children.some(child => !child.url)) {
          folder.children = buildFolderTree(node.children);
        }
        return folder;
      });
  };
  return buildFolderTree(nodes);
};
