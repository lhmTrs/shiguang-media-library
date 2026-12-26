// 后端接口合同 v0.2（云端后端 2026-12-16 13:47）在前端的镜像，按 2026-12-16 15:34「20 条勘误」改成冻结后端的真实回包形状。
// 正式类型以后由 Codex 放在 shared/director-review.d.mts，到时把这里换成从 shared/ 引入；转换逻辑在 desk-adapter.mjs。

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
/** GET P/requests/:requestId?operation=prepare：202 丢失或轮询超时后按原请求查回执（勘误第 1 条）。 */
export type RequestReceipt = {operation: string; requestId: string; receipt: PreparationAccepted; recordedAt: number};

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

/** 文本块：缺稿是 {state:"missing",text:null,sha256:null}；available 时 text 可以是空串（和缺稿不同）。 */
export type ReviewText = {state: 'available'; text: string; sha256: string} | {state: 'missing'; text: null; sha256: null};
export type TextBlock = {text: string | null; sha256: string | null; state: 'available' | 'missing'};
export type PlannedRange = {start: string; end: string; timeBase: Ratio};
/** 机位图引用：没有 order/role，originalLabel 可为 null。只用后端返回的 previewUrl，不自己拼 …/images/:refKey。 */
export type CameraMapRef = {
  assetId: string; assetVersionId: string; sha256: string; originalLabel: string | null;
  availability: 'available' | 'missing' | 'mismatch';
  previewUrl: string | null;
};
/** 参考图：比机位图多 order（从 1 连续）和 role。 */
export type ImageRef = (CameraMapRef | (Omit<CameraMapRef,'assetId'|'assetVersionId'> &
  {source:'hosted';mediaAssetId:string})) & {order: number; role: 'reference' | 'first_frame' | 'last_frame'};
export type DesignShotDto = {
  id: string;
  /** 旧分镜 ID 可能是 s-… 字符串，不一定是 UUID。 */
  formalShotId: string | null;
  shotNumber: string; title: string | null; intent: string | null;
  original: ReviewText;
  plannedInSource: PlannedRange | null; plannedInClip: PlannedRange | null;
  cameraMapRefs: CameraMapRef[];
};
export type ByteRange = {startByte: number; endByte: number};
export type SnapshotDto = {
  id: string; revision:number; schemaVersion: 1;
  recordMode: 'manual_backfill' | 'captured_at_submission';
  designShots: DesignShotDto[];
  storyboardDocument: TextBlock;
  wholeClipIntent: string | null;
  submission: {fullText: string | null; sha256: string | null; state: 'available' | 'missing'; segmentation: {mode: 'verified_ranges' | 'unsegmented'; globalRanges: ByteRange[]; shotRanges: {shotId: string; ranges: ByteRange[]}[]}};
  references: {orderVersion: string; manifestSha256: string; items: ImageRef[]};
  evidence: {origin: 'manual_backfill' | 'provider_receipt'; verifier: Actor; verifiedAt: number | null;
    claims: {fieldPath: string; state: 'verified' | 'unverified' | 'missing'; basisLabel: string | null; basisSha256?: string | null}[]};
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
export type MappingDto = {id: string | null; revision: number; snapshotId: string | null; timingRevision: string | null; segments: SegmentDto[]; shotCoverage: {status:string;designShotId:string}[]};

export type BlindStatus = {
  state:'idle'|'collecting'|'incomplete'|'released';
  participants?:{name:string;submitted:boolean}[];
  stopReason?:string|null;followCount?:number;
};
export type NoteDto = {
  blind?:{stage:'first'|'follow';reason:string|null};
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

/** workspace 的当前上下文：总是对象；没有唯一镜时 shot 为 null。快照 ID 从 snapshotSummary.id 取。 */
export type CurrentContext = {
  shot: DesignShotDto | null;
  originalText: ReviewText | null;
  submission: {mode: 'verified_ranges' | 'unsegmented'; shotText: string | null; fullText: string | null; globalText: string[]};
  cameraMaps: CameraMapRef[];
  references: ImageRef[];
  evidence: SnapshotDto['evidence'] | null;
  resolution: 'estimated' | 'ambiguous' | 'unmapped';
};
/** GET V/workspace。notices 是字符串代码数组（REVIEW_SNAPSHOT_MISSING 等）。 */
export type WorkspaceDto = {
  blind?:BlindStatus;
  contentVersion: {id: string; sha256: string};
  snapshotSummary: SnapshotSummary | null;
  timing: TimingDto;
  mapping: MappingDto;
  currentContext: CurrentContext;
  notes: NotesBlock;
  notices: string[];
};

/** 第一批固定空态（合同第 0 节）。 */
export const EMPTY_MAPPING: MappingDto = {id: null, revision: 0, snapshotId: null, timingRevision: null, segments: [], shotCoverage: []};
export const NOTES_NOT_IMPLEMENTED: NotesBlock = {state: 'not_implemented', current: {items: [], total: 0, complete: true}, remaining: {total: 0, offset: 0, limit: 100}};

/** 统一错误体：{code,message,error,requestId?,details?}。前端保留 HTTP 状态、code、message 和失败的资源（勘误第 19、20 条）。 */
export type ReviewErrorBody = {code: string; message: string; error?: string; requestId?: string; details?: unknown};
