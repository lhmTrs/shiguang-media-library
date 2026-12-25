// 分镜导演台前端第一批：真实应用（npm run build 后的 dist）+ 合成视频的界面检查。
// - 视频全部由 ffmpeg 现场生成，每帧左上角用 10 个黑白方块编码自己的帧号；检查时从画面像素读回帧号，和界面显示的帧号逐帧对照。
// - 当次原文、切点、帧时间表来自前端适配层的合成样例后端（本机开关 shiguang.directorDesk.fixture）：它按后端合同 v0.2 的路径和
//   回包形状应答，适配层走真实流程（入口 → 自动两步准备 → 工作区/快照 → 帧表）。'preview' 带已校正切点和意见，'1' 照后端第一批。
// - 不接触真实库、真实素材、真实模型；服务用临时数据目录和临时端口，结束后正常停止。
// 用法：npm run build && MEDIA_DISABLE_DESKTOP_NATIVE=1 node tests/director-desk-ui.mjs
//   DD_SHOTS=<目录> 时另存六套主题截图（目录不在仓库里）。
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { selectProjectInBar } from './helpers/path-bar.mjs';
import { chromium, expect } from '@playwright/test';

const root = path.resolve(import.meta.dirname, '..');
const temp = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'director-desk-ui-'))), clips = path.join(temp, '合成视频'); await fs.mkdir(clips);
const ffmpeg = process.env.FFMPEG_PATH || '/opt/homebrew/bin/ffmpeg', ffprobe = process.env.FFPROBE_PATH || '/opt/homebrew/bin/ffprobe';
const shots = process.env.DD_SHOTS || '';
const run = (cmd, args) => { const r = spawnSync(cmd, args, { maxBuffer: 64 << 20 }); assert.equal(r.status, 0, r.stderr?.toString()); return r.stdout.toString(); };
// 帧号编码带：320×32，10 位，每位 32 像素宽；白为 1。
const band = "[1]geq=lum='255*mod(floor(N/pow(2,floor(X/32))),2)':cb=128:cr=128[b];[0][b]overlay=0:0,format=yuv420p";
const sources = ['-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=24', '-f', 'lavfi', '-i', 'color=c=black:s=320x32:r=24'];
async function makeCfr() { // 恒定 24fps、529 帧（画面止于 22.042 秒），音轨更长（容器止于画面之后）
  const file = path.join(clips, '导演台样片_恒定24.mp4');
  run(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', ...sources, '-f', 'lavfi', '-i', 'sine=f=440:d=22.2', '-filter_complex', band + '[v]', '-map', '[v]', '-map', '2', '-frames:v', '529', '-c:v', 'libx264', '-preset', 'veryfast', '-c:a', 'aac', file]);
  return file;
}
async function makeVfr() { // 变帧率：前 200 帧 1/24 秒，接着 100 帧 1/12 秒，最后 60 帧 1/30 秒
  const file = path.join(clips, '导演台样片_变帧率.mp4');
  run(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', ...sources, '-filter_complex', band + ",settb=1/600,setpts='(if(lt(N,200),N/24,if(lt(N,300),200/24+(N-200)/12,200/24+100/12+(N-300)/30)))/TB'[v]", '-map', '[v]', '-frames:v', '360', '-fps_mode', 'passthrough', '-enc_time_base', '1:600', '-video_track_timescale', '600', '-c:v', 'libx264', '-preset', 'veryfast', file]);
  const probe = JSON.parse(run(ffprobe, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'frame=pts_time:stream=duration', '-of', 'json', file]));
  const frameTimes = probe.frames.map(f => Number(f.pts_time)).filter(Number.isFinite);
  for (let i = 1; i < frameTimes.length; i++) assert.ok(frameTimes[i] > frameTimes[i - 1], '合成变帧率样片的时间戳必须递增');
  return { file, timeline: { mode: 'vfr', verified: true, frameTimes, endTime: Number(probe.streams[0].duration) } };
}
async function filler(name, color) {
  const file = path.join(clips, name);
  run(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `color=c=${color}:s=96x64:r=8:d=1`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-threads', '1', file]);
  return file;
}

const socket = net.createServer(); await new Promise(r => socket.listen(0, '127.0.0.1', r)); const port = socket.address().port; await new Promise(r => socket.close(r)); const origin = 'http://127.0.0.1:' + port;
let logs = '', browser, page, cookie, token, passed = false; const checks = [], errors = [], evidence = [];
// DD_REAL=1 exercises the built application with a brand new temporary SQLite catalog.
const real=process.env.DD_REAL==='1';
assert.notEqual(port,4317);
if(real){
  const {Library}=await import('../server/library.mjs');
  const {ensureReviewSchema}=await import('../server/director-review/schema.mjs');
  const lib=await new Library(path.join(temp,'data'),{directoryClassification:true}).init();
  try{ensureReviewSchema(lib.db);}finally{lib.db.close();}
}
const child = spawn(process.execPath, ['server/index.mjs'], { cwd: root, env: { ...process.env, HOME:temp,USERPROFILE:temp,LOCALAPPDATA:path.join(temp,'local'),MEDIA_CODEX_AUTOCONNECT:'0',MEDIA_UPDREAM_QUEUE_DIR:path.join(temp,'no-queue'),SHIGUANG_CLOUD_RELEASE_CONFIG:path.join(temp,'no-config'), PORT: String(port), NODE_ENV: 'production', MEDIA_DATA_DIR: path.join(temp, 'data'), MEDIA_PERSONAL_ITEM_DIR: path.join(temp, 'personal_item'), MEDIA_SKIP_IMPORT: '1', MEDIA_SKIP_RECONCILE: '1', MEDIA_NO_WATCH: '1', SHIGUANG_AUDIO_ANALYSIS: '0', MEDIA_DISABLE_DESKTOP_NATIVE: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
child.stdout.on('data', b => logs += b); child.stderr.on('data', b => logs += b); const exited = new Promise(r => child.once('exit', r));
async function api(p, body, method) {
  const binary = Buffer.isBuffer(body);
  const response = await fetch(origin + '/api' + p, { method: method ?? (body ? 'POST' : 'GET'), headers: { cookie, origin, 'x-local-token': token, 'content-type': binary ? 'application/octet-stream' : 'application/json' }, body: binary ? body : body ? JSON.stringify(body) : undefined });
  const data = await response.json(); if (!response.ok) throw Object.assign(Error(data.error || response.status), { data }); return data;
}
async function check(name, fn) { await fn(); checks.push(name); console.log('PASS ' + name); }
let projectId; const pv = suffix => `/project-videos/projects/${encodeURIComponent(projectId)}${suffix}`;
async function seedVideo(file, folderId) {
  const bytes = await fs.readFile(file), requestId = crypto.randomUUID();
  await api(pv('/imports'), { requestId, folderId, fileName: path.basename(file), bytes: bytes.length, prompt: { mode: 'none' } });
  let receipt = await api(pv(`/imports/${requestId}/content`), bytes, 'PUT');
  for (let i = 0; i < 50 && receipt.status !== 'ready'; i++) { await new Promise(r => setTimeout(r, 200)); receipt = await api(pv(`/imports/${requestId}`)); }
  assert.equal(receipt.status, 'ready'); return receipt.videoId;
}

// ---- 页面里的读帧工具：从画面像素读回帧号；记录同时在播的视频数 ----
function pageTools() {
  const decode = source => {
    const w = source.videoWidth || source.displayWidth || source.width, h = source.videoHeight || source.displayHeight || source.height; if (!w || !h) return -1;
    const c = document.createElement('canvas'); c.width = w; c.height = h; const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(source, 0, 0, w, h); const sx = w / 640, sy = h / 360; let n = 0;
    for (let k = 0; k < 10; k++) { const p = ctx.getImageData(Math.round((32 * k + 16) * sx), Math.round(16 * sy), 1, 1).data; if (p[0] > 128) n |= 1 << k; }
    return n;
  };
  const audit = { max: 0, samples: 0 };
  setInterval(() => { const n = [...document.querySelectorAll('video')].filter(v => !v.paused && !v.ended).length; audit.max = Math.max(audit.max, n); audit.samples++; }, 4);
  window.__ddTest = {
    audit,
    deskVideo: () => document.querySelector('.dd-stage video'),
    shown() { const v = this.deskVideo(); return v ? decode(v) : -1; },
    previewShown() { const v = document.querySelector('dialog.media-viewer video'); return v ? decode(v) : -1; },
    async record(ms) {
      const v = this.deskVideo(), cover = document.querySelector('.dd-cover'), out = []; let live = true;
      const cb = (_now, meta) => {
        if (!live) return; const on = cover.dataset.visible === 'true';
        // 同一时刻取一帧 VideoFrame：它自带的时间戳和像素里的帧号应当一致（导演台的盖板靠这个核对）
        let still = null, stillTs = null, stillFrame = -1; try { still = new VideoFrame(v); stillTs = still.timestamp / 1e6; stillFrame = decode(still); } catch {} finally { still?.close(); }
        out.push({ t: meta.mediaTime, cover: on, visible: on ? decode(cover) : decode(v), under: decode(v), stillTs, stillFrame }); v.requestVideoFrameCallback(cb);
      };
      v.requestVideoFrameCallback(cb); await new Promise(r => setTimeout(r, ms)); live = false; return out;
    },
  };
}

const work = () => page.getByRole('region', { name: '项目生成视频' }), library = () => work().getByRole('region', { name: '视频列表' });
const card = name => work().locator('.pv-card[data-video-id]').filter({ has: page.locator('strong', { hasText: name }) });
const desk = () => page.getByRole('dialog', { name: '分镜导演台' }), preview = () => page.locator('dialog.media-viewer');
const frameLabel = () => desk().getByTestId('dd-frame');
const shotTitle = () => desk().locator('.dd-shot-head h2');
async function frameIs(n) { await expect(frameLabel()).toHaveText(new RegExp(`^F${n}\\b`)); return page.evaluate(() => window.__ddTest.shown()); }
async function seekFrame(n) { await desk().getByRole('slider', { name: '定位到帧' }).fill(String(n)); return frameIs(n); }
const deskParams = () => new URL(page.url()).searchParams;

try {
  const cfrFile = await makeCfr(), vfr = await makeVfr();
  await expect.poll(() => logs, { timeout: 25000 }).toContain(origin);
  const sessionResponse = await fetch(origin + '/api/session'), session = await sessionResponse.json(); cookie = sessionResponse.headers.get('set-cookie').split(';')[0]; token = session.token;
  projectId = (await api('/projects', { name: '导演台合成样片' })).id;
  await api(pv('/folders'), { requestId: crypto.randomUUID(), parentId: 'root', name: '第一场' });
  const scene = (await api(pv('?folderId=all'))).folders.find(f => f.name === '第一场').id;
  const colors = ['green', 'brown', 'gray', 'navy', 'purple', 'olive', 'teal', 'maroon', 'orange', 'pink'];
  for (const [i, color] of colors.entries()) await seedVideo(await filler(`导演台填充_${String(i + 1).padStart(2, '0')}.mp4`, color), scene);
  const cfrId = await seedVideo(cfrFile, scene), vfrId = await seedVideo(vfr.file, scene);

  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 760 } });
  if(!real)await context.addInitScript(() => { localStorage.setItem('shiguang.refreshSeconds', '0'); if (!sessionStorage.getItem('dd-flag-set')) { localStorage.setItem('shiguang.directorDesk.fixture', 'preview'); sessionStorage.setItem('dd-flag-set', '1'); } });
  await context.addInitScript(pageTools);
  page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
  await page.goto(origin + '/#/project-videos'); await expect(work()).toBeVisible(); await selectProjectInBar(page, projectId);
  await work().getByRole('button', { name: '第一场', exact: true }).click();
  await work().getByRole('searchbox', { name: '搜索视频' }).fill('导演台');
  await expect(card('导演台样片_恒定24')).toHaveCount(1);
  if(real){
    const {integrated}=process.env.DD_PHOTOS==='1'
      ? await import('./helpers/director-photos-integration.mjs')
      : await import('./helpers/director-review-integration.mjs');
    await integrated({page,desk,card,preview,seekFrame,check,shots,temp});
  }else{
  await card('导演台样片_恒定24').scrollIntoViewIfNeeded();
  const scrollBefore = await library().evaluate(el => { if (el.scrollTop === 0 && el.scrollHeight > el.clientHeight) el.scrollTop = Math.min(24, el.scrollHeight - el.clientHeight); return el.scrollTop; });

  await check('普通预览：按 M 打点，播放不停、不弹表单', async () => {
    await card('导演台样片_恒定24').dblclick();
    await expect(preview()).toBeVisible();
    await expect.poll(() => preview().locator('video').evaluate(v => !v.paused && v.currentTime > 1.2), { timeout: 15000 }).toBe(true);
    await page.keyboard.press('m');
    await expect(preview().locator('.pv-review-marks')).toContainText('已打 1 处');
    assert.equal(await preview().locator('video').evaluate(v => v.paused), false, '打点后仍在播放');
    assert.equal(await page.locator('dialog[open]').count(), 1, '没有弹出别的表单或窗口');
    await page.waitForTimeout(400); await page.keyboard.press('m');
    await expect(preview().locator('.pv-review-marks')).toContainText('已打 2 处');
  });

  let enteredAt = 0;
  await check('点「分镜对照」进入同窗口导演台：沿用位置、播放状态和打点，列表不卸载，不双声', async () => {
    enteredAt = await preview().locator('video').evaluate(v => v.currentTime);
    await preview().getByRole('button', { name: '分镜对照' }).click();
    await expect(desk()).toBeVisible(); await expect(preview()).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => { const v = window.__ddTest.deskVideo(); return !!v && !v.paused; }), { timeout: 10000 }).toBe(true);
    const deskTime = await page.evaluate(() => window.__ddTest.deskVideo().currentTime);
    assert.ok(deskTime >= enteredAt - 0.05 && deskTime < enteredAt + 1.5, `导演台接着预览的位置：预览 ${enteredAt.toFixed(3)}，导演台 ${deskTime.toFixed(3)}`);
    await expect(desk().getByRole('list', { name: '本次打点' }).getByRole('button')).toHaveCount(2);
    assert.equal(deskParams().get('deskVideo'), cfrId);
    assert.equal(await card('导演台样片_恒定24').count(), 1, '列表仍在页面里');
    // 进入即对照：当前镜的原分镜和当次实发提示词无需点击就展开
    await expect(desk().getByRole('region', { name: '原分镜' }).locator('pre')).toBeVisible();
    await expect(desk().getByRole('region', { name: '当次实发提示词' }).locator('pre')).toBeVisible();
    evidence.push(`进入：预览 ${enteredAt.toFixed(3)} s → 导演台 ${deskTime.toFixed(3)} s，继续播放`);
  });

  await check('恒定 24fps：定位到帧中点，界面帧号与画面像素逐帧一致（含两处跨切点）', async () => {
    await desk().getByRole('button', { name: '暂停' }).click();
    const rows = [];
    for (const n of [0, 1, 100, 347, 348, 374, 375, 433, 457, 458, 527, 528]) { const shown = await seekFrame(n); rows.push(`F${n}→画面${shown}`); assert.equal(shown, n, `定位 F${n} 实际显示 ${shown}`); }
    evidence.push('定位：' + rows.join('，'));
    await seekFrame(374); await expect(shotTitle()).toContainText('镜 6');
    await page.keyboard.press('ArrowRight'); assert.equal(await frameIs(375), 375); await expect(shotTitle()).toContainText('镜 7');
    await page.keyboard.press('ArrowLeft'); assert.equal(await frameIs(374), 374); await expect(shotTitle()).toContainText('镜 6');
    await seekFrame(457); await expect(shotTitle()).toContainText('镜 7');
    await page.keyboard.press('ArrowRight'); assert.equal(await frameIs(458), 458); await expect(shotTitle()).toContainText('镜 8');
    await desk().getByRole('button', { name: '上一帧' }).click(); assert.equal(await frameIs(457), 457); await expect(shotTitle()).toContainText('镜 7');
    evidence.push('跨切点：F374/F375 分属镜 6/镜 7，F457/F458 分属镜 7/镜 8，逐帧前后与画面一致');
  });

  await check('镜条点入跳到实际首帧；末帧按钮、观察里的时刻可点到目标帧并暂停', async () => {
    await desk().getByRole('navigation', { name: '镜条' }).getByRole('button', { name: /镜 7/ }).click();
    assert.equal(await frameIs(375), 375);
    await expect(desk().getByRole('navigation', { name: '镜条' }).locator('[aria-current=true]')).toContainText('镜 7');
    await desk().getByRole('button', { name: '末帧 F457' }).click(); assert.equal(await frameIs(457), 457);
    await desk().getByRole('button', { name: 'F433' }).click(); assert.equal(await frameIs(433), 433);
    assert.equal(await page.evaluate(() => window.__ddTest.deskVideo().paused), true);
    // 15.25 秒的观察：校正后属于镜 6（计划时段是镜 7）
    await desk().getByRole('navigation', { name: '镜条' }).getByRole('button', { name: /镜 6/ }).click();
    await desk().getByRole('button', { name: '00:15.250' }).click();
    assert.equal(await frameIs(366), 366); await expect(shotTitle()).toContainText('镜 6');
    // 按计划估算的镜标出来
    await expect(desk().getByRole('navigation', { name: '镜条' }).getByRole('button', { name: /镜 1/ })).toContainText('按计划估算');
  });

  await check('右栏：缺稿明确标「缺」，切镜后两段原文跟着换且不串版', async () => {
    await desk().getByRole('navigation', { name: '镜条' }).getByRole('button', { name: /镜 3/ }).click();
    await expect(desk().getByRole('region', { name: '当次实发提示词' })).toContainText('缺');
    await expect(desk().getByRole('region', { name: '原分镜' }).locator('pre')).toContainText('旧灯笼');
    await desk().getByRole('navigation', { name: '镜条' }).getByRole('button', { name: /镜 8/ }).click();
    await expect(desk().getByRole('region', { name: '原分镜' })).toContainText('缺');
    await expect(desk().getByRole('region', { name: '当次实发提示词' }).locator('pre')).toContainText('steps through the door');
    await desk().getByRole('navigation', { name: '镜条' }).getByRole('button', { name: /镜 7/ }).click();
    await expect(desk().getByRole('region', { name: '已有观察与判断' })).toContainText('本机用户');
    await expect(desk().getByRole('region', { name: '已有观察与判断' })).toContainText('原因推测');
    await expect(desk().getByRole('region', { name: '已有观察与判断' })).toContainText('AI 执行者', { useInnerText: true });
  });

  for (const rate of [1, 2]) await check(`单镜循环（${rate}×）：镜 7 循环不混入镜 8 的帧`, async () => {
    await desk().getByRole('navigation', { name: '镜条' }).getByRole('button', { name: /镜 7/ }).click();
    await frameIs(375);
    await desk().getByRole('combobox', { name: '倍速' }).selectOption(String(rate));
    if (!(await desk().getByRole('button', { name: '单镜循环' }).getAttribute('aria-pressed') === 'true')) await desk().getByRole('button', { name: '单镜循环' }).click();
    await desk().getByRole('button', { name: '播放' }).click();
    const rows = await page.evaluate(ms => window.__ddTest.record(ms), Math.round(8000 / rate) + 600);
    await desk().getByRole('button', { name: '暂停' }).click();
    const visible = rows.map(r => r.visible), wraps = rows.filter((r, i) => i && rows[i - 1].visible >= 450 && r.visible <= 385).length;
    const outside = visible.filter(f => f < 375 || f > 457);
    // 测试自己在画面回调里取像素也有延迟：取到的可能比回调报的帧晚一帧（快放时更常见），但绝不会更早。
    const expected = r => Math.floor(r.t * 24 + 1e-3);
    const behind = rows.filter(r => !r.cover && r.under < expected(r)), late = rows.filter(r => !r.cover && r.under === expected(r) + 1).length;
    const mismatch = rows.filter(r => !r.cover && r.under > expected(r) + 1).concat(behind);
    assert.deepEqual(outside, [], `循环中露出了镜外帧：${outside.slice(0, 10).join(',')}`);
    assert.ok(wraps >= 2, `应至少回绕两次，实际 ${wraps}`);
    // 1× 时首尾两帧都播到；快放时为了不露出镜外帧，最后一帧可能来不及显示（提前一帧回绕）。
    assert.ok(visible.includes(375) && Math.max(...visible) >= (rate > 1 ? 455 : 457), `本镜首尾都播到，实际最晚 F${Math.max(...visible)}`);
    // 回调里现取像素有延迟（快放、机器忙时可能晚一两帧），只在 1× 时要求一致；2× 只报告数字。
    if (rate === 1) assert.deepEqual(mismatch.slice(0, 5), [], '画面时间戳推出的帧号与像素一致（容许测试取像素晚一帧）');
    const stills = rows.filter(r => r.stillTs !== null), stillBad = stills.filter(r => r.stillFrame !== Math.floor(r.stillTs * 24 + 1e-3));
    assert.deepEqual(stillBad.slice(0, 5), [], 'VideoFrame 自带的时间戳与它的像素帧号一致（盖板核对的依据）');
    const hidden = rows.filter(r => r.cover && (r.under < 375 || r.under > 457)).length;
    evidence.push(`循环 ${rate}×：呈现 ${rows.length} 帧，可见范围 F${Math.min(...visible)}–F${Math.max(...visible)}，回绕 ${wraps} 次，被盖板挡住的镜外解码帧 ${hidden} 次，可见镜外帧 0；回调里现取像素晚一帧 ${late} 帧、晚两帧及以上 ${mismatch.length} 帧；VideoFrame 时间戳与像素逐帧一致 ${stills.length}/${stills.length}`);
    await desk().getByRole('button', { name: '单镜循环' }).click();
    await desk().getByRole('combobox', { name: '倍速' }).selectOption('1');
  });

  await check('连看切点两侧：从切点前 1 秒播到后 1 秒，停在最后一帧', async () => {
    await seekFrame(380);
    await desk().getByRole('button', { name: '连看切点' }).click();
    const rows = await page.evaluate(() => window.__ddTest.record(2600));
    const seen = rows.map(r => r.under);
    assert.ok(seen.includes(374) && seen.includes(375), '播到了切点两侧的 F374 和 F375');
    assert.ok(Math.min(...seen) >= 351, `从 F351 起播，实际最早 F${Math.min(...seen)}`);
    assert.equal(await frameIs(398), 398, '停在 F398（切点后 1 秒前的最后一帧）');
    evidence.push(`连看切点 F374|F375：播放 F${Math.min(...seen)}–F${Math.max(...seen)}，停在 F398`);
  });

  await check('从本镜开头播', async () => {
    await seekFrame(400);
    await desk().getByRole('button', { name: '从本镜开头' }).click();
    const rows = await page.evaluate(() => window.__ddTest.record(500));
    assert.equal(rows[0]?.under, 375, `从 F375 开始，实际 F${rows[0]?.under}`);
    await desk().getByRole('button', { name: '暂停' }).click();
  });

  // ---- 独验 P2：循环和连看只能有一个生效；循环范围锁定，卡顿后可见画面不越界
  const loopButton = () => desk().getByRole('button', { name: '单镜循环', exact: true });
  const cutButton = () => desk().getByRole('button', { name: '连看切点', exact: true });
  const strip = () => desk().getByRole('navigation', { name: '镜条' });
  const isPaused = () => page.evaluate(() => window.__ddTest.deskVideo().paused);
  const pauseIfPlaying = async () => { if (!(await isPaused())) await desk().getByRole('button', { name: '暂停', exact: true }).click(); };
  const within = (rows, lo, hi) => rows.filter(r => r.visible < lo || r.visible > hi);

  await check('独验 P2-1：循环开着点连看 → 连看接管、循环复位，播完停在 F398', async () => {
    await pauseIfPlaying(); await seekFrame(380);
    await loopButton().click(); await expect(loopButton()).toHaveAttribute('aria-pressed', 'true');
    await cutButton().click();
    await expect(loopButton()).toHaveAttribute('aria-pressed', 'false');
    await expect(cutButton()).toHaveAttribute('aria-pressed', 'true');
    const rows = await page.evaluate(() => window.__ddTest.record(2800));
    await expect.poll(isPaused, { timeout: 4000 }).toBe(true);
    assert.equal(await frameIs(398), 398, '停在 F398');
    await expect(cutButton()).toHaveAttribute('aria-pressed', 'false');
    const seen = rows.map(r => r.visible);
    assert.ok(seen.includes(374) && seen.includes(375), '播到了切点两侧');
    assert.deepEqual(within(rows, 351, 398).map(r => r.visible), [], '可见画面不出连看范围');
    evidence.push(`P2-1 循环→连看：循环按钮复位，可见 F${Math.min(...seen)}–F${Math.max(...seen)}，停在 F398`);
  });

  await check('独验 P2-1：连看中开循环 → 循环接管当前这一镜，不再在 F398 停', async () => {
    await pauseIfPlaying(); await seekFrame(380);
    await cutButton().click();
    await page.waitForTimeout(300); // 连看从 F351 起播，0.3 秒后在镜 6（F310–F374）
    await loopButton().click();
    await expect(cutButton()).toHaveAttribute('aria-pressed', 'false');
    await expect(loopButton()).toHaveAttribute('aria-pressed', 'true');
    const rows = await page.evaluate(() => window.__ddTest.record(2600));
    assert.equal(await isPaused(), false, '连看已取消，不会停在 F398');
    assert.deepEqual(within(rows, 310, 374).map(r => r.visible), [], '只在镜 6 里循环');
    assert.ok(rows.some((r, i) => i && rows[i - 1].visible >= 370 && r.visible <= 320), '确实回绕了');
    await loopButton().click(); await pauseIfPlaying();
  });

  await check('独验 P2-1：再点一次连看就取消，照常往下播；单独的连看仍停在 F398', async () => {
    await seekFrame(380);
    await cutButton().click(); await page.waitForTimeout(300);
    await cutButton().click();
    await expect(cutButton()).toHaveAttribute('aria-pressed', 'false');
    await page.waitForTimeout(2600);
    assert.equal(await isPaused(), false, '取消后不停');
    const shown = await page.evaluate(() => window.__ddTest.shown());
    assert.ok(shown > 398, `取消后播过了 F398，现在 F${shown}`);
    await pauseIfPlaying(); await seekFrame(380);
    await cutButton().click();
    await expect.poll(isPaused, { timeout: 4500 }).toBe(true);
    assert.equal(await frameIs(398), 398);
  });

  await check('独验 P2-1/P2-2：用户主动换镜才换循环范围；连看中换镜会取消连看', async () => {
    await pauseIfPlaying(); await seekFrame(400);
    await loopButton().click();
    await strip().getByRole('button', { name: /镜 5/ }).click();
    assert.equal(await frameIs(264), 264);
    await expect(loopButton()).toHaveAttribute('aria-pressed', 'true');
    await desk().getByRole('button', { name: '播放', exact: true }).click();
    const rows = await page.evaluate(() => window.__ddTest.record(2600));
    assert.deepEqual(within(rows, 264, 309).map(r => r.visible), [], '循环换到了镜 5');
    assert.ok(rows.some((r, i) => i && rows[i - 1].visible >= 300 && r.visible <= 270), '镜 5 里回绕了');
    await loopButton().click(); await pauseIfPlaying();
    await seekFrame(380); await cutButton().click(); await page.waitForTimeout(200);
    await strip().getByRole('button', { name: /镜 7/ }).click();
    await expect(cutButton()).toHaveAttribute('aria-pressed', 'false');
    assert.equal(await frameIs(375), 375); assert.equal(await isPaused(), true);
  });

  await check('独验 P2-2：循环锁在镜 7，主线程卡 1.45 秒（三次）后可见画面不越界、能回原镜继续循环', async () => {
    await pauseIfPlaying(); await seekFrame(430);
    await loopButton().click();
    const results = [];
    for (let round = 0; round < 3; round++) {
      await desk().getByRole('button', { name: '播放', exact: true }).click();
      await page.waitForTimeout(220);
      // 从卡顿前开始记，卡顿后头几次回调的可见帧也看得到（只统计、如实报告）
      const around = page.evaluate(() => window.__ddTest.record(2500));
      await page.evaluate(() => { const until = performance.now() + 1450; while (performance.now() < until) Math.sqrt(Math.random()); });
      const all = await around;
      await page.waitForTimeout(250);
      const after = await page.evaluate(() => window.__ddTest.record(650));
      const head = await shotTitle().textContent();
      const outside = within(after, 375, 457);
      results.push({round, after: after.length, outsideAfter: outside.length, aroundOutside: within(all, 375, 457).length, head, paused: await isPaused()});
      assert.match(head, /镜 7/, '循环范围没有被卡顿后的镜外帧带走');
      assert.deepEqual(outside.map(r => r.visible), [], '卡顿后 250ms 起 650ms 内可见画面都在 F375–F457');
      assert.ok(after.length > 5, '没有卡死，还在出帧');
      assert.equal(await isPaused(), false);
      await pauseIfPlaying(); await seekFrame(430);
    }
    evidence.push(`P2-2 卡顿：三轮卡 1.45 秒，卡顿后 250ms 起的 650ms 里可见镜外帧都是 0（${results.map(r => r.after).join('/')} 帧），始终停在镜 7、继续播放；从卡顿前连续记录时，卡顿刚结束那几次回调里可见镜外帧 ${results.map(r => r.aroundOutside).join('/')} 次（卡顿期间合成器自己往下放，页面救不回，见说明）`);
    // 卡顿之后，主动换镜和连看照常
    await strip().getByRole('button', { name: /镜 6/ }).click();
    await expect(loopButton()).toHaveAttribute('aria-pressed', 'true');
    await desk().getByRole('button', { name: '播放', exact: true }).click();
    const rows = await page.evaluate(() => window.__ddTest.record(1800));
    assert.deepEqual(within(rows, 310, 374).map(r => r.visible), [], '换到镜 6 后只在镜 6 循环');
    await loopButton().click(); await pauseIfPlaying(); await seekFrame(380);
    await cutButton().click();
    await expect.poll(isPaused, { timeout: 4500 }).toBe(true);
    assert.equal(await frameIs(398), 398, '卡顿后连看照常');
  });

  await check('返回后文件夹、筛选、选中项、滚动位置原样，预览接着离开时的位置；全程最多一个播放器在播', async () => {
    await seekFrame(433);
    await desk().getByRole('button', { name: '返回生成视频' }).click();
    await expect(desk()).toHaveCount(0); await expect(preview()).toBeVisible();
    await expect.poll(() => preview().locator('video').evaluate(v => v.readyState >= 2 && v.paused)).toBe(true);
    const shown = await page.evaluate(() => window.__ddTest.previewShown());
    assert.equal(shown, 433, `预览接着 F433，实际 ${shown}`);
    await preview().getByRole('button', { name: '关闭媒体预览' }).click();
    await expect(work().getByRole('button', { name: '第一场', exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(work().getByRole('searchbox', { name: '搜索视频' })).toHaveValue('导演台');
    await expect(card('导演台样片_恒定24')).toHaveClass(/pv-selected/);
    const scrollAfter = await library().evaluate(el => el.scrollTop);
    evidence.push(`列表滚动：进入前 ${scrollBefore}px，返回后 ${scrollAfter}px`);
    assert.equal(scrollAfter, scrollBefore, '列表滚动位置不变');
    const audit = await page.evaluate(() => window.__ddTest.audit);
    assert.equal(audit.max, 1, `同时在播的视频最多 ${audit.max} 个`);
    evidence.push(`双声检查：每 4ms 采样 ${audit.samples} 次，同时在播最多 ${audit.max} 个`);
  });

  await check('后退离开导演台回到预览；前进回到同一帧', async () => {
    await card('导演台样片_恒定24').dblclick(); await expect(preview()).toBeVisible();
    await preview().getByRole('button', { name: '分镜对照' }).click(); await expect(desk()).toBeVisible();
    await desk().getByRole('button', { name: '暂停' }).click().catch(() => {});
    await seekFrame(222); await expect.poll(() => deskParams().get('deskFrame')).toBe('222');
    await page.goBack(); await expect(desk()).toHaveCount(0); await expect(preview()).toBeVisible();
    assert.equal(deskParams().get('deskVideo'), null, '后退后地址不再带导演台');
    await page.goForward(); await expect(desk()).toBeVisible(); await expect(preview()).toHaveCount(0);
    assert.equal(await frameIs(222), 222);
  });

  await check('地址栏带视频 ID 和当前帧；刷新回到同一帧（含切换到这条视频所在的项目）', async () => {
    await seekFrame(433);
    await expect.poll(() => deskParams().get('deskFrame')).toBe('433');
    assert.equal(deskParams().get('deskVideo'), cfrId);
    await api('/projects', { name: '后建的别的项目' }); // 项目按更新时间倒序，刷新后页面默认会选中它
    const firstProject = (await api('/projects'))[0]?.id;
    assert.notEqual(firstProject, projectId, '刷新后页面默认选中的应是另一个项目');
    evidence.push('刷新：页面默认选中另一个项目，按地址切回样片所在项目后打开导演台，停在同一帧');
    await page.reload(); await expect(desk()).toBeVisible();
    assert.equal(await frameIs(433), 433);
    await expect(shotTitle()).toContainText('镜 7');
  });

  await check('变帧率：只认逐帧时间表，界面帧号与画面像素一致（含帧率变化处）', async () => {
    if (await desk().count()) { await desk().getByRole('button', { name: '返回生成视频' }).click(); await expect(desk()).toHaveCount(0); }
    if (await preview().count()) await preview().getByRole('button', { name: '关闭媒体预览' }).click();
    await work().getByRole('button', { name: '第一场', exact: true }).click(); await expect(card('导演台样片_变帧率')).toHaveCount(1);
    await page.evaluate(timeline => { window.__shiguangDirectorDeskFixture = { timing: { mode: 'vfr', frameTimes: timeline.frameTimes, endTime: timeline.endTime }, segments: [
      { id: 'v1', startFrame: 0, endFrame: 200, designShotIds: ['ds-01'] },
      { id: 'v2', startFrame: 200, endFrame: 300, designShotIds: ['ds-02'] },
      { id: 'v3', startFrame: 300, endFrame: 360, designShotIds: ['ds-03'] }] }; }, vfr.timeline);
    await card('导演台样片_变帧率').click({ button: 'right' });
    await page.getByRole('menuitem', { name: /分镜对照/ }).click(); await expect(desk()).toBeVisible();
    await desk().getByRole('button', { name: '暂停' }).click().catch(() => {});
    const rows = [];
    for (const n of [0, 199, 200, 201, 250, 299, 300, 330, 359]) { const shown = await seekFrame(n); rows.push(`F${n}→${shown}`); assert.equal(shown, n, `VFR 定位 F${n} 实际 ${shown}`); }
    await seekFrame(199); await page.keyboard.press('ArrowRight'); assert.equal(await frameIs(200), 200); await expect(shotTitle()).toContainText('镜 2');
    const avg = vfr.timeline.frameTimes.length / vfr.timeline.endTime, mid330 = (vfr.timeline.frameTimes[330] + vfr.timeline.frameTimes[331]) / 2;
    evidence.push(`变帧率：${rows.join('，')}；若按平均帧率 ${avg.toFixed(2)}fps 推算，F330 会被算成 F${Math.floor(mid330 * avg)}`);
    await desk().getByRole('button', { name: '返回生成视频' }).click(); await expect(desk()).toHaveCount(0);
    await page.evaluate(() => { delete window.__shiguangDirectorDeskFixture; });
    await preview().getByRole('button', { name: '关闭媒体预览' }).click().catch(() => {});
  });

  const openDeskFromMenu = async name => { await card(name).click({ button: 'right' }); await page.getByRole('menuitem', { name: /分镜对照/ }).click(); await expect(desk()).toBeVisible(); };
  const leaveDesk = async () => { await desk().getByRole('button', { name: '返回生成视频' }).click(); await expect(desk()).toHaveCount(0); if (await preview().count()) await preview().getByRole('button', { name: '关闭媒体预览' }).click(); };

  await check('合同 v0.2 第一批形态：先核对身份，原文不等帧表；镜条按片内计划估算；意见未接入；打点未保存、留齐补存字段并提示关标签会丢', async () => {
    await page.evaluate(() => { localStorage.setItem('shiguang.directorDesk.fixture', '1'); });
    // 只改 # 不会重新加载，开关要重新加载才生效
    await page.goto(origin + '/#/project-videos'); await page.reload(); await expect(work()).toBeVisible(); await selectProjectInBar(page, projectId);
    await work().getByRole('button', { name: '第一场', exact: true }).click(); await expect(card('导演台样片_恒定24')).toHaveCount(1);
    await page.evaluate(() => { window.__shiguangDirectorDeskFixture = { prepareDelayMs: 1500, timingDelayMs: 4000 }; });
    await openDeskFromMenu('导演台样片_恒定24');
    await expect(desk().getByText('正在核对', { exact: true })).toBeVisible();
    await expect(desk().getByText('只看片 · 不是钉住的版本')).toBeVisible();
    await expect(desk().getByTestId('dd-precision')).toHaveText('仅时间／帧未核准');
    await expect(desk().getByRole('region', { name: '原分镜' }).locator('pre')).toBeVisible({ timeout: 5000 });
    await expect(desk().getByText('只看片 · 不是钉住的版本')).toHaveCount(0);
    await expect(desk().getByText('帧表核对中')).toBeVisible();
    await expect(frameLabel()).toHaveCount(0);
    await expect(desk().getByRole('region', { name: '原分镜' })).toContainText('事后补录');
    await expect(desk().getByRole('region', { name: '已有观察与判断' })).toContainText('下一批接入');
    await expect(desk().locator('.dd-notice', { hasText: '实片切点校正在下一批接入' })).toBeVisible();
    const strip = desk().getByRole('navigation', { name: '镜条' });
    await expect(strip.getByRole('button')).toHaveCount(8);
    await expect(strip.locator('.dd-tag', { hasText: '按计划估算' })).toHaveCount(8);
    const refs = desk().locator('.dd-refs').filter({ hasText: '参考图 · 按当次顺序' });
    await refs.locator('summary').click();
    await expect(refs.locator('img')).toHaveCount(2);
    await expect(refs.locator('li[data-state=rejected]')).toHaveCount(1);
    await expect(refs).toContainText('读不到'); await expect(refs).toContainText('不符'); await expect(refs).toContainText('缺失');
    await expect(desk().getByRole('note')).toContainText('关闭标签页会丢失未保存的点');
    const before = await desk().getByRole('list', { name: '本次打点' }).getByText('未保存').count();
    await page.keyboard.press('m');
    await expect(frameLabel()).toBeVisible({ timeout: 8000 });
    await expect(desk().getByTestId('dd-precision')).toHaveText('帧已核准');
    await desk().getByRole('button', { name: '暂停' }).click().catch(() => {});
    await seekFrame(433); await desk().getByRole('button', { name: '打点' }).click(); // 焦点在滑块上时 M 留给输入控件，用按钮打点
    await expect(desk().getByRole('list', { name: '本次打点' }).getByText('未保存')).toHaveCount(before + 2);
    // 机位图：镜 7（按计划 14.5–18.5 秒，F433 在里面）
    const maps = desk().locator('.dd-refs').filter({ hasText: '镜 7 机位图' });
    await maps.locator('summary').click();
    await expect(maps.locator('img')).toHaveCount(1); await expect(maps).toContainText('不符');
    const stored = (await page.evaluate(() => JSON.parse(sessionStorage.getItem('shiguang.reviewMarks.v3') || '{"marks":[]}').marks)).sort((a, b) => a.createdAt - b.createdAt).slice(-2);
    const early = stored.find(m => m.observedFrameIndex === null), late = stored.find(m => m.observedFrameIndex === 433);
    assert.ok(early && late, '一条没有帧证据、一条有实际呈现帧');
    for (const m of [early, late]) {
      assert.match(m.clientNoteId, /^[0-9a-f-]{36}$/); assert.equal(m.sourceId, cfrId); assert.equal(m.projectId, projectId);
      assert.equal(typeof m.sourceRevision, 'number'); assert.ok(m.libraryId, '带库身份'); assert.equal(m.saved, false); assert.equal(m.author.kind, 'user');
      assert.ok(m.contentVersionId, '带当次内容版本'); assert.ok(m.preparationOperationId, '带准备操作号');
      assert.equal(m.captureTime.timeBase.den, '1000000'); assert.equal(m.captureTime.ticks, String(Math.round(m.time * 1e6)));
    }
    assert.equal(early.frameObservation, 'unknown'); assert.equal(early.timingRevision, null);
    assert.equal(late.frameObservation, 'presented'); assert.ok(late.timingRevision);
    evidence.push('第一批形态：先只看片、标“仅时间／帧未核准”→ 核对身份（1.5 秒）→ 原文先出、帧表 4 秒后到 → 帧已核准；镜条 8 段都是按计划估算；参考图 2 张显示、1 张读不到、1 张不符、1 张缺失；镜 7 机位图 1 张显示、1 张不符；打点 2 条未保存，按键时刻存成微秒有理数，帧证据一条 null/unknown、一条 F433 presented');
    await leaveDesk();
  });

  await check('只看片的几种情况：存储未就绪、内容待核、钉不住、版本地址读取被拒；原文和帧号都不出现，可重新打开对照', async () => {
    const watchOnly = async () => {
      await expect(desk().getByRole('region', { name: '原分镜' })).toHaveCount(0);
      await expect(frameLabel()).toHaveCount(0);
      await expect(desk().getByRole('navigation', { name: '镜条' }).getByRole('button')).toHaveCount(0);
      await expect.poll(() => page.evaluate(() => { const v = window.__ddTest.deskVideo(); return !!v && v.readyState >= 1; })).toBe(true);
    };
    await page.evaluate(() => { window.__shiguangDirectorDeskFixture = { storage: 'unavailable' }; });
    await openDeskFromMenu('导演台样片_变帧率');
    await expect(desk().getByText(/审片存储暂不可用或未就绪/)).toBeVisible(); await watchOnly();
    if (shots) await page.screenshot({ path: path.join(shots, '9-forest-导演台-审片存储未就绪.png') });
    await leaveDesk();
    await page.evaluate(() => { window.__shiguangDirectorDeskFixture = { identity: 'changed' }; });
    await openDeskFromMenu('导演台样片_变帧率');
    await expect(desk().getByText(/视频内容和登记时不同，待核/)).toBeVisible(); await watchOnly();
    await leaveDesk();
    await page.evaluate(() => { window.__shiguangDirectorDeskFixture = { mediaPinned: false }; });
    await openDeskFromMenu('导演台样片_恒定24');
    await expect(desk().getByText(/还不能确认播放的就是这一版/)).toBeVisible(); await watchOnly();
    await expect(desk().getByTestId('dd-precision')).toHaveText('仅时间／帧未核准');
    await leaveDesk();
    await page.evaluate(() => { window.__shiguangDirectorDeskFixture = { mediaGetFails: true }; });
    await openDeskFromMenu('导演台样片_恒定24');
    await expect(desk().getByText(/真正读取时被拒/)).toBeVisible(); await watchOnly();
    await expect.poll(() => page.evaluate(() => window.__ddTest.deskVideo()?.currentSrc || '')).toContain('/api/project-videos/');
    if (shots) await page.screenshot({ path: path.join(shots, '10-forest-导演台-版本地址被拒只看片.png') });
    await page.keyboard.press('m');
    const pending = await page.evaluate(() => JSON.parse(sessionStorage.getItem('shiguang.reviewMarks.v3')).marks.at(-1));
    assert.equal(pending.contentVersionId, null, '只看片时打的点不归到版本'); assert.equal(pending.observedFrameIndex, null);
    await page.evaluate(() => { window.__shiguangDirectorDeskFixture = {}; });
    await desk().getByRole('button', { name: '重新打开对照' }).click();
    await expect(desk().getByRole('region', { name: '原分镜' }).locator('pre')).toBeVisible({ timeout: 8000 });
    evidence.push('只看片：存储未就绪、内容待核、HEAD 失败、HEAD 成功后读取被拒四种都不出原文、帧号和镜条，视频退回现有地址照常播；读取被拒时打的点不归版本；修好后“重新打开对照”恢复对照');
    await leaveDesk();
    await page.evaluate(() => { delete window.__shiguangDirectorDeskFixture; localStorage.setItem('shiguang.directorDesk.fixture', 'preview'); });
  });

  if (shots) await check('六套主题截图（生成视频、导演台、返回后的预览）', async () => {
    await fs.mkdir(shots, { recursive: true });
    const themes = ['forest', 'dark', 'midnight', 'sepia', 'graphite', 'ocean'];
    const deskUrl = `${origin}/?deskProject=${projectId}&deskVideo=${cfrId}&deskFrame=433#/project-videos`;
    // 六套主题用后端第一批的形态截（镜条按计划估算、意见未接入）——这是会先上线的样子。
    await page.evaluate(() => localStorage.setItem('shiguang.directorDesk.fixture', '1'));
    await page.goto(origin + '/#/project-videos'); await page.reload(); await expect(work()).toBeVisible(); await selectProjectInBar(page, projectId);
    await work().getByRole('button', { name: '第一场', exact: true }).click(); await expect(card('导演台样片_恒定24')).toHaveCount(1);
    for (const [i, theme] of themes.entries()) {
      await page.evaluate(t => { localStorage.setItem('shiguang.theme', t); document.documentElement.dataset.theme = t; }, theme);
      await card('导演台样片_恒定24').click();
      await page.screenshot({ path: path.join(shots, `${i + 1}-${theme}-1-生成视频.png`) });
      await card('导演台样片_恒定24').dblclick(); await expect(preview()).toBeVisible();
      await preview().getByRole('button', { name: '分镜对照' }).click(); await expect(desk()).toBeVisible();
      await desk().getByRole('button', { name: '暂停' }).click().catch(() => {});
      await seekFrame(433);
      await expect(desk().locator('.dd-cover')).toHaveAttribute('data-visible', 'false');
      await page.mouse.move(0, 0); await page.waitForTimeout(400); // 等按钮的过渡动画结束再截图
      await page.screenshot({ path: path.join(shots, `${i + 1}-${theme}-2-导演台.png`) });
      await desk().getByRole('button', { name: '单镜循环' }).focus(); await page.keyboard.press('Enter');
      await desk().getByRole('navigation', { name: '镜条' }).getByRole('button', { name: /镜 6/ }).hover();
      await page.screenshot({ path: path.join(shots, `${i + 1}-${theme}-2b-导演台-循环开-悬停.png`) });
      await desk().getByRole('button', { name: '返回生成视频' }).click(); await expect(preview()).toBeVisible();
      await expect.poll(() => page.evaluate(() => window.__ddTest.previewShown())).toBe(433);
      await page.screenshot({ path: path.join(shots, `${i + 1}-${theme}-3-返回后的预览.png`) });
      await preview().getByRole('button', { name: '关闭媒体预览' }).click();
    }
    // 大小屏用第二批预览形态截（已校正切点、意见展开），看最满的布局会不会挤压画面。
    await page.evaluate(() => { localStorage.setItem('shiguang.theme', 'forest'); localStorage.setItem('shiguang.directorDesk.fixture', 'preview'); });
    for (const [w, h] of [[1280, 800], [1920, 1080]]) {
      await page.setViewportSize({ width: w, height: h }); await page.goto(deskUrl); await expect(desk()).toBeVisible(); await frameIs(433); await page.waitForTimeout(400);
      await page.screenshot({ path: path.join(shots, `7-forest-导演台-第二批预览-${w}x${h}.png`) });
    }
    await page.setViewportSize({ width: 1440, height: 760 });
  });

  await check('后端未接通时：不显示帧号，只显示时间并标「仅时间／帧未核准」，原文标缺', async () => {
    await page.evaluate(() => localStorage.removeItem('shiguang.directorDesk.fixture'));
    await page.goto(`${origin}/?deskProject=${projectId}&deskVideo=${cfrId}&deskTime=18.042#/project-videos`);
    await expect(desk()).toBeVisible();
    await expect(desk().getByTestId('dd-precision')).toHaveText('仅时间／帧未核准');
    await expect(frameLabel()).toHaveCount(0);
    await expect(desk()).toContainText('审片存储暂不可用或未就绪');
    await expect(desk().getByText('合成样例数据')).toHaveCount(0);
    if (shots) await page.screenshot({ path: path.join(shots, '8-forest-导演台-后端未接通.png') });
  });

  }
  assert.deepEqual(errors, []);
  passed = true;
} finally {
  if (evidence.length) { console.log('\n证据：'); for (const line of evidence) console.log(' - ' + line); }
  if(!passed&&page)console.log('DESK',await desk().innerText({timeout:1000}).catch(()=>''),errors);
  if (!passed) { console.log('SERVER LOG TAIL:\n' + logs.slice(-3000)); if (page && shots) await page.screenshot({ path: path.join(shots, 'failure.png') }).catch(() => {}); }
  await browser?.close();
  child.kill('SIGTERM'); await exited;
  await fs.rm(temp, { recursive: true, force: true });
}
console.log(`\n${checks.length} checks passed`);
