// Run after npm run build with Playwright available. Use only a disposable profile.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');

async function main() {
  const dir = path.resolve(__dirname, '../../dist_chrome');
  const ctx = await chromium.launchPersistentContext('', {
    ...(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : { channel: 'chromium' }),
    headless: true,
    args: ['--disable-extensions-except=' + dir, '--load-extension=' + dir],
  });
  try {
    await ctx.route(/^https?:/, route => route.abort());
    const worker = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker', { timeout: 10000 });
    // Exercise the real history API first in this empty, disposable profile.
    const live = await ctx.newPage();
    const newtab = new URL('/src/pages/newtab/index.html', worker.url()).href;
    await live.goto(newtab);
    await live.evaluate(async () => {
      const url = 'https://example.invalid/one-off';
      await chrome.bookmarks.create({ title: '独立历史样本', url });
      await chrome.history.addUrl({ url });
    });
    await live.reload();
    // One visit is searchable, but no longer qualifies for 此时常看.
    await live.getByText(/暂无常看网页/).waitFor({ timeout: 5000 });
    assert.equal(await live.locator('.card').count(), 0);
    await live.getByRole('textbox').fill('one-off');
    const sample = live.locator('.card').filter({ hasText: '独立历史样本' });
    await sample.waitFor({ timeout: 5000 });
    await sample.dragTo(live.getByRole('button', { name: '工作', exact: true }));
    await live.getByRole('button', { name: '工作', exact: true }).click();
    await sample.waitFor({ timeout: 5000 });
    await live.getByRole('button', { name: '总览' }).click();
    await live.close();
    const page = await ctx.newPage();
    page.setDefaultTimeout(5000);
    await page.addInitScript(() => {
      const apple = 'https://appstoreconnect.apple.com';
      const test = apple + '/teams/example/apps/123/testflight/';
      const messages = 'https://message.bilibili.com/?spm_id_from=1#/';
      const rows = [
        ['https://x.com/home', 10, '主页 / X'], ['https://x.com/', 7, '主页 / X'],
        ['https://www.bilibili.com/', 8, '哔哩哔哩'], ['https://www.bilibili.com/?spm_id_from=1', 2, '哔哩哔哩'],
        [messages + 'love', 6], [messages + 'whisper', 3], [messages + 'whisper/mid42', 2],
        ...['macos', 'assets', 'groups/g/settings', 'groups/g'].map(p => [test + p, 2]),
        [apple + '/business', 2], [apple + '/business/atb/demo', 2],
      ];
      rows.push(['https://poll.example/', 12, '自动刷新']);
      chrome.history.getVisits = async ({ url }) => {
        const [, days] = rows.find(row => row[0] === url);
        const start = new Date();
        start.setDate(start.getDate() - 1);
        start.setMinutes(10, 0, 0);
        return Array.from({ length: days }, (_, i) => {
          const date = new Date(start);
          date.setDate(date.getDate() - i);
          const offset = url.includes('message.bilibili') ? 6500 : 0;
          return Array.from({ length: url.includes('poll.example') ? 15 : 1 }, (_, j) => ({
            visitTime: +date + offset + j * 5000, transition: 'link', referringVisitId: '0',
            visitId: String(i * 100 + j),
          }));
        }).flat();
      };
      chrome.history.search = async ({ startTime }) => {
        const age = Math.round((new Date().setHours(0,0,0,0) - new Date(startTime).setHours(0,0,0,0)) / 86400000);
        return rows.filter(([, days]) => age < days).map(([url,,title]) => ({ url, title, lastVisitTime: Date.now() }));
      };
    });
    await page.goto(newtab);
    const messages = page.getByRole('button', { name: 'B 站消息中心 · 3 个页面' });
    await messages.waitFor();
    assert.equal(await page.locator('.card').count(), 5);
    assert.match(await page.locator('.card').first().innerText(), /B 站消息中心/);
    assert.equal(await page.getByText('自动刷新').count(), 0);
    const rest = page.getByRole('button', { name: '休息', exact: true });
    const group = page.locator('.card').filter({ has: messages });
    const start = await group.boundingBox();
    const end = await rest.boundingBox();
    await page.mouse.move(start.x + 45, start.y + 35);
    await page.mouse.down();
    await page.mouse.move(end.x + 40, end.y + 20, { steps: 12 });
    await page.getByText('松开，放入「休息」').waitFor();
    if (process.env.SPACE_SHOTS) await page.screenshot({ path: path.join(process.env.SPACE_SHOTS, 'drag.png') });
    await page.mouse.up();
    await group.getByText('休息', { exact: true }).waitFor();
    await messages.click();
    const links = page.locator('dialog a');
    assert.equal(await links.count(), 3);
    assert.equal(await links.last().getAttribute('href'), 'https://message.bilibili.com/#/whisper/mid42');
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 360, height: 760 });
    await page.getByRole('button', { name: /TestFlight.*4 个页面/ }).click();
    assert.equal(await links.count(), 4);
    assert.ok(await page.locator('dialog').evaluate(el => el.scrollWidth <= el.clientWidth));
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: '更多操作 · B 站消息中心' }).click();
    await page.getByRole('button', { name: '不再推荐' }).click();
    await page.reload();
    await page.getByText('主页 / X').waitFor();
    assert.equal(await page.locator('.card').count(), 4);
    // A dismissed recommendation stays available in its explicit space with its original links.
    await rest.click();
    await page.reload();
    await messages.click();
    assert.equal(await links.count(), 3);
    assert.equal(await links.last().getAttribute('href'), 'https://message.bilibili.com/#/whisper/mid42');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: '更多操作 · B 站消息中心' }).click();
    await page.getByRole('button', { name: '移出空间' }).click();
    await page.getByText('「休息」里还没有卡片').waitFor();
    console.log('Passed: real history API, 13 URLs → 5 cards, polling excluded, destination first, deep links and dismissal.');
  } finally {
    await ctx.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
