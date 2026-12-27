// Run with npm run test:browser. Never load a personal browser profile or use real API keys.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');

const requests = [];
let bookmarkId;
let failNext = false;
const server = http.createServer(async (req, res) => {
  try {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString() || '{}');
    assert.equal(req.headers.authorization, undefined);
    assert.equal(req.headers['x-api-key'], undefined);
    requests.push(req.url);
    res.setHeader('Content-Type', 'application/json');
    if (req.method === 'GET') {
      assert.equal(req.url, '/v1/models');
      const data = Array.from({ length: 50 }, (_, i) => ({ id: 'model-' + i }));
      return res.end(JSON.stringify({ data: [...data, { id: 'fixture-local-chat' }] }));
    }
    if (failNext) {
      failNext = false;
      res.writeHead(403);
      return res.end('Private upstream details');
    }
    assert.equal(body.model, 'fixture-local-chat');
    const input = JSON.stringify(body);
    let value = 'OK';
    if (input.includes('分析一个书签')) value = JSON.stringify({ tags: ['设计', '研究'], folder: '设计' });
    else if (input.includes('标签生成助手')) value = '产品, 开发, 测试';
    else if (input.includes('Here is the list of my bookmarks')) {
      assert.equal(body.stream, false);
      value = JSON.stringify([
        { title: 'Bookmarks bar', children: [{ title: '工作' }, { title: '设计', children: [{ title: '图标' }] }] },
      ]);
    } else if (input.includes('分析一批书签'))
      value = JSON.stringify([{ id: bookmarkId, tags: ['文档'], folder: '设计' }]);
    else assert.ok(input.includes('Reply only with OK.'));
    if (req.url === '/v1/messages') {
      assert.ok(req.headers['anthropic-version']);
      res.end(JSON.stringify({ content: [{ type: 'text', text: value }] }));
    } else if (req.url === '/v1/responses') {
      assert.ok(body.input);
      res.end(JSON.stringify({ output: [{ type: 'message', content: [{ type: 'output_text', text: value }] }] }));
    } else {
      assert.equal(req.url, '/v1/chat/completions');
      if (body.stream) {
        res.setHeader('Content-Type', 'text/event-stream');
        for (const ch of value)
          res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: ch } }] }) + '\n\n');
        res.end('data: [DONE]\n\n');
      } else res.end(JSON.stringify({ choices: [{ message: { content: value } }] }));
    }
  } catch (error) {
    console.error(error.message);
    res.writeHead(500);
    res.end();
  }
});

function prepareCopy(folder) {
  fs.cpSync(path.resolve(__dirname, '../../dist_chrome'), folder, { recursive: true });
  const manifestPath = path.join(folder, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const origin = 'http://127.0.0.1/*';
  assert.ok(manifest.optional_host_permissions.includes(origin));
  assert.ok(!manifest.host_permissions?.length);
  // Headless Chrome cannot confirm the native host prompt. Grant only loopback in this disposable copy.
  manifest.optional_host_permissions = manifest.optional_host_permissions.filter((entry) => entry !== origin);
  manifest.host_permissions = [origin];
  fs.writeFileSync(manifestPath, JSON.stringify(manifest));
}

async function checkLayout(page, surface) {
  const original = page.viewportSize();
  for (const [width, height] of [
    [1440, 940],
    [1120, 780],
    [1024, 740],
    [900, 720],
    [768, 900],
    [600, 510],
    [390, 844],
    [320, 568],
    [740, 360],
  ]) {
    await page.setViewportSize({ width, height });
    const overflow = await page.evaluate(async () => {
      await new Promise(requestAnimationFrame);
      const bad = [];
      const containers =
        'body, .hub-nav, .hub-content, .hub-grid, .dialog-body, .bookmark-list, .bookmark-controls, .history-controls, .selection-bar, .settings-layout, .model-fields, .model-actions, .bookmark-form, .popup-body';
      for (const el of document.querySelectorAll(containers)) {
        if (el.clientWidth && el.scrollWidth > el.clientWidth + 2) bad.push(el.className || el.tagName);
      }
      const d = document.querySelector('dialog[open]')?.getBoundingClientRect();
      if (d && (d.x < 0 || d.y < 0 || d.right > innerWidth + 1 || d.bottom > innerHeight + 1)) bad.push('dialog');
      return bad;
    });
    assert.deepEqual(overflow, [], surface + ' overflow at ' + width + '×' + height);
  }
  await page.setViewportSize(original);
}

async function exercise(ctx) {
  const worker = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker', { timeout: 10000 }));
  const base = worker.url().split('/').slice(0, 3).join('/');
  const external = [];
  const local = 'http://127.0.0.1:' + server.address().port;
  await ctx.route(/^https?:/, (route) => {
    const { origin } = new URL(route.request().url());
    if (origin === local) return route.continue();
    external.push(origin);
    return route.abort();
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.setDefaultTimeout(8000);
  const click = (name) => page.getByRole('button', { name, exact: true }).first().click();
  const wait = (label) => page.getByText(label).first().waitFor();
  const loc = (selector) => page.locator(selector);
  const go = (part) => page.goto(base + '/src/pages/' + part + '/index.html');
  const layout = (name) => checkLayout(page, name);

  await go('options');
  await loc('#provider').waitFor();
  const seeded = await page.evaluate(async () => {
    const [root] = await chrome.bookmarks.getTree();
    const bar = root.children[0];
    const folder = await chrome.bookmarks.create({ parentId: bar.id, title: '设计' });
    const saved = await chrome.bookmarks.create({
      parentId: bar.id,
      title: '测试书签',
      url: 'https://example.invalid/demo',
    });
    await chrome.history.addUrl({ url: 'https://example.invalid/history' });
    return { id: saved.id, folder: folder.id, bar: bar.id };
  });
  bookmarkId = seeded.id;
  assert.equal(await loc('#provider').inputValue(), '');
  await loc('#provider').selectOption('deepseek');
  await loc('#apiKey').fill('draft-only');
  await click('＋ 自定义接口');
  assert.equal(await loc('#apiKey').inputValue(), '');
  await loc('#profile-name').fill('本机测试');
  await loc('#customApiUrl').fill(local + '/v1/messages');
  assert.equal(await loc('#protocol').inputValue(), 'messages');
  await loc('#customApiUrl').fill(local + '/v1/chat/completions');
  assert.equal(await loc('#protocol').inputValue(), 'chat');
  await loc('#customApiUrl').fill(local + '/v1');
  await click('获取模型列表');
  await page.getByLabel('筛选模型').fill('FIXTURE');
  await page.getByLabel('可用模型').selectOption('fixture-local-chat');
  await click('测试连接');
  await wait(/连接成功/);
  assert.equal(await page.evaluate(() => localStorage.getItem('llm_settings')), null);
  await click('保存并启用');
  await wait(/已保存并启用/);
  assert.ok(!(await page.evaluate(() => localStorage.getItem('llm_settings'))).includes('draft-only'));
  await layout('options');

  // A save in the options tab should refresh the active model without destroying another tab's draft.
  const other = await ctx.newPage();
  await other.goto(base + '/src/pages/options/index.html');
  await other.locator('#provider').selectOption('openai');
  await other.locator('#model').fill('unsaved-draft');
  await loc('#profile-name').fill('测试网关');
  await click('保存并启用');
  await other.getByText(/已保留当前草稿/).waitFor({ timeout: 5000 });
  assert.equal(await other.locator('#model').inputValue(), 'unsaved-draft');
  assert.match(await other.locator('[data-testid=active-model]').innerText(), /测试网关/);
  await other.close();

  await page.goto('chrome://newtab/');
  await wait('此时常看');
  await layout('home');
  await click('设置');
  await loc('#provider').waitFor();
  await layout('model dialog');
  await click('通用与数据');
  await layout('general');
  await click('AI 模型');
  await click('关闭');
  await click('书签');
  await wait('测试书签');
  await layout('bookmarks');
  await click('更多操作 · 测试书签');
  await click('编辑');
  await loc('#edit-url').fill('invalid');
  await click('保存');
  await wait(/有效的网址/);
  await loc('#edit-url').fill('https://example.invalid/demo');
  await click('AI 生成标签');
  await wait(/已生成 3 个标签/);
  await layout('edit');
  await loc('input[aria-label="标签"]').fill('工具，资料');
  await click('保存');
  await wait('产品');
  await wait('资料');
  await click('书签操作');
  await click('选择书签');
  await page.getByLabel('选择 测试书签').check();
  await layout('selection');
  await click('添加标签');
  await loc('input[aria-label="标签"]').fill('已读，工具');
  await click('保存');
  await wait('已读');
  await wait('资料');

  await click('AI 整理');
  await click('生成文件夹结构');
  await click('AI 自动整理');
  await wait('图标');
  await layout('folders');
  failNext = true;
  await click('重新生成');
  await wait(/已保留上一次的预览/);
  assert.ok(!(await loc('body').innerText()).includes('Private upstream details'));
  await click('确定');
  await loc('dialog').waitFor({ state: 'hidden' });
  assert.equal(await page.evaluate(async () => (await chrome.bookmarks.search({ title: '设计' })).length), 1);
  assert.equal(await page.evaluate(async () => (await chrome.bookmarks.search({ title: '图标' })).length), 1);

  await click('AI 整理');
  await click('整理书签与标签');
  failNext = true;
  await click('生成整理建议');
  await wait('未能生成整理建议');
  await click('重试');
  await wait('核对书签整理建议');
  await layout('review');
  const getParent = () => page.evaluate(async (id) => (await chrome.bookmarks.get(id))[0].parentId, bookmarkId);
  assert.equal(await getParent(), seeded.bar);
  await click('应用 1 项');
  await page.getByText('核对书签整理建议').waitFor({ state: 'hidden' });
  await wait('文档');
  await wait('产品');
  await wait('已读');
  assert.equal(await getParent(), seeded.folder);

  await click('历史');
  await loc('.history-page .card').first().waitFor();
  await layout('history');
  await loc('.history-page .card').first().getByRole('button').click();
  await click('添加书签');
  await click('标签和文件夹');
  await wait(/已生成 2/);
  await layout('add');
  assert.equal(await page.getByLabel('保存文件夹').inputValue(), seeded.folder);
  await click('保存书签');
  await loc('dialog').waitFor({ state: 'hidden' });
  assert.equal(
    await page.evaluate(
      async () => (await chrome.bookmarks.search({ url: 'https://example.invalid/history' })).length,
    ),
    1,
  );

  await go('options');
  assert.equal(await loc('#model').inputValue(), 'fixture-local-chat');
  for (const protocol of ['messages', 'responses']) {
    await loc('#protocol').selectOption(protocol);
    await click('测试连接');
    await wait(/连接成功/);
    await click('保存并启用');
    await wait(/已保存并启用/);
    await go('newtab');
    await click('书签');
    await wait('测试书签');
    await click('更多操作 · 测试书签');
    await click('编辑');
    await click('AI 生成标签');
    await wait(/已生成 3 个标签/);
    assert.equal(requests.at(-1), '/v1/' + protocol);
    await go('options');
    assert.equal(await loc('#protocol').inputValue(), protocol);
  }
  // More than two pages. The last item must be searchable before it has ever been rendered.
  await page.evaluate(async (bar) => {
    const folder = await chrome.bookmarks.create({ parentId: bar, title: '长列表' });
    await Promise.all(
      Array.from({ length: 130 }, (_, index) =>
        chrome.bookmarks.create({
          parentId: folder.id,
          title: '资料 ' + String(index).padStart(3, '0'),
          url: 'https://example.invalid/item/' + index,
        }),
      ),
    );
  }, seeded.bar);
  await go('newtab');
  await click('书签');
  await page.getByText('长列表', { exact: true }).click();
  await page.getByLabel('书签排序').selectOption('title-asc');
  const cards = loc('.bookmark-list .card');
  await wait('资料 000');
  assert.equal(await cards.count(), 60);
  await click('更多操作 · 资料 000');
  await page.keyboard.press('Escape');
  assert.equal(await page.getByRole('button', { name: '编辑', exact: true }).count(), 0);
  await page.getByLabel('搜索所有书签').fill('资料 129');
  await wait('资料 129');
  assert.equal(await cards.count(), 1);
  await click('清空搜索');
  await click('书签操作');
  await click('选择书签');
  await page.getByLabel('选择 资料 000').check();
  await loc('.bookmark-list').evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await wait('资料 119');
  assert.ok(await page.getByLabel('选择 资料 000').isChecked());
  await loc('.bookmark-list').evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await wait('资料 129');
  assert.equal(await cards.count(), 130);
  await go('popup');
  await wait('添加书签');
  await layout('popup');
  assert.deepEqual(external, []);
  assert.deepEqual(errors, []);
  console.log('Passed: three protocols, bookmark review and apply, history, popup and nine viewport sizes.');
}

async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'my-hub-extension-'));
  let ctx;
  try {
    prepareCopy(dir);
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    ctx = await chromium.launchPersistentContext('', {
      ...(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : { channel: 'chromium' }),
      headless: true,
      viewport: { width: 1280, height: 850 },
      locale: 'zh-CN',
      args: ['--disable-extensions-except=' + dir, '--load-extension=' + dir, '--disable-background-networking'],
    });
    await exercise(ctx);
  } finally {
    await ctx?.close();
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
