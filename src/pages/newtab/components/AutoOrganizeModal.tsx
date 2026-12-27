import ActiveModel from '../../../components/ActiveModel';
import React, { useState, useEffect, useRef } from 'react';
import { Modal } from '../../../components/Modal';
import { EnhancedBookmark } from '../../../types/bookmarks';
import { BookmarkFolderTree } from './BookmarkFolderTree';
import { sendMessage } from '../../../services/llmService';
import { getBookmarkOrganizationSystemPrompt } from '../../../lib/bookmarkOrganizationPrompts';
import { extractFolderStructure, extractBookmarksForLlm } from '../utils';
import { jsonrepair } from 'jsonrepair';

import { validateFolderPlan, type FolderPlan } from '../../../lib/folderPlan';

function displayFolders(nodes: FolderPlan[], parentId = '0'): EnhancedBookmark[] {
  return nodes.map(({ title, children }, index) => {
    const id = crypto.randomUUID();
    return { id, title, parentId, index, syncing: false, children: displayFolders(children, id) };
  });
}

function folderNames(nodes: EnhancedBookmark[]): FolderPlan[] {
  return nodes.map(node => ({ title: node.title, children: folderNames(node.children ?? []) }));
}

interface AutoOrganizeModalProps {
  isOpen: boolean;
  onClose: (refresh?: boolean) => void;
  bookmarks: EnhancedBookmark[];
  isBulkUpdating: boolean;
  applyBookmarkOrganization: (tree: FolderPlan[]) => Promise<void>;
}

export const AutoOrganizeModal: React.FC<AutoOrganizeModalProps> = ({ 
    isOpen, 
    onClose, 
    bookmarks,
    isBulkUpdating,
    applyBookmarkOrganization,
}) => {
  const [editableGeneratedTree, setEditableGeneratedTree] = useState<EnhancedBookmark[] | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const finalIsLoading = isLoading || isBulkUpdating;

  useEffect(() => () => abortControllerRef.current?.abort(), []);

  const handleGenerate = async () => {
    setIsLoading(true);
    setError(null);

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    const bookmarksToOrganize = extractBookmarksForLlm(bookmarks);

    if (Object.keys(bookmarksToOrganize).length === 0) {
        setError("暂无可整理的书签。");
        setIsLoading(false);
        return;
    }
    
    const folderStructure = extractFolderStructure(bookmarks);

    const systemPrompt = getBookmarkOrganizationSystemPrompt(JSON.stringify(folderStructure, null, 2));
    const userPrompt = `Here is the list of my bookmarks. Please organize them for me:\n\n${JSON.stringify(bookmarksToOrganize, null, 2)}`;
    

    try {
        await sendMessage(
            [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: userPrompt }
            ],
            {
                onUpdate: () => {}, // Not used in non-streaming mode
                onFinish: (fullResponse) => {
                    if (controller.signal.aborted) return;
                    if (!fullResponse) {
                        setError("模型返回了空内容。");
                        setIsLoading(false);
                        return;
                    }
                    try {
                        const startIndex = fullResponse.indexOf('[');
                        const endIndex = fullResponse.lastIndexOf(']');
                        let jsonString = fullResponse;

                        if (startIndex !== -1 && endIndex !== -1) {
                            jsonString = fullResponse.substring(startIndex, endIndex + 1);
                        } else {
                            console.warn("Could not find a clear JSON array, attempting to repair the whole string.");
                        }
                        
                        const repairedJson = jsonrepair(jsonString);
                        const plan = validateFolderPlan(JSON.parse(repairedJson), bookmarks);
                        setEditableGeneratedTree(displayFolders(plan));
                    } catch (e) {
                        setError(e instanceof Error && e.name === 'Error' ? e.message : '无法解析模型生成的结构，请重试。');
                    } finally {
                        setIsLoading(false);
                    }
                },
                onError: (err) => {
                    if (controller.signal.aborted) return;
                    setError(err.message || "生成失败，请重试。");
                    setIsLoading(false);
                },
            },
            controller.signal,
            { stream: false, localSystem: 'Return only a JSON array of folders with title and children fields, no bookmarks. Keep existing top-level titles. Use up to three levels. Existing folders: ' + JSON.stringify(folderStructure) }
        );
    } catch (err) {
        if ((err as Error).name !== 'AbortError') {
            console.error("handleGenerate: Failed to send message:", err);
            setError((err as Error).message || "生成失败，请重试。");
            setIsLoading(false);
        }
    }
  };
  
  const handleApplyChanges = async () => {
    if (!editableGeneratedTree) return;
    setError(null);
    try {
        const rawTreeToApply = folderNames(editableGeneratedTree);
        await applyBookmarkOrganization(rawTreeToApply);
        onClose(); // No need to pass true, refresh is handled by the hook
    } catch (error) {
        console.error("handleApplyChanges: Failed to apply new bookmark tree:", error);
        setError('未能全部创建文件夹，请检查书签后重试。' + (error as Error).message);
    }
  };

  const handleClose = () => {
      if (isBulkUpdating) return;
      if (abortControllerRef.current) {
          abortControllerRef.current.abort();
      }
      onClose();
  }

  const handleInMemoryRename = async (id: string, newTitle: string) => {
    setEditableGeneratedTree(prevTree => {
        if (!prevTree) return null;
        const newTree = JSON.parse(JSON.stringify(prevTree)); // Deep copy
        const rename = (nodes: EnhancedBookmark[]): boolean => {
            for (const node of nodes) {
                if (node.id === id) {
                    node.title = newTitle;
                    return true;
                }
                if (node.children && rename(node.children)) return true;
            }
            return false;
        };
        rename(newTree);
        return newTree;
    });
  };

  const handleInMemoryDelete = async (id: string) => {
    setEditableGeneratedTree(prevTree => {
        if (!prevTree) return null;
        const deleteNode = (nodes: EnhancedBookmark[], targetId: string): EnhancedBookmark[] => {
            return nodes.filter(node => {
                if (node.id === targetId) return false;
                if (node.children) {
                    node.children = deleteNode(node.children, targetId);
                }
                return true;
            });
        };
        return deleteNode(JSON.parse(JSON.stringify(prevTree)), id);
    });
  };

  const handleInMemoryCreate = async (parentId: string, title: string) => {
    setEditableGeneratedTree(prevTree => {
        if (!prevTree) return null;
        const newTree = JSON.parse(JSON.stringify(prevTree)); // Deep copy
        const newNode: EnhancedBookmark = {
            id: crypto.randomUUID(),
            title,
            parentId,
            index: 0,
            children: [],
            syncing: false
        };
        const add = (nodes: EnhancedBookmark[]): boolean => {
            for (const node of nodes) {
                if (node.id === parentId) {
                    node.children = node.children ? [...node.children, newNode] : [newNode];
                    node.children.forEach((child, index) => child.index = index);
                    return true;
                }
                if (node.children && add(node.children)) return true;
            }
            return false;
        };
        add(newTree);
        return newTree;
    });
  };

  return (
    <Modal isOpen={isOpen} onClose={handleClose} title="AI 自动整理文件夹" widthClass="max-w-4xl">
        <ActiveModel />
        <p className="text-sm text-gray-600 mb-3">确认后仅补充缺少的文件夹，保留现有书签和目录。</p>
        {error && <div role="alert" className="mb-4 text-red-700 p-3 bg-red-50 rounded-lg text-sm">{error}{editableGeneratedTree && ' 已保留上一次的预览。'}</div>}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="min-w-0 min-h-36 max-h-[44dvh] overflow-y-auto border border-gray-200 rounded-lg p-4">
                <h4 className="text-lg font-semibold mb-2">当前结构</h4>
                <BookmarkFolderTree nodes={bookmarks} selectedFolderId="" onSelectFolder={() => {}} disableContextMenu={true} createFolder={async () => {}} renameFolder={async () => {}} deleteFolder={async () => {}} />
            </div>
            <div className="min-w-0 min-h-36 max-h-[44dvh] overflow-y-auto border border-gray-200 rounded-lg p-4 bg-gray-50">
                <h4 className="text-lg font-semibold mb-2">生成结构</h4>
                {finalIsLoading && !editableGeneratedTree && <div className="flex items-center justify-center h-full text-gray-500"><p>AI 正在生成中...</p></div>}
                {editableGeneratedTree ? (
                     <BookmarkFolderTree preview nodes={editableGeneratedTree} selectedFolderId="" onSelectFolder={() => {}} disableContextMenu={finalIsLoading} createFolder={handleInMemoryCreate} renameFolder={handleInMemoryRename} deleteFolder={handleInMemoryDelete} />
                ) : (
                    !finalIsLoading && <div className="flex items-center justify-center h-full text-gray-500"><p>点击下方按钮开始生成...</p></div>
                )}
            </div>
        </div>
        <div className="tree-actions flex flex-wrap gap-2 justify-end mt-3">
            <button onClick={handleClose} className="px-5 py-2 rounded-full text-main bg-secondary hover:bg-gray-200 transition" disabled={isBulkUpdating}>取消</button>
            {editableGeneratedTree ? (
                <>
                    <button onClick={handleGenerate} className="px-5 py-2 rounded-full text-main bg-secondary hover:bg-gray-200 transition" disabled={finalIsLoading}>{isLoading ? '生成中…' : '重新生成'}</button>
                    <button onClick={handleApplyChanges} className="px-5 py-2 rounded-full text-white bg-black hover:bg-gray-800 transition" disabled={finalIsLoading}>{isBulkUpdating ? '应用中…' : '确定'}</button>
                </>
            ) : (
                <button onClick={handleGenerate} className="px-5 py-2 rounded-full text-white bg-black hover:bg-gray-800 transition" disabled={finalIsLoading}>{finalIsLoading ? '生成中...' : 'AI 自动整理'}</button>
            )}
        </div>
    </Modal>
  );
};
