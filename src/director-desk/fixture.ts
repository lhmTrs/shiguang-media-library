// 合成样例后端：只用于前端第一批自测和演示，内容全部虚构，不来自任何真实项目。
// 它按合同 v0.2 的路径和回包形状应答（P/entry、两步 P/preparations、V/media、V/workspace、V/snapshots/:id、V/timing、V/frames），
// 让适配层的真实流程（自动准备、轮询、读工作区、取帧表）现在就跑起来；接真接口时只把传输层换成真请求。
//
// 两种样例（localStorage['shiguang.directorDesk.fixture']）：
//   '1'       = 照后端第一批：mapping 固定空态（镜条全部按片内计划估算），notes = not_implemented；
//   'preview' = 第二批预览：镜 5–8 切点已校正（镜 7 = F375–F457），带几条观察和原因推测，用来核对布局和帧精度。
// 结构照需求样例：24fps、529 帧（画面止于 529/24 秒，容器止于 22.080 秒），八镜。镜 3 缺提示词、镜 8 缺分镜。
import {EMPTY_MAPPING, NOTES_NOT_IMPLEMENTED, ReviewError, microTime, type Actor, type DesignShotDto, type EntryDto, type FramesPage, type ImageRef,
  type MappingDto, type NoteDto, type NotesBlock, type PreparationRequest, type PreparationStatus, type SegmentDto, type SnapshotDto, type TimingDto, type WorkspaceDto} from './contract';
import type {DeskTransport} from './directorDeskApi';
import type {DeskVideo} from './types';

/** 测试可通过 window.__shiguangDirectorDeskFixture 调整（只在本机开关打开时读）。 */
export type FixtureOverride = {
  mode?: 'batch1' | 'preview';
  /** 换帧时间表：恒定帧率或逐帧时间（秒）。 */
  timing?: {mode: 'cfr'; fpsNum: number; fpsDen: number; frameCount: number} | {mode: 'vfr'; frameTimes: number[]; endTime: number};
  timingPrecision?: TimingDto['precision'];
  /** 换已校正段落（帧，左闭右开）。 */
  segments?: {id: string; startFrame: number; endFrame: number; designShotIds: string[]}[];
  storage?: 'unavailable';
  identity?: 'changed';
  mediaPinned?: boolean;
  prepareDelayMs?: number;
  timingDelayMs?: number;
};
declare global { interface Window { __shiguangDirectorDeskFixture?: FixtureOverride } }

const me: Actor = {kind: 'user', actorId: 'local-user', displayName: '本机用户'};
const verifier: Actor = {kind: 'user', actorId: 'local-user', displayName: '合成核实者'};
const agent: Actor = {kind: 'agent', actorId: 'synthetic-agent', displayName: '执行者乙（AI）'};
const ms = (value: number) => String(Math.round(value * 1000));
const plan = (start: number, end: number) => ({start: ms(start), end: ms(end), timeBase: {num: '1', den: '1000'}});
const svg = (label: string, hue: number) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"><rect width="160" height="90" fill="hsl(${hue},35%,55%)"/><text x="80" y="52" font-size="16" text-anchor="middle" fill="#fff">${label}</text></svg>`)}`;

type ShotSeed = {n: string; formal: string | null; title: string | null; intent: string | null; plan: [number, number]; board: string | null; prompt: string | null};
const SEEDS: ShotSeed[] = [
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
const shotId = (n: string) => `ds-0${n}`;

function buildSnapshot(): SnapshotDto {
  // 当次实际提交全文 = 共用约束 + 各镜提示词；按 UTF-8 字节给出分镜范围（左闭右开）。
  const encoder = new TextEncoder();
  let full = '', bytes = 0;
  const add = (text: string) => { const start = bytes; full += text; bytes += encoder.encode(text).length; return {startByte: start, endByte: bytes}; };
  const globalRange = add(SHARED); add('\n\n');
  const shotRanges: {shotId: string; ranges: {startByte: number; endByte: number}[]}[] = [];
  for (const seed of SEEDS) if (seed.prompt) { add(`[${seed.n}] `); shotRanges.push({shotId: shotId(seed.n), ranges: [add(seed.prompt)]}); add('\n'); }
  const refs: ImageRef[] = [
    {order: 1, role: 'reference', assetId: 'asset-a', assetVersionId: 'av-a1', sha256: 'synthetic-a', originalLabel: '人物定妆（合成）', availability: 'available', previewUrl: svg('人物', 210)},
    {order: 2, role: 'reference', assetId: 'asset-b', assetVersionId: 'av-b2', sha256: 'synthetic-b', originalLabel: '院子（合成）', availability: 'available', previewUrl: svg('院子', 140)},
    {order: 3, role: 'first_frame', assetId: 'asset-c', assetVersionId: 'av-c1', sha256: 'synthetic-c', originalLabel: '首帧（合成）', availability: 'mismatch', previewUrl: null},
    {order: 4, role: 'reference', assetId: 'asset-d', assetVersionId: 'av-d3', sha256: 'synthetic-d', originalLabel: '灯笼（合成）', availability: 'missing', previewUrl: null},
  ];
  const designShots: DesignShotDto[] = SEEDS.map(seed => ({
    id: shotId(seed.n), formalShotId: seed.formal, shotNumber: seed.n, title: seed.title, intent: seed.intent,
    original: seed.board ? {text: seed.board, sha256: `synthetic-board-${seed.n}`} : null,
    plannedInSource: null, plannedInClip: plan(seed.plan[0], seed.plan[1]), cameraMapRefs: [],
  }));
  return {
    id: 'snap-0001', schemaVersion: 1, recordMode: 'manual_backfill', designShots,
    storyboardDocument: {text: SEEDS.map(s => s.board || '').join('\n\n'), sha256: 'synthetic-board', state: 'available'},
    wholeClipIntent: null,
    submission: {fullText: full, sha256: 'synthetic-submission', state: 'available', segmentation: {mode: 'verified_ranges', globalRanges: [globalRange], shotRanges}},
    references: {orderVersion: 'ov-1', manifestSha256: 'synthetic-manifest', items: refs},
    evidence: {origin: 'manual_backfill', verifier, verifiedAt: Date.UTC(2026, 11, 16, 5, 30),
      claims: [{fieldPath: 'storyboardDocument', state: 'verified', basisLabel: '分镜 v0.3'}, {fieldPath: 'submission.fullText', state: 'verified', basisLabel: '提示词 v2.2'}]},
    createdBy: verifier, createdAt: Date.UTC(2026, 11, 16, 5, 30),
  };
}

const frameTime = (n: number, fps = 24) => ({ticks: String(n), timeBase: {num: '1', den: String(fps)}});
function previewMapping(override?: FixtureOverride['segments']): MappingDto {
  const corrected = (id: string, startFrame: number, endFrame: number, designShotIds: string[]): SegmentDto => ({
    id, range: {start: frameTime(startFrame), endExclusive: frameTime(endFrame)}, frameRange: {startFrame, endFrameExclusive: endFrame},
    designShotIds, state: 'corrected', basis: 'manual_observation', note: '逐帧核对（合成）', author: verifier, createdAt: Date.UTC(2026, 11, 16, 5, 50)});
  const estimated = (id: string, start: number, end: number, designShotIds: string[]): SegmentDto => ({
    id, range: {start: microTime(start), endExclusive: microTime(end)}, frameRange: null, designShotIds, state: 'estimated', basis: 'clip_plan', note: '', author: verifier, createdAt: Date.UTC(2026, 11, 16, 5, 50)});
  const segments = override ? override.map(s => corrected(s.id, s.startFrame, s.endFrame, s.designShotIds)) : [
    estimated('seg-1', 0, 2.5, ['ds-01']), estimated('seg-2', 2.5, 5, ['ds-02']), estimated('seg-3', 5, 8, ['ds-03']), estimated('seg-4', 8, 11, ['ds-04']),
    corrected('seg-5', 264, 310, ['ds-05']), corrected('seg-6', 310, 375, ['ds-06']), corrected('seg-7', 375, 458, ['ds-07']), corrected('seg-8', 458, 529, ['ds-08']),
  ];
  return {id: 'map-0003', revision: 3, snapshotId: 'snap-0001', timingRevision: 'timing-0001', segments, shotCoverage: []};
}
function previewNotes(): NotesBlock {
  const note = (id: string, shot: string, kind: NoteDto['kind'], author: Actor, text: string, time: number | null, frame: number | null = null): NoteDto => ({
    id, clientNoteId: `c-${id}`, kind, text, category: null, author, createdAt: Date.UTC(2026, 11, 16, 5, 40),
    capture: {time: microTime(time ?? 0), observedFrameIndex: frame}, currentResolution: {designShotIds: [shot]}});
  const items = [
    note('n1', 'ds-01', 'observation', me, '人物停在院门口，没有走到石阶前，离石阶还有一段距离。', 1.8),
    note('n2', 'ds-01', 'judgment', me, '推测：提示词只写了“stops in front of the steps”，没给距离参照。', null),
    note('n3', 'ds-04', 'observation', agent, '眼神方向对，但转头比计划早半秒。', 9.2),
    note('n4', 'ds-06', 'observation', me, '过肩比计划长，一直持续到 15 秒以后。', 15.25),
    note('n5', 'ds-07', 'observation', me, '烟散开在 18 秒左右，人物和门缝确实同框。', 18.042, 433),
    note('n6', 'ds-07', 'judgment', agent, '推测：前一镜过肩拖长，把这一镜挤短了。', null),
  ];
  return {state: 'ready', current: {items, total: items.length, complete: true}, remaining: {total: 0, offset: 0, limit: 100}};
}

function timingFor(o: FixtureOverride, ready: boolean): {dto: TimingDto; frameTimes: number[] | null} {
  const t = o.timing || {mode: 'cfr' as const, fpsNum: 24, fpsDen: 1, frameCount: 529};
  const precision = o.timingPrecision || 'frame_index_verified';
  const base = {timingRevision: ready ? 'timing-0001' : null, precision, nominalFrameRate: null, averageFrameRate: null, containerEnd: {ticks: '22080', timeBase: {num: '1', den: '1000'}}, reasonCode: null};
  if (!ready) return {dto: {...base, state: 'not_prepared', precision: 'time_only', frameRateMode: 'unknown', totalFrames: null, videoEnd: null, frameIndexAvailable: false}, frameTimes: null};
  if (t.mode === 'cfr') return {dto: {...base, state: 'ready', frameRateMode: 'cfr', nominalFrameRate: {num: String(t.fpsNum), den: String(t.fpsDen)}, totalFrames: t.frameCount,
    videoEnd: {ticks: String(t.frameCount * t.fpsDen), timeBase: {num: '1', den: String(t.fpsNum)}}, frameIndexAvailable: precision === 'frame_index_verified'}, frameTimes: null};
  return {dto: {...base, state: 'ready', frameRateMode: 'vfr', totalFrames: t.frameTimes.length, videoEnd: microTime(t.endTime), frameIndexAvailable: precision === 'frame_index_verified'}, frameTimes: t.frameTimes};
}

/** 一条视频的合成后端状态（本页内存，刷新即重来，模拟“首次进入先核对”）。 */
type FakeSource = {versionId: string | null; timingReady: boolean; ops: Map<string, {readyAt: number; frameIndex: boolean; status: PreparationStatus['status']}>};
const sources = new Map<string, FakeSource>();

export function createFixtureTransport(video: DeskVideo, mode: 'batch1' | 'preview'): DeskTransport {
  const o: FixtureOverride = {mode, ...(typeof window !== 'undefined' ? window.__shiguangDirectorDeskFixture : undefined)};
  const key = `${video.projectId}:${video.id}:${video.revision}`;
  const src = sources.get(key) || {versionId: null, timingReady: false, ops: new Map()};
  sources.set(key, src);
  const P = `/api/director-review/projects/${encodeURIComponent(video.projectId)}/videos/${encodeURIComponent(video.id)}`;
  const settle = () => {
    for (const [id, op] of src.ops) if (op.status !== 'succeeded' && Date.now() >= op.readyAt) {
      op.status = 'succeeded';
      if (!src.versionId) src.versionId = `cv-${video.id.slice(0, 8)}`;
      if (op.frameIndex) src.timingReady = true;
      void id;
    }
  };
  const V = () => `${P}/versions/${src.versionId}`;
  const route = (path: string) => path.split('?')[0];
  return {
    async get<T>(path: string): Promise<T> {
      settle();
      const p = route(path);
      // 没建审片表的库：入口照常可读（没有内容版本），其余审片接口报 REVIEW_STORAGE_UNAVAILABLE。
      if (o.storage === 'unavailable' && p !== `${P}/entry`) throw new ReviewError(503, 'REVIEW_STORAGE_UNAVAILABLE', '审片存储未就绪');
      if (p === `${P}/entry`) {
        if (o.storage === 'unavailable') return {sourceRevision: video.revision, contentIdentityState: 'unverified', currentContentVersionId: null, operationId: null, previewAvailable: true} as T;
        const entry: EntryDto = {sourceRevision: video.revision, contentIdentityState: o.identity === 'changed' ? 'changed' : src.versionId ? 'verified' : [...src.ops.values()].some(op => op.status !== 'succeeded') ? 'preparing' : 'unverified',
          currentContentVersionId: o.identity === 'changed' ? null : src.versionId, operationId: [...src.ops.entries()].find(([, op]) => op.status !== 'succeeded')?.[0] || null, previewAvailable: true};
        return entry as T;
      }
      const op = p.startsWith(`${P}/preparations/`) ? src.ops.get(decodeURIComponent(p.slice(`${P}/preparations/`.length))) : undefined;
      if (op) return {status: op.status === 'succeeded' ? 'succeeded' : 'running', contentVersionId: op.status === 'succeeded' ? src.versionId : null,
        timingRevision: op.status === 'succeeded' && op.frameIndex ? 'timing-0001' : null, error: null} as T;
      if (!src.versionId || !p.startsWith(V())) throw new ReviewError(404, 'REVIEW_NOT_FOUND', '没有这个审片对象');
      if (p === `${V()}/workspace`) {
        const snapshot = buildSnapshot();
        const workspace: WorkspaceDto = {
          contentVersion: {id: src.versionId, sha256: 'synthetic-content'},
          snapshotSummary: {id: snapshot.id, revision: 1, createdAt: snapshot.createdAt, createdBy: verifier, recordMode: snapshot.recordMode, verificationState: 'verified', sha256: 'synthetic-snapshot'},
          timing: timingFor(o, src.timingReady).dto,
          mapping: o.mode === 'preview' ? previewMapping(o.segments) : EMPTY_MAPPING,
          currentContext: {state: 'estimated', snapshotId: snapshot.id, designShotIds: ['ds-01']},
          notes: o.mode === 'preview' ? previewNotes() : NOTES_NOT_IMPLEMENTED,
          notices: [],
        };
        return workspace as T;
      }
      if (p === `${V()}/snapshots/snap-0001`) return buildSnapshot() as T;
      if (p === `${V()}/timing`) return timingFor(o, src.timingReady).dto as T;
      if (p === `${V()}/frames`) {
        const {frameTimes, dto} = timingFor(o, src.timingReady);
        if (!frameTimes || !src.timingReady) throw new ReviewError(409, 'REVIEW_FRAME_INDEX_UNAVAILABLE', '帧索引不可用');
        const q = new URLSearchParams(path.split('?')[1] || ''), offset = Number(q.get('offset') || 0), limit = Math.min(1000, Number(q.get('limit') || 100));
        const end = (i: number) => i + 1 < frameTimes.length ? microTime(frameTimes[i + 1]) : dto.videoEnd!;
        const page: FramesPage = {timingRevision: 'timing-0001', total: frameTimes.length, offset, limit,
          items: frameTimes.slice(offset, offset + limit).map((t, k) => ({frameIndex: offset + k, start: microTime(t), endExclusive: end(offset + k), originalPts: String(Math.round(t * 1e6)), keyFrame: offset + k === 0}))};
        return page as T;
      }
      throw new ReviewError(404, 'REVIEW_NOT_FOUND', '没有这个审片对象');
    },
    async post<T>(path: string, body: unknown): Promise<T> {
      if (route(path) !== `${P}/preparations`) throw new ReviewError(404, 'REVIEW_NOT_FOUND', '没有这个接口');
      if (o.storage === 'unavailable') throw new ReviewError(503, 'REVIEW_STORAGE_UNAVAILABLE', '审片存储未就绪');
      const request = body as PreparationRequest;
      if (request.expectedSourceRevision !== video.revision) throw new ReviewError(409, 'REVIEW_CONTENT_CHANGED', '视频记录已更新');
      const operationId = `op-${request.requestId.slice(0, 8)}`;
      src.ops.set(operationId, {readyAt: Date.now() + (request.includeFrameIndex ? o.timingDelayMs ?? 400 : o.prepareDelayMs ?? 250), frameIndex: request.includeFrameIndex, status: 'queued'});
      return {requestId: request.requestId, status: 'queued', operationId} as T;
    },
    async head(path: string) {
      settle();
      return route(path) === `${V()}/media` && o.mediaPinned !== false && o.storage !== 'unavailable';
    },
    /** 合成后端没有真正的 V/media：钉住时仍放现有受保护地址（同一个文件）。 */
    mediaUrl() { return video.mediaUrl; },
  };
}
