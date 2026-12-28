// Run against a built extension with a fresh temporary profile and no outside requests.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');

async function main() {
  const dir = path.resolve(__dirname, '../../dist_chrome');
  const ctx = await chromium.launchPersistentContext('', {
    ...(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : { channel: 'chromium' }),
    headless: true, viewport: { width: 1340, height: 850 }, locale: 'zh-CN',
    args: ['--disable-extensions-except=' + dir, '--load-extension=' + dir, '--disable-background-networking'],
  });
  const errors = [];
  try {
    ctx.setDefaultTimeout(8000);
    await ctx.route(/^https?:/, route => { errors.push('Unexpected request ' + route.request().url()); return route.abort(); });
    const worker = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
    const url = new URL('/src/pages/newtab/index.html', worker.url()).href;
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(e.message));
    const button = name => page.getByRole('button', { name, exact: true });
    const click = name => button(name).click();
    const text = name => page.getByText(name, { exact: true });
    const shot = async name => {
      if (process.env.HUB_SHOTS) await page.screenshot({ path: path.join(process.env.HUB_SHOTS, name + '.png') });
    };
    const layout = async name => {
      for (const [width, height] of [[1340,850],[980,720],[768,900],[390,844],[320,568],[740,360]]) {
        await page.setViewportSize({ width, height });
        const bad = await page.evaluate(async () => {
          await new Promise(requestAnimationFrame);
          const selectors = 'body,.hub-content,.view-switch,.bookmark-list,.history-page,.history-insights,.browse-heading,.browse-row,.browse-panel,.journey-steps,.day-detail,.month-grid,.dialog-body';
          return [...document.querySelectorAll(selectors)].filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.className || el.tagName);
        });
        assert.deepEqual(bad, [], name + ' overflow at ' + width);
        if (width === 1340 || width === 390) await shot(name + '-' + width);
      }
      await page.setViewportSize({ width: 1340, height: 850 });
    };

    await page.goto(url);
    // Real Chrome history, bookmarks, duplicate deletion and event invalidation.
    const sample = 'https://design.example/guide';
    await page.evaluate(async link => {
      const bar = (await chrome.bookmarks.getTree())[0].children[0].id;
      const folder = await chrome.bookmarks.create({ parentId: bar, title: '设计素材' });
      await chrome.bookmarks.create({ parentId: bar, title: '交互设计手册', url: link });
      await chrome.bookmarks.create({ parentId: folder.id, title: '交互设计备份', url: link });
      await chrome.history.addUrl({ url: link });
    }, sample);
    await click('书签');
    await click('访问统计 · 交互设计手册');
    await text('近 30 天访问趋势').waitFor();
    assert.equal(await page.locator('.visit-trend i').count(), 30);
    assert.equal(await page.locator('.visit-times li').count(), 1);
    await click('关闭');
    await click('书签体检');
    await button('重复网址 · 1 组').waitFor();
    await layout('check');
    const duplicate = page.locator('.browse-row').filter({ hasText: '交互设计备份' });
    await duplicate.getByText('删除').click();
    await click('取消');
    await duplicate.getByText('删除').click();
    await click('确认删除');
    await text('没有发现重复网址。').waitFor();
    assert.deepEqual(await page.evaluate(async link => (await chrome.bookmarks.search({ url: link })).map(n => n.title), sample), ['交互设计手册']);
    await click('历史');
    await text('已收藏').waitFor();
    await click('浏览日历');
    await page.locator('.month-grid [aria-current=date]').click();
    await text('design.example').waitFor();
    await click('当天旅程');
    await page.locator('.journey-steps a').waitFor();
    assert.equal(await page.locator('.journey-steps a').first().getAttribute('href'), sample);
    await page.evaluate(link => chrome.history.deleteUrl({ url: link }), sample);
    await text('当天没有可还原的本机访问记录。').waitFor();

    // Dates cannot be backdated through Chrome's addUrl. Keep actual bookmark
    // mutations but supply deterministic dates, repeated visits and branches.
    await page.evaluate(async () => {
      const bar = (await chrome.bookmarks.getTree())[0].children[0].id;
      const subjects = ['字体与版式', '配色参考', '生成式设计', '交互原型', '摄影集', '数据可视化', '设计系统', '组件库', '产品周刊'];
      for (const [i,title] of subjects.entries())
        await chrome.bookmarks.create({ parentId: bar, title, url: 'https://library.example/' + i });
    });
    await page.clock.setFixedTime(new Date(2026, 11, 27, 19, 0));
    await page.addInitScript(() => {
      const getTree = chrome.bookmarks.getTree.bind(chrome.bookmarks);
      chrome.bookmarks.getTree = async () => {
        const tree = await getTree();
        function age(node) {
          if (node.url) node.dateAdded = +new Date(2026, 3, 10);
          node.children?.forEach(age);
        }
        tree.forEach(age);
        return tree;
      };
      const rows = [];
      const add = (url, title, day, min, id, parent = '0') => rows.push({ url, title, visitId: id,
        visitTime: +new Date(2026, 11, day, 14, min), referringVisitId: parent, transition: parent === '0' ? 'typed' : 'link', isLocal: true });
      for (let d = 1; d <= 26; d++) {
        for (let i = 0; i < (d * 7) % 19; i++) add('https://docs.example/' + i, '文档 ' + (i + 1), d, i, d + '-' + i);
        if (d % 3) add('https://research.example/papers', '论文阅读地图', d, 30, 'research-' + d);
        if (d % 2) add('https://design.example/guide', '交互设计手册', d, 31, 'design-' + d);
      }
      add('https://research.example/papers', '论文阅读地图', 27, 1, '1');
      add('https://design.example/guide', '交互设计手册', 27, 3, '2', '1');
      add('https://library.example/0', '字体与版式', 27, 7, '3', '2');
      add('https://library.example/1', '配色参考', 27, 9, '4', '2');
      add('https://notes.example/', '研究笔记', 27, 43, '5');
      add('https://meeting.example/', '产品例会', 27, 45, '6');
      chrome.history.search = async ({ startTime, endTime, text }) => {
        if (window.failRead) throw new Error('fixture error');
        return rows.filter(v => v.visitTime >= startTime && v.visitTime < endTime && v.title.includes(text))
          .map(v => ({ url: v.url, title: v.title, lastVisitTime: v.visitTime, visitCount: 1234 })).reverse();
      };
      chrome.history.getVisits = async ({ url }) => rows.filter(v => v.url === url);
    });
    await page.reload();
    await click('书签');
    await button('访问统计 · 交互设计手册').waitFor();
    await shot('library');
    await click('访问统计 · 交互设计手册');
    await text('近 30 天访问趋势').waitFor();
    assert.equal(await page.locator('.visit-trend i[data-empty=false]').count(), 14);
    await layout('visits');
    await click('关闭');
    await click('隐形书签');
    await text('论文阅读地图').waitFor();
    assert.equal(await text('交互设计手册').count(), 0);
    await layout('frequent');
    const row = page.locator('.browse-row').filter({ hasText: '论文阅读地图' });
    await row.getByText('添加书签').click();
    await click('保存书签');
    await row.waitFor({ state: 'hidden' });
    assert.equal(await page.evaluate(async () => (await chrome.bookmarks.search({ title: '论文阅读地图' })).length), 1);
    await click('书签体检');
    await click('长期未访问');
    await text('共 7 条书签').waitFor();
    await page.getByLabel('未访问时长').selectOption('90');
    await text('共 7 条书签').waitFor();
    await layout('inactive');
    await click('书签考古');
    const picks = page.locator('.past-grid .card h3');
    const first = await picks.allTextContents();
    assert.equal(first.length, 6);
    await click('换一批');
    assert.notDeepEqual((await picks.allTextContents()).sort(), first.sort());
    await layout('past');
    await page.getByLabel('收藏时间').selectOption('365');
    await click('从全部时间抽取');
    await picks.first().waitFor();
    await page.evaluate(() => { window.failRead = true; });
    await click('隐形书签');
    await button('重试').waitFor();
    await page.evaluate(() => { window.failRead = false; });
    await click('重试');
    await page.locator('.browse-row').first().waitFor();
    await click('历史');
    await click('浏览日历');
    await click('上个月');
    await text('这段时间没有网页记录。').waitFor();
    await click('下个月');
    await button('2026-12-27 · 6 个网页').waitFor();
    await shot('whole-month');
    await click('2026-12-27 · 6 个网页');
    await layout('calendar');
    await click('当天记录');
    await page.locator('.history-page .card').first().waitFor();
    assert.equal(await page.locator('.history-page .card').count(), 6);
    await click('浏览旅程');
    await text('有跳转记录').waitFor();
    await text('时间相近').waitFor();
    assert.equal(await page.locator('.journey').count(), 2);
    await layout('journeys');
    const linked = page.locator('.journey').filter({ hasText: '有跳转记录' });
    await linked.getByText('存为网页组合').click();
    await page.getByLabel('组合名称').fill('周日研究');
    await click('删除链接 4');
    await click('保存');
    await text('已保存「周日研究」，可以在首页打开。').waitFor();
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('webCombos'))[0].urls.length), 3);
    await click('前一天');
    assert.equal(await page.getByLabel('旅程日期').inputValue(), '2026-12-26');
    await click('首页');
    await text('周日研究').waitFor();
    await click('书签');
    await click('书签考古');
    await picks.first().waitFor();
    const batch = await picks.allTextContents();
    const deleteCard = '删除书签 · ' + batch[1];
    await click(deleteCard);
    await click('取消');
    assert.deepEqual(await picks.allTextContents(), batch);
    await click(deleteCard);
    await click('确认删除');
    await button(deleteCard).waitFor({ state: 'hidden' });
    await text('共 10 个网页').waitFor();
    assert.deepEqual((await picks.allTextContents()).slice(0,5), batch.filter((_, i) => i !== 1));
    assert.equal(await page.evaluate(async title => (await chrome.bookmarks.search({ title })).length, batch[1]), 0);

    await page.evaluate(async () => {
      for (let i = 0; i < 21; i++) {
        const url = 'https://copies.example/' + i;
        for (let j = 0; j < 2; j++) await chrome.bookmarks.create({ title: '测试副本 ' + i + '-' + j, url });
      }
    });
    await click('书签体检');
    await button('重复网址 · 21 组').waitFor();
    assert.equal(await page.locator('.duplicate-heading').count(), 20);
    await click('一键删除重复书签');
    await click('取消');
    await click('一键删除重复书签');
    await page.locator('dialog summary').click();
    await shot('confirm');
    await click('确认删除 21 条');
    await text('已删除 21 条重复书签。').waitFor();
    await text('没有发现重复网址。').waitFor();
    const remaining = await page.evaluate(async () =>
      (await chrome.bookmarks.search('copies.example')).map(node => node.url));
    assert.equal(remaining.length, 21);
    assert.equal(new Set(remaining).size, 21);
    assert.deepEqual(errors, []);
    console.log('Passed: six browsing features, real bookmark and history mutations, dated fixtures, navigation and layout.');
  } finally {
    await ctx.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
