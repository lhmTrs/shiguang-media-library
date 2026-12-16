// 分镜导演台的前端适配层：导演台只从这里取数据。
// 流程照后端合同 v0.2 第 0 节：GET P/entry →（没有内容版本时）自动 POST P/preparations 第一步（只核内容身份）
// → 成功即读 V/workspace 和快照、显示原文 → 第二步单独请求帧表（includeFrameIndex=true）→ 读 V/timing、V/frames。
// 请求都经过 DeskTransport：现在只有合成样例后端（fixture.ts）；接真接口时实现一个真请求的传输层
// （带 X-Shiguang-Library-Id，媒体地址用 libraryId 查询参数），这里的流程和组件都不用改。
import {ReviewError, plannedSeconds, seconds, type DesignShotDto, type EntryDto, type FramesPage, type MappingDto, type NoteDto,
  type PreparationAccepted, type PreparationStatus, type SnapshotDto, type TimingDto, type WorkspaceDto} from './contract';
import {createFixtureTransport} from './fixture';
import type {RawTimeline} from './frame-model.mjs';
import type {DeskData, DeskNote, DeskSegment, DeskShot, DeskStatus, DeskText, DeskVideo, DirectorDeskApi} from './types';

/** 本机开关：localStorage 里设为 '1'（照后端第一批）或 'preview'（第二批预览）才用合成样例。不随代码默认打开。 */
export const FIXTURE_FLAG = 'shiguang.directorDesk.fixture';

export function fixtureMode(): 'batch1' | 'preview' | null {
  try { const value = localStorage.getItem(FIXTURE_FLAG); return value === 'preview' ? 'preview' : value === '1' ? 'batch1' : null; } catch { return null; }
}

/** 视频内容版本的本地近似：和生成视频页记播放位置同一组字段，只用来分开本地打点；权威内容版本是后端的 contentVersionId。 */
export function contentKeyOf(video: DeskVideo) { return JSON.stringify([video.bytes, video.durationMs, video.codec]); }

/** 请求合同路径的传输层。 */
export interface DeskTransport {
  get<T>(path: string, signal?: AbortSignal): Promise<T>;
  post<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T>;
  /** HEAD V/media：能钉住同一内容版本才 true。 */
  head(path: string, signal?: AbortSignal): Promise<boolean>;
  /** 浏览器直接导航用的媒体地址（真接口会带 libraryId 查询参数）。 */
  mediaUrl(path: string): string;
}

function baseStatus(video: DeskVideo): DeskStatus {
  return {storage: 'ready', identity: 'unverified', timing: 'not_requested', timingPrecision: null, timingRevision: null,
    media: {url: video.mediaUrl, pinned: false}, notes: 'not_implemented', notices: [], contentVersionId: null, preparationOperationId: null};
}
function emptyData(video: DeskVideo, source: DeskData['source'], status: DeskStatus): DeskData {
  return {source, status, videoId: video.id, contentKey: contentKeyOf(video), timeline: null, promptSplit: 'per-shot', wholePrompt: null,
    sharedConstraints: null, provenance: null, references: [], shots: [], segments: []};
}

function pendingData(video: DeskVideo): DeskData {
  return {...emptyData(video, 'pending-backend', baseStatus(video)),
    pendingReason: '后端还没有提供这条视频的当次分镜、实发提示词、实片切点和帧时间表。现在只能看实片和时间。'};
}

// ---- 合同回包 → 导演台显示用的数据 ----
const decoder = new TextDecoder();
function sliceBytes(full: string, ranges: {startByte: number; endByte: number}[]) {
  const bytes = new TextEncoder().encode(full);
  return ranges.map(r => decoder.decode(bytes.subarray(r.startByte, r.endByte))).join('\n');
}
function claim(snapshot: SnapshotDto, fieldPath: string) { return snapshot.evidence.claims.find(c => c.fieldPath === fieldPath); }
function textOf(snapshot: SnapshotDto, value: string | null, fieldPath: string, fallbackLabel: string): DeskText | null {
  if (value === null) return null;
  const c = claim(snapshot, fieldPath);
  return {text: value, version: c?.basisLabel || fallbackLabel, origin: snapshot.recordMode === 'manual_backfill' ? 'backfill' : 'snapshot', verified: c?.state === 'verified'};
}
const noteKind = {marker: 'note', observation: 'seen', judgment: 'cause'} as const;
function deskNote(note: NoteDto): DeskNote {
  return {id: note.id, author: note.author.displayName, authorKind: note.author.kind, kind: noteKind[note.kind], text: note.text,
    frame: note.capture.observedFrameIndex, time: seconds(note.capture.time), createdAt: new Date(note.createdAt).toISOString()};
}
function shotsFrom(snapshot: SnapshotDto, notes: NoteDto[]): {shots: DeskShot[]; split: DeskData['promptSplit']} {
  const sub = snapshot.submission, split = sub.state === 'available' && sub.segmentation.mode === 'verified_ranges' ? 'per-shot' : 'whole';
  return {split, shots: snapshot.designShots.map((shot: DesignShotDto) => {
    const ranges = sub.segmentation.shotRanges.find(r => r.shotId === shot.id)?.ranges || [];
    return {
      shotKey: shot.id, number: shot.shotNumber, title: shot.title, intent: shot.intent, plan: plannedSeconds(shot.plannedInClip),
      storyboard: textOf(snapshot, shot.original?.text ?? null, 'storyboardDocument', '当次分镜'),
      prompt: split === 'per-shot' && sub.fullText && ranges.length ? textOf(snapshot, sliceBytes(sub.fullText, ranges), 'submission.fullText', '当次提交') : null,
      notes: notes.filter(n => n.currentResolution.designShotIds.includes(shot.id)).map(deskNote),
    };
  })};
}
/** 段落：有映射用映射；第一批映射是空态，按快照里的片内计划给估算段（不猜镜，计划缺失的镜不进镜条）。 */
function segmentsFrom(snapshot: SnapshotDto, mapping: MappingDto): DeskSegment[] {
  const title = (ids: string[]) => ids.map(id => snapshot.designShots.find(s => s.id === id)?.title).filter(Boolean).join(' + ') || '额外镜';
  if (mapping.segments.length) return mapping.segments.map(seg => {
    const verified = seg.state === 'corrected' && !!seg.frameRange;
    const range = seg.range ? {startTime: seconds(seg.range.start), endTime: seconds(seg.range.endExclusive)} : null;
    return {key: seg.id, shotKeys: seg.designShotIds, label: title(seg.designShotIds), cutStatus: verified ? 'verified' : 'estimated',
      startFrame: seg.frameRange?.startFrame ?? null, endFrame: seg.frameRange?.endFrameExclusive ?? null, plan: range};
  });
  return snapshot.designShots.map(shot => ({shot, plan: plannedSeconds(shot.plannedInClip)}))
    .filter((x): x is {shot: DesignShotDto; plan: {startTime: number; endTime: number}} => !!x.plan)
    .sort((a, b) => a.plan.startTime - b.plan.startTime)
    .map(({shot, plan}) => ({key: `plan-${shot.id}`, shotKeys: [shot.id], label: shot.title || `镜 ${shot.shotNumber}`, cutStatus: 'estimated' as const, plan}));
}
async function timelineFrom(transport: DeskTransport, V: string, timing: TimingDto, signal: AbortSignal): Promise<RawTimeline | null> {
  if (timing.state !== 'ready' || timing.precision !== 'frame_index_verified' || !timing.totalFrames) return null;
  if (timing.frameRateMode === 'cfr' && timing.nominalFrameRate) {
    const num = Number(timing.nominalFrameRate.num), den = Number(timing.nominalFrameRate.den);
    if (!Number.isInteger(num) || !Number.isInteger(den)) return null;
    return {mode: 'cfr', verified: true, fpsNum: num, fpsDen: den, frameCount: timing.totalFrames, startTime: 0};
  }
  if (timing.frameRateMode !== 'vfr' || !timing.frameIndexAvailable || !timing.videoEnd) return null;
  // 变帧率：逐帧表分页取齐（每页最多 1000），不用平均帧率。
  const frameTimes: number[] = [];
  for (let offset = 0; offset < timing.totalFrames;) {
    const page = await transport.get<FramesPage>(`${V}/frames?timingRevision=${encodeURIComponent(timing.timingRevision || '')}&offset=${offset}&limit=1000`, signal);
    if (!page.items.length) return null;
    for (const item of page.items) frameTimes[item.frameIndex] = seconds(item.start);
    offset += page.items.length;
  }
  return {mode: 'vfr', verified: true, frameTimes, endTime: seconds(timing.videoEnd)};
}

const sleep = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  const id = setTimeout(resolve, ms); signal.addEventListener('abort', () => { clearTimeout(id); reject(new DOMException('aborted', 'AbortError')); }, {once: true});
});

/** 合同流程本体。transport 换成真请求就接上真后端。 */
export async function openWithTransport(transport: DeskTransport, source: DeskData['source'], video: DeskVideo, onData: (data: DeskData) => void, signal: AbortSignal, pollMs = 800) {
  const P = `/api/director-review/projects/${encodeURIComponent(video.projectId)}/videos/${encodeURIComponent(video.id)}`;
  let data = emptyData(video, source, baseStatus(video));
  const emit = (patch: Partial<DeskData>, status: Partial<DeskStatus> = {}) => {
    data = {...data, ...patch, status: {...data.status, ...status}};
    if (!signal.aborted) onData(data);
  };
  const storageDown = (e: unknown) => e instanceof ReviewError && e.code === 'REVIEW_STORAGE_UNAVAILABLE';
  const fail = (e: unknown, status: Partial<DeskStatus>) => {
    if (signal.aborted) return;
    if (storageDown(e)) emit({}, {storage: 'unavailable', message: '审片存储未就绪'});
    else emit({}, {...status, message: e instanceof Error ? e.message : String(e)});
  };
  const poll = async (operationId: string) => {
    for (;;) {
      const state = await transport.get<PreparationStatus>(`${P}/preparations/${encodeURIComponent(operationId)}`, signal);
      if (state.status === 'succeeded' || state.status === 'failed' || state.status === 'unknown') return state;
      await sleep(pollMs, signal);
    }
  };

  let entry: EntryDto;
  try { entry = await transport.get<EntryDto>(`${P}/entry`, signal); }
  catch (e) { return fail(e, {identity: 'failed'}); }
  if (entry.contentIdentityState === 'changed') return emit({}, {identity: 'changed'});

  let versionId = entry.currentContentVersionId;
  // 已有内容版本：先问能否钉住同一版本的媒体，再开始播放（播放中途不换地址，免得重新加载）。
  if (versionId) {
    const V = `${P}/versions/${encodeURIComponent(versionId)}`;
    const pinned = await transport.head(`${V}/media`, signal).catch(() => false);
    emit({}, {identity: 'verified', contentVersionId: versionId, media: pinned ? {url: transport.mediaUrl(`${V}/media`), pinned: true} : data.status.media});
  } else {
    // 第一次进来：先用现有地址播放（标明不是钉住的历史版本），同时自动做第一步准备。
    emit({}, {identity: 'preparing'});
    try {
      let operationId = entry.operationId;
      if (!operationId) {
        const accepted = await transport.post<PreparationAccepted>(`${P}/preparations`, {requestId: crypto.randomUUID(), expectedSourceRevision: entry.sourceRevision, expectedContentVersionId: null, includeFrameIndex: false}, signal);
        operationId = accepted.operationId;
      }
      emit({}, {preparationOperationId: operationId});
      const done = await poll(operationId);
      if (done.status !== 'succeeded' || !done.contentVersionId) return emit({}, {identity: 'failed', message: done.error?.message || '内容身份核对没有完成'});
      versionId = done.contentVersionId;
      emit({}, {identity: 'verified', contentVersionId: versionId});
    } catch (e) { return fail(e, {identity: 'failed'}); }
  }

  const V = `${P}/versions/${encodeURIComponent(versionId!)}`;
  let workspace: WorkspaceDto, snapshot: SnapshotDto | null = null;
  try {
    workspace = await transport.get<WorkspaceDto>(`${V}/workspace?timeTicks=0&timeBaseNum=1&timeBaseDen=1`, signal);
    if (workspace.snapshotSummary) snapshot = await transport.get<SnapshotDto>(`${V}/snapshots/${encodeURIComponent(workspace.snapshotSummary.id)}`, signal);
  } catch (e) { return fail(e, {}); }
  const notes = workspace.notes.state === 'ready' ? workspace.notes.current.items : [];
  if (snapshot) {
    const {shots, split} = shotsFrom(snapshot, notes);
    const shared = snapshot.submission.fullText && snapshot.submission.segmentation.globalRanges.length ? sliceBytes(snapshot.submission.fullText, snapshot.submission.segmentation.globalRanges) : null;
    emit({
      shots, segments: segmentsFrom(snapshot, workspace.mapping), promptSplit: split,
      wholePrompt: split === 'whole' ? textOf(snapshot, snapshot.submission.fullText, 'submission.fullText', '当次提交') : null,
      sharedConstraints: textOf(snapshot, shared, 'submission.fullText', '当次提交'),
      provenance: {verifiedBy: snapshot.evidence.verifier.displayName, verifiedAt: snapshot.evidence.verifiedAt ? new Date(snapshot.evidence.verifiedAt).toISOString() : ''},
      references: snapshot.references.items.slice().sort((a, b) => a.order - b.order)
        .map(r => ({order: r.order, role: r.role, label: r.originalLabel, availability: r.availability, previewUrl: r.availability === 'available' ? r.previewUrl : null})),
    }, {notes: workspace.notes.state, notices: workspace.notices.map(n => n.message)});
  } else emit({}, {notes: workspace.notes.state, notices: workspace.notices.map(n => n.message)});

  // 第二步：帧表。原文已经显示，这一步慢也不挡对读。
  try {
    let timing = workspace.timing;
    if (timing.state !== 'ready') {
      emit({}, {timing: 'pending'});
      const accepted = await transport.post<PreparationAccepted>(`${P}/preparations`, {requestId: crypto.randomUUID(), expectedSourceRevision: entry.sourceRevision, expectedContentVersionId: versionId, includeFrameIndex: true}, signal);
      const done = await poll(accepted.operationId);
      if (done.status !== 'succeeded') return emit({}, {timing: 'unavailable', message: done.error?.message});
      timing = await transport.get<TimingDto>(`${V}/timing`, signal);
    }
    const timeline = await timelineFrom(transport, V, timing, signal);
    emit({timeline}, {timing: timing.state === 'ready' ? 'ready' : 'unavailable', timingPrecision: timing.precision, timingRevision: timing.timingRevision});
  } catch (e) { fail(e, {timing: 'unavailable'}); }
}

export function createDirectorDeskApi(): DirectorDeskApi {
  const mode = fixtureMode();
  if (mode) return {source: 'fixture', open: (video, onData, signal) => openWithTransport(createFixtureTransport(video, mode), 'fixture', video, onData, signal, 50)};
  return {source: 'pending-backend', async open(video, onData) { onData(pendingData(video)); }};
}
