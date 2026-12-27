import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const { outputFiles } = await build({ entryPoints: ['src/lib/folderPlan.ts'], bundle: true, format: 'esm', write: false });
const { validateFolderPlan, applyFolderPlan } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));

const roots = [
  { id: '10', title: '书签栏', children: [{ id: '17', title: '设计', children: [] }] },
  { id: '12', title: '其他书签', children: [] },
];

test('folder plans retain the actual root title and merge duplicate folder branches', () => {
  assert.deepEqual(validateFolderPlan([
    { title: 'Bookmarks bar', children: [{ title: '设计', children: [{ title: '研究' }] }] },
    { title: ' 设计 ', children: [{ title: '原型' }] },
  ], roots), [{ title: '书签栏', children: [{ title: '设计', children: [
    { title: '研究', children: [] }, { title: '原型', children: [] },
  ] }] }]);
});

test('reject model-supplied bookmark IDs, URLs, over-deep and empty plans', () => {
  for (const value of [
    [], [{ id: '7', title: '书签栏' }], [{ title: '书签栏', children: [{ url: 'https://a.invalid', title: 'bad' }] }],
    [{ title: '书签栏', children: [{ title: '2', children: [{ title: '3', children: [{ title: '4' }] }] }] }],
    [{ title: '书签栏' }], [{ title: '书签栏', children: 'bad' }], [null],
  ]) assert.throws(() => validateFolderPlan(value, roots));
});

test('apply reuses folders, never moves a bookmark and checks every path before writing', async () => {
  const changes = [];
  const tree = structuredClone(roots);
  globalThis.chrome = { bookmarks: {
    getTree: async () => [{ id: '0', children: tree }],
    create: async opts => { changes.push(opts); return { id: 'new' }; },
  } };
  const plan = [{ title: '书签栏', children: [{ title: '设计', children: [{ title: '图标' }] }, { title: '学习' }] }];
  await applyFolderPlan(plan);
  assert.deepEqual(changes, [{ parentId: '17', title: '图标' }, { parentId: '10', title: '学习' }]);
  changes.length = 0;
  tree[0].children.push({ id: '18', title: '设计', children: [] });
  await assert.rejects(applyFolderPlan([{ title: '其他书签', children: [{ title: '新建' }] }, ...plan]), /重名/);
  assert.deepEqual(changes, []);
});
