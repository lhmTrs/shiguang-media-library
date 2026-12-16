// 分镜导演台帧计算的单元检查（纯函数，无浏览器、无视频文件）。
// 数字照需求样例的结构：24fps、529 帧；镜 7 实片 F375–F457，区间 [375, 458) = [15.625, 19.0833…) 秒。
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cutWindow, deskSearch, firstFrameFrom, formatFrame, formatTime, frameAt, frameEnd, frameMid, frameStart, loopLookahead,
  loopShouldWrap, nearestCut, normalizeTimeline, readDeskSearch, resolveSegments, segmentIndexAt, videoEnd,
} from '../src/director-desk/frame-model.mjs';

const cfr = normalizeTimeline({mode: 'cfr', verified: true, fpsNum: 24, fpsDen: 1, frameCount: 529});

test('timeline must be verified and well formed, otherwise frames are not shown', () => {
  assert.equal(normalizeTimeline({mode: 'cfr', verified: false, fpsNum: 24, fpsDen: 1, frameCount: 529}), null);
  assert.equal(normalizeTimeline({mode: 'cfr', verified: true, fpsNum: 0, fpsDen: 1, frameCount: 529}), null);
  assert.equal(normalizeTimeline({mode: 'vfr', verified: true, frameTimes: [0, 0.1, 0.1], endTime: 1}), null, 'timestamps must increase');
  assert.equal(normalizeTimeline({mode: 'vfr', verified: true, frameTimes: [0, 0.1], endTime: 0.1}), null, 'end after last frame');
  assert.equal(normalizeTimeline(null), null);
});

test('frames count from 0; ranges include start and exclude end', () => {
  assert.equal(frameStart(cfr, 0), 0);
  assert.equal(frameStart(cfr, 375), 15.625);
  assert.ok(Math.abs(frameStart(cfr, 458) - 19.083333) < 1e-6);
  assert.ok(Math.abs(videoEnd(cfr) - 22.041667) < 1e-6, 'picture ends at 529/24, not at container/audio end');
  assert.equal(frameAt(cfr, 15.625), 375, 'the exact start timestamp belongs to that frame');
  assert.equal(frameAt(cfr, 15.6249999999), 375, 'float noise below a microsecond does not drop a frame');
  assert.equal(frameAt(cfr, 15.62), 374);
  assert.equal(frameAt(cfr, 22.08), -1, 'audio tail after the picture has no current frame (errata 11)');
  assert.equal(frameAt(cfr, 529 / 24), -1, 'the picture end is a sentinel, not a frame');
  assert.equal(frameAt(cfr, 529 / 24 - 0.001), 528);
  assert.equal(frameAt(cfr, -0.1), -1);
  assert.equal(frameEnd(cfr, 457), frameStart(cfr, 458));
});

test('seeking targets the middle of a frame so any rounding lands on it', () => {
  for (const n of [0, 374, 375, 433, 457, 458, 528]) {
    const mid = frameMid(cfr, n);
    assert.ok(mid > frameStart(cfr, n) && mid < frameEnd(cfr, n));
    assert.equal(frameAt(cfr, mid), n);
    assert.equal(frameAt(cfr, Math.round(mid * 1000) / 1000), n, `millisecond rounding of F${n}`);
  }
  assert.equal(frameAt(cfr, 18.042), 433, 'a mark near 18.042 s shows F433');
});

test('variable frame rate uses the per-frame table, never an average rate', () => {
  // 前 10 帧每帧 1/24 秒，后 10 帧每帧 1/12 秒：平均帧率会把后半段全部算错。
  const times = []; let t = 0;
  for (let i = 0; i < 20; i++) { times.push(t); t += i < 10 ? 1 / 24 : 1 / 12; }
  const vfr = normalizeTimeline({mode: 'vfr', verified: true, frameTimes: times, endTime: t});
  for (let n = 0; n < 20; n++) {
    assert.equal(frameAt(vfr, times[n]), n);
    assert.equal(frameAt(vfr, frameMid(vfr, n)), n);
  }
  const average = 20 / t, guess = Math.floor(frameMid(vfr, 15) * average);
  assert.notEqual(guess, 15, 'average-rate estimate is wrong here, which is why it is not used');
  assert.equal(frameStart(vfr, 20), t);
});

const fixtureSegments = [
  {key: 's6', cutStatus: 'verified', startFrame: 310, endFrame: 375},
  {key: 's7', cutStatus: 'verified', startFrame: 375, endFrame: 458},
  {key: 's8', cutStatus: 'verified', startFrame: 458, endFrame: 529},
];

test('segments: verified cuts by frame, planned ones marked as estimates', () => {
  const resolved = resolveSegments(cfr, [{key: 's1', cutStatus: 'estimated', plan: {startTime: 0, endTime: 2.5}}, ...fixtureSegments]);
  assert.deepEqual(resolved[0], {key: 's1', startFrame: 0, endFrame: 60, startTime: 0, endTime: 2.5, estimated: true});
  assert.equal(resolved[2].estimated, false);
  assert.equal(resolved[2].startTime, 15.625);
  assert.equal(segmentIndexAt(resolved, 374, NaN), 1, 'F374 is still shot 6');
  assert.equal(segmentIndexAt(resolved, 375, NaN), 2, 'F375 starts shot 7');
  assert.equal(segmentIndexAt(resolved, 457, NaN), 2, 'F457 is the last frame of shot 7');
  assert.equal(segmentIndexAt(resolved, 458, NaN), 3, 'F458 starts shot 8');
  assert.equal(segmentIndexAt(resolved, frameAt(cfr, 15.25), NaN), 1, '15.25 s is shot 6 after correction');
  // 帧未核准：段落只剩计划时间，不给帧
  const loose = resolveSegments(null, [{key: 's7', cutStatus: 'verified', startFrame: 375, endFrame: 458, plan: {startTime: 14.5, endTime: 18.5}}]);
  assert.deepEqual(loose[0], {key: 's7', startFrame: null, endFrame: null, startTime: 14.5, endTime: 18.5, estimated: true});
  assert.equal(segmentIndexAt(loose, null, 15.25), 0);
  assert.equal(firstFrameFrom(cfr, 14.5), 348);
  assert.equal(firstFrameFrom(cfr, 14.51), 349);
});

test('single-shot loop wraps on the last frame and never lets the next shot through', () => {
  const shot7 = resolveSegments(cfr, fixtureSegments)[1];
  assert.equal(loopShouldWrap(shot7, 456, 1), false);
  assert.equal(loopShouldWrap(shot7, 457, 1), true, 'wrap as soon as F457 is presented');
  assert.equal(loopShouldWrap(shot7, 458, 1), true);
  assert.equal(loopShouldWrap(shot7, 374, 1), true, 'outside before the shot also returns to its start');
  assert.equal(loopShouldWrap(shot7, 375, 1), false);
  assert.equal(loopLookahead(cfr, 1), 1);
  assert.equal(loopLookahead(cfr, 0.5), 1);
  assert.equal(loopLookahead(cfr, 2), 2, 'faster than 1x: one extra frame of margin so the cover never captures the next shot');
  assert.equal(loopLookahead(cfr, 4), 3, 'faster than the display: wrap earlier still');
});

test('cut checking picks the nearest cut and plays both sides', () => {
  const resolved = resolveSegments(cfr, fixtureSegments);
  assert.equal(nearestCut(resolved, 380), 375);
  assert.equal(nearestCut(resolved, 450), 458);
  assert.deepEqual(cutWindow(cfr, 375, 24), {startFrame: 351, endFrame: 399});
  assert.deepEqual(cutWindow(cfr, 520, 24), {startFrame: 496, endFrame: 529});
});

test('timecode and frame labels', () => {
  assert.equal(formatTime(15.625), '00:15.625');
  assert.equal(formatTime(3725.5), '1:02:05.500');
  assert.equal(formatTime(NaN), '--:--.---');
  assert.equal(formatFrame(375), 'F375');
  assert.equal(formatFrame(null), '');
});

test('address keeps video and frame; time only when frames are not verified', () => {
  const withFrame = deskSearch('?x=1', {projectId: 'p1', videoId: 'v1', frame: 433, time: 18.05});
  assert.equal(withFrame, '?x=1&deskProject=p1&deskVideo=v1&deskFrame=433');
  assert.deepEqual(readDeskSearch(withFrame), {projectId: 'p1', videoId: 'v1', frame: 433, time: null});
  const withTime = deskSearch(withFrame, {projectId: 'p1', videoId: 'v1', frame: null, time: 15.25});
  assert.deepEqual(readDeskSearch(withTime), {projectId: 'p1', videoId: 'v1', frame: null, time: 15.25});
  assert.equal(deskSearch(withTime, null), '?x=1');
  assert.deepEqual(readDeskSearch('?deskProject=p1&deskVideo=v1&deskFrame=-3'), {projectId: 'p1', videoId: 'v1', frame: null, time: null}, 'a bad frame is ignored, not guessed');
  assert.equal(readDeskSearch('?deskVideo=v1'), null);
});
