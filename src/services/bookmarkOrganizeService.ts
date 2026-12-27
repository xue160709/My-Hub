import { suggestLocal } from './localBookmarks';
import { EnhancedBookmark } from '../types/bookmarks';
import { sendMessage } from './llmService';
import { extractJsonString, getLLMSettings } from '../lib/llmUtils';
import { getBookmarkOrganizeSystemPrompt, getBookmarkOrganizeUserPrompt } from '../lib/bookmarkOrganizePrompts';
import { getAllBookmarkTags } from '../db/indexedDB';
import { BookmarkOrganization } from '../types/bookmarks';

export interface OrganizeResult {
  id: string;
  tags: string[];
  folder: string | null;
}

export interface OrganizeProgress {
  currentBatch: number;
  totalBatches: number;
  processedCount: number;
  totalCount: number;
  currentStatus: string;
}

export type OrganizeProgressCallback = (progress: OrganizeProgress) => void;

/**
 * 获取根目录中的书签（只包含直接在根目录中的书签，不包括子文件夹中的）
 */
export const getRootBookmarks = (bookmarks: EnhancedBookmark[]): EnhancedBookmark[] => {
  
  const rootBookmarks: EnhancedBookmark[] = [];
  
  // 顶级书签数组通常包含“书签栏”（id '1'）和“其他书签”（id '2'）
  for (const topLevelFolder of bookmarks) {
    if (topLevelFolder.children) {
      for (const node of topLevelFolder.children) {
        // 我们只想要顶级文件夹正下方的书签（带有URL）。
        if (node.url) {
          rootBookmarks.push(node);
        }
      }
    }
  }
  
  return rootBookmarks;
};

/**
 * 获取所有现有文件夹的结构
 */
export const getFoldersStructure = (bookmarks: EnhancedBookmark[]): any => {
  
  const extractFolders = (nodes: EnhancedBookmark[]): any[] => {
    const folders: any[] = [];
    
    for (const node of nodes) {
      if (!node.url) {
        // 这是一个文件夹
        const folder = {
          id: node.id,
          title: node.title,
          children: node.children ? extractFolders(node.children) : []
        };
        folders.push(folder);
      }
    }
    
    return folders;
  };
  
  const structure = extractFolders(bookmarks);
  return structure;
};

/**
 * 批量整理书签
 */
export const organizeBookmarksBatch = async (
  bookmarks: EnhancedBookmark[],
  allBookmarks: EnhancedBookmark[],
  onProgress: OrganizeProgressCallback,
  onBatchOrganized: (plan: BookmarkOrganization[]) => Promise<void>,
  abortSignal?: AbortSignal
): Promise<void> => {
  
  // 获取根目录书签
  const rootBookmarks = getRootBookmarks(bookmarks);
  
  if (rootBookmarks.length === 0) {
    onProgress({
      currentBatch: 1,
      totalBatches: 1,
      processedCount: 0,
      totalCount: 0,
      currentStatus: '没有找到需要整理的根目录书签'
    });
    return;
  }
  
  // A long-running batch must never switch provider or leave local-only mode halfway through.
  const selectedModel = () => {
    const settings = getLLMSettings();
    return settings.prioritizeGeminiNano ? 'local' :
      JSON.stringify([settings.selectedProvider, settings.providers[settings.selectedProvider]]);
  };
  const initialModel = selectedModel();

  // 获取现有标签和文件夹结构
  const existingTags = await getAllBookmarkTags();
  const allTags = Array.from(new Set(existingTags.flatMap(bt => bt.tags)));
  const foldersStructure = getFoldersStructure(allBookmarks);

  const batchSize = initialModel === 'local' ? 5 : 20;
  const batches: EnhancedBookmark[][] = [];
  
  for (let i = 0; i < rootBookmarks.length; i += batchSize) {
    batches.push(rootBookmarks.slice(i, i + batchSize));
  }

  const systemPrompt = getBookmarkOrganizeSystemPrompt(allTags, JSON.stringify(foldersStructure));
  let processedCount = 0;
  
  for (let batchIndex = 0; batchIndex < batches.length; batchIndex++) {
    if (abortSignal?.aborted) {
      return;
    }
    
    const batch = batches[batchIndex];
    const currentBatch = batchIndex + 1;

    onProgress({
      currentBatch,
      totalBatches: batches.length,
      processedCount,
      totalCount: rootBookmarks.length,
      currentStatus: `正在处理第 ${currentBatch} 批书签 (${batch.length} 个)...`
    });
    
    try {
      // 准备批次数据
      const batchData = batch.map(bookmark => ({
        id: bookmark.id,
        title: bookmark.title,
        url: bookmark.url!
      }));
      
      const userPrompt = getBookmarkOrganizeUserPrompt(batchData);

      if (selectedModel() !== initialModel) throw new Error('模型配置已变化，已停止整理，请重新生成建议。');
      if (initialModel === 'local') {
        const suggestions = await suggestLocal(batchData, {
          folders: allBookmarks, prior: allTags, signal: abortSignal,
          status: message => onProgress({ currentBatch, totalBatches: batches.length, processedCount,
            totalCount: rootBookmarks.length, currentStatus: message }),
        });
        abortSignal?.throwIfAborted();
        const plan = suggestions.map(({id, tags, originalTags, folderId}, index) => ({
          bookmarkId: id, url: batchData[index].url, tags, originalTags,
          newParentId: batch[index].parentId === folderId ? undefined : folderId,
        }));
        await onBatchOrganized(plan);
        processedCount += batch.length;
        continue;
      }
      // 发送到LLM
      const result = await new Promise<OrganizeResult[]>((resolve, reject) => {
        let fullResponse = '';
        
        sendMessage(
          [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt }
          ],
          {
            onUpdate: (chunk: string) => {
              fullResponse += chunk;
            },
            onFinish: (finalText?: string) => {
              const responseText = finalText || fullResponse;
              
              try {
                const jsonStr = extractJsonString(responseText);
                if (!jsonStr) {
                  throw new Error('无法从模型输出中提取有效 JSON');
                }
                const parsedResult = JSON.parse(jsonStr) as OrganizeResult[];
                resolve(parsedResult);
              } catch (error) {
                reject(new Error(`解析LLM响应失败: ${error}`));
              }
            },
            onError: (error: Error) => {
              console.error('[BookmarkOrganizeService] LLM请求失败:', error);
              reject(error);
            }
          },
          abortSignal,
          { stream: true }
        );
      });

      // 创建一个从 id 到 url 的映射，以便将 url 添加到整理计划中
      const idToUrlMap = new Map(batch.map(b => [b.id, b.url!]));
      
      // 应用整理结果
      onProgress({
        currentBatch,
        totalBatches: batches.length,
        processedCount,
        totalCount: rootBookmarks.length,
        currentStatus: `正在汇总第 ${currentBatch} 批的整理结果...`
      });
      
      const plan = generateOrganizePlan(result, foldersStructure, idToUrlMap);
      abortSignal?.throwIfAborted();
      await onBatchOrganized(plan);
      
      processedCount += batch.length;

    } catch (error) {
      console.error('[BookmarkOrganizeService] 处理第', currentBatch, '批时发生错误:', error);
      
      onProgress({
        currentBatch,
        totalBatches: batches.length,
        processedCount,
        totalCount: rootBookmarks.length,
        currentStatus: `处理第 ${currentBatch} 批时发生错误: ${error}`
      });
      
      throw error;
    }
  }
  
  onProgress({
    currentBatch: batches.length,
    totalBatches: batches.length,
    processedCount: rootBookmarks.length,
    totalCount: rootBookmarks.length,
    currentStatus: '已生成建议，等待确认。'
  });
  
};

/**
 * 根据LLM结果生成整理计划
 */
export const generateOrganizePlan = (
  results: OrganizeResult[],
  foldersStructure: any[],
  idToUrlMap: Map<string, string>
): BookmarkOrganization[] => {

  const organizationPlan: BookmarkOrganization[] = [];
  const folderMap = new Map<string, string>();
  const seen = new Set<string>();
  
  const buildFolderMap = (folders: any[]) => {
    for (const folder of folders) {
      folderMap.set(folder.title, folderMap.has(folder.title) ? '' : folder.id);
      if (folder.children && folder.children.length > 0) {
        buildFolderMap(folder.children);
      }
    }
  };
  
  buildFolderMap(foldersStructure);

  if (!Array.isArray(results)) throw new Error('模型未返回书签列表');
  for (const result of results) {
    if (!result || typeof result.id !== 'string' || seen.has(result.id)) continue;
    seen.add(result.id);
    const url = idToUrlMap.get(result.id);
    if (!url) {
      console.warn(`[BookmarkOrganizeService] 找不到 ID 为 ${result.id} 的书签的 URL，跳过此书签`);
      continue;
    }

    const planItem: BookmarkOrganization = { bookmarkId: result.id, url };

    // 移动操作
    if (result.folder && folderMap.get(result.folder)) {
      planItem.newParentId = folderMap.get(result.folder)!;
    } else if (result.folder) {
      console.warn('[BookmarkOrganizeService] 找不到文件夹:', result.folder);
    }
    // 标签更新
    if (Array.isArray(result.tags)) {
      const tags = result.tags.filter(tag => typeof tag === 'string' && tag.trim() && tag.length <= 64);
      if (tags.length) planItem.tags = [...new Set(tags.map(tag => tag.trim()))].slice(0, 5);
    }

    if (planItem.newParentId || planItem.tags?.length) organizationPlan.push(planItem);
  }
  return organizationPlan;
};
