import React, { useEffect, useState } from 'react';
import TagInput, { useTagInput } from '../../../components/TagInput';
import BookmarkTree from '../../../components/BookmarkTree';
import ActiveModel from '../../../components/ActiveModel';
import { appendBookmarkTags } from '../../../db/indexedDB';
import { useBookmarkAI } from '../hooks/useBookmarkAI';

interface AddBookmarkFormProps {
  initialUrl?: string;
  initialTitle?: string;
  onSuccess?: () => void;
}

export default function AddBookmarkForm({ initialUrl, initialTitle, onSuccess }: AddBookmarkFormProps) {
  const [title, setTitle] = useState(initialTitle || '');
  const [url, setUrl] = useState(initialUrl || '');
  const tagInput = useTagInput();
  const [selectedFolder, setSelectedFolder] = useState('');
  const [saving, setSaving] = useState(false);
  const [createdUrl, setCreatedUrl] = useState('');
  const { originalTags, statusMessage, setStatusMessage, isGenerating, generate, cancel } = useBookmarkAI(tagInput.setTags, setSelectedFolder);

  useEffect(() => {
    let active = true;
    async function init() {
      const [tree, tabs] = await Promise.all([
        chrome.bookmarks.getTree(),
        initialUrl ? [] : chrome.tabs.query({ active: true, currentWindow: true }),
      ]);
      if (!active) return;
      const currentTitle = initialTitle ?? tabs[0]?.title ?? '';
      const currentUrl = initialUrl ?? tabs[0]?.url ?? '';
      setSelectedFolder(tree[0]?.children?.find(node => !node.unmodifiable && !node.url)?.id ?? '');
      setTitle(currentTitle);
      setUrl(currentUrl);
      if (localStorage.getItem('autoSuggestBookmarkInfo') === 'true' && currentTitle && /^https?:\/\//i.test(currentUrl)) {
        void generate(currentTitle, currentUrl, true);
      }
    }
    init().catch(() => { if (active) setStatusMessage('未能获取当前页面信息，请手动填写。'); });
    return () => { active = false; };
  }, [initialUrl, initialTitle]);

  async function save() {
    const tags = tagInput.allTags;
    if (!title.trim() || !url.trim()) return setStatusMessage('标题和网址不能为空。');
    if (!URL.canParse(url)) return setStatusMessage('请填写有效的网址。');
    cancel();
    setSaving(true);
    try {
      const savedUrl = createdUrl || (await chrome.bookmarks.create({
        parentId: selectedFolder || undefined, title: title.trim(), url: url.trim(),
      })).url;
      if (tags.length && savedUrl) {
        try {
          await appendBookmarkTags([{ url: savedUrl, tags }]);
        } catch {
          setCreatedUrl(savedUrl);
          setSaving(false);
          setStatusMessage('书签已保存，标签保存失败。可单独重试标签，不会重复添加书签。');
          return;
        }
      }
      setStatusMessage('书签已保存。');
      if (onSuccess) onSuccess();
      else setTimeout(() => window.close(), 600);
    } catch {
      setSaving(false);
      setStatusMessage('保存失败，请检查网址和文件夹。');
    }
  }

  return (
    <div className="bookmark-form">
      {!onSuccess && <h1 className="text-xl font-semibold">添加书签</h1>}
      <ActiveModel />
      <fieldset disabled={saving || !!createdUrl} className="min-w-0 space-y-3">
        <label className="block">标题
          <input type="text" value={title} onChange={e => { cancel(); setTitle(e.target.value); }}
            className="block w-full mt-1 px-4 py-2.5 bg-secondary rounded-xl" />
        </label>
        <label className="block">网址
          <input type="url" value={url} onChange={e => { cancel(); setUrl(e.target.value); }}
            className="block w-full mt-1 px-4 py-2.5 bg-secondary rounded-xl" />
        </label>
        <div>
          <div className="mb-1">保存文件夹</div>
          <BookmarkTree selectedFolder={selectedFolder} setSelectedFolder={id => { cancel(); setSelectedFolder(id); }} />
        </div>
        <div>
          <div className="flex flex-wrap gap-2 items-center justify-between mb-2">
            <span>标签</span>
            {isGenerating ? <button className="text-red-700 text-sm" onClick={cancel}>取消生成</button> :
              <div className="flex flex-wrap gap-2">
                <button className="text-xs rounded-lg bg-gray-100 px-3 py-2" disabled={!title || !url || saving}
                  onClick={() => generate(title, url)}>AI 生成标签</button>
                <button className="text-xs rounded-lg bg-black text-white px-3 py-2" disabled={!title || !url || saving}
                  onClick={() => generate(title, url, true)}>标签和文件夹</button>
              </div>}
          </div>
          <TagInput {...tagInput} />
          {originalTags.length > 0 && <details className="mt-2 text-xs text-gray-600">
            <summary className="cursor-pointer">查看英文原词</summary>
            <p className="mt-1 break-words">{originalTags.join(' · ')}</p>
          </details>}
        </div>
      </fieldset>
      <p role="status" className="mt-3 text-sm text-gray-600">{statusMessage}</p>
      <button onClick={save} disabled={saving} className="w-full bg-black text-white font-medium py-3 rounded-full mt-3">
        {saving ? '正在保存…' : createdUrl ? '重试保存标签' : '保存书签'}
      </button>
    </div>
  );
}
