// 分镜导演台 P1 改版专项 E2E 验收测试（纯合成 9:16 竖屏 + 16:9 横屏视频，零真实项目内容）。
// 覆盖 Codex 独验清单全部 P1 要求：
// 1) 9:16 三栏 / 16:9 两栏自适应、窄窗回退、分隔条拖至两端与重开持久化、收起文字栏、竖屏折叠批注；
// 2) 长中英文、无空格长串、长批注零横向裁切；
// 3) 合成 6 镜 12 段（含同镜不连续分段、额外镜、重叠歧义、无映射镜、整段未分镜提示词）；
// 4) 点镜卡跳最早关联首帧、无映射不猜帧、手滚立即让出、点「回到当前镜」才恢复；
// 5) 原分镜与实发同文合并（trim 仅显示判断）、缺稿与空串分开、整镜复制与局部选区复制保留原字符/空白/换行；
// 6) [参考图N]/[图N] 悬停轻预览与 <dialog> 内非阻塞浮窗看图器（缩放/1:1/适合/小窗/拖拽/同图多序号独立切换/焦点边界/Esc 先关浮窗/旧快照未关联图源/缺失与不符分开/切快照清图）。
//
// 用法：npm run build && MEDIA_DISABLE_DESKTOP_NATIVE=1 node tests/director-desk-prompt-stream-ui.mjs
//   DD_P1_SHOTS=<目录> 时输出横竖屏与浮窗对照截图（目录位于仓库外）。
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { selectProjectInBar } from './helpers/path-bar.mjs';
import { chromium, expect } from '@playwright/test';

const root = path.resolve(import.meta.dirname, '..');
const temp = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'director-desk-p1-ui-')));
const clips = path.join(temp, '合成视频');
await fs.mkdir(clips);
const ffmpeg = process.env.FFMPEG_PATH || '/opt/homebrew/bin/ffmpeg';
const shotsDir = process.env.DD_P1_SHOTS || '';
const run = (cmd, args) => {
  const r = spawnSync(cmd, args, { maxBuffer: 64 << 20 });
  assert.equal(r.status, 0, r.stderr?.toString());
};

// 生成 9:16 竖屏 (360x640, 24fps, 288 帧 = 12s) 与 16:9 横屏 (640x360, 24fps, 288 帧 = 12s) 合成样片
async function makeSyntheticClip(name, width, height, frames = 288) {
  const file = path.join(clips, name);
  run(ffmpeg, [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', `testsrc2=s=${width}x${height}:r=24`,
    '-frames:v', String(frames),
    '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p',
    file,
  ]);
  return file;
}

const socket = net.createServer();
await new Promise(r => socket.listen(0, '127.0.0.1', r));
const port = socket.address().port;
await new Promise(r => socket.close(r));
const origin = 'http://127.0.0.1:' + port;
assert.notEqual(port, 4317);

let logs = '', browser, page, cookie, token, passed = false;
const checks = [], errors = [];
const child = spawn(process.execPath, ['server/index.mjs'], {
  cwd: root,
  env: {
    ...process.env,
    HOME: temp, USERPROFILE: temp, LOCALAPPDATA: path.join(temp, 'local'),
    MEDIA_CODEX_AUTOCONNECT: '0', MEDIA_UPDREAM_QUEUE_DIR: path.join(temp, 'no-queue'),
    SHIGUANG_CLOUD_RELEASE_CONFIG: path.join(temp, 'no-config'),
    PORT: String(port), NODE_ENV: 'production',
    MEDIA_DATA_DIR: path.join(temp, 'data'),
    MEDIA_PERSONAL_ITEM_DIR: path.join(temp, 'personal_item'),
    MEDIA_SKIP_IMPORT: '1', MEDIA_SKIP_RECONCILE: '1', MEDIA_NO_WATCH: '1',
    SHIGUANG_AUDIO_ANALYSIS: '0', MEDIA_DISABLE_DESKTOP_NATIVE: '1',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
child.stdout.on('data', b => logs += b);
child.stderr.on('data', b => logs += b);
const exited = new Promise(r => child.once('exit', r));

async function api(p, body, method) {
  const binary = Buffer.isBuffer(body);
  const response = await fetch(origin + '/api' + p, {
    method: method ?? (body ? 'POST' : 'GET'),
    headers: {
      cookie, origin, 'x-local-token': token,
      'content-type': binary ? 'application/octet-stream' : 'application/json',
    },
    body: binary ? body : body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json();
  if (!response.ok) throw Object.assign(Error(data.error || response.status), { data });
  return data;
}

async function check(name, fn) {
  await fn();
  checks.push(name);
  console.log('PASS ' + name);
}

let projectId;
const pv = suffix => `/project-videos/projects/${encodeURIComponent(projectId)}${suffix}`;
async function seedVideo(file, folderId) {
  const bytes = await fs.readFile(file), requestId = crypto.randomUUID();
  await api(pv('/imports'), { requestId, folderId, fileName: path.basename(file), bytes: bytes.length, prompt: { mode: 'none' } });
  let receipt = await api(pv(`/imports/${requestId}/content`), bytes, 'PUT');
  for (let i = 0; i < 50 && receipt.status !== 'ready'; i++) {
    await new Promise(r => setTimeout(r, 200));
    receipt = await api(pv(`/imports/${requestId}`));
  }
  assert.equal(receipt.status, 'ready');
  return receipt.videoId;
}

const svgData = (label, bg) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="320" height="480"><rect width="320" height="480" fill="${bg}"/><text x="160" y="245" font-size="26" font-family="sans-serif" text-anchor="middle" fill="#fff">${label}</text></svg>`)}`;

// 构造纯合成 6 镜 12 段数据（覆盖同镜不连续分段、乱序返回、额外镜、无映射镜、长文本、无空格长串、同文合并、空串与缺稿、同图多序号）
function buildSixShotsTwelveSegmentsFixture(snapshotId = 'snap-p1-6x12') {
  const longToken = 'SYNTHETIC_UNBROKEN_TOKEN_' + 'ABCDEFGH12345678'.repeat(8);
  const longChinese = '这是一段用于测试折行与防裁切的合成长中文分镜描述，包含连续镜头调度说明与灯光变化细节，反复核对右侧容器边界，确保在三栏竖屏模式、两栏横屏模式以及九百像素窄窗下都不会出现右侧截断或横向溢出。'.repeat(2);
  const longEnglish = 'Wide tracking shot across a synthetic studio courtyard with continuous rainfall and soft rim lighting across every frame boundary, checking horizontal overflow safety across narrow and wide layouts.';

  const shot1PromptRaw = `  镜一开场，人物[参考图1]停在雨廊前说“别动，先看清门缝里的光”并转向[图4]。\n  ${longChinese}\n  ${longToken}  `;
  const shot1BoardRaw = shot1PromptRaw.trim(); // 与实发 trim 一致 -> 默认合并展示
  const shot3PromptRaw = `  特写推近[参考图2]与[图3]，低声说“这里对不上”\n  ${longEnglish}  `;
  const shot4PromptRaw = '中景跟拍[图5]推开木门，光影洒满石阶。';
  const shot5PromptRaw = '全景拉远，雨声渐弱，镜头停在屋檐下。';

  const enc = new TextEncoder();
  let fullText = '';
  let bytePos = 0;
  const push = text => {
    const startByte = bytePos;
    fullText += text;
    bytePos += enc.encode(text).length;
    return { startByte, endByte: bytePos };
  };
  const globalRange = push('合成全片共用约束：仅用于前端自动化验证，角色[参考图1]着装保持一致。');
  push('\n\n');
  const r1 = push(shot1PromptRaw); push('\n');
  const r3 = push(shot3PromptRaw); push('\n');
  const r4 = push(shot4PromptRaw); push('\n');
  const r5 = push(shot5PromptRaw);

  const avail = text => ({ state: 'available', text, sha256: `syn-${text.length}` });
  const missing = { state: 'missing', text: null, sha256: null };
  const plan = (s, e) => ({ start: String(Math.round(s * 1000)), end: String(Math.round(e * 1000)), timeBase: { num: '1', den: '1000' } });

  const designShots = [
    { id: 'p1-s1', formalShotId: null, shotNumber: '1', title: '雨廊开场', intent: '同文合并 + 不连续 3 段 + 台词与参考图高亮', original: avail(shot1BoardRaw), plannedInSource: null, plannedInClip: plan(0, 2), cameraMapRefs: [] },
    { id: 'p1-s2', formalShotId: null, shotNumber: '2', title: '空串原稿与缺实发', intent: null, original: avail(''), plannedInSource: null, plannedInClip: plan(2, 4), cameraMapRefs: [] },
    { id: 'p1-s3', formalShotId: null, shotNumber: '3', title: '缺原稿与长英文', intent: '验证缺原稿不混淆、长英文不裁字', original: missing, plannedInSource: null, plannedInClip: plan(4, 6), cameraMapRefs: [] },
    { id: 'p1-s4', formalShotId: null, shotNumber: '4', title: '推门转场', intent: null, original: avail('原分镜：人物推门进入室内，暖光照亮半边脸。'), plannedInSource: null, plannedInClip: plan(6, 8), cameraMapRefs: [] },
    { id: 'p1-s5', formalShotId: null, shotNumber: '5', title: '屋檐收尾', intent: null, original: avail('原分镜：镜头缓慢拉远，檐角滴雨。'), plannedInSource: null, plannedInClip: plan(8, 10), cameraMapRefs: [] },
    { id: 'p1-s6', formalShotId: null, shotNumber: '6', title: '无映射设计镜', intent: '没有关联实片段落，点击绝不猜帧', original: avail('未出现在实片里的设计镜原文。'), plannedInSource: null, plannedInClip: null, cameraMapRefs: [] },
  ];

  // 12 个实片段落：故意把 p1-s1 的晚段 (F96) 排在早段 (F0) 前面，验证点击镜 1 仍跳最早关联首帧 F0！
  const segments = [
    { id: 'seg-01-late', startFrame: 96, endFrame: 120, designShotIds: ['p1-s1'] },
    { id: 'seg-01-first', startFrame: 0, endFrame: 24, designShotIds: ['p1-s1'] },
    { id: 'seg-02-a', startFrame: 24, endFrame: 48, designShotIds: ['p1-s2'] },
    { id: 'seg-03-a', startFrame: 48, endFrame: 72, designShotIds: ['p1-s3'] },
    { id: 'seg-04-a', startFrame: 72, endFrame: 96, designShotIds: ['p1-s4'] },
    { id: 'seg-02-b', startFrame: 120, endFrame: 144, designShotIds: ['p1-s2'] },
    { id: 'seg-03-b', startFrame: 144, endFrame: 168, designShotIds: ['p1-s3'] },
    { id: 'seg-04-b', startFrame: 168, endFrame: 192, designShotIds: ['p1-s4'] },
    { id: 'seg-01-third', startFrame: 192, endFrame: 216, designShotIds: ['p1-s1'] },
    { id: 'seg-05-a', startFrame: 216, endFrame: 240, designShotIds: ['p1-s5'] },
    { id: 'seg-05-b', startFrame: 240, endFrame: 264, designShotIds: ['p1-s5'] },
    { id: 'seg-extra', startFrame: 264, endFrame: 288, designShotIds: [] }, // 第 12 段：额外镜
  ];

  // 同图多序号：order 1 与 order 4 使用完全相同的 assetId/assetVersionId/sha256，但不同 order 与标签
  const sameImgUrl = svgData('同图资产A', '#2f6f5e');
  const references = [
    { order: 1, role: 'reference', assetId: 'asset-dup', assetVersionId: 'av-dup-1', sha256: 'sha256dup1111222233334444', originalLabel: '主角定妆（序号1）', availability: 'available', previewUrl: sameImgUrl },
    { order: 2, role: 'first_frame', assetId: 'asset-b', assetVersionId: 'av-b-1', sha256: 'sha256bbb1111222233334444', originalLabel: '开场首帧（序号2）', availability: 'available', previewUrl: svgData('首帧场景B', '#4a5a7a') },
    { order: 3, role: 'reference', assetId: 'asset-miss', assetVersionId: 'av-m-1', sha256: 'sha256miss111122223333444', originalLabel: '缺失参考图（序号3）', availability: 'missing', previewUrl: null },
    { order: 4, role: 'last_frame', assetId: 'asset-dup', assetVersionId: 'av-dup-1', sha256: 'sha256dup1111222233334444', originalLabel: '主角复用尾帧（序号4）', availability: 'available', previewUrl: sameImgUrl },
    { order: 5, role: 'reference', assetId: 'asset-bad', assetVersionId: 'av-bad-1', sha256: 'sha256bad1111222233334444', originalLabel: '摘要不符图（序号5）', availability: 'mismatch', previewUrl: null },
  ];

  const notes = [
    {
      id: 'p1-note-long',
      clientNoteId: 'cn-p1-1',
      kind: 'observation',
      text: `长批注防裁切验证：${longToken} 同步确认竖屏批注栏和横屏下方批注区完全折行不溢出。`,
      category: null,
      author: { kind: 'user', actorId: 'u1', displayName: '合成导演' },
      createdAt: Date.UTC(2026, 11, 25, 2, 0),
      capture: { time: { ticks: '500000', timeBase: { num: '1', den: '1000000' } }, observedFrameIndex: 12 },
      currentResolution: { designShotIds: ['p1-s1'] },
    },
  ];

  return {
    snapshotId,
    timing: { mode: 'cfr', fpsNum: 24, fpsDen: 1, frameCount: 288 },
    designShots,
    segments,
    references,
    notes,
    submission: {
      fullText,
      mode: 'verified_ranges',
      globalRanges: [globalRange],
      shotRanges: [
        { shotId: 'p1-s1', ranges: [r1] },
        { shotId: 'p1-s3', ranges: [r3] },
        { shotId: 'p1-s4', ranges: [r4] },
        { shotId: 'p1-s5', ranges: [r5] },
      ],
    },
    meta: { shot1PromptRaw, shot3PromptRaw },
  };
}

const work = () => page.getByRole('region', { name: '项目生成视频' });
const card = name => work().locator('.pv-card[data-video-id]').filter({ has: page.locator('strong', { hasText: name }) });
const desk = () => page.getByRole('dialog', { name: '分镜导演台' });
const frameLabel = () => desk().getByTestId('dd-frame');

async function openDeskFromCard(name) {
  await card(name).click({ button: 'right' });
  await page.getByRole('menuitem', { name: /分镜对照/ }).click();
  await expect(desk()).toBeVisible();
  await expect(frameLabel()).toBeVisible({ timeout: 12000 });
  const pauseBtn = desk().getByRole('button', { name: '暂停', exact: true });
  if (await pauseBtn.isVisible()) await pauseBtn.click();
}

async function closeDesk() {
  if (await desk().count()) {
    await desk().getByRole('button', { name: '返回生成视频' }).click();
    await expect(desk()).toHaveCount(0);
  }
  const previewClose = page.locator('dialog.media-viewer').getByRole('button', { name: '关闭媒体预览' });
  if (await previewClose.count()) await previewClose.click();
}

async function seekFrame(n) {
  await desk().getByRole('slider', { name: '定位到帧' }).fill(String(n));
  await expect(frameLabel()).toHaveText(new RegExp(`^F${n}\\b`));
}

try {
  const portraitFile = await makeSyntheticClip('P1样片_9比16竖屏.mp4', 360, 640, 288);
  const landscapeFile = await makeSyntheticClip('P1样片_16比9横屏.mp4', 640, 360, 288);

  await expect.poll(() => logs, { timeout: 25000 }).toContain(origin);
  const sessionResponse = await fetch(origin + '/api/session');
  const session = await sessionResponse.json();
  cookie = sessionResponse.headers.get('set-cookie').split(';')[0];
  token = session.token;
  projectId = (await api('/projects', { name: '导演台P1合成验收' })).id;
  await api(pv('/folders'), { requestId: crypto.randomUUID(), parentId: 'root', name: 'P1场景' });
  const folderId = (await api(pv('?folderId=all'))).folders.find(f => f.name === 'P1场景').id;
  await seedVideo(portraitFile, folderId);
  await seedVideo(landscapeFile, folderId);

  browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless: true,
    args: ['--autoplay-policy=no-user-gesture-required'],
  });
  const context = await browser.newContext({ viewport: { width: 1440, height: 820 } });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
  await context.addInitScript(() => {
    localStorage.setItem('shiguang.refreshSeconds', '0');
    if (!sessionStorage.getItem('dd-p1-flag-set')) {
      localStorage.setItem('shiguang.directorDesk.fixture', 'preview');
      sessionStorage.setItem('dd-p1-flag-set', '1');
    }
  });
  page = await context.newPage();
  page.on('pageerror', e => errors.push(e.message));

  await page.goto(origin + '/#/project-videos');
  await expect(work()).toBeVisible();
  await selectProjectInBar(page, projectId);
  await work().getByRole('button', { name: 'P1场景', exact: true }).click();
  await expect(card('P1样片_9比16竖屏')).toHaveCount(1);
  await expect(card('P1样片_16比9横屏')).toHaveCount(1);

  const fx = buildSixShotsTwelveSegmentsFixture();
  const { meta, ...fixturePayload } = fx;

  await check('1. 9:16 竖屏自动三栏、零横向裁切、分隔条拖至两端与重开持久化、折叠批注与收起文字栏、窄窗回退', async () => {
    await page.evaluate(f => { window.__shiguangDirectorDeskFixture = f; }, fixturePayload);
    await openDeskFromCard('P1样片_9比16竖屏');

    const body = desk().locator('.dd-body');
    await expect(body).toHaveAttribute('data-orientation', 'portrait');
    await expect(desk().locator('.dd-left')).toBeVisible();
    await expect(desk().locator('.dd-right')).toBeVisible();
    await expect(desk().locator('.dd-side-notes')).toBeVisible();

    // 校验 9:16 竖屏左栏宽度紧凑（不占 60% 制造大黑边），中栏提词流宽敞
    const initialWidths = await page.evaluate(() => ({
      left: document.querySelector('.dd-left').getBoundingClientRect().width,
      right: document.querySelector('.dd-right').getBoundingClientRect().width,
      notes: document.querySelector('.dd-side-notes').getBoundingClientRect().width,
    }));
    assert.ok(initialWidths.left < 560, `竖屏左栏应紧凑，实际 ${initialWidths.left}px`);
    assert.ok(initialWidths.right > initialWidths.left, `竖屏中栏提词流应宽于左栏，左 ${initialWidths.left} / 中 ${initialWidths.right}`);

    // 零横向裁切：检查长中文、长英文、无空格长串、长批注全部 scrollWidth <= clientWidth
    const overflows = await page.evaluate(() => {
      const bad = [];
      for (const sel of ['.dd-right', '.dd-stream-list', '.dd-stream-card', '.dd-original pre', '.dd-side-notes', '.dd-notes li p']) {
        for (const el of document.querySelectorAll(sel)) {
          if (el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 2) {
            bad.push(`${sel}: scrollWidth=${el.scrollWidth} > clientWidth=${el.clientWidth}`);
          }
        }
      }
      return bad;
    });
    assert.deepEqual(overflows, [], `检测到横向溢出/裁字：${overflows.join('; ')}`);

    // 校验当前激活镜卡头部完全处于提词流视口内（不被顶部裁切）
    await page.waitForTimeout(450);
    const activeHeadVisible = await page.evaluate(() => {
      const list = document.querySelector('.dd-stream-list').getBoundingClientRect();
      const head = document.querySelector('.dd-shot-head h2').getBoundingClientRect();
      return { headTop: head.top, listTop: list.top, headBottom: head.bottom, listBottom: list.bottom };
    });
    assert.ok(activeHeadVisible.headTop >= activeHeadVisible.listTop - 2,
      `当前镜标题不得滚出视口顶边：headTop=${activeHeadVisible.headTop}, listTop=${activeHeadVisible.listTop}`);

    if (shotsDir) {
      await fs.mkdir(shotsDir, { recursive: true });
      await page.screenshot({ path: path.join(shotsDir, 'p1-1-portrait-3col.png') });
    }

    // 1b. 无手滚长距离往返三轮（F0 → F75 镜 4 → F30 镜 2 → F220 镜 5 → F0 镜 1）：绝不得误停自动跟随或自行出现「回到当前镜」；
    //     并在平滑滚动中途用真实滚轮手势立即打断、验证不抢滚、点「回到当前镜」恢复后再次切镜仍能正常跟随。
    const pane = desk().locator('.dd-stream-list');
    const backBtn = desk().getByRole('button', { name: /回到当前镜/ });
    const getTop = () => pane.evaluate(el => el.scrollTop);
    for (let round = 0; round < 3; round++) {
      await seekFrame(0);
      await page.waitForTimeout(600);
      assert.equal(await backBtn.count(), 0, `第 ${round + 1} 轮回 F0 无手滚不得出现回到当前镜`);
      assert.ok((await getTop()) <= 12, `第 ${round + 1} 轮回 F0 应滚回顶部，实际 ${await getTop()}`);

      await seekFrame(75); // 镜 4（长距离下滚）
      await page.waitForTimeout(700);
      const top4 = await getTop();
      assert.equal(await backBtn.count(), 0, `第 ${round + 1} 轮跳 F75 无手滚不得出现回到当前镜`);
      assert.ok(top4 > 400, `第 ${round + 1} 轮跳 F75 应自动下滚到镜 4，实际 ${top4}`);

      await seekFrame(30); // 镜 2（长距离回滚）
      await page.waitForTimeout(700);
      const top2 = await getTop();
      assert.equal(await backBtn.count(), 0, `第 ${round + 1} 轮跳 F30 无手滚不得出现回到当前镜`);
      assert.ok(top2 < top4 - 150, `第 ${round + 1} 轮跳 F30 应自动回滚到镜 2：镜 4=${top4}，镜 2=${top2}`);
    }

    // 自动滚动中途真实滚轮手势立即打断并接管
    await seekFrame(0);
    await page.waitForTimeout(600);
    const paneBox = await pane.boundingBox();
    assert.ok(paneBox);
    await page.mouse.move(paneBox.x + paneBox.width / 2, paneBox.y + paneBox.height / 2);
    await seekFrame(220); // 触发向镜 5 的长距离平滑滚动
    await page.waitForTimeout(60); // 滚动中途介入
    await page.mouse.wheel(0, -180); // 真实滚轮手势向上反向接管
    await expect(backBtn).toBeVisible({ timeout: 2000 });
    const interruptedTop = await getTop();
    await page.waitForTimeout(550);
    const settledAfterInterrupt = await getTop();
    assert.ok(settledAfterInterrupt <= interruptedTop + 40,
      `滚动中途滚轮打断后不得继续自动下滚：打断时 ${interruptedTop}，550ms 后 ${settledAfterInterrupt}`);

    // 手动模式下切镜不抢滚
    await seekFrame(75);
    await page.waitForTimeout(500);
    assert.ok(Math.abs((await getTop()) - settledAfterInterrupt) <= 40,
      `手动模式切镜不得抢滚：原 ${settledAfterInterrupt}，切后 ${await getTop()}`);

    // 点「回到当前镜」恢复自动跟随，随后再次切镜必须正常跟随且不误出按钮
    await backBtn.click();
    await expect(backBtn).toHaveCount(0);
    await page.waitForTimeout(650);
    const restoredTop4 = await getTop();
    assert.ok(restoredTop4 > 400, `点回到当前镜应滚到当前镜 4，实际 ${restoredTop4}`);
    assert.equal(await backBtn.count(), 0, '点回到当前镜滚完后不得误出按钮');

    await seekFrame(30);
    await page.waitForTimeout(650);
    const afterRestoreTop2 = await getTop();
    assert.ok(afterRestoreTop2 < restoredTop4 - 150, `恢复后再次切镜必须正常跟随：镜 4=${restoredTop4}，镜 2=${afterRestoreTop2}`);
    assert.equal(await backBtn.count(), 0, '恢复后再次切镜不得误出按钮');

    // 1c. 布局变化回归：缩窗（1440×820 → 1300×770 → 1440×820）与点「收起批注栏」均不得误停自动跟随，
    //     布局变化当下当前镜标题必须留在视口内，且随后切 F30 仍自动跟随到镜 2。
    const headerOffset = () => pane.evaluate(el => {
      const active = el.querySelector('.dd-stream-card.is-active');
      const head = active?.querySelector('.dd-shot-head, .dd-card-head') || active;
      const r = el.getBoundingClientRect();
      return {
        shot: active?.getAttribute('data-shot-number'),
        offset: Math.round(head.getBoundingClientRect().top - r.top),
        height: el.clientHeight,
      };
    });

    for (let round = 0; round < 3; round++) {
      await page.setViewportSize({ width: 1440, height: 820 });
      await seekFrame(75);
      await page.waitForTimeout(650);
      assert.equal(await backBtn.count(), 0, `缩窗第 ${round + 1} 轮前不得为手动模式`);
      await page.setViewportSize({ width: 1300, height: 770 });
      await page.waitForTimeout(600);
      const resizedInfo = await headerOffset();
      assert.equal(await backBtn.count(), 0, `缩窗第 ${round + 1} 轮后不得误停跟随`);
      assert.ok(resizedInfo.shot === '4' && resizedInfo.offset >= 0 && resizedInfo.offset < resizedInfo.height,
        `缩窗第 ${round + 1} 轮后镜 4 标题必须留在视口内：${JSON.stringify(resizedInfo)}`);
      await seekFrame(30);
      await page.waitForTimeout(650);
      const afterResizeSeek = await headerOffset();
      assert.equal(await backBtn.count(), 0, `缩窗第 ${round + 1} 轮后跳 F30 不得误出按钮`);
      assert.ok(afterResizeSeek.shot === '2' && afterResizeSeek.offset >= 0 && afterResizeSeek.offset < afterResizeSeek.height,
        `缩窗第 ${round + 1} 轮后跳 F30 必须跟随到镜 2：${JSON.stringify(afterResizeSeek)}`);
    }
    await page.setViewportSize({ width: 1440, height: 820 });
    await page.waitForTimeout(300);

    // 点「收起批注栏」引起提词流宽度重排：镜 4 标题留在视口内且不误停跟随，跳 F30 跟随到镜 2
    await seekFrame(75);
    await page.waitForTimeout(650);
    await desk().getByRole('button', { name: '收起批注栏' }).click();
    await page.waitForTimeout(600);
    const afterPanelCollapse = await headerOffset();
    assert.equal(await backBtn.count(), 0, '收起批注栏后不得误停跟随');
    assert.ok(afterPanelCollapse.shot === '4' && afterPanelCollapse.offset >= 0 && afterPanelCollapse.offset < afterPanelCollapse.height,
      `收起批注栏后镜 4 标题必须留在视口内：${JSON.stringify(afterPanelCollapse)}`);
    await seekFrame(30);
    await page.waitForTimeout(650);
    const afterPanelSeek = await headerOffset();
    assert.equal(await backBtn.count(), 0, '收起批注栏后跳 F30 不得误出按钮');
    assert.ok(afterPanelSeek.shot === '2' && afterPanelSeek.offset >= 0 && afterPanelSeek.offset < afterPanelSeek.height,
      `收起批注栏后跳 F30 必须跟随到镜 2：${JSON.stringify(afterPanelSeek)}`);
    await desk().getByRole('button', { name: '展开批注栏' }).click();
    await page.waitForTimeout(400);

    await seekFrame(0);
    await page.waitForTimeout(600);

    // 分隔条拖至最左端与最右端（均受最小/最大边界保护，且持久化）
    const splitter = desk().getByRole('separator', { name: '调整视频与提词栏宽度' });
    const box = await splitter.boundingBox();
    assert.ok(box);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(30, box.y + box.height / 2, { steps: 6 });
    await page.mouse.up();
    await expect(splitter).toHaveAttribute('aria-valuenow', '22');

    const box2 = await splitter.boundingBox();
    await page.mouse.move(box2.x + box2.width / 2, box2.y + box2.height / 2);
    await page.mouse.down();
    await page.mouse.move(1250, box2.y + box2.height / 2, { steps: 8 });
    await page.mouse.up();
    await expect(splitter).toHaveAttribute('aria-valuenow', '52');

    const leftAfterDrag = await desk().locator('.dd-left').evaluate(el => Math.round(el.getBoundingClientRect().width));
    const rightAfterDrag = await desk().locator('.dd-right').evaluate(el => Math.round(el.getBoundingClientRect().width));
    assert.ok(rightAfterDrag >= 260, `拖到最右端时提词流仍可读，实际 ${rightAfterDrag}px`);

    // 竖屏折叠批注栏 & 收起文字栏
    await desk().getByRole('button', { name: '收起批注栏' }).click();
    await expect(desk().locator('.dd-side-notes')).toHaveCount(0);
    await desk().getByRole('button', { name: '展开批注栏' }).click();
    await expect(desk().locator('.dd-side-notes')).toBeVisible();

    await desk().getByRole('button', { name: '收起文字栏' }).click();
    await expect(desk().locator('.dd-right')).toHaveCount(0);
    await expect(desk().locator('.dd-side-notes')).toHaveCount(0);
    await desk().getByRole('button', { name: '展开文字栏' }).click();
    await expect(desk().locator('.dd-right')).toBeVisible();

    // 重新打开验证竖屏比例记忆
    await closeDesk();
    await openDeskFromCard('P1样片_9比16竖屏');
    await expect(desk().getByRole('separator', { name: '调整视频与提词栏宽度' })).toHaveAttribute('aria-valuenow', '52');
    const leftReopened = await desk().locator('.dd-left').evaluate(el => Math.round(el.getBoundingClientRect().width));
    assert.ok(Math.abs(leftReopened - leftAfterDrag) <= 4, `重开应记住竖屏比例：前 ${leftAfterDrag}，后 ${leftReopened}`);

    // 窄窗 (900x700) 回退无横向溢出
    await page.setViewportSize({ width: 900, height: 700 });
    await expect(desk().locator('.dd-splitter')).toBeHidden();
    await page.waitForTimeout(150);
    const narrowOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    assert.equal(narrowOverflow, false, '窄窗下不得出现整页横向溢出');
    if (shotsDir) await page.screenshot({ path: path.join(shotsDir, 'p1-2-portrait-narrow-900.png') });
    await page.setViewportSize({ width: 1440, height: 820 });
    await closeDesk();
  });

  await check('2. 16:9 横屏自动两栏，横竖屏分栏比例彼此独立记忆', async () => {
    await page.evaluate(f => { window.__shiguangDirectorDeskFixture = f; }, fixturePayload);
    await openDeskFromCard('P1样片_16比9横屏');
    const body = desk().locator('.dd-body');
    await expect(body).toHaveAttribute('data-orientation', 'landscape');
    await expect(desk().locator('.dd-side-notes')).toHaveCount(0);
    await expect(desk().locator('.dd-left-notes')).toBeVisible();
    // 横屏默认 56%，不受竖屏拖到 52% 污染
    await expect(desk().getByRole('separator', { name: '调整视频与提词栏宽度' })).toHaveAttribute('aria-valuenow', '56');

    if (shotsDir) await page.screenshot({ path: path.join(shotsDir, 'p1-3-landscape-2col.png') });

    // 拖动横屏分隔条并重开确认独立记忆
    const splitter = desk().getByRole('separator', { name: '调整视频与提词栏宽度' });
    await splitter.focus();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await expect(splitter).toHaveAttribute('aria-valuenow', '52');
    await closeDesk();
    await openDeskFromCard('P1样片_16比9横屏');
    await expect(desk().getByRole('separator', { name: '调整视频与提词栏宽度' })).toHaveAttribute('aria-valuenow', '52');
  });

  await check('3. 6 镜 12 段提词流：点镜卡去最早关联首帧、无映射不猜帧、额外镜、手滚让出与回到当前镜', async () => {
    const cards = desk().locator('.dd-stream-card');
    await expect(cards).toHaveCount(6, '6 个设计镜合成 6 张镜卡，不按 12 段重复展开');
    await expect(desk().locator('.dd-stream-card[data-shot-number="1"]')).toContainText('共 3 段');

    // 先定位到镜 4 (F75)，再点镜 1 卡片 -> 必须跳到镜 1 最早关联首帧 F0（而不是数组排在前面的 F96！）
    await seekFrame(75);
    await expect(desk().locator('.dd-shot-head h2')).toContainText('镜 4');
    await desk().locator('.dd-stream-card[data-shot-number="1"] .dd-card-head').click();
    await expect(frameLabel()).toHaveText(/^F0\b/);
    await expect(desk().locator('.dd-shot-head h2')).toContainText('镜 1');

    // 点击无映射的镜 6 卡片 -> 不得猜帧，当前帧保持 F0 不变
    const unmapped = desk().locator('.dd-stream-card[data-shot-number="6"]');
    await expect(unmapped).toHaveAttribute('data-unmapped', 'true');
    await expect(unmapped).toContainText('未对应实片段落');
    await unmapped.click();
    await expect(frameLabel()).toHaveText(/^F0\b/);

    // 定位到第 12 段（额外镜 F264–F287）-> 显示额外镜提示
    await seekFrame(270);
    await expect(desk().locator('.dd-shot-head h2')).toContainText('额外镜');

    // 手滚提词流 -> 立即让出自动跟随并浮出「回到当前镜」；切镜后不抢滚，点「回到当前镜」才恢复
    await seekFrame(10);
    const stream = desk().locator('.dd-stream-list');
    await stream.evaluate(el => { el.scrollTop = el.scrollHeight; });
    await expect(desk().getByRole('button', { name: /回到当前镜/ })).toBeVisible();
    const scrolledPos = await stream.evaluate(el => el.scrollTop);
    await seekFrame(55); // 切到镜 3，此时手滚已让出，不应抢回顶部
    await page.waitForTimeout(300);
    const afterSeekPos = await stream.evaluate(el => el.scrollTop);
    assert.ok(Math.abs(afterSeekPos - scrolledPos) < 20, `手滚让出后切镜不得抢滚：原 ${scrolledPos}，后 ${afterSeekPos}`);
    await desk().getByRole('button', { name: /回到当前镜/ }).click();
    await expect(desk().getByRole('button', { name: /回到当前镜/ })).toHaveCount(0);
  });

  await check('4. 同文合并、缺稿与空串分开、整镜复制与局部选区复制保留原字符/空白/换行', async () => {
    // 镜 1：原分镜与实发 trim 后一致 -> 合并为 1 块，可点展开原分镜对照
    await seekFrame(10);
    const card1 = desk().locator('.dd-stream-card[data-shot-number="1"]');
    await expect(card1).toContainText('原分镜与实发一致');
    await expect(card1.locator('.dd-original')).toHaveCount(1);
    await card1.getByRole('button', { name: '展开原分镜对照' }).click();
    await expect(card1.locator('.dd-original')).toHaveCount(2);
    await card1.getByRole('button', { name: '收起原分镜对照' }).click();
    await expect(card1.locator('.dd-original')).toHaveCount(1);

    // 整镜复制：必须保留原字符、前后空格、换行与 [参考图1]（不能被 trim 或夹带 UI 徽章字样）
    await card1.getByRole('button', { name: '复制当次实发提示词' }).click();
    const copiedFull = await page.evaluate(() => navigator.clipboard.readText());
    assert.equal(copiedFull, meta.shot1PromptRaw, '整镜复制必须逐字节等于原始实发提示词');

    // 局部选区复制：只选中包含 [参考图1] 和引号台词的一小段，验证只复制选区且自动还原 [参考图1]
    const partialCopied = await page.evaluate(() => {
      const pre = document.querySelector('.dd-stream-card[data-shot-number="1"] .dd-prompt-pre');
      const pill = pre.querySelector('.dd-ref-pill[data-ref-order="1"]');
      const dlg = pre.querySelector('.dd-hl-dialogue');
      const range = document.createRange();
      range.setStartBefore(pill);
      range.setEndAfter(dlg);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      const dt = new DataTransfer();
      const ev = new ClipboardEvent('copy', { clipboardData: dt, bubbles: true, cancelable: true });
      pre.dispatchEvent(ev);
      sel.removeAllRanges();
      return dt.getData('text/plain');
    });
    assert.equal(partialCopied, '[参考图1]停在雨廊前说“别动，先看清门缝里的光”', '局部选区复制必须只复制选区并把徽章还原为原始 [参考图1]');

    // 镜 2：原分镜为空串("")、实发缺失(null) -> 明确区分「原文为空」与「缺」，绝不顶替
    await seekFrame(30);
    await expect(desk().getByRole('region', { name: '原分镜' })).toContainText('（原文为空）');
    await expect(desk().getByRole('region', { name: '当次实发提示词' })).toContainText('缺');

    // 镜 3：原分镜缺失(null)、实发可用 -> 明确标「缺」且完整显示实发
    await seekFrame(55);
    await expect(desk().getByRole('region', { name: '原分镜' })).toContainText('缺');
    await expect(desk().getByRole('region', { name: '当次实发提示词' })).toContainText('这里对不上');
  });

  await check('5. 悬停轻预览与 <dialog> 内非阻塞浮窗看图器：缩放/小窗/拖拽/同图多序号/焦点边界/Esc先关浮窗', async () => {
    await seekFrame(10);
    const pill1 = desk().locator('.dd-stream-card[data-shot-number="1"] .dd-ref-pill[data-ref-order="1"]').first();
    await pill1.hover();
    await expect(desk().locator('.dd-ref-hover')).toBeVisible();
    await expect(desk().locator('.dd-ref-hover')).toContainText('图1 · 参考图');

    // 点击打开浮窗看图器，且浮窗必须位于 <dialog> 内部（Top Layer 可见）
    await pill1.click();
    const floater = desk().locator('.dd-floater');
    await expect(floater).toBeVisible();
    await expect(floater).toContainText('主角定妆（序号1）');
    await expect(floater.getByTestId('dd-floater-index')).toHaveText('1/5');

    // 缩放、适合、1:1
    await floater.getByRole('button', { name: '放大', exact: true }).click();
    await expect(floater.getByTestId('dd-floater-zoom')).toHaveText('125%');
    await floater.getByRole('button', { name: '缩小', exact: true }).click();
    await expect(floater.getByTestId('dd-floater-zoom')).toHaveText('100%');
    await floater.getByRole('button', { name: '1:1', exact: true }).click();
    await expect(floater.getByRole('button', { name: '1:1', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await floater.getByRole('button', { name: '适合', exact: true }).click();

    // 焦点在浮窗内：←/→ 切图（覆盖同图多序号 1 与 4、缺失 3、不符 5），且视频帧号不动！
    await floater.focus();
    await page.keyboard.press('ArrowRight'); // -> 图2 首帧
    await expect(floater).toContainText('首帧 · 开场首帧（序号2）');
    await expect(frameLabel()).toHaveText(/^F10\b/, '焦点在浮窗内按 → 不得触发视频逐帧');
    await page.keyboard.press('ArrowRight'); // -> 图3 缺失
    await expect(floater).toContainText('图源缺失');
    await page.keyboard.press('ArrowRight'); // -> 图4 同图复用尾帧（与图1独立切换）
    await expect(floater).toHaveAttribute('data-entry-key', 'ref-4');
    await expect(floater).toContainText('尾帧 · 主角复用尾帧（序号4）');
    await expect(floater.getByTestId('dd-floater-index')).toHaveText('4/5');
    await page.keyboard.press('ArrowRight'); // -> 图5 摘要不符
    await expect(floater).toContainText('摘要不符');
    await page.keyboard.press('ArrowRight'); // 回绕到图1
    await expect(floater).toHaveAttribute('data-entry-key', 'ref-1');

    // 缩小为角落小窗并拖拽移位
    await floater.getByRole('button', { name: '小窗', exact: true }).click();
    await expect(floater).toHaveClass(/is-mini/);
    const fHead = floater.locator('.dd-floater-head');
    const hBox = await fHead.boundingBox();
    await page.mouse.move(hBox.x + 40, hBox.y + 10);
    await page.mouse.down();
    await page.mouse.move(hBox.x - 120, hBox.y - 60, { steps: 5 });
    await page.mouse.up();
    const hBoxAfter = await fHead.boundingBox();
    assert.ok(hBoxAfter.x < hBox.x - 60, '浮窗支持拖动移位');

    if (shotsDir) await page.screenshot({ path: path.join(shotsDir, 'p1-4-landscape-mini-floater.png') });

    // 非阻塞 + 焦点在浮窗外：点视频区域外后按 → 必须正常逐帧步进，且浮窗图不切换
    await desk().locator('.dd-controls').click();
    await page.keyboard.press('ArrowRight');
    await expect(frameLabel()).toHaveText(/^F11\b/, '焦点在浮窗外按 → 必须恢复视频逐帧');
    await expect(floater).toHaveAttribute('data-entry-key', 'ref-1', '焦点在浮窗外按 → 浮窗不得切图');

    // Esc 先关浮窗，不关导演台；再按 Esc 才关导演台
    await page.keyboard.press('Escape');
    await expect(floater).toHaveCount(0);
    await expect(desk()).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(desk()).toHaveCount(0);
    await closeDesk();
  });

  await check('6. 旧快照仅留 references.N 证据、整段未分镜提示词不重复、计划重叠歧义、切快照清浮窗', async () => {
    // 6a. 旧快照 references.items=[] 仅留 evidence.claims，且 promptSplit='whole'（unsegmented）
    const oldSnap = {
      snapshotId: 'snap-old-claims',
      timing: { mode: 'cfr', fpsNum: 24, fpsDen: 1, frameCount: 288 },
      designShots: fixturePayload.designShots.slice(0, 3),
      segments: [
        { id: 'os-1', startFrame: 0, endFrame: 96, designShotIds: ['p1-s1'] },
        { id: 'os-2', startFrame: 96, endFrame: 192, designShotIds: ['p1-s2'] },
        { id: 'os-3', startFrame: 192, endFrame: 288, designShotIds: ['p1-s3'] },
      ],
      references: [],
      claims: [
        { fieldPath: 'storyboardDocument', state: 'verified', basisLabel: '旧分镜 v1' },
        { fieldPath: 'submission.fullText', state: 'verified', basisLabel: '旧提交 v1' },
        { fieldPath: 'references.1', state: 'verified', basisLabel: '旧档角色图_v1.png', basisSha256: 'deadbeef1234567890abcdef12345678' },
      ],
      submission: {
        fullText: '整段未分镜旧提交正文 [参考图1]，只应展示一份而不是每张镜卡重复一遍。',
        mode: 'unsegmented',
        globalRanges: [],
        shotRanges: [],
      },
    };
    await page.evaluate(f => { window.__shiguangDirectorDeskFixture = f; }, oldSnap);
    await openDeskFromCard('P1样片_16比9横屏');

    // 整段未分镜提示词只展示 1 份，不在 3 张镜卡里重复
    await expect(desk().locator('.dd-whole-prompt-card')).toHaveCount(1);
    await expect(desk().getByRole('region', { name: '当次实发提示词' })).toContainText('整段未分镜旧提交正文');

    // 点击旧快照的 [参考图1] -> 显示序号、旧标签、SHA256 与「未关联图源」
    await desk().locator('.dd-whole-prompt-card .dd-ref-pill[data-ref-order="1"]').click();
    const floater = desk().locator('.dd-floater');
    await expect(floater).toBeVisible();
    await expect(floater).toContainText('未关联图源');
    await expect(floater).toContainText('序号 1');
    await expect(floater).toContainText('旧档角色图_v1.png');
    await expect(floater).toContainText('deadbeef1234567890abcdef12345678');

    // 切换视频/快照后浮窗必须清除（不残留上张图）
    await closeDesk();
    await page.evaluate(() => {
      window.__shiguangDirectorDeskFixture = {
        plans: { 'ds-01': [0, 5], 'ds-02': [2, 6] },
        mode: 'batch1',
      };
    });
    // 在 batch1 计划重叠下验证计划时段重叠提示（不帮用户硬选一镜）
    await page.evaluate(() => { localStorage.setItem('shiguang.directorDesk.fixture', '1'); });
    await page.goto(origin + '/#/project-videos');
    await page.reload();
    await expect(work()).toBeVisible();
    await selectProjectInBar(page, projectId);
    await work().getByRole('button', { name: 'P1场景', exact: true }).click();
    await page.evaluate(() => {
      window.__shiguangDirectorDeskFixture = {
        timing: { mode: 'cfr', fpsNum: 24, fpsDen: 1, frameCount: 288 },
        plans: { 'ds-01': [0, 5], 'ds-02': [2, 6] },
      };
    });
    await openDeskFromCard('P1样片_16比9横屏');
    await expect(desk().locator('.dd-floater')).toHaveCount(0, '切换视频/快照后浮窗不得残留');
    await seekFrame(72); // 3.0s 落在 [0,5] 与 [2,6] 重叠区
    await expect(desk().locator('.dd-shot-head h2')).toContainText('计划时段重叠');
    await expect(desk().locator('.dd-shot-head')).toContainText('镜 1');
    await expect(desk().locator('.dd-shot-head')).toContainText('镜 2');
    await closeDesk();
  });

  assert.deepEqual(errors, [], '页面不得产生未捕获异常：' + errors.join('\n'));
  passed = true;
} finally {
  await browser?.close();
  child.kill('SIGTERM');
  await Promise.race([exited, new Promise(r => setTimeout(r, 3000))]);
  if (child.exitCode === null) child.kill('SIGKILL');
  await fs.rm(temp, { recursive: true, force: true }).catch(() => {});
  if (!passed) console.error('SERVER LOGS:\n' + logs);
}
console.log(`ALL ${checks.length} P1 CHECKS PASSED`);
