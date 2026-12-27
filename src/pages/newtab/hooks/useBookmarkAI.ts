import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { getAllBookmarkTags } from '../../../db/indexedDB';
import { getBookmarkSuggestionSystemPrompt } from '../../../lib/bookmarkSuggestionPrompts';
import { buildTagGenerationPrompt } from '../../../lib/tagGenerationPrompts';
import { extractJsonString, unwrapCodeFence, getLLMSettings } from '../../../lib/llmUtils';
import { suggestLocal } from '../../../services/localBookmarks';
import { sendMessage } from '../../../services/llmService';

type Node = chrome.bookmarks.BookmarkTreeNode;
type Folder = { title: string; children?: Folder[] };

function folders(nodes: Node[], ids: Map<string, string | null>): Folder[] {
  return nodes.filter(node => !node.url).map(node => {
    ids.set(node.title, ids.has(node.title) ? null : node.id);
    const children = folders(node.children || [], ids);
    return { title: node.title, children: children.length ? children : undefined };
  });
}

export function parseTagResponse(text: string, withFolder: boolean) {
  const raw = unwrapCodeFence(text);
  const structured = withFolder || raw.startsWith('{') || raw.startsWith('[');
  const json = structured ? extractJsonString(raw) : null;
  const data = json && JSON.parse(json);
  const tags: unknown[] = structured ? (Array.isArray(data) ? data : data?.tags) : raw.split(/[,，、\n]/);
  if (!Array.isArray(tags)) throw new Error('模型没有返回有效的标签格式，可手动重试。');
  const valid = tags.filter((tag): tag is string => typeof tag === 'string')
    .map(tag => tag.trim()).filter(tag => tag && tag.length <= 64);
  if (!valid.length) throw new Error('模型未提供有效标签，可手动添加。');
  return { tags: [...new Set(valid)].slice(0, 5), folder: typeof data?.folder === 'string' ? data.folder : null };
}

export function useBookmarkAI(setTags: Dispatch<SetStateAction<string[]>>, setFolder?: (id: string) => void) {
  const [statusMessage, setStatusMessage] = useState('');
  const [originalTags, setOriginalTags] = useState<string[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const current = useRef<AbortController | null>(null);
  useEffect(() => () => current.current?.abort(), []);

  function cancel() {
    setOriginalTags([]);
    if (!current.current) return;
    current.current.abort();
    current.current = null;
    setIsGenerating(false);
    setStatusMessage('已取消生成');
  }

  async function generate(title: string, url: string, withFolder = false) {
    if (!title.trim() || !url.trim()) return setStatusMessage('请先填写标题和网址。');
    current.current?.abort();
    const controller = new AbortController();
    current.current = controller;
    const local = getLLMSettings().prioritizeGeminiNano;
    setOriginalTags([]);
    setIsGenerating(true);
    setStatusMessage(withFolder ? '正在建议标签和文件夹…' : '正在生成标签…');
    try {
      const [rows, tree] = await Promise.all([getAllBookmarkTags(), withFolder ? chrome.bookmarks.getTree() : []]);
      controller.signal.throwIfAborted();
      const prior = [...new Set(rows.flatMap(row => row.tags))];
      if (local) {
        const [result] = await suggestLocal([{id: '1', title, url}], {
          folders: tree[0]?.children, prior, signal: controller.signal,
          status: message => { if (!controller.signal.aborted) setStatusMessage(message); },
        });
        controller.signal.throwIfAborted();
        setTags(prev => [...new Set([...prev, ...result.tags])]);
        setOriginalTags(result.originalTags);
        if (result.folderId) setFolder?.(result.folderId);
        setStatusMessage('已生成 ' + result.tags.length + ' 个标签' + (result.folderId ? '，并选中建议的文件夹。' : '。'));
        return;
      }
      if (getLLMSettings().prioritizeGeminiNano) throw new Error('模型设置已更改，请重新生成。');
      const ids = new Map<string, string | null>();
      const structure = withFolder ? JSON.stringify(folders(tree[0]?.children || [], ids)) : undefined;
      const system = structure ? getBookmarkSuggestionSystemPrompt(prior, structure) : buildTagGenerationPrompt(prior);
      const input = JSON.stringify({ title, url });
      let output = '';
      await sendMessage([{ role: 'system', content: system }, { role: 'user', content: input }], {
        onUpdate: chunk => { output += chunk; },
        onFinish: () => {
          if (controller.signal.aborted) return;
          const result = parseTagResponse(output, withFolder);
          setTags(prev => [...new Set([...prev, ...result.tags])]);
          const folderId = result.folder && ids.get(result.folder);
          if (folderId) setFolder?.(folderId);
          setStatusMessage('已生成 ' + result.tags.length + ' 个标签' + (folderId ? '，并选中建议的文件夹。' : '。'));
        },
        onError: error => { if (!controller.signal.aborted) setStatusMessage(error.message); },
      }, controller.signal);
    } catch (error) {
      if (!controller.signal.aborted) setStatusMessage((error as Error).message || '生成失败，请重试。');
    } finally {
      if (current.current === controller) {
        current.current = null;
        setIsGenerating(false);
      }
    }
  }
  return { originalTags, statusMessage, setStatusMessage, isGenerating, generate, cancel };
}
