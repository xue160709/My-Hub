// Run after npm run build. Only the disposable browser profile gets fixture bookmarks.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');

async function main() {
  const dir = path.resolve(__dirname, '../../dist_chrome');
  const ctx = await chromium.launchPersistentContext('', {
    ...(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : { channel: 'chromium' }),
    headless: true, viewport: { width: 1280, height: 800 }, locale: 'zh-CN',
    args: ['--disable-extensions-except=' + dir, '--load-extension=' + dir, '--disable-background-networking'],
  });
  const errors = [];
  try {
    await ctx.route(/^https?:/, route => route.abort());
    ctx.setDefaultTimeout(6000);
    const worker = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
    const url = new URL('/src/pages/newtab/index.html', worker.url()).href;
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(e.message));
    const button = name => page.getByRole('button', { name, exact: true });
    const card = name => page.locator('.card').filter({ has: page.getByRole('heading', { name, exact: true }) });
    const search = page.getByRole('textbox', { name: '搜索历史记录、书签或标签' });
    const count = async (name, n) => button(name).getByText(String(n), { exact: true }).waitFor();
    const shot = async name => {
      if (process.env.SPACE_SHOTS) await page.screenshot({ path: path.join(process.env.SPACE_SHOTS, name + '.png') });
    };
    await page.goto('chrome://newtab/');
    await button('总览').waitFor();
    const initialPages = ctx.pages().length;
    await button('工作').click();
    await button('去总览挑选').click();
    assert.equal(await page.evaluate(() => localStorage.getItem('homeSpaces.v1')), null);
    await page.evaluate(async () => {
      for (const [title, url] of [
        ['例子 · 项目笔记', 'https://example.org/notes'],
        ['例子 · 周末片单', 'https://example.org/films'],
        ...Array.from({ length: 38 }, (_, i) => ['文档 ' + i, 'https://docs.example.org/' + i]),
      ]) await chrome.bookmarks.create({ title, url });
    });
    await page.reload();
    await search.fill('例子');
    const notes = card('例子 · 项目笔记');
    const films = card('例子 · 周末片单');
    const work = button('工作'), rest = button('休息');
    await notes.waitFor();
    await notes.dragTo(page.getByRole('heading', { name: /搜索结果/ }));
    await count('工作', 0);
    assert.equal(await page.evaluate(() => localStorage.getItem('homeSpaces.v1')), null);
    // Drag by the favicon itself, ensuring its native image drag never hijacks the gesture.
    await notes.locator('img, span[aria-hidden=true]').first().dragTo(work);
    await count('工作', 1);
    await notes.dragTo(work);
    await count('工作', 1);
    await films.dragTo(rest);
    await count('休息', 1);
    assert.equal(await search.inputValue(), '例子');
    await shot('search');
    await work.click();
    await notes.waitFor();
    assert.equal(await films.count(), 0);
    await page.reload();
    await notes.waitFor();
    assert.equal(await work.getAttribute('aria-pressed'), 'true');
    const other = await ctx.newPage();
    await other.goto(url);
    await other.getByRole('heading', { name: '例子 · 项目笔记' }).waitFor();
    await page.bringToFront();
    await notes.dragTo(rest);
    await count('休息', 2);
    await other.getByText('「工作」里还没有卡片').waitFor();
    await button('撤销').click();
    await notes.waitFor();
    await count('休息', 1);
    await other.getByRole('heading', { name: '例子 · 项目笔记' }).waitFor();
    await other.close();

    // Keyboard route and recovery from failed persistence.
    await button('更多操作 · 例子 · 项目笔记').focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await count('休息', 2);
    await rest.click();
    await button('更多操作 · 例子 · 项目笔记').click();
    await button('移出空间').click();
    await count('休息', 1);
    await button('撤销').click();
    await count('休息', 2);
    await page.evaluate(() => {
      const save = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key === 'homeSpaces.v1') {
          Storage.prototype.setItem = save;
          throw new DOMException('fixture', 'QuotaExceededError');
        }
        return save.call(this, key, value);
      };
    });
    await notes.dragTo(work);
    await page.getByText(/未能保存空间/).waitFor();
    await count('休息', 2);
    await notes.dragTo(work);
    await count('工作', 1);
    await count('休息', 1);
    assert.equal(ctx.pages().length, initialPages);
    console.log('Passed: empty state, cancel, native drag, same-host separation, reload, two tabs, undo, keyboard, storage retry.');

    await button('＋ 网页组合').click();
    await page.getByLabel('组合名称').fill('周一例会');
    await page.getByLabel('链接 1', { exact: true }).fill('https://example.org/meet');
    await button('保存').click();
    await card('周一例会').dragTo(work);
    await count('工作', 2);
    await work.click();
    await button('更多操作 · 周一例会').click();
    await button('编辑').click();
    await page.getByLabel('组合名称').fill('每周例会');
    await button('保存').click();
    await card('每周例会').waitFor();
    await page.reload();
    await card('每周例会').waitFor();
    await shot('work');
    await button('更多操作 · 每周例会').click();
    page.once('dialog', dialog => dialog.accept());
    await button('删除').click();
    await count('工作', 1);
    await search.fill('文档');
    await card('文档 0').waitFor();
    await page.setViewportSize({ width: 360, height: 680 });
    await page.locator('.hub-content').evaluate(el => { el.scrollTop = el.scrollHeight; });
    const last = page.locator('.card').last();
    await last.dragTo(work);
    await count('工作', 2);
    await shot('narrow');
    await work.click();
    for (const width of [320, 390, 600, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 690 });
      assert.ok(await page.locator('.hub-content, .space-switch, .hub-grid').evaluateAll(
        nodes => nodes.every(node => node.scrollWidth <= node.clientWidth + 1)), 'overflow at ' + width);
    }
    assert.equal(ctx.pages().length, initialPages);
    const popup = ctx.waitForEvent('page');
    await notes.click();
    const opened = await popup;
    await opened.close();
    assert.deepEqual(errors, []);
    console.log('Passed: combination create/edit/delete, long list, narrow drag, six widths, normal click opens a tab.');
  } finally {
    await ctx.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
