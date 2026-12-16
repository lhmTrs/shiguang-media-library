// 分镜导演台组件使用的显示数据。后端合同 v0.2 的回包形状在 contract.ts，由 directorDeskApi.ts 换算成这里的形态；
// 以后 Codex 在 shared/ 给出正式类型，也只改 contract.ts 和适配层，组件不动。
import type {RawSegment, RawTimeline} from './frame-model.mjs';

/** 数据从哪里来。界面据此如实提示，不把合成数据或“未接通”冒充成真实留存。 */
export type DeskSource = 'fixture' | 'pending-backend' | 'api';

/** 一段当次原文。null 表示缺稿，界面标“缺”，不拿最新版或摘要代替。 */
export type DeskText = {
  text: string;
  /** 版本标签，如“分镜 v0.3”“提示词 v2.2”。 */
  version: string;
  /** snapshot：提交时留存；backfill：事后补录（已核实）。 */
  origin: 'snapshot' | 'backfill';
  /** 未核实的材料要标明。 */
  verified: boolean;
};

export type DeskNoteKind = 'seen' | 'cause' | 'note';
export type DeskNote = {
  id: string;
  author: string;
  /** 合同 v0.2 署名：user 是人，agent 是 AI 执行者，界面分开标。 */
  authorKind: 'user' | 'agent';
  /** seen：实际所见；cause：原因推测；note：批注。 */
  kind: DeskNoteKind;
  text: string;
  /** 记在片内哪一帧（核准过才有）或哪一时刻。 */
  frame?: number | null;
  time?: number | null;
  createdAt: string;
};

/** 设计镜（原分镜里的一镜），用稳定标识 shotKey 对应。 */
export type DeskShot = {
  shotKey: string;
  /** 镜号，原样显示，如“7”。 */
  number: string;
  /** 原稿已有的标题或简称；没有为 null，不补写。 */
  title: string | null;
  /** 原稿已有的意图；没有为 null，不补写。 */
  intent: string | null;
  /** 片内计划时段（秒，片内时间，不是全片累计时间）。 */
  plan: {startTime: number; endTime: number} | null;
  storyboard: DeskText | null;
  prompt: DeskText | null;
  notes: DeskNote[];
};

/** 实片段落：一段实际画面，对应零到多个设计镜（漏镜、合镜、拆镜、额外镜）。 */
export type DeskSegment = RawSegment & {
  /** 对应的设计镜；额外镜为空数组。 */
  shotKeys: string[];
  /** 镜条上显示的简称。 */
  label: string;
};

/** 一张参考图（按当次顺序）。只有 available 且带 previewUrl 才显示图，否则显示缺失或不符。 */
export type DeskImage = {order: number; role: string; label: string; availability: 'available' | 'missing' | 'mismatch'; previewUrl: string | null};

/** 进入导演台的各步状态（合同 v0.2 第 0 节）：原文不等帧表。 */
export type DeskStatus = {
  /** 审片存储是否可用；REVIEW_STORAGE_UNAVAILABLE 时视频照常播，原文区显示“审片存储未就绪”。 */
  storage: 'ready' | 'unavailable';
  /** 内容身份：unverified/preparing 时原文区显示“正在核对”；changed 时“待核”，不自动换片。 */
  identity: 'unverified' | 'preparing' | 'verified' | 'changed' | 'failed';
  /** 帧表（第二步）：pending 时只显示时间；ready 但精度不到帧时也只显示时间。 */
  timing: 'not_requested' | 'pending' | 'ready' | 'unavailable';
  timingPrecision: 'frame_index_verified' | 'time_only' | 'estimated' | null;
  timingRevision: string | null;
  /** 播放地址：pinned=true 是钉住这个内容版本的 V/media；false 是现有地址，不是历史版本。 */
  media: {url: string; pinned: boolean};
  /** 意见：第一批后端是 not_implemented，界面不当成“没有意见”。 */
  notes: 'not_implemented' | 'ready';
  /** 合同里的 notice（补录或重探测后尚未校正映射等）。 */
  notices: string[];
  /** 当次资料内容版本和准备操作，打点以后补存要用。 */
  contentVersionId: string | null;
  preparationOperationId: string | null;
  message?: string;
};

export type DeskData = {
  source: DeskSource;
  /** source 为 pending-backend 时说明缺什么。 */
  pendingReason?: string;
  status: DeskStatus;
  videoId: string;
  /** 视频内容版本：内容变化后旧批注要隔离。 */
  contentKey: string;
  /** 帧时间表：后端用 ffprobe 取帧率和逐帧时间。null 表示未核准，只显示时间并标“估算”。 */
  timeline: RawTimeline | null;
  /** 提示词是否能按镜拆分；不能时显示整份实际提交并说明未分镜。 */
  promptSplit: 'per-shot' | 'whole';
  wholePrompt: DeskText | null;
  /** 全片共用约束（保留查看入口）。 */
  sharedConstraints: DeskText | null;
  /** 当次资料由谁、何时核实。 */
  provenance: {verifiedBy: string; verifiedAt: string} | null;
  /** 参考图，按当次顺序。 */
  references: DeskImage[];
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
   * 只读：除了合同允许的“准备”请求（只登记审片域身份和时间缓存），不写任何东西；
   * 绝不写正式分镜、提示词、采用关系或剪辑片段。
   */
  open(video: DeskVideo, onData: (data: DeskData) => void, signal: AbortSignal): Promise<void>;
}

/**
 * 本地打点（合同 v0.2：第一批后端没有笔记写入口，按键只存本地并标“未保存”）。
 * 字段照第二批补存要求留齐：clientNoteId、库/项目/源身份和源修订、按键时刻、帧证据。
 */
export type ReviewMark = {
  id: string;
  clientNoteId: string;
  libraryId: string | null;
  projectId: string;
  sourceId: string;
  sourceRevision: number;
  /** 按键时刻（秒，显示用）；补存时换成微秒 Time。 */
  time: number;
  /** 帧证据：只有帧表核准且播放器读到实际呈现帧时才有，否则 null + unknown。 */
  observedFrameIndex: number | null;
  frameObservation: 'presented' | 'unknown';
  contentVersionId: string | null;
  timingRevision: string | null;
  preparationOperationId: string | null;
  author: {kind: 'user'};
  createdAt: number;
  /** 第一批永远是 local（未保存）。 */
  saved: false;
};
