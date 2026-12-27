import { deleteMultipleBookmarkTags, migrateBookmarkTags } from '../../db/indexedDB';

const urls = new Map<string, string>();

function walk(node: chrome.bookmarks.BookmarkTreeNode, visit: (id: string, url: string) => void) {
  if (node.url) visit(node.id, node.url);
  node.children?.forEach(child => walk(child, visit));
}

// Serialize updates so a rapid rename followed by deletion cannot resurrect old tags.
let pending = chrome.bookmarks.getTree().then(tree => {
  tree.forEach(root => walk(root, (id, url) => urls.set(id, url)));
}).catch(error => console.error('Bookmark index unavailable', error));

function enqueue(work: () => Promise<void> | void) {
  pending = pending.then(work).catch(error => console.error('Bookmark tag sync failed', error));
}

chrome.bookmarks.onCreated.addListener((id, bookmark) => {
  enqueue(() => { if (bookmark.url) urls.set(id, bookmark.url); });
});

chrome.bookmarks.onRemoved.addListener((_id, { node }) => {
  enqueue(async () => {
    const removed = new Set<string>();
    walk(node, (id, url) => {
      urls.delete(id);
      removed.add(url);
    });
    // Tags are keyed by URL and may still belong to another folder.
    const remaining = new Set(urls.values());
    const orphaned = [...removed].filter(url => !remaining.has(url));
    if (orphaned.length) await deleteMultipleBookmarkTags(orphaned);
  });
});

chrome.bookmarks.onChanged.addListener((id, { url }) => {
  if (!url) return;
  enqueue(async () => {
    const old = urls.get(id);
    urls.set(id, url);
    if (old && old !== url) await migrateBookmarkTags(old, url, new Set(urls.values()).has(old));
  });
});
