// 分镜导演台适配层的反例检查：对着合成后端（按冻结后端真实回包形状）跑合同 v0.2 流程。
// 每个 test 名字前的【N】对应云端后端 2026-12-16 15:34「PR160 · v0.2 接线勘误与 20 条结论」的第 N 条。
// 纯 Node，无浏览器、无视频文件、无真实后端。
import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyError, compareTime, decodeRanges, noticeText, openWithTransport, pickClaim, precisionLabel, readFrameTable, snapshotView,
  timelineFrom, toMicroTime, uniqueNotes} from '../src/director-desk/desk-adapter.mjs';
import {buildSubmission, createFixtureTransport, resetFixtureBackend, shotId} from '../src/director-desk/fixture-backend.mjs';
import {frameAt, frameStart, normalizeTimeline, resolutionAt, resolveSegments, videoEnd} from '../src/director-desk/frame-model.mjs';

const video = {id: 'vid-aaaaaaaa-1', projectId: 'p1', name: '合成', mediaUrl: '/api/media/vid/original', revision: 3, durationMs: 22080, bytes: 100, codec: 'h264', status: 'available', supported: true};
const fast = {prepareDelayMs: 5, timingDelayMs: 10};

async function open(override = {}, {mode = 'batch1', reset = true, options = {}, abortAfter} = {}) {
  if (reset) resetFixtureBackend();
  const transport = createFixtureTransport(video, mode, {...fast, ...override});
  const list = [], controller = new AbortController();
  await openWithTransport(transport, 'fixture', video, d => { list.push(d); if (abortAfter && list.length >= abortAfter) controller.abort(); }, controller.signal, {pollMs: 2, ...options});
  return {list, last: list[list.length - 1], transport};
}
const stepPosts = (transport, frameIndex) => transport.stats.posts.filter(b => b.includeFrameIndex === frameIndex);
const watchOnlyIsEmpty = d => { assert.equal(d.status.phase, 'watch-only'); assert.equal(d.timeline, null); assert.deepEqual(d.shots, []); assert.deepEqual(d.segments, []); assert.equal(d.status.contentVersionId, null); assert.equal(d.status.versionMedia, null); };

// ---------------------------------------------------------------- 准备流程

test('【1】202 丢失、409 busy、别处已在跑：都接上原操作，不重复发起第一步', async () => {
  const dropped = await open({dropAccepted: true});
  assert.equal(stepPosts(dropped.transport, false).length, 1, '202 丢了不再换新 UUID 重发');
  assert.equal(dropped.last.status.phase, 'ready');
  const busy = await open({busyOnPost: true});
  assert.equal(stepPosts(busy.transport, false).length, 1);
  assert.equal(busy.last.status.phase, 'ready');
  const other = await open({preexistingOperation: true});
  assert.equal(stepPosts(other.transport, false).length, 0, '入口给了进行中的 operationId 就直接轮询');
  assert.equal(other.last.status.preparationOperationId, 'op-other-tab');
  assert.equal(other.last.status.phase, 'ready');
});

test('【1】每步等待有上限：超时只看片，原操作保留；重新打开接着查原操作，不重发', async () => {
  const first = await open({prepareDelayMs: 300}, {options: {stepTimeoutMs: 40}});
  watchOnlyIsEmpty(first.last);
  assert.equal(first.last.status.reason, 'preparation-timeout');
  const operationId = first.list.find(d => d.status.preparationOperationId)?.status.preparationOperationId;
  assert.ok(operationId);
  await new Promise(r => setTimeout(r, 320));
  const again = await open({prepareDelayMs: 300}, {reset: false});
  assert.equal(stepPosts(again.transport, false).length, 0, '重开不再发第一步');
  assert.equal(again.last.status.phase, 'ready');
});

test('【1】离开或换片后旧流程不再回调（晚回包不覆盖新页面）', async () => {
  const {list} = await open({prepareDelayMs: 30}, {abortAfter: 1});
  assert.equal(list.length, 1, '中止后没有任何后续回调');
});

test('【2】原文先到、帧表后到；帧表在途时重开只接原操作，不再发第二步', async () => {
  const first = await open({timingDelayMs: 300}, {options: {stepTimeoutMs: 40}});
  const textFirst = first.list.find(d => d.status.phase === 'ready' && d.shots.length);
  assert.ok(textFirst && textFirst.timeline === null, '原文可读时帧表还没到');
  assert.equal(first.last.status.timing, 'timeout');
  assert.equal(stepPosts(first.transport, true).length, 1);
  const again = await open({timingDelayMs: 300}, {reset: false});
  assert.equal(stepPosts(again.transport, true).length, 0, 'pending 时复用原操作');
  assert.equal(again.last.status.timing, 'ready');
  assert.ok(again.last.timeline);
});

test('【2】帧探测得到 unverified：只显示时间；重开不自动再发，显式重试才发', async () => {
  const first = await open({timingOutcome: 'unverified'});
  assert.equal(first.last.status.timing, 'unverified');
  assert.equal(first.last.timeline, null);
  const again = await open({timingOutcome: 'unverified'}, {reset: false});
  assert.equal(stepPosts(again.transport, true).length, 0);
  const retry = await open({timingOutcome: 'unverified'}, {reset: false, options: {retryTiming: true}});
  assert.equal(stepPosts(retry.transport, true).length, 1);
});

test('【2】第二步回执的内容版本对不上：不套这份帧表', async () => {
  const {last} = await open({step2ReceiptVersionId: 'cv-someone-else'});
  assert.equal(last.timeline, null);
  assert.equal(last.status.timingReason, 'version-mismatch');
  assert.ok(last.shots.length, '原文不受影响');
});

test('【2】【5】首步完成后源被替换：不配原文、不做帧映射', async () => {
  const {last, transport} = await open({replaceAfterStep1: true});
  watchOnlyIsEmpty(last);
  assert.equal(last.status.reason, 'source-replaced');
  assert.ok(!transport.stats.gets.some(p => p.includes('/workspace')), '不读工作区');
});

test('【3】准备请求用入口给的源修订，不用列表里的旧值', async () => {
  const {transport, last} = await open({entryRevision: 5});
  assert.equal(transport.stats.posts[0].expectedSourceRevision, 5);
  assert.equal(last.status.sourceRevision, 5);
});

test('【4】入口 changed 或准备报 REVIEW_CONTENT_CHANGED：清掉对照，只看片', async () => {
  const changed = await open({identity: 'changed'});
  watchOnlyIsEmpty(changed.last);
  assert.equal(changed.last.status.reason, 'content-changed');
  assert.equal(changed.transport.stats.posts.length, 0, '不自动准备');
  const rejected = await open({errors: {prepare: {status: 409, code: 'REVIEW_CONTENT_CHANGED'}}});
  watchOnlyIsEmpty(rejected.last);
  assert.equal(rejected.last.status.reason, 'content-changed');
});

// ---------------------------------------------------------------- 媒体

test('【5】HEAD V/media 失败：不读原文和帧表，只看片', async () => {
  const {last, transport} = await open({mediaPinned: false});
  watchOnlyIsEmpty(last);
  assert.equal(last.status.reason, 'media-unverified');
  assert.ok(!transport.stats.gets.some(p => p.includes('/workspace') || p.includes('/timing') || p.includes('/frames')));
});

test('【5】HEAD 成功只给“待确认”的版本地址；GET 是否真的成功由播放器确认（这里只核地址交出去了）', async () => {
  const {last} = await open({mediaGetFails: true});
  assert.equal(last.status.phase, 'ready');
  assert.equal(last.status.versionMedia.url, '/api/director-review-fixture/rejected-media');
  assert.equal(last.status.versionMedia.contentVersionId, last.status.contentVersionId);
});

test('【5】参考图和机位图都只用后端的 previewUrl；缺失、不符不给地址，机位图没有 order/role 也能显示', async () => {
  const {last} = await open();
  const refs = last.references;
  assert.deepEqual(refs.map(r => r.order), [1, 2, 3, 4, 5]);
  assert.equal(refs[2].availability, 'mismatch'); assert.equal(refs[2].previewUrl, null);
  assert.equal(refs[3].availability, 'missing'); assert.equal(refs[3].label, '参考图 4', 'originalLabel 为 null 时有兜底名字');
  assert.equal(refs[4].previewUrl, '/api/director-review-fixture/rejected-image', '取图会被拒的照样交给界面，由界面显示读不到');
  const maps = last.shots.find(s => s.number === '7').cameraMaps;
  assert.equal(maps.length, 2);
  assert.equal(maps[0].order, null); assert.ok(maps[0].previewUrl.startsWith('data:image/svg'));
  assert.equal(maps[1].availability, 'mismatch'); assert.equal(maps[1].previewUrl, null); assert.equal(maps[1].label, '机位图 2');
});

// ---------------------------------------------------------------- 原文

test('【6】按 UTF-8 字节切分：保留 BOM、汉字、emoji、CRLF；多段以一个 LF 连接；空范围给空串', () => {
  const text = '﻿镜一：门开\r\n🌧️雨\r\n——共用约束——';
  const enc = s => new TextEncoder().encode(s).length;
  const a = {startByte: 0, endByte: enc('﻿镜一：门开\r\n')};
  const b = {startByte: enc('﻿镜一：门开\r\n'), endByte: enc('﻿镜一：门开\r\n🌧️雨')};
  const tail = {startByte: enc('﻿镜一：门开\r\n🌧️雨\r\n'), endByte: enc(text)};
  assert.deepEqual(decodeRanges(text, [a]), {ok: true, text: '﻿镜一：门开\r\n'}, 'BOM 不被吞掉');
  assert.deepEqual(decodeRanges(text, [a, tail]), {ok: true, text: '﻿镜一：门开\r\n\n——共用约束——'}, '两段不相邻，以一个 LF 连接');
  assert.deepEqual(decodeRanges(text, [b]), {ok: true, text: '🌧️雨'});
  assert.deepEqual(decodeRanges(text, [{startByte: 3, endByte: 3}]), {ok: true, text: ''});
  assert.equal(decodeRanges(text, [{startByte: 0, endByte: enc(text) + 1}]).ok, false, '越界');
  assert.equal(decodeRanges(text, [{startByte: 4, endByte: 8}]).reason, 'not-utf8-boundary', '切在汉字中间');
  assert.equal(decodeRanges(text, [{startByte: 0, endByte: 6}, {startByte: 3, endByte: 9}]).reason, 'overlap');
});

test('【6】范围无效时不按镜显示，改显示整份提交并说明；某镜没有范围就是缺，不借邻镜', async () => {
  const sub = buildSubmission();
  const broken = {...sub, shotRanges: sub.shotRanges.map((r, i) => i === 1 ? {...r, ranges: [{startByte: r.ranges[0].startByte + 1, endByte: r.ranges[0].endByte}]} : r)};
  broken.fullText = broken.fullText.replace('Medium shot, slow push', '镜 shot, slow push');
  const bad = await open({submission: broken});
  assert.equal(bad.last.promptSplit, 'whole');
  assert.ok(bad.last.segmentationIssue);
  assert.ok(bad.last.shots.every(s => s.prompt === null));
  assert.equal(bad.last.wholePrompt.text, broken.fullText);
  const good = await open();
  assert.equal(good.last.promptSplit, 'per-shot');
  assert.equal(good.last.shots.find(s => s.number === '3').prompt, null, '镜 3 没有范围就是缺');
  assert.ok(good.last.wholePrompt, '缺镜时仍有同版全文可查');
  assert.ok(good.last.sharedConstraints.text.startsWith('全片共用'));
});

test('【7】notices 是代码数组：已知代码给短文案，未知代码给安全描述；工作区按当前时刻读', async () => {
  assert.equal(noticeText('REVIEW_NOTES_NOT_IMPLEMENTED'), '服务端意见记录在下一批接入，现在读不到（不等于没有意见）。');
  assert.equal(noticeText('REVIEW_SOMETHING_NEW'), '后端提示：REVIEW_SOMETHING_NEW');
  assert.equal(noticeText({code: 'x'}), '后端给了一条无法识别的提示。');
  const {last, transport} = await open({extraNotice: 'REVIEW_SOMETHING_NEW'}, {options: {initialTime: 15.25}});
  assert.ok(last.status.notices.includes('实片切点校正在下一批接入，镜条按片内计划估算。'));
  assert.ok(last.status.notices.includes('后端提示：REVIEW_SOMETHING_NEW'));
  assert.ok(transport.stats.gets.some(p => p.includes('/workspace?timeTicks=15250000&timeBaseNum=1&timeBaseDen=1000000')), '不是一直拿 0 秒');
  const missing = await open({snapshot: 'missing'});
  assert.equal(missing.last.status.snapshot, 'missing');
  assert.ok(missing.last.status.notices.includes('这条视频还没有补录当次原文。'));
  assert.deepEqual(missing.last.shots, []);
});

test('【8】版本标签：标准路径优先、别名回退、冲突或空标签不显示成版本、一侧没核实只标那一侧', () => {
  const claims = (...list) => list.map(([fieldPath, state, basisLabel]) => ({fieldPath, state, basisLabel}));
  assert.deepEqual(pickClaim(claims(['storyboardDocument', 'verified', '分镜 v0.3'], ['submission.fullText', 'verified', '提示词 v2.2']), 'storyboard'), {label: '分镜 v0.3', verified: true, conflict: false});
  assert.deepEqual(pickClaim(claims(['storyboardDocument.text', 'verified', '分镜 v0.3']), 'storyboard'), {label: '分镜 v0.3', verified: true, conflict: false}, '别名回退');
  assert.deepEqual(pickClaim(claims(['storyboardDocument', 'verified', '分镜 v0.4'], ['designShots', 'verified', '分镜 v0.2']), 'storyboard').label, '分镜 v0.4', '有标准项就不看别名');
  assert.deepEqual(pickClaim(claims(['submission', 'verified', '提示词 v2.2'], ['submission', 'unverified', '提示词 v2.3']), 'submission'), {label: '当次提交', verified: false, conflict: true});
  assert.deepEqual(pickClaim(claims(['submission.fullText', 'verified', null]), 'submission'), {label: '当次提交', verified: true, conflict: false}, '空标签显示“当次提交”');
  assert.deepEqual(pickClaim(claims(['storyboardDocument', 'verified', '分镜 v0.3']), 'submission'), {label: '当次提交', verified: false, conflict: false}, '缺一侧');
});

test('【9】【10】单镜缺稿、可用空串、整集稿不补单镜；补录标记只在有文字时出现，一侧未核实只标那一侧', async () => {
  const {last} = await open({originals: {[shotId('2')]: {state: 'available', text: '', sha256: 'e3b0'}, [shotId('3')]: {state: 'missing', text: null, sha256: null}},
    claims: [{fieldPath: 'storyboardDocument', state: 'verified', basisLabel: '分镜 v0.3'}, {fieldPath: 'submission.fullText', state: 'unverified', basisLabel: '提示词 v2.2'}]});
  const shot = n => last.shots.find(s => s.number === n);
  assert.equal(shot('2').storyboard.text, '', '空串是“原文为空”，不是缺');
  assert.equal(shot('3').storyboard, null, '缺稿是 null，不拿整集稿补');
  assert.ok(last.storyboardDocument.text.length > 0, '整集稿另放');
  assert.equal(shot('8').storyboard, null);
  assert.equal(shot('8').prompt.origin, 'backfill');
  assert.equal(shot('1').storyboard.verified, true);
  assert.equal(shot('1').prompt.verified, false, '提示词那一侧没核实');
});

// ---------------------------------------------------------------- 时间

const tlFrom = override => open(override);

test('【11】恒定帧率不信 nominalFrameRate：标称 30/1、实际 24fps 时按帧表定位', async () => {
  const {last} = await tlFrom({nominalFrameRate: {num: '30', den: '1'}});
  const tl = normalizeTimeline(last.timeline);
  assert.equal(frameAt(tl, 15.625), 375); assert.equal(frameAt(tl, 15.62), 374);
  assert.equal(frameAt(tl, 19.08), 457); assert.equal(frameAt(tl, 19.0834), 458);
});

test('【11】24000/1001 恒定帧率（两页帧表）和画面尾、音频尾', async () => {
  const {last} = await tlFrom({timing: {mode: 'cfr', fpsNum: 24000, fpsDen: 1001, frameCount: 1001}});
  const tl = normalizeTimeline(last.timeline);
  assert.ok(tl, '两页取齐');
  assert.equal(tl.frameCount, 1001);
  assert.equal(frameAt(tl, frameStart(tl, 500)), 500);
  assert.equal(frameAt(tl, videoEnd(tl)), -1, '等于画面终点没有当前帧');
  assert.equal(frameAt(tl, videoEnd(tl) + 0.03), -1, '音频尾不映到末帧');
  assert.equal(frameAt(tl, videoEnd(tl) - 0.001), 1000);
});

test('【11】没有逐帧表时只用核准的 videoEnd / totalFrames 推间隔，不用标称帧率', async () => {
  const transport = {get: async () => { throw new Error('不该取帧表'); }};
  const r = await timelineFrom(transport, '/V', {state: 'ready', timingRevision: 't1', precision: 'frame_index_verified', frameRateMode: 'cfr', nominalFrameRate: {num: '30', den: '1'},
    totalFrames: 529, videoEnd: {ticks: '529', timeBase: {num: '1', den: '24'}}, frameIndexAvailable: false});
  const tl = normalizeTimeline(r.timeline);
  assert.equal(frameAt(tl, 15.625), 375);
  assert.equal(frameAt(tl, 22.06), -1);
});

for (const [fault, reason] of [['page-revision', 'page-revision-changed'], ['duplicate-index', 'frame-index-gap'], ['missing-last-page', 'page-missing'],
  ['gap', 'time-discontinuous'], ['reversed', 'frame-index-gap'], ['end-mismatch', 'end-mismatch']]) {
  test(`【12】帧表完整性：${fault} → 整份不用，只显示时间`, async () => {
    const {last} = await tlFrom({timing: {mode: 'cfr', fpsNum: 24, fpsDen: 1, frameCount: 1001}, frameFault: fault});
    assert.equal(last.timeline, null);
    assert.equal(last.status.timingPrecision, 'time_only');
    if (fault !== 'gap') assert.equal(last.status.timingReason, reason);
    else assert.ok(['time-discontinuous', 'frame-index-gap'].includes(last.status.timingReason));
  });
}

test('【12】音频尾超过画面：帧表终点等于画面终点才算完整', async () => {
  const {last} = await tlFrom({});
  const tl = normalizeTimeline(last.timeline);
  assert.ok(Math.abs(videoEnd(tl) - 529 / 24) < 1e-9, '画面止于 529/24，不是容器的 22.080');
});

test('【13】三种精度字样，各自的反例分开', async () => {
  assert.equal(precisionLabel({precision: 'frame_index_verified', timelineOk: true, frameCallback: true, mediaConfirmed: true, exact: true}).text, '帧已核准');
  assert.equal(precisionLabel({precision: 'frame_index_verified', timelineOk: true, frameCallback: false, mediaConfirmed: true, exact: false}).text, '仅时间／帧未核准', '浏览器没有画面回调');
  assert.equal(precisionLabel({precision: 'frame_index_verified', timelineOk: true, frameCallback: true, mediaConfirmed: false, exact: true}).text, '仅时间／帧未核准', '未钉住或媒体出错');
  assert.equal(precisionLabel({precision: 'time_only', timelineOk: false, frameCallback: true, mediaConfirmed: true, exact: false}).text, '仅时间／帧未核准', '缺 PTS');
  assert.equal(precisionLabel({precision: 'estimated', timelineOk: false, frameCallback: true, mediaConfirmed: true, exact: false}).text, '估算');
  const noPts = await tlFrom({timingPrecision: 'time_only'});
  assert.equal(noPts.last.timeline, null); assert.equal(noPts.last.status.timingPrecision, 'time_only');
  const noIndex = await tlFrom({timing: {mode: 'vfr', frameTimes: [0, 0.1, 0.25], endTime: 0.3}, frameIndexAvailable: false});
  assert.equal(noIndex.last.timeline, null); assert.equal(noIndex.last.status.timingReason, 'no-index', '未建索引');
});

// ---------------------------------------------------------------- 镜条和意见

test('【14】计划重叠时不选第一个，空隙不吸附，恰好交界唯一，无计划的镜不进镜条', async () => {
  const {last} = await open({plans: {[shotId('2')]: [2, 6], [shotId('3')]: null, [shotId('4')]: [9, 11]}});
  assert.ok(!last.segments.some(s => s.shotKeys.includes(shotId('3'))), '无计划不进时间轴');
  const resolved = resolveSegments(null, last.segments);
  assert.equal(resolutionAt(resolved, null, 2.2).state, 'ambiguous');
  assert.equal(resolutionAt(resolved, null, 8.5).state, 'unmapped', '6–9 秒是空隙');
  assert.deepEqual(resolutionAt(resolved, null, 1.9), {state: 'estimated', indices: [0]});
  assert.equal(resolutionAt(resolved, null, 9).state, 'estimated', '恰好交界属于后一镜');
});

test('【15】第一批意见是“未接入”空态，不当成 0 条；没有快照时也有这个状态', async () => {
  const {last} = await open();
  assert.equal(last.status.notes, 'not_implemented');
  assert.ok(last.shots.every(s => s.notes.length === 0));
  assert.ok(!last.status.notices.some(t => t.includes('意见记录')), '“未接入”只在意见区说一次，不重复成提示');
  const missing = await open({snapshot: 'missing'});
  assert.equal(missing.last.status.notes, 'not_implemented');
});

test('【16】一条意见关联多镜按 id 去重；原话可空；user/agent 按 kind 分，不靠名字猜', async () => {
  const {last} = await open({}, {mode: 'preview'});
  const six = last.shots.find(s => s.number === '6').notes, seven = last.shots.find(s => s.number === '7').notes;
  assert.ok(six.some(n => n.id === 'n6') && seven.some(n => n.id === 'n6'));
  const merged = uniqueNotes([six, seven]);
  assert.equal(merged.filter(n => n.id === 'n6').length, 1);
  const blank = seven.find(n => n.id === 'n7');
  assert.equal(blank.text, ''); assert.equal(blank.kind, 'note');
  assert.equal(blank.authorKind, 'user', '名字像 AI，但 kind 是 user');
  assert.equal(six.find(n => n.id === 'n6').authorKind, 'agent');
});

// ---------------------------------------------------------------- 错误

test('【19】入口 200 + 准备 503：审片存储暂不可用；同码 423 是维护；门的其他 423 带上代码', async () => {
  const s503 = await open({storage: 'unavailable'});
  watchOnlyIsEmpty(s503.last); assert.equal(s503.last.status.reason, 'storage'); assert.equal(s503.last.status.errorStatus, 503);
  const s423 = await open({storage: 'maintenance'});
  assert.equal(s423.last.status.reason, 'maintenance'); assert.equal(s423.last.status.errorStatus, 423);
  const gate = await open({errors: {entry: {status: 423, code: 'MYSQL_RESTART_REQUIRED'}}});
  assert.equal(gate.last.status.reason, 'maintenance'); assert.match(gate.last.status.message, /MYSQL_RESTART_REQUIRED/);
  assert.notEqual(s503.last.status.message, s423.last.status.message, '文案能区分');
});

test('【20】会话、权限、找不到、库变化（两个码）、网络各自归类；库变化清掉已有对照', async () => {
  const cases = [[{status: 401, code: 'SESSION_REQUIRED'}, 'session'], [{status: 403, code: 'FORBIDDEN'}, 'forbidden'], [{status: 404, code: 'REVIEW_NOT_FOUND'}, 'not-found'],
    [{status: 409, code: 'LOCAL_INSTANCE_CHANGED'}, 'library-changed'], [{status: 409, code: 'REVIEW_LIBRARY_CHANGED'}, 'library-changed']];
  for (const [error, kind] of cases) {
    const r = await open({errors: {entry: error}});
    assert.equal(r.last.status.reason, kind, JSON.stringify(error));
  }
  const late = await open({errors: {workspace: {status: 409, code: 'REVIEW_LIBRARY_CHANGED'}}});
  watchOnlyIsEmpty(late.last); assert.equal(late.last.status.reason, 'library-changed'); assert.equal(late.last.status.errorResource, 'workspace');
  assert.equal(classifyError(Object.assign(new TypeError('Failed to fetch'), {status: 0})).kind, 'network');
  const frames = await tlFrom({errors: {frames: {status: 503, code: 'REVIEW_STORAGE_UNAVAILABLE'}}});
  assert.equal(frames.last.status.phase, 'ready', '帧表失败只降级帧，不丢原文');
  assert.equal(frames.last.timeline, null); assert.equal(frames.last.status.timing, 'failed');
});

test('有理数工具：精确比较、微秒时间', () => {
  assert.equal(compareTime({ticks: '375', timeBase: {num: '1', den: '24'}}, {ticks: '15625000', timeBase: {num: '1', den: '1000000'}}), 0);
  assert.equal(compareTime({ticks: '1001', timeBase: {num: '1', den: '24000'}}, {ticks: '1', timeBase: {num: '1', den: '24'}}), 1);
  assert.equal(compareTime({ticks: 'x', timeBase: {num: '1', den: '1'}}, {ticks: '1', timeBase: {num: '1', den: '1'}}), null);
  assert.deepEqual(toMicroTime(15.25), {ticks: '15250000', timeBase: {num: '1', den: '1000000'}});
  assert.equal(toMicroTime(-1), null);
});

test('readFrameTable 单页：起点不是 0 的表不当精确', async () => {
  const items = [{frameIndex: 0, start: {ticks: '1', timeBase: {num: '1', den: '24'}}, endExclusive: {ticks: '2', timeBase: {num: '1', den: '24'}}}];
  const transport = {get: async () => ({timingRevision: 't', offset: 0, total: 1, limit: 1000, items})};
  const r = await readFrameTable(transport, '/V', {totalFrames: 1, timingRevision: 't', videoEnd: {ticks: '2', timeBase: {num: '1', den: '24'}}});
  assert.equal(r.ok, false); assert.equal(r.reason, 'origin-not-zero');
});

test('snapshotView：未分镜提交直接显示整份', () => {
  const sub = {...buildSubmission(), mode: 'unsegmented'};
  const view = snapshotView({designShots: [], references: {items: []}, evidence: {claims: []}, recordMode: 'manual_backfill',
    submission: {fullText: sub.fullText, state: 'available', segmentation: {mode: 'unsegmented', globalRanges: [], shotRanges: []}}, storyboardDocument: {state: 'missing', text: null}});
  assert.equal(view.promptSplit, 'whole'); assert.equal(view.segmentationIssue, 'unsegmented'); assert.equal(view.wholePrompt.text, sub.fullText);
});

// ---------------------------------------------------------------- 后端用真实 HTTP 跑 921c7ff 复现的 4 个问题（云端后端 20261216-1538），做成回归

test('【后端实测 1】首次打开：第一步成功后照样发 HEAD V/media，交出待确认的版本地址，不是直接跳过', async () => {
  const {last, transport} = await open();
  assert.equal(transport.stats.posts.filter(b => !b.includeFrameIndex).length, 1, '确实是首次打开（发了第一步）');
  assert.equal(transport.stats.heads, 1);
  assert.ok(last.status.versionMedia && last.status.versionMedia.contentVersionId === last.status.contentVersionId);
});

test('【后端实测 2】入口已 verified、HEAD 返回 409：不再拼旧原文和帧轴，只看片', async () => {
  await open();
  const {last, transport} = await open({errors: {head: {status: 409, code: 'REVIEW_CONTENT_CHANGED'}}}, {reset: false});
  watchOnlyIsEmpty(last);
  assert.equal(last.status.reason, 'media-unverified');
  assert.ok(!transport.stats.gets.some(p => /\/(workspace|snapshots|timing|frames)/.test(p)), 'HEAD 之后一个旧 V 的读取都不发');
});

test('【后端实测 3】notices 是 ["REVIEW_MAPPING_NOT_IMPLEMENTED","REVIEW_NOTES_NOT_IMPLEMENTED"]：不出现 undefined', async () => {
  const {last} = await open();
  assert.ok(last.status.notices.length >= 1);
  assert.ok(last.status.notices.every(t => typeof t === 'string' && !t.includes('undefined')));
  assert.deepEqual(last.status.notices, ['实片切点校正在下一批接入，镜条按片内计划估算。']);
});

test('【后端实测 4】切片保留开头的 BOM（以及 emoji、CRLF）', async () => {
  const fullText = '\uFEFF[1] 🌧️ Wide shot,\r\nthen stop.';
  const end = new TextEncoder().encode(fullText).length;
  const {last} = await open({submission: {fullText, globalRanges: [], shotRanges: [{shotId: shotId('1'), ranges: [{startByte: 0, endByte: end}]}], mode: 'verified_ranges'}});
  const prompt = last.shots.find(s => s.number === '1').prompt.text;
  assert.equal(prompt, fullText);
  assert.equal(prompt.charCodeAt(0), 0xFEFF, 'BOM 还在');
});

test('【2】第二步之后按回执里的 timingRevision 读 V/timing（不带修订后端会回 400）', async () => {
  const {transport} = await open();
  assert.ok(transport.stats.gets.some(p => /\/timing\?timingRevision=timing-0001$/.test(p)));
  assert.ok(transport.stats.gets.filter(p => p.includes('/frames?')).every(p => p.includes('timingRevision=timing-0001')));
});

test('legacy bylines are display hints only and cannot replace an invited author',async()=>{
  const {noteByline}=await import('../src/director-desk/desk-adapter.mjs');
  const old={text:'Gemini｜记录',author:{kind:'user',displayName:'本机用户'}};
  assert.equal(noteByline(old),'Gemini（原文署名）');
  assert.equal(noteByline({...old,text:'请看 Gemini｜记录'}),'本机用户');
  assert.equal(noteByline({...old,author:{kind:'agent',displayName:'Codex'},blind:{stage:'first'}}),'Codex · 首轮');
  assert.equal(old.author.displayName,'本机用户');
});
