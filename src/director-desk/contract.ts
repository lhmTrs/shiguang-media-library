// 后端接口合同 v0.2（云端后端 2026-12-16 13:47）在前端的镜像：只照第 0 节和各节的大结构写，字段名跟合同走。
// 正式类型以后由 Codex 放在 shared/，到时把这里换成从 shared/ 引入，转换逻辑在 directorDeskApi.ts。
// 标“前端假设”的地方合同没有写死，接真接口时先核对。

/** 有理数：分子分母都是十进制字符串。 */
export type Ratio = {num: string; den: string};
/** 时间：ticks × timeBase 秒。权威坐标，不用浮点秒。 */
export type Time = {ticks: string; timeBase: Ratio};

export type Actor = {kind: 'user' | 'agent'; actorId: string; displayName: string};

/** GET P/entry */
export type EntryDto = {
  sourceRevision: number;
  contentIdentityState: 'unverified' | 'preparing' | 'verified' | 'changed';
  currentContentVersionId: string | null;
  operationId: string | null;
  previewAvailable: boolean;
};

/** POST P/preparations 的请求和 202 回执；GET P/preparations/:operationId 的状态。 */
export type PreparationRequest = {requestId: string; expectedSourceRevision: number; expectedContentVersionId: string | null; includeFrameIndex: boolean};
export type PreparationAccepted = {requestId: string; status: 'queued'; operationId: string};
export type PreparationStatus = {
  status: 'queued' | 'running' | 'succeeded' | 'failed' | 'unknown';
  contentVersionId: string | null; timingRevision: string | null;
  error: null | {code: string; message: string};
};

/** GET V/timing */
export type TimingDto = {
  state: 'not_prepared' | 'pending' | 'ready' | 'unverified' | 'failed';
  timingRevision: string | null;
  precision: 'frame_index_verified' | 'time_only' | 'estimated';
  frameRateMode: 'cfr' | 'vfr' | 'unknown';
  nominalFrameRate: Ratio | null; averageFrameRate: Ratio | null;
  totalFrames: number | null;
  videoEnd: Time | null; containerEnd: Time | null;
  frameIndexAvailable: boolean;
  reasonCode: string | null;
};

/** GET V/frames?timingRevision&offset&limit */
export type FramesPage = {timingRevision: string; total: number; offset: number; limit: number;
  items: {frameIndex: number; start: Time; endExclusive: Time; originalPts: string; keyFrame: boolean}[]};

export type TextBlock = {text: string | null; sha256: string | null; state: 'available' | 'missing'};
export type PlannedRange = {start: string; end: string; timeBase: Ratio};
export type ImageRef = {
  order: number; role: 'reference' | 'first_frame' | 'last_frame';
  assetId: string; assetVersionId: string; sha256: string; originalLabel: string;
  availability: 'available' | 'missing' | 'mismatch';
  /** 只用后端返回的地址，不自己拼 …/images/:refKey。 */
  previewUrl: string | null;
};
export type DesignShotDto = {
  id: string;
  /** 旧分镜 ID 可能是 s-… 字符串，不一定是 UUID。 */
  formalShotId: string | null;
  shotNumber: string; title: string | null; intent: string | null;
  original: {text: string; sha256: string} | null;
  plannedInSource: PlannedRange | null; plannedInClip: PlannedRange | null;
  cameraMapRefs: ImageRef[];
};
export type ByteRange = {startByte: number; endByte: number};
export type SnapshotDto = {
  id: string; schemaVersion: 1;
  recordMode: 'manual_backfill' | 'captured_at_submission';
  designShots: DesignShotDto[];
  storyboardDocument: TextBlock;
  wholeClipIntent: string | null;
  submission: {fullText: string | null; sha256: string | null; state: 'available' | 'missing'; segmentation: {mode: 'verified_ranges' | 'unsegmented'; globalRanges: ByteRange[]; shotRanges: {shotId: string; ranges: ByteRange[]}[]}};
  references: {orderVersion: string; manifestSha256: string; items: ImageRef[]};
  evidence: {origin: 'manual_backfill' | 'provider_receipt'; verifier: Actor; verifiedAt: number | null;
    claims: {fieldPath: string; state: 'verified' | 'unverified' | 'missing'; basisLabel: string}[]};
  createdBy: Actor; createdAt: number;
};
export type SnapshotSummary = {id: string; revision: number; createdAt: number; createdBy: Actor;
  recordMode: SnapshotDto['recordMode']; verificationState: 'verified' | 'unverified'; sha256: string};

export type SegmentDto = {
  id: string; range: {start: Time; endExclusive: Time} | null;
  frameRange: {startFrame: number; endFrameExclusive: number} | null;
  designShotIds: string[]; state: 'uncorrected' | 'estimated' | 'corrected';
  basis: 'clip_plan' | 'manual_observation'; note: string; author: Actor; createdAt: number;
};
export type MappingDto = {id: string | null; revision: number; snapshotId: string | null; timingRevision: string | null; segments: SegmentDto[]; shotCoverage: unknown[]};

export type NoteDto = {
  id: string; clientNoteId: string; kind: 'marker' | 'observation' | 'judgment'; text: string;
  category: null | 'storyboard' | 'prompt' | 'generation' | 'unclear';
  author: Actor; createdAt: number;
  capture: {time: Time; observedFrameIndex: number | null};
  currentResolution: {designShotIds: string[]};
};
export type NotesBlock = {
  state: 'not_implemented' | 'ready';
  current: {items: NoteDto[]; total: number; complete: boolean; nextOffset?: number};
  remaining: {total: number; offset: number; limit: number};
};

/** GET V/workspace。currentContext 的细节合同没写死，前端只读 state 和 snapshotId（前端假设）。 */
export type WorkspaceDto = {
  contentVersion: {id: string; sha256: string};
  snapshotSummary: SnapshotSummary | null;
  timing: TimingDto;
  mapping: MappingDto;
  currentContext: null | {state: string; snapshotId: string | null; designShotIds: string[]};
  notes: NotesBlock;
  notices: {code: string; message: string}[];
};

/** 第一批固定空态（合同第 0 节）。 */
export const EMPTY_MAPPING: MappingDto = {id: null, revision: 0, snapshotId: null, timingRevision: null, segments: [], shotCoverage: []};
export const NOTES_NOT_IMPLEMENTED: NotesBlock = {state: 'not_implemented', current: {items: [], total: 0, complete: true}, remaining: {total: 0, offset: 0, limit: 100}};

/** 统一错误体里的 code（只列前端要分支处理的）。 */
export type ReviewErrorCode = 'REVIEW_STORAGE_UNAVAILABLE' | 'REVIEW_CONTENT_CHANGED' | 'REVIEW_CONTENT_UNVERIFIED' | 'REVIEW_LIBRARY_CHANGED' | 'REVIEW_FRAME_INDEX_UNAVAILABLE' | 'REVIEW_MEDIA_UNAVAILABLE' | string;
export class ReviewError extends Error {
  constructor(readonly status: number, readonly code: ReviewErrorCode, message: string) { super(message); }
}

/** 有理数时间 → 秒（只用于显示和交给播放器；权威值仍是 Time）。 */
export function seconds(time: Time | null | undefined): number {
  if (!time) return NaN;
  const ticks = Number(time.ticks), num = Number(time.timeBase.num), den = Number(time.timeBase.den);
  return Number.isFinite(ticks) && num > 0 && den > 0 ? ticks * num / den : NaN;
}
export function plannedSeconds(range: PlannedRange | null): {startTime: number; endTime: number} | null {
  if (!range) return null;
  const startTime = seconds({ticks: range.start, timeBase: range.timeBase}), endTime = seconds({ticks: range.end, timeBase: range.timeBase});
  return Number.isFinite(startTime) && Number.isFinite(endTime) && endTime > startTime ? {startTime, endTime} : null;
}
/** 秒 → 微秒精度的 Time（本地打点用；按键时刻来自画面时间戳，微秒精度足够）。 */
export function microTime(value: number): Time {
  return {ticks: String(Math.max(0, Math.round(value * 1e6))), timeBase: {num: '1', den: '1000000'}};
}
