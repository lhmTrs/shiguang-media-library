// 本地打点分桶的反例检查（勘误第 17、18 条）。纯 Node，用假的 sessionStorage。
import test from 'node:test';
import assert from 'node:assert/strict';
import {STORE_KEY, bucketKey, loadMarks, makeMark, marksView, saveMarks, toMicroTime} from '../src/project-videos/review-marks-model.mjs';

let n = 0;
const mk = (over = {}) => makeMark({libraryId: 'lib-A', projectId: 'p1', sourceId: 'v1', sourceRevision: 3, time: 12.5, observedFrameIndex: null, frameObservation: 'unknown',
  contentVersionId: null, timingRevision: null, preparationOperationId: null, localHint: '[100,22080,"h264"]', ...over}, {id: `m${++n}`, now: n});
const where = (over = {}) => ({libraryId: 'lib-A', projectId: 'p1', sourceId: 'v1', contentVersionId: null, sourceRevision: 3, localHint: '[100,22080,"h264"]', ...over});
const memory = () => { const map = new Map(); return {getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), map}; };

test('【17】按键时刻存成 {ticks: round(秒×10⁶), timeBase: 1/1000000}，原点不变；非法时刻不记', () => {
  assert.deepEqual(mk({time: 18.0416667}).captureTime, {ticks: '18041667', timeBase: {num: '1', den: '1000000'}});
  assert.deepEqual(toMicroTime(0), {ticks: '0', timeBase: {num: '1', den: '1000000'}});
  assert.equal(mk({time: -0.1}), null); assert.equal(mk({time: NaN}), null);
});

test('【17】没确认内容版本时不记帧证据和时间表修订，就算调用方传了', () => {
  const m = mk({observedFrameIndex: 433, frameObservation: 'presented', timingRevision: 't1'});
  assert.equal(m.observedFrameIndex, null); assert.equal(m.frameObservation, 'unknown'); assert.equal(m.timingRevision, null);
  const ok = mk({contentVersionId: 'cv-1', observedFrameIndex: 433, frameObservation: 'presented', timingRevision: 't1', preparationOperationId: 'op1'});
  assert.equal(ok.observedFrameIndex, 433); assert.equal(ok.timingRevision, 't1'); assert.equal(ok.preparationOperationId, 'op1');
});

test('【17】两个库的同 ID 项目和源不串', () => {
  const marks = [mk(), mk({libraryId: 'lib-B'})];
  assert.equal(marksView(marks, where()).current.length, 1);
  assert.equal(marksView(marks, where()).others.length, 0, '别的库的点不出现在“待核”里');
  assert.equal(marksView(marks, where({libraryId: 'lib-B'})).current.length, 1);
});

test('【17】字节数、时长、编码都一样的两个内容版本：点按版本分开，不串', () => {
  const a = mk({contentVersionId: 'cv-A'}), b = mk({contentVersionId: 'cv-B'});
  assert.notEqual(bucketKey(a), bucketKey(b));
  const view = marksView([a, b], where({contentVersionId: 'cv-B'}));
  assert.deepEqual(view.current.map(m => m.id), [b.id]);
  assert.deepEqual(view.others.map(m => m.id), [a.id], '旧版本的点在“待核”里找得回');
});

test('【17】换片（源修订变了）后再加点，旧点仍在、能找回；同元数据的未核对点按源修订隔离', () => {
  const store = memory();
  let marks = saveMarks(store, [mk(), mk({time: 3})]).marks;
  marks = saveMarks(store, [...marks, mk({sourceRevision: 4})]).marks;
  const reloaded = loadMarks(store).marks;
  assert.equal(reloaded.length, 3, '加新点不覆盖旧桶');
  const view = marksView(reloaded, where({sourceRevision: 4}));
  assert.equal(view.current.length, 1); assert.equal(view.others.length, 2);
});

test('【17】存储被拒或读到坏数据：不丢内存里的点，给出原因', () => {
  const refusing = {setItem() { throw new Error('QuotaExceededError'); }};
  const saved = saveMarks(refusing, [mk()]);
  assert.equal(saved.marks.length, 1); assert.match(saved.error, /Quota/);
  const broken = {getItem: k => k === STORE_KEY ? '{not json' : null};
  const loaded = loadMarks(broken);
  assert.deepEqual(loaded.marks, []); assert.ok(loaded.error);
  assert.deepEqual(loadMarks(null), {marks: [], error: null});
});

test('【18】普通预览的点：没有内容版本和帧，只记按键时刻和源修订；进导演台确认版本后它是待核，不归到版本', () => {
  const preview = mk({time: 2.04});
  assert.equal(preview.contentVersionId, null); assert.equal(preview.observedFrameIndex, null); assert.equal(preview.sourceRevision, 3);
  const inDesk = marksView([preview], where({contentVersionId: 'cv-1'}));
  assert.equal(inDesk.current.length, 0); assert.equal(inDesk.others.length, 1);
  const afterSwap = marksView([preview], where({sourceRevision: 4}));
  assert.equal(afterSwap.current.length, 0, '换片后不自动挂到新片'); assert.equal(afterSwap.others.length, 1);
});
