// 分镜导演台 P1 前端适配层专项单测（同图多序号 key、同源 previewUrl 与 libraryId 保留、旧快照 references.N 证据、缺稿与空串区分）。
// 纯 Node，无浏览器、无真实项目内容。
import test from 'node:test';
import assert from 'node:assert/strict';
import { snapshotView } from '../src/director-desk/desk-adapter.mjs';

const baseSnapshot = (patch = {}) => ({
  id: 'snap-p1-test',
  revision: 1,
  schemaVersion: 1,
  recordMode: 'captured_at_submission',
  designShots: [],
  storyboardDocument: { state: 'missing', text: null, sha256: null },
  wholeClipIntent: null,
  submission: {
    state: 'missing',
    fullText: null,
    sha256: null,
    segmentation: { mode: 'unsegmented', globalRanges: [], shotRanges: [] },
  },
  references: { orderVersion: 'ov-1', manifestSha256: 'm-1', items: [] },
  evidence: {
    origin: 'provider_receipt',
    verifier: { kind: 'user', actorId: 'u1', displayName: '测试核对人' },
    verifiedAt: Date.UTC(2026, 11, 25, 0, 0),
    claims: [],
  },
  createdBy: { kind: 'user', actorId: 'u1', displayName: '测试核对人' },
  createdAt: Date.UTC(2026, 11, 25, 0, 0),
  ...patch,
});

test('同图多序号保留独立 key、order 与 role，且同源 previewUrl 完整保留 libraryId', () => {
  const urlWithLib = '/api/director-review/projects/p1/videos/v1/versions/cv1/snapshots/s1/images/refkey1?libraryId=lib-alpha-99';
  const snap = baseSnapshot({
    references: {
      orderVersion: 'ov-1',
      manifestSha256: 'm-dup',
      items: [
        { order: 4, role: 'first_frame', assetId: 'asset-same', assetVersionId: 'av-1', sha256: 'sha-same-001', originalLabel: '同图复用尾位', availability: 'available', previewUrl: urlWithLib },
        { order: 1, role: 'reference', assetId: 'asset-same', assetVersionId: 'av-1', sha256: 'sha-same-001', originalLabel: '同图复用首位', availability: 'available', previewUrl: urlWithLib },
      ],
    },
  });
  const view = snapshotView(snap);
  assert.equal(view.references.length, 2);
  assert.deepEqual(view.references.map(r => r.order), [1, 4], '按 order 升序排列');
  assert.deepEqual(view.references.map(r => r.role), ['reference', 'first_frame'], '保留各自 role');
  assert.notEqual(view.references[0].key, view.references[1].key, '同图多序号必须拥有独立 key');
  assert.equal(view.references[0].previewUrl, urlWithLib, '同源 previewUrl 必须完整保留 libraryId');
  assert.equal(view.references[1].previewUrl, urlWithLib);
  assert.equal(view.references[0].sha256, 'sha-same-001');
});

test('跨源或非法 previewUrl 被拒绝，缺失与摘要不符分开保留', () => {
  const snap = baseSnapshot({
    references: {
      orderVersion: 'ov-1',
      manifestSha256: 'm-sec',
      items: [
        { order: 1, role: 'reference', assetId: 'a1', assetVersionId: 'v1', sha256: 's1', originalLabel: '跨源外链', availability: 'available', previewUrl: 'https://evil.example/a.png' },
        { order: 2, role: 'reference', assetId: 'a2', assetVersionId: 'v2', sha256: 's2', originalLabel: '协议相对外链', availability: 'available', previewUrl: '//evil.example/b.png' },
        { order: 3, role: 'reference', assetId: 'a3', assetVersionId: 'v3', sha256: 's3', originalLabel: '缺失图', availability: 'missing', previewUrl: null },
        { order: 4, role: 'reference', assetId: 'a4', assetVersionId: 'v4', sha256: 's4', originalLabel: '不符图', availability: 'mismatch', previewUrl: null },
      ],
    },
  });
  const view = snapshotView(snap);
  assert.equal(view.references[0].previewUrl, null);
  assert.equal(view.references[0].availability, 'missing');
  assert.equal(view.references[1].previewUrl, null);
  assert.equal(view.references[1].availability, 'missing');
  assert.equal(view.references[2].availability, 'missing');
  assert.equal(view.references[3].availability, 'mismatch');
});

test('旧快照仅有 evidence.claims 中的 references.N 时提取序号、标签与摘要，不伪造 references 图源', () => {
  const snap = baseSnapshot({
    references: { orderVersion: 'ov-old', manifestSha256: 'm-old', items: [] },
    evidence: {
      origin: 'manual_backfill',
      verifier: { kind: 'user', actorId: 'u1', displayName: '核对人' },
      verifiedAt: Date.UTC(2026, 11, 25, 0, 0),
      claims: [
        { fieldPath: 'references.1', state: 'verified', basisLabel: '合成主角定妆.png', basisSha256: 'aaaa1111222233334444555566667777' },
        { fieldPath: 'references.3', state: 'unverified', basisLabel: null, basisSha256: 'bbbb8888999900001111222233334444' },
        { fieldPath: 'references.invalid', state: 'verified', basisLabel: '忽略', basisSha256: 'cccc' },
      ],
    },
  });
  const view = snapshotView(snap);
  assert.deepEqual(view.references, [], '不伪造 references.items');
  assert.deepEqual(Object.keys(view.referenceClaims).map(Number).sort((a, b) => a - b), [1, 3]);
  assert.equal(view.referenceClaims[1].label, '合成主角定妆.png');
  assert.equal(view.referenceClaims[1].sha256, 'aaaa1111222233334444555566667777');
  assert.equal(view.referenceClaims[3].label, '参考图 3', '空 basisLabel 使用序号兜底');
  assert.equal(view.referenceClaims[3].sha256, 'bbbb8888999900001111222233334444');
});

test('单镜原分镜与实发提示词：保留原空白与换行、缺稿(null)与空串("")严格区分', () => {
  const rawPrompt = '  第一行前导空格 [参考图1] “你好”\r\n\t第二行制表符  ';
  const end = new TextEncoder().encode(rawPrompt).length;
  const snap = baseSnapshot({
    designShots: [
      { id: 's1', formalShotId: null, shotNumber: '1', title: '保留空白', intent: null, original: { state: 'available', text: rawPrompt, sha256: 'x1' }, plannedInSource: null, plannedInClip: null, cameraMapRefs: [] },
      { id: 's2', formalShotId: null, shotNumber: '2', title: '空串与缺实发', intent: null, original: { state: 'available', text: '', sha256: 'x2' }, plannedInSource: null, plannedInClip: null, cameraMapRefs: [] },
      { id: 's3', formalShotId: null, shotNumber: '3', title: '缺原稿', intent: null, original: { state: 'missing', text: null, sha256: null }, plannedInSource: null, plannedInClip: null, cameraMapRefs: [] },
    ],
    submission: {
      state: 'available',
      fullText: rawPrompt,
      sha256: 'sub-1',
      segmentation: {
        mode: 'verified_ranges',
        globalRanges: [],
        shotRanges: [{ shotId: 's1', ranges: [{ startByte: 0, endByte: end }] }],
      },
    },
  });
  const view = snapshotView(snap);
  assert.equal(view.shots[0].storyboard.text, rawPrompt, '原分镜保留前导空格、CRLF 与制表符');
  assert.equal(view.shots[0].prompt.text, rawPrompt, '实发提示词保留原字符');
  assert.equal(view.shots[1].storyboard.text, '', '空串保持空串，不是 null');
  assert.equal(view.shots[1].prompt, null, '实发缺失保持 null，绝不拿原分镜顶替');
  assert.equal(view.shots[2].storyboard, null, '缺原稿保持 null');
});
