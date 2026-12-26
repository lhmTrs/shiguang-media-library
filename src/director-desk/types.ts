// 分镜导演台组件使用的显示数据。后端合同 v0.2 的回包形状在 contract.ts，由 desk-adapter.mjs 换算成这里的形态；
// 以后 Codex 在 shared/ 给出正式类型，也只改 contract.ts 和适配层，组件不动。
import type {Time} from './contract';
import type {RawSegment, RawTimeline} from './frame-model.mjs';

/** 数据从哪里来。界面据此如实提示，不把合成数据或“未接通”冒充成真实留存。 */
export type DeskSource = 'fixture' | 'pending-backend' | 'api';

/** 一段当次原文。null 表示缺稿，界面标“缺”，不拿最新版或摘要代替；text 可以是空串（原文为空，和缺稿不同）。 */
export type DeskText = {
  text: string;
  /** 依据标签（evidence.claims 的 basisLabel）；没有时是“当次分镜／当次提交”。 */
  version: string;
  /** snapshot：提交时留存；backfill：事后补录。 */
  origin: 'snapshot' | 'backfill';
  /** 这一侧的出处是否核实过。 */
  verified: boolean;
};

export type DeskNoteKind = 'seen' | 'cause' | 'note';
export type DeskNote = {
  id: string;
  author: string;
  /** 合同 v0.2 署名：user 是人，agent 是 AI 执行者；按 kind 分，不靠名字猜。 */
  authorKind: 'user' | 'agent';
  /** seen：实际所见；cause：原因推测；note：批注（原话可以为空）。 */
  kind: DeskNoteKind;
  text: string;
  /** 当前归属的设计镜（一条意见可能关联多镜）。 */
  shotKeys: string[];
  frame: number | null;
  time: number;
  createdAt: string;
};

/** 设计镜（原分镜里的一镜），用快照内稳定标识 shotKey 对应。 */
export type DeskShot = {
  shotKey: string;
  number: string;
  title: string | null;
  intent: string | null;
  /** 片内计划时段（秒，片内时间，不是全片累计时间）。 */
  plan: {startTime: number; endTime: number} | null;
  storyboard: DeskText | null;
  prompt: DeskText | null;
  cameraMaps: DeskImage[];
  notes: DeskNote[];
};

/** 实片段落：一段实际画面，对应零到多个设计镜（漏镜、合镜、拆镜、额外镜）。 */
export type DeskSegment = RawSegment & {
  shotKeys: string[];
  label: string;
};

/** 参考图或机位图。只有 available 且带后端给的 previewUrl 才尝试显示；取图失败时显示读不到，不换最新版。 */
export type DeskImage = {key: string; order: number | null; role: string; label: string; availability: 'available' | 'missing' | 'mismatch'; previewUrl: string | null; sha256?: string | null};
/** 旧快照仅在 evidence.claims 中留有 references.N 记录时的降级提示（只读展示，不伪造图源）。 */
export type ReferenceClaimHint = {order: number; label: string; sha256: string | null; state: string};

/** 只看片的原因（勘误第 4、5、19、20 条）。 */
export type WatchReason = 'content-changed' | 'source-replaced' | 'media-unverified' | 'preparation-timeout' | 'preparation-failed'
  | 'storage' | 'maintenance' | 'library-changed' | 'session' | 'forbidden' | 'not-found' | 'network' | 'server' | 'busy';

export type DeskStatus = {
  /** checking：正在核对内容身份；ready：原文已就位（仍要等导演台确认播放的就是这一版）；watch-only：只看片。 */
  phase: 'checking' | 'ready' | 'watch-only';
  reason: WatchReason | null;
  message: string;
  /** 这一内容版本的媒体地址（V/media HEAD 成功）。对照、逐帧和版本归属还要等它实际播放成功。 */
  versionMedia: {url: string; contentVersionId: string} | null;
  timing: 'not_requested' | 'pending' | 'ready' | 'failed' | 'unverified' | 'timeout';
  timingPrecision: 'frame_index_verified' | 'time_only' | 'estimated' | null;
  timingReason: string | null;
  timingRevision: string | null;
  notes: 'not_implemented' | 'ready';
  /** 后端 notices 代码换成的短文案。 */
  notices: string[];
  snapshot: 'unknown' | 'available' | 'missing';
  contentVersionId: string | null;
  preparationOperationId: string | null;
  preparationRequestId: string | null;
  /** 入口给的源修订（准备请求用它）。 */
  sourceRevision: number;
  errorStatus?: number;
  errorCode?: string;
  errorResource?: string | null;
};

export type DeskData = {
  client?: import('./reviewClient').ReviewClient;
  review?: {blind?:import('./contract').BlindStatus;snapshot:import('./contract').SnapshotDto|null;mapping:import('./contract').MappingDto};
  source: DeskSource;
  pendingReason?: string;
  status: DeskStatus;
  videoId: string;
  contentKey: string;
  /** 帧时间轴。null：帧未核准，只显示时间。 */
  timeline: RawTimeline | null;
  /** 提示词是否能按镜拆分；不能时显示整份实际提交并说明原因。 */
  promptSplit: 'per-shot' | 'whole';
  /** 不能按镜拆分的原因：unsegmented（提交时就没分镜）或范围无效（越界、重叠、切在字符中间）。 */
  segmentationIssue: string | null;
  /** 整份实际提交（有就给，缺镜时可查看同版全文）。 */
  wholePrompt: DeskText | null;
  /** 整份分镜稿（无唯一镜时显示）。 */
  storyboardDocument: DeskText | null;
  sharedConstraints: DeskText | null;
  provenance: {verifiedBy: string; verifiedAt: string} | null;
  references: DeskImage[];
  referenceClaims?: Record<number, ReferenceClaimHint>;
  shots: DeskShot[];
  segments: DeskSegment[];
};

export type DeskVideo = {
  id: string; projectId: string; name: string; mediaUrl: string; thumbnailUrl?: string | null;
  revision: number; durationMs: number; bytes: number; codec: string; status: string; supported: boolean;
};

export interface DirectorDeskApi {
  readonly source: DeskSource;
  /**
   * 打开一条视频：按合同 v0.2 走入口 → 自动准备（第一步内容身份，第二步帧表）→ 读工作区。
   * 每前进一步就用 onData 交一份完整的 DeskData；signal 中止后不再回调。
   * 只读：除了合同允许的“准备”请求，不写任何东西；绝不写正式分镜、提示词、采用关系或剪辑片段。
   */
  open(video: DeskVideo, onData: (data: DeskData) => void, signal: AbortSignal, options?: {initialTime?: number; retryTiming?: boolean}): Promise<void>;
}

/**
 * 本地打点（第一批后端没有笔记写入口：只存本机、标“未保存”）。
 * 按库、项目、源和内容版本证据分桶（勘误第 17 条）；字段照第二批补存要求留齐。
 */
export type ReviewMark = {
  id: string;
  clientNoteId: string;
  libraryId: string | null;
  projectId: string;
  sourceId: string;
  /** 按键时实际加载的源修订。 */
  sourceRevision: number;
  /** 按键时刻（秒，显示用）。 */
  time: number;
  /** 按键时刻的有理数：{ticks: round(秒×10⁶), timeBase: 1/1000000}。 */
  captureTime: Time;
  /** 帧证据：只有播放的确是这一内容版本、帧表核准且读到实际呈现帧时才有，否则 null + unknown。 */
  observedFrameIndex: number | null;
  frameObservation: 'presented' | 'unknown';
  /** 只有导演台确认播放的就是这一内容版本时才记；否则 null，这条点是“待核”。 */
  contentVersionId: string | null;
  timingRevision: string | null;
  preparationOperationId: string | null;
  /** 内容证据之外的本地提示（字节数、时长、编码），只用来提示，不能证明内容相同。 */
  localHint: string;
  author: {kind: 'user'};
  createdAt: number;
  snapshotId?:string|null;mappingId?:string|null;
  saved: false;
};
