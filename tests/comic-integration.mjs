import { selectProjectInBar } from './helpers/path-bar.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium, expect } from '@playwright/test';

const root = path.resolve(import.meta.dirname, '..');
import { comic } from '../scripts/comic.mjs';
const temp = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'comic-test-')));
const socket = net.createServer();
await new Promise((r) => socket.listen(0, '127.0.0.1', r));
const port = socket.address().port;
await new Promise((r) => socket.close(r));
const origin = 'http://127.0.0.1:' + port;
let logs = '',
  browser,
  page,
  cookie,
  token,
  libraryId;
assert.notEqual(port, 4317);
const child = spawn(process.execPath, ['server/index.mjs'], {
  cwd: root,
  env: {
    ...process.env,
    HOME: temp,
    USERPROFILE: temp,
    LOCALAPPDATA: path.join(temp, 'local'),
    MEDIA_CODEX_AUTOCONNECT: '0',
    MEDIA_UPDREAM_QUEUE_DIR: path.join(temp, 'no-queue'),
    SHIGUANG_CLOUD_RELEASE_CONFIG: path.join(temp, 'no-config'),
    PORT: String(port),
    NODE_ENV: 'production',
    MEDIA_DATA_DIR: path.join(temp, 'data'),
    MEDIA_PERSONAL_ITEM_DIR: path.join(temp, 'personal_item'),
    MEDIA_SKIP_IMPORT: '1',
    MEDIA_SKIP_RECONCILE: '1',
    MEDIA_NO_WATCH: '1',
    SHIGUANG_AUDIO_ANALYSIS: '0',
    MEDIA_DISABLE_DESKTOP_NATIVE: '1',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
child.stdout.on('data', (b) => (logs += b));
child.stderr.on('data', (b) => (logs += b));
const exited = new Promise((r) => child.once('exit', r));
async function api(p, body, method) {
  const binary = Buffer.isBuffer(body);
  const response = await fetch(origin + '/api' + p, {
    method: method ?? (body ? 'POST' : 'GET'),
    headers: {
      cookie,
      origin,
      'x-shiguang-library-id': libraryId,
      'x-local-token': token,
      'content-type': binary ? 'application/octet-stream' : 'application/json',
    },
    body: binary ? body : body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json();
  if (!response.ok) throw Object.assign(Error(data.error || response.status), { data });
  return data;
}
try {
  await expect.poll(() => logs, { timeout: 25000 }).toContain(origin);
  const r = await fetch(origin + '/api/session'),
    session = await r.json();
  cookie = r.headers.get('set-cookie').split(';')[0];
  token = session.token;
  libraryId = session.instanceId;
  const projectId = (await api('/projects', { name: '山谷 · 第41集' })).id;
  const other = (await api('/projects', { name: '山谷 · 第46集' })).id;
  const base = '/storyboard/projects/' + projectId;
  const example = JSON.parse(await fs.readFile('server/storyboard/example.json', 'utf8'));
  await api(base + '/initialize', {
    request_id: crypto.randomUUID(),
    source: example,
    filename: '合成.json',
    expected_revision: null,
    timing: 'duration',
  });
  const run = (action, args = {}) => comic({ libraryId, projectId, action, ...args }, { port });
  const { shots, revision } = await run('source');
  const ids = (a, b = a) => shots.slice(a - 1, b).map((s) => s.shot.id);
  assert.equal(ids(13, 17).length, 5);
  browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless: true,
  });
  page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const files = [];
  for (let i = 0; i < 10; i++) {
    const b64 = await page.evaluate((n) => {
      const c = document.createElement('canvas');
      c.width = 850;
      c.height = n % 3 === 0 ? 640 : 1080;
      const g = c.getContext('2d');
      g.fillStyle = '#fbf5e5';
      g.fillRect(0, 0, c.width, c.height);
      const strip = n === 6 || n === 7;
      const height = strip ? (c.height - 70) / 3 : (c.height - 88) / 2;
      for (let j = 0; j < (strip ? 5 : 4); j++) {
        g.save();
        if (strip)
          g.translate(
            25 + (j === 2 ? 0 : (j > 2 ? j - 3 : j) * 405),
            25 + (j === 2 ? 1 : j > 2 ? 2 : 0) * (height + 10),
          );
        else g.translate(36 + (j % 2) * 397, 36 + Math.floor(j / 2) * (height + 16));
        const w = strip ? (j === 2 ? 800 : 395) : 381;
        g.beginPath();
        g.rect(0, 0, w, height);
        g.clip();
        g.fillStyle = ['#f6c8ab', '#ecddc5', '#b7ced0', '#e1c5a6'][(j + n) % 4];
        g.fillRect(0, 0, w, height);
        g.fillStyle = '#fff3d2';
        g.beginPath();
        g.arc(80 + ((n * 13 + j * 36) % (w - 140)), height * 0.28, height * 0.16, 0, 2 * Math.PI);
        g.fill();
        for (let k = 0; k < 3; k++) {
          g.beginPath();
          g.moveTo(0, height);
          for (let t = 0; t < w + 20; t += 20)
            g.lineTo(
              t,
              height * (0.48 + k * 0.17) + 49 * Math.sin(t * 0.016 + n + j + k * 3) + 8 * Math.sin(t * 0.14),
            );
          g.lineTo(w, height);
          g.fillStyle = ['#839596', '#46616c', '#182f39'][k];
          g.fill();
        }
        g.fillStyle = '#fff3d2';
        g.font = 'bold 18px monospace';
        g.fillText('0' + (j + 1), 18, height - 16);
        g.restore();
      }
      return c.toDataURL().split(',')[1];
    }, i);
    const file = path.join(temp, i + '.png');
    await fs.writeFile(file, Buffer.from(b64, 'base64'));
    files.push(file);
  }
  const pub = (expectedVersion, pages, opts = {}) =>
    run('publish', { requestId: crypto.randomUUID(), expectedVersion, pages, revision, ...opts });
  const first = await pub(
    0,
    files
      .slice(0, 6)
      .map((file, i) => ({ file, shotIds: [[], ids(1, 3), ids(4, 7), ids(8, 13), ids(14, 19), ids(20)][i] })),
  );
  assert.deepEqual(first.photos, Array(6).fill('stored'));
  const candidate = await pub(
    0,
    [6, 7].map((n, i) => ({
      file: files[n],
      note: '暂不展示的说明',
      panels: Array.from({ length: 5 }, (_, k) => ({
        shotIds: ids(13 + i * 2 + Math.floor(k / 2), 13 + i * 2 + Math.floor(k / 2) + (k === 3 ? 1 : 0)),
        box: k === 2 ? [0, 1 / 3, 1, 1 / 3] : [(k > 2 ? k - 3 : k) * 0.5, k < 2 ? 0 : 2 / 3, 0.5, 1 / 3],
      })),
    })),
    { book: 'try', title: '候选 · 山谷' },
  );
  const insert = [
    { file: files[8], shotIds: ids(8, 12) },
    ...candidate.pageIds.map((id) => ({ id })),
    { file: files[9], shotIds: ids(18, 19) },
  ];
  const replace = { requestId: crypto.randomUUID(), start: 4, remove: 2 };
  const next = await pub(1, insert, replace);
  assert.deepEqual(next.pageIds, [
    ...first.pageIds.slice(0, 3),
    next.pageIds[3],
    ...candidate.pageIds,
    next.pageIds[6],
    first.pageIds[5],
  ]);
  assert.deepEqual((await pub(1, insert, replace)).photos, ['reuse', 'reuse']);
  assert.equal((await run('read', { book: 'try' })).pages.length, 2);
  const original = await run('read', { version: 1 });
  assert.equal(
    (await run('read')).pages[4].panels[3].id,
    (await run('read', { book: 'try' })).pages[0].panels[3].id,
  );
  assert.equal(original.pages.length, 6);
  assert.deepEqual(await run('image', { id: original.pages[4].id }), await fs.readFile(files[4]));
  assert.equal((await run('read', { book: 'try' })).pages[0].note, undefined);
  assert.equal((await run('read', { book: 'try', includeNotes: true })).pages[0].note, '暂不展示的说明');
  assert.equal(original.pages[4].shots[0].number, '14');
  assert.deepEqual(
    Buffer.from(await (await fetch(original.pages[4].image, { headers: { cookie } })).arrayBuffer()),
    await fs.readFile(files[4]),
  );
  console.log('PASS 原图、同图复用、重复提交、六页换八页、候选独立保留');
  const cur = await api(base);
  cur.project.scenes.flatMap((s) => s.shots)[13].action = '新动作';
  await api(
    base,
    {
      project: cur.project,
      expected_revision: cur.revision,
      request_id: crypto.randomUUID(),
      change: { author: 'agent', reason_category: 'shot_feel', reason_text: '合成修改' },
    },
    'PUT',
  );
  const old = await run('read', { version: 1 });
  assert(old.pages[4].changed && !old.pages[3].changed);
  assert.equal(old.pages[4].shots[0].shot.action, shots[13].shot.action);
  await assert.rejects(pub(2, [{ file: files[0], shotIds: ids(14) }]), { status: 409 });
  await assert.rejects(
    run('publish', {
      projectId: other,
      expectedVersion: 0,
      requestId: crypto.randomUUID(),
      pages: [{ id: first.pageIds[0] }],
    }),
    { status: 404 },
  );
  const race = await Promise.allSettled(
    [1, 2].map(() =>
      pub(
        2,
        first.pageIds.map((id) => ({ id })),
        { start: 1, remove: 8 },
      ),
    ),
  );
  assert.equal(race.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(race.find((r) => r.status === 'rejected').reason.status, 409);
  assert.deepEqual(
    (await run('read')).pages.map((p) => p.id),
    first.pageIds,
  );
  const backup = await api('/storyboard/backup');
  assert.equal(backup.tables.comic_pages.length, 10);
  assert.equal(backup.tables.comic_editions.length, 4);
  await api('/storyboard/restore', backup);
  console.log('PASS 旧版分镜、并发冲突、跨集隔离、复用旧版撤回、备份回读');
  // UI
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const capture = async (name) => {
    if (process.env.COMIC_SHOTS) await page.screenshot({ animations: 'disabled', path: path.join(process.env.COMIC_SHOTS, name + '.png') });
  };
  const art = page.locator('.comic-art img'),
    caption = page.locator('.comic-strip figcaption');
  const click = (name) => page.getByRole('button', { name, exact: true }).click();
  await page.goto(next.link.replace('page=4', 'page=5'));
  await expect(caption).toContainText('第 5 页 / 共 8 页 · 第 2 版');
  await expect.poll(() => art.evaluate((el) => el.naturalWidth)).toBe(850);
  await expect(page.getByText('暂不展示的说明')).toHaveCount(0);
  const jump = page.locator('select[aria-label=跳到漫画页]');
  async function pointAt(fraction, action = 'click', image = art, y = 0.5) {
    await expect.poll(() => image.evaluate((el) => el.naturalWidth)).toBeGreaterThan(0);
    const r = await image.boundingBox();
    assert.ok(r);
    await page.mouse[action](r.x + r.width * fraction, r.y + r.height * y);
  }
  const hint = page.locator('.comic-art .comic-next');
  await pointAt(0.72, 'move');
  await expect.poll(() => hint.evaluate((el) => Number(getComputedStyle(el).opacity))).toBeGreaterThan(0);
  await capture('hover-next');
  await pointAt(0.68, 'move');
  await expect(hint).toHaveCSS('opacity', '0');
  await pointAt(0.32);
  await pointAt(0.68);
  await expect(jump).toHaveValue('5');
  await pointAt(0.72);
  await expect(caption).toContainText('第 6 页 / 共 8 页 · 第 2 版');
  await page.reload();
  await expect(jump).toHaveValue('6');
  await pointAt(0.28);
  await expect(jump).toHaveValue('5');
  for (const [number, fraction] of [['1', 0.1], ['8', 0.9]]) {
    await jump.selectOption(number);
    await pointAt(fraction);
    await expect(jump).toHaveValue(number);
    await expect(page.locator('.comic-art img')).not.toHaveCSS('cursor', 'pointer');
  }
  await jump.selectOption('5');
  await click('对照分镜');
  await page.reload();
  await expect(caption).toContainText('第 5 页 / 共 8 页 · 第 2 版');
  await expect(page.locator('.comic-shots')).toBeVisible();
  await expect.poll(() => art.evaluate((el) => el.naturalWidth)).toBe(850);
  await capture('reader');
  await pointAt(0.85);
  await expect(jump).toHaveValue('5');
  await expect(page.locator('.comic-shot[aria-current=true]')).toContainText('镜 14');
  await expect(hint).toHaveCSS('opacity', '0');
  await click('第 5 页第 3 格');
  await expect(page.locator('.comic-shot[aria-current=true]')).toContainText('镜 14');
  await page.locator('.comic-shot[aria-current=true]').click();
  await expect(page.locator('.comic-box[aria-pressed=true]')).toHaveCount(2);
  await click('第 5 页第 4 格');
  await expect(page.locator('.comic-shot[aria-current=true]')).toHaveCount(2);
  await expect(page.locator('.comic-bar')).toContainText('镜 14、15');
  await capture('panels');
  await click('整集现稿');
  await expect(page.locator('.comic-live').nth(13)).toContainText('新动作');
  const edited = await api(base);
  edited.project.scenes.flatMap((s) => s.shots)[13].action = '二次修改';
  await api(base, {
    project: edited.project,
    expected_revision: edited.revision,
    request_id: crypto.randomUUID(),
    change: { author: 'agent', reason_category: 'shot_feel', reason_text: '合成刷新测试' },
  }, 'PUT');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.locator('.comic-live').nth(13)).toContainText('二次修改');
  await expect(caption).toContainText('第 5 页 / 共 8 页 · 第 2 版');
  await click('画页原稿');
  await expect(page.locator('.comic-shots')).not.toContainText('二次修改');
  await expect(page.locator('.comic-shots')).not.toContainText('新动作');
  await page.locator('.comic-shots').evaluate((el) => (el.scrollTop = 0));
  await expect(caption).toContainText('第 5 页');
  await page.locator('.comic-shot').first().click();
  await expect(caption).toContainText('第 2 页');
  await page.keyboard.press('ArrowRight');
  await expect(caption).toContainText('第 3 页');
  await page.locator('.comic-strip').evaluate((el) => {
    for (let i = 0; i < 7; i++) el.dispatchEvent(new WheelEvent('wheel', { deltaY: 50, bubbles: true }));
  });
  await expect(caption).toContainText('第 4 页');
  await click('连续阅读');
  await page.reload();
  await expect(caption).toHaveCount(8);
  await expect
    .poll(() => page.locator('.comic-strip').evaluate((el) => Math.abs(el.children[3].offsetTop - el.scrollTop)))
    .toBeLessThan(2);
  async function checkResize(number, viewport) {
    await page.setViewportSize(viewport);
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await expect.poll(() => page.locator('.comic-strip').evaluate((el) => {
      const line = el.scrollTop + el.clientHeight * 0.48;
      return [...el.children].findIndex((f) => f.offsetTop + f.offsetHeight > line) + 1;
    })).toBe(number);
    const chapter = page.locator('.comic-chapter[aria-current=true]');
    await expect(chapter).toContainText('第 ' + number + ' 页');
    await expect(chapter).toBeInViewport();
    await expect(page.locator('select[aria-label=跳到漫画页]')).toHaveValue(String(number));
    assert.equal(new URLSearchParams(page.url().split('?')[1]).get('page'), String(number));
  }
  const wide = { width: 1440, height: 900 }, narrow = { width: 900, height: 760 };
  await pointAt(0.1, 'click', art.nth(3), 0.1);
  await expect(jump).toHaveValue('3');
  await pointAt(0.9, 'click', art.nth(2), 0.1);
  await expect(jump).toHaveValue('4');
  console.log('PASS 点击画面两侧翻页、中间留空、悬停、首尾边界、格子优先与连续阅读');
  await checkResize(4, narrow);
  await checkResize(4, wide);
  await page.locator('.comic-strip').hover();
  await page.mouse.wheel(0, 1300);
  await expect.poll(() => new URL(page.url()).hash).not.toContain('page=4&');
  const scrolled = Number(await page.locator('select[aria-label=跳到漫画页]').inputValue());
  await checkResize(scrolled, narrow);
  await checkResize(scrolled, wide);
  console.log('PASS 固定链接和手动滚动后缩放保页，整集现稿更新保留原版');
  await page.locator('select[aria-label=漫画册]').selectOption('try');
  await expect(caption.first()).toContainText('第 1 页 / 共 2 页');
  await page.goBack();
  await expect(caption).toHaveCount(8);
  await click('切到翻页');
  await page.locator('select[aria-label=跳到漫画页]').selectOption('8');
  await click('查看新版 · 3');
  await expect(caption).toContainText('第 6 页 / 共 6 页 · 第 3 版');
  await page.locator('select[aria-label=跳到漫画页]').selectOption('1');
  await expect(caption).toContainText('第 1 页 / 共 6 页 · 第 3 版');
  await page.setViewportSize({ width: 900, height: 760 });
  await expect(page.locator('.sidebar-scroll [aria-current=page]')).toBeInViewport();
  await capture('narrow');
  await pub(3, [{ id: candidate.pageIds[0] }]);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.getByText('查看新版 · 4')).toBeVisible();
  await expect(caption).toContainText('第 1 页 / 共 6 页 · 第 3 版');
  await click('恢复此版');
  await click('另存为第 5 版');
  await expect(caption).toContainText('第 1 页 / 共 6 页 · 第 5 版');
  assert.equal((await run('read', { version: 4 })).pages.length, 7);
  console.log('PASS 后台收到新版时不跳页、整册恢复保留被撤回版');
  await selectProjectInBar(page, other);
  await expect(page.locator('.comic-empty')).toContainText('还没有漫画页');
  await page.locator('.comic-tools input').setInputFiles(files[0]);
  await expect(caption).toContainText('第46集 · 第 1 页');
  await page.goBack();
  await expect(caption).toContainText('第46集 · 第 1 页');
  await page.goBack();
  await expect(caption).toContainText('第41集 · 第 1 页 / 共 6 页 · 第 5 版');
  await page.goForward();
  await expect(caption).toContainText('第46集 · 第 1 页');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(first.link);
  await expect(caption).toContainText('第 1 页 / 共 6 页 · 第 1 版');
  await click('摄影照片');
  await expect(page.locator('.nav-item[aria-current=page]')).toHaveAttribute('aria-label', '摄影照片');
  await click('漫画分镜');
  await expect(caption).toContainText('第 1 页 / 共 6 页 · 第 5 版');
  // Opening normally follows the latest edition on refresh. Copying pins the displayed one.
  await page.locator('select[aria-label=跳到漫画页]').selectOption('4');
  await expect(caption).toContainText('第 4 页 / 共 6 页 · 第 5 版');
  await page.evaluate(() => Object.defineProperty(navigator.clipboard, 'writeText', {
    value: async (text) => { window.copiedComic = text; }, configurable: true,
  }));
  await click('复制本页');
  const copied = await page.evaluate(() => window.copiedComic);
  assert.equal(new URLSearchParams(copied.split('?')[1]).get('v'), '5');
  await pub(5, [{ id: candidate.pageIds[0] }]);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.getByText('查看新版 · 6')).toBeVisible();
  await expect(caption).toContainText('第 4 页 / 共 6 页 · 第 5 版');
  await page.reload();
  await expect(caption).toContainText('第 4 页 / 共 7 页 · 第 6 版');
  const versionInUrl = () => new URLSearchParams(page.url().split('?')[1]).get('v');
  assert.equal(versionInUrl(), null);
  await page.goto(copied);
  await page.reload();
  await expect(caption).toContainText('第 4 页 / 共 6 页 · 第 5 版');
  await click('查看新版 · 6');
  await expect(caption).toContainText('第 4 页 / 共 7 页 · 第 6 版');
  assert.equal(versionInUrl(), null);
  await page.locator('select[aria-label=跳到漫画页]').selectOption('7');
  await pub(6, [{ id: first.pageIds[0] }], {start: 1, remove: 7});
  await page.reload();
  await expect(caption).toContainText('第 1 页 / 共 1 页 · 第 7 版');
  await page.locator('select[aria-label=整册版本]').selectOption('5');
  await expect(caption).toContainText('第 1 页 / 共 6 页 · 第 5 版');
  await page.reload();
  await expect(caption).toContainText('第 1 页 / 共 6 页 · 第 5 版');
  assert.equal(versionInUrl(), '5');
  await click('漫画分镜');
  await expect(caption).toContainText('第 1 页 / 共 1 页 · 第 7 版');
  await page.locator('select[aria-label=漫画册]').selectOption('try');
  await expect(caption).toContainText('第 1 页 / 共 2 页 · 第 1 版');
  await pub(1, [{ id: first.pageIds[0] }], {book: 'try'});
  await page.reload();
  await expect(caption).toContainText('第 1 页 / 共 3 页 · 第 2 版');
  assert.equal(versionInUrl(), null);
  console.log('PASS 默认刷新取各册最新、缩页回落、复制和历史链接锁版、重进导航返回最新');
  // Insert twice. The second release lands while the reader is switching to the first.
  await page.locator('select[aria-label=跳到漫画页]').selectOption('2');
  await expect(art).toHaveAttribute('src', new RegExp('/' + candidate.pageIds[1] + '/image'));
  await pub(2, [{ id: first.pageIds[1] }], { book: 'try', start: 1 });
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.getByText('查看新版 · 3')).toBeVisible();
  await page.route(
    (url) => url.pathname === '/api/comics/projects/' + projectId && url.search === '?book=try',
    async (route) => {
      await pub(3, [{ id: first.pageIds[2] }], { book: 'try', start: 1 });
      await route.continue();
    },
    { times: 1 },
  );
  await click('查看新版 · 3');
  await expect(caption).toContainText('第 4 页 / 共 5 页 · 第 4 版');
  await expect(art).toHaveAttribute('src', new RegExp('/' + candidate.pageIds[1] + '/image'));
  assert.equal(new URLSearchParams(page.url().split('?')[1]).get('page'), '4');
  assert.equal(versionInUrl(), null);
  console.log('PASS 查看新版期间连续插页，按实际展示版的原图 ID 定位');
  assert.deepEqual(errors, []);
  console.log('PASS 固定页链接、刷新、格镜互跳、触控板、连续滚动、候选切换、前进后退、跨集收纳');
} catch (e) {
  console.error(logs.slice(-1200));
  throw e;
} finally {
  await browser?.close();
  child.kill('SIGTERM');
  await exited;
  await fs.rm(temp, { recursive: true, force: true });
}
