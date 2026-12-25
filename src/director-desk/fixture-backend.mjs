// 合成样例后端：只用于前端自测和演示，内容全部虚构，不来自任何真实项目。
// 按后端合同 v0.2 的路径应答，回包形状照冻结后端的真实形状（2026-12-16 15:34 勘误）：
//   单镜缺稿 {state:"missing",text:null,sha256:null}；机位图没有 order/role；notices 是字符串代码数组；
//   currentContext 是 {shot,originalText,submission,cameraMaps,references,evidence,resolution}。
// 两种样例：'batch1' 照后端第一批（mapping 空态、notes not_implemented）；'preview' 带已校正切点和意见（第二批预览）。
// override 用来注入反例（见 fixture-backend.d.mts）。这里的状态只在本页内存里。

export class FixtureError extends Error {
  constructor(status, code, message) { super(message || code); this.status = status; this.code = code; }
}

const actor = (kind, actorId, displayName) => ({kind, actorId, displayName});
const ME = actor('user', 'local-user', '本机用户'), VERIFIER = actor('user', 'local-user', '合成核实者'), AGENT = actor('agent', 'synthetic-agent', '执行者乙（AI）');
const ms = value => String(Math.round(value * 1000));
const plan = (start, end) => ({start: ms(start), end: ms(end), timeBase: {num: '1', den: '1000'}});
const micro = value => ({ticks: String(Math.round(value * 1e6)), timeBase: {num: '1', den: '1000000'}});
const svg = (label, hue) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"><rect width="160" height="90" fill="hsl(${hue},35%,55%)"/><text x="80" y="52" font-size="16" text-anchor="middle" fill="#fff">${label}</text></svg>`)}`;
const available = text => ({state: 'available', text, sha256: `synthetic-${text.length}`});
const MISSING = {state: 'missing', text: null, sha256: null};

const SEEDS = [
  {n: '1', formal: 's-101', title: '入院', intent: '先交代院子的空间，人物停在石阶前。', plan: [0, 2.5],
    board: '远景，固定机位。\n人物从画左走进院子，停在石阶前，背对镜头。\n声音：雨声，脚步。\n切点：人物站定后切。',
    prompt: 'Wide static shot. A figure in a grey coat walks in from frame left into a small courtyard and stops right in front of the stone steps, back to camera. Light rain.'},
  {n: '2', formal: 's-102', title: '抬头', intent: null, plan: [2.5, 5], board: '中景，缓推。\n人物抬头看向屋檐，雨水顺檐滴落。\n声音：滴水声加重。',
    prompt: 'Medium shot, slow push in. The figure looks up at the eaves; rain drips from the roof edge.'},
  {n: '3', formal: 's-103', title: '檐下', intent: '让观众先看到檐下的东西，再看到人物的反应。', plan: [5, 8], board: '近景，摇镜。\n从檐角摇到檐下挂着的旧灯笼。\n声音：风声。', prompt: null},
  {n: '4', formal: 's-104', title: '对视', intent: null, plan: [8, 11], board: '特写，固定。\n人物侧脸，眼神从灯笼移向门内。',
    prompt: 'Close-up, static. Side profile of the figure; eyes move from the lantern toward the doorway.'},
  {n: '5', formal: 's-105', title: '门开', intent: null, plan: [11, 12.5], board: '中景，固定。\n门从里面推开一道缝，透出暖光。',
    prompt: 'Medium shot, static. The door is pushed open a crack from inside; warm light spills out.'},
  {n: '6', formal: 's-106', title: '过肩', intent: '用过肩把观众放到人物身后。', plan: [12.5, 14.5], board: '过肩中景，固定。\n从人物肩后看向门缝，门缝里有影子晃过。\n切点：影子消失时切。',
    prompt: 'Over-the-shoulder medium shot from behind the figure, looking at the door gap. A shadow passes inside.'},
  {n: '7', formal: 's-107', title: '烟起', intent: '烟散开时人物和门缝同框，交代两者的位置关系。', plan: [14.5, 18.5],
    board: '全景，缓拉。\n门缝里涌出一股白烟，烟散开后人物和门缝同框。\n声音：低频闷响。\n切点：烟完全散开后切。',
    prompt: 'Full shot, slow pull back. White smoke pours out of the door gap; as it clears, the figure and the glowing gap share the frame. Low rumble.'},
  {n: '8', formal: null, title: '进门', intent: null, plan: [18.5, 22], board: null, prompt: 'Medium wide, handheld. The figure steps through the door into the warm light.'},
];
const SHARED = '全片共用：16:9，傍晚冷色调，细雨，不出现任何文字或标志。人物服装全片一致：灰色长外套。';
export const shotId = n => `ds-0${n}`;

/** 合成提交全文和按镜字节范围（左闭右开，UTF-8）。 */
export function buildSubmission() {
  const encoder = new TextEncoder();
  let full = '', bytes = 0;
  const add = text => { const start = bytes; full += text; bytes += encoder.encode(text).length; return {startByte: start, endByte: bytes}; };
  const globalRange = add(SHARED); add('\n\n');
  const shotRanges = [];
  for (const seed of SEEDS) if (seed.prompt) { add(`[${seed.n}] `); shotRanges.push({shotId: shotId(seed.n), ranges: [add(seed.prompt)]}); add('\n'); }
  return {fullText: full, globalRanges: [globalRange], shotRanges, mode: 'verified_ranges'};
}

function buildSnapshot(o) {
  const sub = o.submission || buildSubmission();
  const refs = Array.isArray(o.references) ? o.references : [
    {order: 1, role: 'reference', assetId: 'asset-a', assetVersionId: 'av-a1', sha256: 'synthetic-a', originalLabel: '人物定妆（合成）', availability: 'available', previewUrl: svg('人物', 210)},
    {order: 2, role: 'reference', assetId: 'asset-b', assetVersionId: 'av-b2', sha256: 'synthetic-b', originalLabel: '院子（合成）', availability: 'available', previewUrl: svg('院子', 140)},
    {order: 3, role: 'first_frame', assetId: 'asset-c', assetVersionId: 'av-c1', sha256: 'synthetic-c', originalLabel: '首帧（合成）', availability: 'mismatch', previewUrl: null},
    {order: 4, role: 'reference', assetId: 'asset-d', assetVersionId: 'av-d3', sha256: 'synthetic-d', originalLabel: null, availability: 'missing', previewUrl: null},
    // 看起来可用，但真去取会被拒（字节被改、权限变了）：界面要显示读不到，不换最新版。
    {order: 5, role: 'reference', assetId: 'asset-e', assetVersionId: 'av-e1', sha256: 'synthetic-e', originalLabel: '门（合成，取图会被拒）', availability: 'available', previewUrl: '/api/director-review-fixture/rejected-image'},
  ];
  const cameraMaps = {
    '7': [{assetId: 'map-7', assetVersionId: 'mv-7', sha256: 'synthetic-map-7', originalLabel: '镜 7 机位（合成）', availability: 'available', previewUrl: svg('机位', 30)},
      {assetId: 'map-7b', assetVersionId: 'mv-7b', sha256: 'synthetic-map-7b', originalLabel: null, availability: 'mismatch', previewUrl: null}],
  };
  const designShots = Array.isArray(o.designShots) ? o.designShots : SEEDS.map(seed => {
    const id = shotId(seed.n), planned = o.plans && id in o.plans ? o.plans[id] : seed.plan;
    return {id, formalShotId: seed.formal, shotNumber: seed.n, title: seed.title, intent: seed.intent,
      original: o.originals && id in o.originals ? o.originals[id] : seed.board !== null ? available(seed.board) : MISSING,
      plannedInSource: null, plannedInClip: planned ? plan(planned[0], planned[1]) : null, cameraMapRefs: cameraMaps[seed.n] || []};
  });
  return {
    id: o.snapshotId || 'snap-0001', schemaVersion: 1, recordMode: 'manual_backfill', designShots,
    sourceRecord: {sourceType: 'manual_document', sourceObjectId: null, sourceRevision: null, label: '合成样例补录', sourceDigest: null},
    storyboardDocument: o.storyboardDocument || {text: SEEDS.map(s => s.board || '').join('\n\n'), sha256: 'synthetic-board', state: 'available'},
    wholeClipIntent: null,
    submission: {fullText: sub.fullText, sha256: sub.fullText === null ? null : 'synthetic-submission', state: sub.fullText === null ? 'missing' : 'available',
      segmentation: {mode: sub.mode || 'verified_ranges', globalRanges: sub.mode === 'unsegmented' ? [] : sub.globalRanges, shotRanges: sub.mode === 'unsegmented' ? [] : sub.shotRanges}},
    references: {orderVersion: 'ov-1', manifestSha256: 'synthetic-manifest', items: refs},
    generation: {provider: null, modelId: null, requestedParameters: null, taskId: null},
    evidence: {origin: 'manual_backfill', verifier: VERIFIER, verifiedAt: Date.UTC(2026, 11, 16, 5, 30),
      claims: o.claims || [{fieldPath: 'storyboardDocument', state: 'verified', basisLabel: '分镜 v0.3'}, {fieldPath: 'submission.fullText', state: 'verified', basisLabel: '提示词 v2.2'}]},
    createdBy: VERIFIER, createdAt: Date.UTC(2026, 11, 16, 5, 30),
  };
}

const EMPTY_MAPPING = {id: null, revision: 0, snapshotId: null, timingRevision: null, segments: [], shotCoverage: []};
const NOTES_NOT_IMPLEMENTED = {state: 'not_implemented', current: {items: [], total: 0, complete: true}, remaining: {total: 0, offset: 0, limit: 100}};
const frameTime = (n, fps = 24) => ({ticks: String(n), timeBase: {num: '1', den: String(fps)}});

function previewMapping(segments) {
  const corrected = (id, startFrame, endFrame, designShotIds) => ({id, range: {start: frameTime(startFrame), endExclusive: frameTime(endFrame)},
    frameRange: {startFrame, endFrameExclusive: endFrame}, designShotIds, state: 'corrected', basis: 'manual_observation', note: '逐帧核对（合成）', author: VERIFIER, createdAt: Date.UTC(2026, 11, 16, 5, 50)});
  const estimated = (id, start, end, designShotIds) => ({id, range: {start: micro(start), endExclusive: micro(end)}, frameRange: null, designShotIds,
    state: 'estimated', basis: 'clip_plan', note: '', author: VERIFIER, createdAt: Date.UTC(2026, 11, 16, 5, 50)});
  const list = segments ? segments.map(s => corrected(s.id, s.startFrame, s.endFrame, s.designShotIds)) : [
    estimated('seg-1', 0, 2.5, ['ds-01']), estimated('seg-2', 2.5, 5, ['ds-02']), estimated('seg-3', 5, 8, ['ds-03']), estimated('seg-4', 8, 11, ['ds-04']),
    corrected('seg-5', 264, 310, ['ds-05']), corrected('seg-6', 310, 375, ['ds-06']), corrected('seg-7', 375, 458, ['ds-07']), corrected('seg-8', 458, 529, ['ds-08'])];
  return {id: 'map-0003', revision: 3, snapshotId: 'snap-0001', timingRevision: 'timing-0001', segments: list, shotCoverage: []};
}
function previewNotes(custom) {
  const note = (id, shots, kind, author, text, time, frame = null) => ({id, clientNoteId: `c-${id}`, kind, text, category: null, author, createdAt: Date.UTC(2026, 11, 16, 5, 40),
    capture: {time: micro(time ?? 0), observedFrameIndex: frame}, currentResolution: {designShotIds: shots}});
  const items = custom || [
    note('n1', ['ds-01'], 'observation', ME, '人物停在院门口，没有走到石阶前，离石阶还有一段距离。', 1.8),
    note('n2', ['ds-01'], 'judgment', ME, '推测：提示词只写了“stops in front of the steps”，没给距离参照。', null),
    note('n3', ['ds-04'], 'observation', AGENT, '眼神方向对，但转头比计划早半秒。', 9.2),
    note('n4', ['ds-06'], 'observation', ME, '过肩比计划长，一直持续到 15 秒以后。', 15.25),
    note('n5', ['ds-07'], 'observation', ME, '烟散开在 18 秒左右，人物和门缝确实同框。', 18.042, 433),
    note('n6', ['ds-06', 'ds-07'], 'judgment', AGENT, '推测：前一镜过肩拖长，把这一镜挤短了。', null),
    note('n7', ['ds-07'], 'marker', actor('user', 'local-user', '执行者乙（AI）'), '', 17.5),
  ];
  return {state: 'ready', current: {items, total: items.length, complete: true}, remaining: {total: 0, offset: 0, limit: 100}};
}

function frameRows(o) {
  const t = o.timing || {mode: 'cfr', fpsNum: 24, fpsDen: 1, frameCount: 529};
  if (t.mode === 'cfr') {
    // 恒定帧率：时间戳用 fpsDen/fpsNum 为基的精确有理数
    const base = {num: String(t.fpsDen), den: String(t.fpsNum)};
    const rows = Array.from({length: t.frameCount}, (_, i) => ({frameIndex: i, start: {ticks: String(i), timeBase: base}, endExclusive: {ticks: String(i + 1), timeBase: base}, originalPts: String(i), keyFrame: i === 0}));
    return {rows, videoEnd: {ticks: String(t.frameCount), timeBase: base}, mode: 'cfr', nominal: {num: String(t.fpsNum), den: String(t.fpsDen)}};
  }
  const rows = t.frameTimes.map((s, i) => ({frameIndex: i, start: micro(s), endExclusive: micro(i + 1 < t.frameTimes.length ? t.frameTimes[i + 1] : t.endTime), originalPts: String(Math.round(s * 1e6)), keyFrame: i === 0}));
  return {rows, videoEnd: micro(t.endTime), mode: 'vfr', nominal: null};
}
function timingFor(o, ready, revision, pending = false) {
  const table = frameRows(o), precision = o.timingPrecision || 'frame_index_verified';
  const base = {timingRevision: ready ? revision : null, contentSha256: 'synthetic-content', videoStreamIndex: 0, precision, averageFrameRate: null,
    containerEnd: {ticks: '22080', timeBase: {num: '1', den: '1000'}}, reasonCode: null};
  if (!ready) return {...base, state: pending ? 'pending' : 'not_prepared', precision: 'time_only', frameRateMode: 'unknown', nominalFrameRate: null, totalFrames: null, videoEnd: null, frameIndexAvailable: false};
  if (o.timingOutcome === 'unverified') return {...base, state: 'unverified', precision: 'time_only', frameRateMode: 'unknown', nominalFrameRate: null, totalFrames: null, videoEnd: null, frameIndexAvailable: false, reasonCode: 'PTS_MISSING'};
  if (o.timingOutcome === 'failed') return {...base, state: 'failed', precision: 'time_only', frameRateMode: 'unknown', nominalFrameRate: null, totalFrames: null, videoEnd: null, frameIndexAvailable: false, reasonCode: 'PROBE_FAILED'};
  return {...base, state: 'ready', frameRateMode: table.mode, nominalFrameRate: o.nominalFrameRate || table.nominal, totalFrames: table.rows.length, videoEnd: table.videoEnd,
    frameIndexAvailable: o.frameIndexAvailable ?? precision === 'frame_index_verified'};
}

/** 全部合成后端状态放在这里（同一页里多次打开同一视频会接着用）。 */
const sources = new Map();
export function resetFixtureBackend() { sources.clear(); }

export function createFixtureTransport(video, mode = 'batch1', override = {}) {
  const o = {mode, ...override};
  const key = `${video.projectId}:${video.id}:${video.revision}`;
  const src = sources.get(key) || {versionId: null, timingRevision: null, revision: o.entryRevision ?? video.revision, ops: new Map(), replaced: false};
  sources.set(key, src);
  if (o.preexistingOperation && !src.ops.size && !src.versionId) src.ops.set('op-other-tab', {readyAt: Date.now() + (o.prepareDelayMs ?? 250), frameIndex: false, status: 'running', requestId: 'req-other-tab'});
  const stats = {posts: [], gets: [], heads: 0};
  const P = `/api/director-review/projects/${encodeURIComponent(video.projectId)}/videos/${encodeURIComponent(video.id)}`;
  const inject = name => { const e = o.errors?.[name]; if (e) throw new FixtureError(e.status, e.code, e.message || e.code); };
  const settle = () => {
    for (const op of src.ops.values()) if (op.status !== 'succeeded' && Date.now() >= op.readyAt) {
      op.status = 'succeeded';
      if (!src.versionId) src.versionId = `cv-${video.id.slice(0, 8)}`;
      if (op.frameIndex) src.timingRevision = o.timingOutcome ? 'timing-bad' : 'timing-0001';
      if (!op.frameIndex && o.replaceAfterStep1 && !src.replaced) { src.replaced = true; src.revision += 1; }
    }
  };
  const running = () => [...src.ops.entries()].find(([, op]) => op.status !== 'succeeded');
  const storageDown = () => o.storage === 'unavailable' ? new FixtureError(503, 'REVIEW_STORAGE_UNAVAILABLE', '审片存储未就绪')
    : o.storage === 'maintenance' ? new FixtureError(423, 'REVIEW_STORAGE_UNAVAILABLE', '审片存储正在迁移或关闭') : null;
  const V = () => `${P}/versions/${src.versionId}`;
  const route = path => path.split('?')[0];
  return {
    stats,
    async get(path) {
      stats.gets.push(path); settle();
      const p = route(path);
      if (p === `${P}/entry`) {
        inject('entry');
        if (o.identity === 'changed') return {sourceRevision: src.revision, contentIdentityState: 'changed', currentContentVersionId: null, operationId: null, previewAvailable: false};
        if (storageDown()) return {sourceRevision: src.revision, contentIdentityState: 'unverified', currentContentVersionId: null, operationId: null, previewAvailable: true};
        if (src.replaced) return {sourceRevision: src.revision, contentIdentityState: 'unverified', currentContentVersionId: null, operationId: null, previewAvailable: true};
        const op = running();
        return {sourceRevision: src.revision, contentIdentityState: src.versionId ? 'verified' : op ? 'preparing' : 'unverified', currentContentVersionId: src.versionId, operationId: op ? op[0] : null, previewAvailable: true};
      }
      const down = storageDown(); if (down) throw down;
      if (p.startsWith(`${P}/requests/`)) {
        const requestId = decodeURIComponent(p.slice(`${P}/requests/`.length));
        const hit = [...src.ops.entries()].find(([, op]) => op.requestId === requestId);
        if (!hit) throw new FixtureError(404, 'REVIEW_NOT_FOUND', '没有这个请求');
        return {operation: 'prepare', requestId, receipt: {requestId, status: 'queued', operationId: hit[0]}, recordedAt: Date.now()};
      }
      if (p.startsWith(`${P}/preparations/`)) {
        const op = src.ops.get(decodeURIComponent(p.slice(`${P}/preparations/`.length)));
        if (!op) throw new FixtureError(404, 'REVIEW_NOT_FOUND', '没有这个操作');
        const done = op.status === 'succeeded';
        return {operationId: decodeURIComponent(p.slice(`${P}/preparations/`.length)), status: done ? 'succeeded' : 'running', contentVersionId: done ? (op.frameIndex ? o.step2ReceiptVersionId || src.versionId : o.receiptVersionId || src.versionId) : null,
          timingRevision: done && op.frameIndex ? src.timingRevision : null, error: null};
      }
      if (!src.versionId || !p.startsWith(V())) throw new FixtureError(404, 'REVIEW_NOT_FOUND', '没有这个审片对象');
      if (p === `${V()}/workspace`) {
        inject('workspace');
        const snapshot = o.snapshot === 'missing' ? null : buildSnapshot(o);
        const notices = [];
        if (!snapshot) notices.push('REVIEW_SNAPSHOT_MISSING');
        if (o.mode !== 'preview') notices.push('REVIEW_MAPPING_NOT_IMPLEMENTED', 'REVIEW_NOTES_NOT_IMPLEMENTED');
        if (o.extraNotice) notices.push(o.extraNotice);
        const first = snapshot?.designShots[0] || null;
        return {
          contentVersion: {id: src.versionId, sha256: 'synthetic-content'},
          snapshotSummary: snapshot ? {id: snapshot.id, revision: 1, createdAt: snapshot.createdAt, createdBy: VERIFIER, recordMode: snapshot.recordMode, verificationState: 'verified', sha256: 'synthetic-snapshot'} : null,
          timing: timingFor(o, !!src.timingRevision, src.timingRevision, [...src.ops.values()].some(op => op.frameIndex && op.status !== 'succeeded')),
          mapping: o.mode === 'preview' ? previewMapping(o.segments) : EMPTY_MAPPING,
          currentContext: {shot: first, originalText: first ? first.original : null,
            submission: {mode: snapshot?.submission.segmentation.mode || 'unsegmented', shotText: null, fullText: snapshot?.submission.fullText ?? null, globalText: []},
            cameraMaps: first?.cameraMapRefs || [], references: snapshot?.references.items || [], evidence: snapshot?.evidence || null, resolution: first ? 'estimated' : 'unmapped'},
          notes: o.mode === 'preview' ? previewNotes(o.notes) : NOTES_NOT_IMPLEMENTED,
          notices,
        };
      }
      if (p === `${V()}/snapshots/${o.snapshotId || 'snap-0001'}`) { inject('snapshot'); return buildSnapshot(o); }
      if (p === `${V()}/timing`) { inject('timing'); return timingFor(o, !!src.timingRevision, src.timingRevision); }
      if (p === `${V()}/frames`) {
        inject('frames');
        const table = frameRows(o);
        if (!src.timingRevision) throw new FixtureError(409, 'REVIEW_FRAME_INDEX_UNAVAILABLE', '帧索引不可用');
        const q = new URLSearchParams(path.split('?')[1] || ''), offset = Number(q.get('offset') || 0), limit = Math.min(1000, Number(q.get('limit') || 100));
        let items = table.rows.slice(offset, offset + limit).map(r => ({...r}));
        let revision = q.get('timingRevision');
        const fault = o.frameFault;
        if (fault === 'page-revision' && offset > 0) revision = 'timing-0002';
        if (fault === 'duplicate-index' && items.length > 3) items[3] = {...items[3], frameIndex: items[2].frameIndex};
        if (fault === 'missing-last-page' && offset > 0) items = [];
        if (fault === 'gap' && items.length > 5) items.splice(5, 1);
        if (fault === 'reversed' && items.length > 2) [items[1], items[2]] = [items[2], items[1]];
        if (fault === 'end-mismatch' && offset + limit >= table.rows.length) { const last = items[items.length - 1]; items[items.length - 1] = {...last, endExclusive: {ticks: String(Number(last.endExclusive.ticks) + 1), timeBase: last.endExclusive.timeBase}}; }
        return {timingRevision: revision, total: table.rows.length, offset, limit, items};
      }
      throw new FixtureError(404, 'REVIEW_NOT_FOUND', '没有这个审片对象');
    },
    async post(path, body) {
      stats.posts.push(body);
      if (route(path) !== `${P}/preparations`) throw new FixtureError(404, 'REVIEW_NOT_FOUND', '没有这个接口');
      const down = storageDown(); if (down) throw down;
      inject('prepare');
      if (body.expectedSourceRevision !== src.revision) throw new FixtureError(409, 'REVIEW_CONTENT_CHANGED', '视频记录已更新');
      if (running()) throw new FixtureError(409, 'REVIEW_PREPARATION_BUSY', '已有准备在进行');
      const operationId = `op-${String(body.requestId).slice(0, 8)}`;
      src.ops.set(operationId, {readyAt: Date.now() + (body.includeFrameIndex ? o.timingDelayMs ?? 400 : o.prepareDelayMs ?? 250), frameIndex: body.includeFrameIndex, status: 'queued', requestId: body.requestId});
      if (o.busyOnPost) { o.busyOnPost = false; throw new FixtureError(409, 'REVIEW_PREPARATION_BUSY', '已有准备在进行'); }
      if (o.dropAccepted) { o.dropAccepted = false; throw Object.assign(new TypeError('Failed to fetch'), {status: 0}); }
      return {requestId: body.requestId, status: 'queued', operationId};
    },
    async head(path) {
      stats.heads += 1; settle();
      if (storageDown()) return false;
      if (o.errors?.head) return false;
      return route(path) === `${V()}/media` && o.mediaPinned !== false;
    },
    /** 合成后端没有真正的 V/media：钉住时放现有受保护地址（同一文件）；mediaGetFails 时给一个会被拒的地址（模拟 HEAD 200 后 GET 409）。 */
    mediaUrl() { return o.mediaGetFails ? '/api/director-review-fixture/rejected-media' : video.mediaUrl; },
  };
}
