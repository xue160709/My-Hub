import type { EnhancedBookmark } from '../types/bookmarks';

export type FolderPlan = { title: string; children: FolderPlan[] };

// The folder generator may propose names only. Bookmark moves belong to the separate review flow.
export function validateFolderPlan(raw: unknown, roots: EnhancedBookmark[]) {
  if (!Array.isArray(raw) || !raw.length) throw new Error('模型未返回有效的文件夹列表。');
  const available = roots.filter(node => !node.url && !node.unmodifiable);
  const bar = available.find(root => root.id === '1') ?? available[0];
  const other = available.find(root => root.id === '2') ?? available[1];
  const plan: FolderPlan[] = [];
  let count = 0;
  function append(value: unknown, level: number, dest: FolderPlan[]) {
    if (!value || typeof value !== 'object' || ++count > 200 || level > 3) {
      throw new Error('文件夹结构过大或超过三层，请重新生成。');
    }
    const node = value as Record<string, unknown>;
    if ('id' in node || 'url' in node || typeof node.title !== 'string' || !node.title.trim() ||
        node.title.length > 128 || (node.children != null && !Array.isArray(node.children))) {
      throw new Error('建议只能包含文件夹名称和子文件夹。');
    }
    let name = node.title.trim();
    let children = node.children ?? [];
    if (level === 1) {
      const matching = available.filter(root => root.title === name);
      if (matching.length > 1) throw new Error('存在同名根目录，无法确定目标。');
      let root = matching[0];
      if (!root && ['Bookmarks bar', '书签栏'].includes(name)) root = bar;
      if (!root && ['Other bookmarks', '其他书签'].includes(name)) root = other;
      if (!root) {
        if (!bar) throw new Error('未找到可用的书签栏。');
        root = bar;
        children = [node];
      }
      name = root.title;
    }
    let branch = dest.find(item => item.title === name);
    if (!branch) {
      branch = { title: name, children: [] };
      dest.push(branch);
    }
    for (const child of children) append(child, level + 1, branch.children);
  }
  for (const item of raw) append(item, 1, plan);
  if (!plan.some(root => root.children.length)) throw new Error('没有可创建的子文件夹。');
  return plan;
}

export async function applyFolderPlan(tree: FolderPlan[]) {
  const [root] = await chrome.bookmarks.getTree();
  const roots = root.children ?? [];
  const plan = validateFolderPlan(tree, roots);
  const operations: (() => Promise<void>)[] = [];
  // Validate every destination before the first write. Existing folders are reused.
  function prepare(nodes: FolderPlan[], existing: EnhancedBookmark[], parent: { id: string }, top = false) {
    for (const node of nodes) {
      const matches = existing.filter(folder => !folder.url && folder.title === node.title);
      if (matches.length > 1 || matches[0]?.unmodifiable || (top && !matches.length)) {
        throw new Error('目标目录已变化、不可写或存在重名，请检查后重试。');
      }
      const destination = { id: matches[0]?.id ?? '' };
      if (!destination.id) operations.push(async () => {
        const folder = await chrome.bookmarks.create({ parentId: parent.id, title: node.title });
        destination.id = folder.id;
      });
      prepare(node.children, matches[0]?.children ?? [], destination);
    }
  }
  if (tree.some(item => !roots.some(folder => folder.title === item.title && !folder.url))) {
    throw new Error('根目录已发生变化，请重新生成。');
  }
  prepare(plan, roots, root, true);
  for (const perform of operations) await perform();
}
