import React, { useEffect, useState } from 'react';

interface BookmarkTreeProps {
  selectedFolder: string;
  setSelectedFolder: (folderId: string) => void;
}

const BookmarkTree: React.FC<BookmarkTreeProps> = ({ selectedFolder, setSelectedFolder }) => {
  const [bookmarkTree, setBookmarkTree] = useState<chrome.bookmarks.BookmarkTreeNode[]>([]);

  useEffect(() => {
    chrome.bookmarks.getTree(tree => {
      setBookmarkTree(tree[0].children || []);
    });
  }, []);

  const renderOptions = (nodes: chrome.bookmarks.BookmarkTreeNode[], level = 0): React.ReactNode[] => {
    return nodes.flatMap(node => {
      if (node.children) { // It's a folder
        const prefix = '\u00A0\u00A0'.repeat(level);
        return [
          <option key={node.id} value={node.id}>
            {prefix}{node.title}
          </option>,
          ...renderOptions(node.children, level + 1),
        ];
      }
      return [];
    });
  };

  return (
    <select
      aria-label="保存文件夹" value={selectedFolder}
      onChange={e => setSelectedFolder(e.target.value)}
      className="w-full px-4 py-3 bg-secondary rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-400 appearance-none"
    >
      {!selectedFolder && <option value="" disabled>请选择目标文件夹</option>}
      {renderOptions(bookmarkTree)}
    </select>
  );
};

export default BookmarkTree;
