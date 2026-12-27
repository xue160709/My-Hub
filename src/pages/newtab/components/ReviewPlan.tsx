import React, { useState } from 'react';
import { Modal } from '../../../components/Modal';
import type { BookmarkOrganization, EnhancedBookmark } from '../../../types/bookmarks';

export function ReviewPlan({ plan, bookmarks, close, apply }: {
  plan: BookmarkOrganization[];
  bookmarks: EnhancedBookmark[];
  close: () => void;
  apply: (items: BookmarkOrganization[]) => Promise<void>;
}) {
  const [selected, setSelected] = useState(() => new Set(plan.map(item => item.bookmarkId)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const nodes = new Map<string, EnhancedBookmark>();
  function visit(node: EnhancedBookmark) {
    nodes.set(node.id, node);
    node.children?.forEach(visit);
  }
  bookmarks.forEach(visit);
  async function confirm() {
    setBusy(true);
    try {
      await apply(plan.filter(item => selected.has(item.bookmarkId)));
      close();
    } catch (e) {
      setError('未能全部应用，部分修改可能已生效。' + (e as Error).message);
      setBusy(false);
    }
  }
  return <Modal isOpen onClose={() => { if (!busy) close(); }} title="核对书签整理建议" widthClass="max-w-2xl">
    <p className="text-sm text-gray-600">仅移动勾选的书签并追加标签，保留原有标签。</p>
    <button className="text-sm my-3 underline" disabled={busy} onClick={() =>
      setSelected(new Set(selected.size === plan.length ? [] : plan.map(item => item.bookmarkId)))}>
      {selected.size === plan.length ? '取消全选' : '全选'}
    </button>
    <div className="max-h-[45vh] overflow-auto divide-y divide-gray-200">
      {plan.map(({bookmarkId, newParentId, tags, originalTags, url}) => {
        const node = nodes.get(bookmarkId);
        return <label key={bookmarkId} className="flex gap-3 items-start py-3">
          <input type="checkbox" className="mt-1" disabled={busy} checked={selected.has(bookmarkId)}
            onChange={() => {
              const next = new Set(selected);
              if (!next.delete(bookmarkId)) next.add(bookmarkId);
              setSelected(next);
            }} />
          <div className="min-w-0 text-sm">
            <div className="truncate" title={url}>{node?.title || url}</div>
            {newParentId && <div>{nodes.get(node?.parentId || '')?.title} → {nodes.get(newParentId)?.title}</div>}
            {tags?.length ? <div className="break-words text-gray-600">+ {tags.join(' · ')}</div> : null}
            {originalTags?.length ? <div className="text-xs break-words text-gray-500">原词 · {originalTags.join(' · ')}</div> : null}
          </div>
        </label>;
      })}
    </div>
    {error && <p role="alert" className="text-red-700">{error}</p>}
    <div className="flex justify-end gap-5 mt-4">
      <button disabled={busy} onClick={close}>关闭</button>
      <button disabled={busy || !selected.size || !!error} onClick={confirm} className="rounded-full px-4 py-2 text-white bg-black disabled:opacity-40">
        {busy ? '正在应用…' : '应用 ' + selected.size + ' 项'}
      </button>
    </div>
  </Modal>;
}
