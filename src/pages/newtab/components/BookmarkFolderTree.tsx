import { useDismissMenu } from '../../../hooks/useDismissMenu';
import { Modal } from '../../../components/Modal';
import { Icon } from '../../../components/Icon';
import React, { useState, useRef } from 'react';
import { EnhancedBookmark } from '../../../types/bookmarks';

// =================================================================================
// Modals
// =================================================================================

const FolderModal: React.FC<{
    mode: 'create' | 'rename';
    folderName?: string;
    onSave: (name: string) => void;
    onClose: () => void;
}> = ({ mode, folderName, onSave, onClose }) => {
    const [name, setName] = useState(folderName || '');

    const handleSave = () => {
        if (name.trim()) {
            onSave(name.trim());
            onClose();
        }
    };

    return (
        <Modal isOpen onClose={onClose} widthClass="max-w-sm" title={mode === 'create' ? '新建文件夹' : '重命名文件夹'}>
                <input
                    type="text"
                    value={name}
                    onChange={e => setName(e.target.value)}
                    placeholder="文件夹名称"
                    className="w-full mt-1 px-4 py-2 bg-secondary rounded-lg focus:outline-none focus:ring-2 focus:ring-gray-300"
                    autoFocus
                    aria-label="文件夹名称"
                    maxLength={128}
                    onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && handleSave()}
                />
                <div className="flex justify-end space-x-4 mt-8">
                    <button onClick={onClose} className="px-5 py-2 rounded-full text-main bg-secondary hover:bg-gray-200 transition">取消</button>
                    <button onClick={handleSave} className="px-5 py-2 rounded-full text-white bg-black hover:bg-gray-800 transition">保存</button>
                </div>
        </Modal>
    );
};

const DeleteConfirmModal: React.FC<{
    folder: EnhancedBookmark;
    onConfirm: (strategy: 'deleteAll' | 'moveContents') => void;
    onClose: () => void;
}> = ({ folder, onConfirm, onClose }) => {
    return (
        <Modal isOpen onClose={onClose} widthClass="max-w-md" title="删除文件夹">
                <p className="text-secondary mb-6">确认删除“{folder.title}”吗？</p>
                <div className="space-y-4">
                    <button
                        onClick={() => onConfirm('deleteAll')}
                        className="w-full text-left px-5 py-3 rounded-lg text-red-600 bg-red-50 hover:bg-red-100 transition"
                    >
                        <p className="font-semibold">删除文件夹及其全部内容</p>
                        <p className="text-sm text-red-500">将永久删除其中的 {folder.children?.length || 0} 个项目，此操作无法撤销。</p>
                    </button>
                    <button
                        onClick={() => onConfirm('moveContents')}
                        className="w-full text-left px-5 py-3 rounded-lg text-main bg-secondary hover:bg-gray-200 transition"
                    >
                        <p className="font-semibold">仅删除文件夹并保留内容</p>
                        <p className="text-sm text-gray-500">内容将移动到书签栏。</p>
                    </button>
                </div>
                <div className="flex justify-end mt-8">
                    <button onClick={onClose} className="px-5 py-2 rounded-full text-main bg-secondary hover:bg-gray-200 transition">取消</button>
                </div>
        </Modal>
    );
};


// =================================================================================
// Main Component & Sub-components
// =================================================================================

interface BookmarkFolderTreeProps {
  preview?: boolean;
  nodes: EnhancedBookmark[];
  selectedFolderId: string;
  onSelectFolder: (id: string) => void;
  createFolder: (parentId: string, title: string) => Promise<void>;
  renameFolder: (id: string, newTitle: string) => Promise<void>;
  deleteFolder: (id: string, strategy: 'deleteAll' | 'moveContents') => Promise<void>;
  disableContextMenu?: boolean;
}

interface FolderNodeProps {
    preview?: boolean;
    node: EnhancedBookmark;
    selectedFolderId: string;
    onSelectFolder: (id: string) => void;
    level: number;
    actions: {
      createFolder: (parentId: string, title: string) => Promise<void>;
      renameFolder: (id: string, newTitle: string) => Promise<void>;
      deleteFolder: (id: string, strategy: 'deleteAll' | 'moveContents') => Promise<void>;
    };
    disableContextMenu?: boolean;
}

const FolderNode: React.FC<FolderNodeProps> = ({ node, selectedFolderId, onSelectFolder, level, actions, disableContextMenu, preview }) => {
  const isSelected = node.id === selectedFolderId;
  const hasChildren = node.children && node.children.some(child => child.url === undefined);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  useDismissMenu(menuRef, menuOpen, setMenuOpen);
  
  const [modal, setModal] = useState<'create' | 'rename' | 'delete' | null>(null);

  const handleCreateFolder = async (name: string) => {
    await actions.createFolder(node.id, name);
  };
  const handleRenameFolder = async (name: string) => {
    await actions.renameFolder(node.id, name);
  };
  const handleDeleteFolder = async (strategy: 'deleteAll' | 'moveContents') => {
    await actions.deleteFolder(node.id, strategy);
    setModal(null);
  };

  return (
    <>
      <div className={`group relative ${menuOpen ? 'z-50' : ''}`}>
        <a
          href="#"
          onClick={(e) => {
            e.preventDefault();
            onSelectFolder(node.id);
          }}
          className={`flex items-center py-2 pr-9 rounded-lg text-sm transition-colors ${
            isSelected
              ? 'bg-gray-200 text-main font-semibold'
              : 'text-gray-500 hover:bg-gray-100 hover:text-main'
          }`}
          style={{ paddingLeft: `${Math.min(level * 14, 72) + 8}px` }}
        >
          <Icon name="folder" className="mr-2" />
          <span className="truncate" title={node.title}>{node.title}</span>
        </a>
        
        {!disableContextMenu && !node.unmodifiable && (
            <div className="absolute right-0 top-1/2 -translate-y-1/2" ref={menuRef}>
                <button 
                    className="p-1 rounded-full hover:bg-gray-200 opacity-0 focus-visible:opacity-100 group-hover:opacity-100 transition-opacity"
                    aria-expanded={menuOpen} aria-label={node.title + ' 的操作'} onClick={() => setMenuOpen(!menuOpen)}
                >
                    <Icon name="more" className="" />
                </button>
                {menuOpen && (
                    <div
                        className="absolute right-0 mt-2 w-40 bg-white rounded-xl shadow-lg z-[1000] border border-gray-200"
                        onMouseDown={(e) => { e.stopPropagation(); e.preventDefault(); }}
                        onMouseUp={(e) => { e.stopPropagation(); e.preventDefault(); }}
                        onClick={(e) => { e.stopPropagation(); e.preventDefault(); }}
                        onContextMenu={(e) => { e.stopPropagation(); e.preventDefault(); }}
                    >
                        <div className="py-1 select-none">
                            {(!preview || level < 2) && <button onClick={() => { setModal('create'); setMenuOpen(false); }} className="flex w-full items-center px-4 py-2 text-sm text-gray-700 hover:bg-gray-100">
                                <Icon name="folder" className="mr-2" />新建文件夹
                            </button>}
                            {level > 0 && (
                                <>
                                    <button onClick={() => { setModal('rename'); setMenuOpen(false); }} className="flex w-full items-center px-4 py-2 text-sm text-gray-700 hover:bg-gray-100">
                                        <Icon name="edit" className="mr-2" />重命名
                                    </button>
                                    <button onClick={() => { setModal('delete'); setMenuOpen(false); }} className="flex w-full items-center px-4 py-2 text-sm text-red-600 hover:bg-red-50">
                                        <Icon name="delete" className="mr-2" />{preview ? '从预览移除' : '删除'}
                                    </button>
                                </>
                            )}
                        </div>
                    </div>
                )}
            </div>
        )}
      </div>
      {hasChildren && (
        <div>
          {node.children &&
            node.children
              .filter(child => child.url === undefined) // Only render folders
              .map(childNode => (
                <FolderNode
                  key={childNode.id}
                  node={childNode}
                  selectedFolderId={selectedFolderId}
                  onSelectFolder={onSelectFolder}
                  level={level + 1}
                  preview={preview}
                  actions={actions}
                  disableContextMenu={disableContextMenu}
                />
              ))}
        </div>
      )}
      
      {modal === 'create' && <FolderModal mode="create" onSave={handleCreateFolder} onClose={() => setModal(null)} />}
      {modal === 'rename' && <FolderModal mode="rename" folderName={node.title} onSave={handleRenameFolder} onClose={() => setModal(null)} />}
      {modal === 'delete' && (preview ?
        <Modal isOpen onClose={() => setModal(null)} title="从预览移除">
          <p>移除预览中的“{node.title}”及其子目录？现有书签和文件夹都将保留。</p>
          <div className="flex justify-end gap-4 mt-6">
            <button onClick={() => setModal(null)}>取消</button>
            <button className="primary-btn" onClick={() => handleDeleteFolder('deleteAll')}>确认移除</button>
          </div>
        </Modal> :
        <DeleteConfirmModal folder={node} onConfirm={handleDeleteFolder} onClose={() => setModal(null)} />)}
    </>
  );
};

export const BookmarkFolderTree: React.FC<BookmarkFolderTreeProps> = ({ nodes, selectedFolderId, onSelectFolder, disableContextMenu, preview, ...actions }) => {
  const folders = nodes.filter(node => node.url === undefined);

  return (
    <nav className="space-y-1">
      {folders.map(node => (
        <FolderNode 
            key={node.id} 
            node={node} 
            selectedFolderId={selectedFolderId} 
            onSelectFolder={onSelectFolder}
            level={0}
            preview={preview}
            actions={actions}
            disableContextMenu={disableContextMenu}
        />
      ))}
    </nav>
  );
};
