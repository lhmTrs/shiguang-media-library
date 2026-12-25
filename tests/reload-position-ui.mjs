// 刷新定位回归。临时 SQLite 库、合成剧集和图片，不写用户库。
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium, expect } from '@playwright/test';

const root = path.resolve(import.meta.dirname, '..');
const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'sg-reload-'));
const socket = net.createServer(); await new Promise(r => socket.listen(0, '127.0.0.1', r)); const port = socket.address().port; await new Promise(r => socket.close(r)); const origin = 'http://127.0.0.1:' + port;
let logs = '', browser, page, cookie, token, passed = false; const checks = [], errors = [];
const child = spawn(process.execPath, ['server/index.mjs'], { cwd: root, env: { ...process.env, PORT: String(port), NODE_ENV: 'production', MEDIA_DATA_DIR: path.join(temp, 'data'), MEDIA_PERSONAL_ITEM_DIR: path.join(temp, 'personal'), CODEX_HOME: path.join(temp, 'no-codex'), MEDIA_SKIP_IMPORT: '1', MEDIA_SKIP_RECONCILE: '1', MEDIA_NO_WATCH: '1', MEDIA_CODEX_AUTOCONNECT: '0', SHIGUANG_AUDIO_ANALYSIS: '0', MEDIA_DISABLE_DESKTOP_NATIVE: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
child.stdout.on('data', b => logs += b); child.stderr.on('data', b => logs += b); const exited = new Promise(r => child.once('exit', r));
async function api(p, body, method) { const response = await fetch(origin + '/api' + p, { method: method ?? (body ? 'POST' : 'GET'), headers: { cookie, origin, 'x-local-token': token, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) }); const data = await response.json(); assert.ok(response.ok, p + ' ' + JSON.stringify(data)); return data; }
async function check(name, fn) { await fn(); checks.push(name); console.log('PASS ' + name); }
const rid = () => crypto.randomUUID();
const bar = () => page.locator('.ppb');
const crumbs = () => bar().getByRole('navigation', { name: '当前项目' });
const seg = name => crumbs().getByRole('button', { name, exact: true });
const pop = () => bar().getByRole('dialog');
const options = () => pop().getByRole('option');

try {
  await expect.poll(() => logs, { timeout: 25000 }).toContain(origin);
  const sessionResponse = await fetch(origin + '/api/session'), session = await sessionResponse.json(); cookie = sessionResponse.headers.get('set-cookie').split(';')[0]; token = session.token;
  const s = await api('/project-series', { name: '穿越计', software: 'jianying', request_id: rid() });
  const s1 = await api(`/project-series/${s.id}/seasons`, { request_id: rid() });
  for (let i = 1; i <= 46; i++) await api(`/project-series/${s.id}/episodes`, { season_id: s1.id, expected_episode_no: i, request_id: rid() });
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
  const context = await browser.newContext({ viewport: { width: 1480, height: 1000 } }); await context.addInitScript(() => localStorage.setItem('shiguang.refreshSeconds', '0'));
  page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
  await page.goto(origin + '/#/project-usage'); await expect(bar()).toBeVisible();

  await check('同一库两个标签页停在不同集，刷新保留各自的集数', async () => {
    const first = page;
    async function choose(n) {
      await crumbs().getByRole('button').first().click();
      await pop().getByRole('combobox').fill('穿越 1 ' + n);
      await expect(options()).toHaveCount(1);
      await page.keyboard.press('Enter');
      await expect(seg('第'+n+'集')).toBeVisible();
    }
    await choose(41);
    await page.reload();
    await expect(seg('第41集')).toBeVisible();
    const currentId=await bar().getAttribute('data-project');
    const recent=await page.evaluate(instanceId =>
      JSON.parse(localStorage.getItem('shiguang.projectLocation.v1:'+instanceId)||'{}').projectId,session.instanceId);
    assert.equal(recent,currentId,'立即刷新后新标签页也应能读取上次主动切换的集数');
    const second = page = await context.newPage();
    await page.goto(origin+'/#/project-usage');
    await expect(seg('第41集')).toBeVisible();
    await choose(46);
    page=first;
    await page.bringToFront();
    await page.reload();
    await expect(seg('第41集')).toBeVisible();
    page=second;
    await page.reload();
    await expect(seg('第46集')).toBeVisible();
    await second.close();
    page=first;
  });
  await check('无位置记忆时按网址锁集，切栏目、刷新、新窗口、历史和失效链接', async () => {
    const isolated = await browser.newContext({viewport:{width:1480,height:1000}});
    await isolated.addInitScript(() => {
      localStorage.setItem('shiguang.browserMemory.v1', JSON.stringify({location:false}));
      localStorage.setItem('shiguang.refreshSeconds','0');
    });
    const a = await isolated.newPage();
    a.on('pageerror', e => errors.push(e.message));
    const pathBar = a.locator('.ppb');
    const id41 = await bar().getAttribute('data-project');
    const link = (id, name) => origin + '/#/p/' + encodeURIComponent(id) + '/' + name;
    await a.goto(origin + '/#/project-scripts');
    await expect(pathBar).toContainText('第46集');
    const id46 = await pathBar.getAttribute('data-project');
    await expect(a).toHaveURL(link(id46, 'project-scripts'));
    await pathBar.locator('[data-segment=episode]').click();
    await pathBar.locator('.ppb-option[data-target-project="'+id41+'"]').click();
    await expect(a).toHaveURL(link(id41, 'project-scripts'));
    await a.reload();
    await expect(pathBar).toContainText('第41集');
    const nav = a.getByRole('navigation', {name:'主导航'});
    const manage = a.locator('.sidebar').getByRole('button',{name:'素材管理',exact:true});
    if (await manage.getAttribute('aria-expanded') === 'false') await manage.click();
    const paths = {
      '生成视频':'project-videos','摄影照片':'photos','分镜设计':'storyboards','项目资产':'project-assets',
      '项目':'projects','素材使用':'project-usage','项目音乐':'project-music','提示词模板':'prompt-templates',
      '全部素材':'materials','视频素材':'videos','音效':'sound-effects','音乐':'music','收藏':'favorites',
      '分类管理':'categories','标签管理':'tags','重复音频':'duplicates','待确认':'review','离线素材':'offline',
      '失效素材':'missing','剧本':'project-scripts',
    };
    for (const [name, path] of Object.entries(paths)) {
      await nav.getByRole('button',{name,exact:true}).click();
      await expect(a).toHaveURL(link(id41, path));
      await a.reload();
      await expect(pathBar).toHaveAttribute('data-project',id41);
      await expect(nav.getByRole('button',{name,exact:true})).toHaveAttribute('aria-current','page');
    }
    const fresh = await browser.newPage();
    await fresh.goto(a.url());
    await expect(fresh.locator('.ppb')).toHaveAttribute('data-project', id41);
    await fresh.close();
    await pathBar.locator('[data-segment=episode]').click();
    await pathBar.locator('.ppb-option[data-target-project="'+id46+'"]').click();
    await expect(a).toHaveURL(link(id46, 'project-scripts'));
    await a.goBack();
    await expect(pathBar).toHaveAttribute('data-project', id41);
    await a.goForward();
    await expect(pathBar).toHaveAttribute('data-project', id46);
    await a.goto(link('missing-project','project-scripts'));
    await expect(a.getByText('链接中的项目或剧集不在当前素材库，请在顶栏重新选择。',{exact:true}).first()).toBeVisible();
    await expect(pathBar).not.toHaveAttribute('data-project', /./);
    await expect(a).toHaveURL(link('missing-project','project-scripts'));
    await isolated.close();
  });
  await check('素材翻页、单选、滚动和预览；批量勾选不恢复',async()=>{
    const photo=path.join(temp,'摄影照片');
    const sub=path.join(photo,'片场');
    await fs.mkdir(sub,{recursive:true});
    const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aL1sAAAAASUVORK5CYII=','base64');
    for(let n=0;n<48;n++)await fs.writeFile(path.join(sub,'道具'+n+'.png'),png);
    await api('/roots',{path:photo,kind:'photo'});
    await expect.poll(async()=> (await api('/jobs')).jobs.every(j=>j.status!=='running')).toBe(true);
    await page.evaluate(()=>localStorage.setItem('shiguang.pageSize','20'));
    await page.goto(origin+'/#/photos'); await page.reload();
    const two=page.getByRole('button',{name:'第 2 页',exact:true});
    await two.click();
    await expect(two).toHaveAttribute('aria-current','page');
    const rows=page.locator('.results [data-asset-id]');
    await expect(rows).toHaveCount(20);
    const target=rows.nth(17);
    await target.click({position:{x:6,y:6}});
    await expect(target).toHaveClass(/selected/);
    const id=await target.getAttribute('data-asset-id');
    await rows.nth(16).locator('input[type=checkbox]').check();
    const scroll=()=>page.evaluate(()=>window.scrollY+document.querySelector('main').scrollTop+document.querySelector('.results').scrollTop+document.querySelector('.results-body').scrollTop);
    const top=await scroll(); assert.ok(top>0,'已滚动');
    await page.reload();
    await expect(two).toHaveAttribute('aria-current','page');
    await expect(page.locator('.results .selected[data-asset-id]')).toHaveAttribute('data-asset-id',id);
    await expect(page.locator('.results input:checked')).toHaveCount(0);
    await expect.poll(scroll).toBeCloseTo(top,0);
    await target.dblclick({position:{x:6,y:6}});
    const viewer=page.getByRole('dialog',{name:'素材原图或视频预览'});
    await expect(viewer).toBeVisible();
    await page.reload();
    await expect(viewer).toBeVisible();
    // Hold one real request, then refresh again before the first load can restore its UI.
    for (const pattern of ['**/api/session', /\/api\/(assets|asset-series)\?/]) {
      const before = await scroll();
      assert.ok(before > 0);
      let release;
      const gate = new Promise(resolve => { release = resolve; });
      const held = page.waitForRequest(pattern, {timeout: 8000});
      await page.route(pattern, async route => {
        await gate;
        await route.continue().catch(() => {}); // first navigation was cancelled
      }, {times: 1});
      try {
        await page.reload({waitUntil:'domcontentloaded'});
        await held;
        await expect(rows).toHaveCount(0);
        await page.reload({waitUntil:'domcontentloaded'});
      } finally { release(); }
      await expect(two).toHaveAttribute('aria-current','page');
      await expect(page.locator('.results .selected[data-asset-id]')).toHaveAttribute('data-asset-id',id);
      await expect(viewer).toBeVisible();
      await expect.poll(scroll).toBeCloseTo(before,0);
    }
    await page.keyboard.press('Escape');
    await page.reload();
    await expect(two).toHaveAttribute('aria-current','page');
    await expect(viewer).toHaveCount(0);
  });
  await check('文件夹路径、标签筛选与重复音频检查范围保留',async()=>{
    await page.goto(origin+'/#/categories');
    await page.locator('.folder-children button').filter({hasText:'片场'}).click({timeout:5000});
    const pathBar=page.locator('.folder-breadcrumbs');
    await expect(pathBar).toContainText('片场');
    await page.reload();
    await expect(pathBar).toContainText('片场');
    await page.goto(origin+'/#/tags');
    const kind=page.getByLabel('筛选标签素材类型');
    await kind.selectOption('photo');
    await page.reload();
    await expect(kind).toHaveValue('photo');
    await page.goto(origin+'/#/duplicates');
    const music=page.locator('.duplicate-scope button').filter({hasText:'音乐'});
    await music.click(); await page.reload();
    await expect(music).toHaveAttribute('aria-pressed','true');
    // 关闭位置记忆后，原来选中的范围不再恢复。
    await page.evaluate(()=>localStorage.setItem('shiguang.browserMemory.v1',JSON.stringify({location:false})));
    await page.reload();
    await expect(music).toHaveAttribute('aria-pressed','false');
  });
  assert.deepEqual(errors, [], '页面不应出现脚本错误');
  passed = true;
} finally {
  if (!passed) { console.error(logs.slice(-3000)); if (page) await page.screenshot({ path: path.join(os.tmpdir(), 'sg-reload-failure.png') }).catch(() => {}); }
  await browser?.close(); child.kill('SIGTERM'); await exited; await fs.rm(temp, { recursive: true, force: true });
  console.log(`${checks.length} 项${passed ? '全部通过' : '未全部通过'}`);
}
if (!passed) process.exit(1);
