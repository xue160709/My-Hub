import type { Saved } from './browsing';

export function duplicatePlan(groups: Saved[][]) {
  return groups.flatMap(group => {
    if (group.length < 2 || group.some(page => page.node.unmodifiable)) return [];
    const [keep, ...remove] = [...group].sort((a, b) =>
      (b.node.dateAdded ?? 0) - (a.node.dateAdded ?? 0) || a.node.id.localeCompare(b.node.id));
    return [{ keep, remove }];
  });
}

function unchanged(page: Saved, current?: chrome.bookmarks.BookmarkTreeNode) {
  return current && !current.unmodifiable && current.id === page.node.id && current.url === page.node.url
    && current.title === page.node.title && current.parentId === page.node.parentId;
}

// Recheck both sides immediately before removing each copy. Never substitute
// a newly added bookmark for a node shown in the confirmation dialog.
export async function removeChecked(page: Saved, keep?: Saved) {
  const ids: [string, ...string[]] = keep ? [page.node.id, keep.node.id] : [page.node.id];
  const nodes = await chrome.bookmarks.get(ids);
  if (!unchanged(page, nodes.find(n => n.id === page.node.id)) ||
      (keep && (keep.node.id === page.node.id || keep.url !== page.url ||
        !unchanged(keep, nodes.find(n => n.id === keep.node.id))))) {
    throw new Error('书签已变更');
  }
  await chrome.bookmarks.remove(page.node.id);
}

export async function removeCopies(plan: ReturnType<typeof duplicatePlan>, progress: (done: number) => void) {
  let removed = 0;
  let skipped = 0;
  for (const { keep, remove } of plan) {
    for (const copy of remove) {
      try { await removeChecked(copy, keep); removed++; }
      catch { skipped++; }
      progress(removed + skipped);
    }
  }
  return { removed, skipped };
}
