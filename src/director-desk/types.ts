// 分镜导演台前端适配层的类型。后端合同还没出：这里是前端自定义的过渡形态，
// 以后由 Codex 在 shared/ 给出正式类型后，只改 directorDeskApi.ts 把响应换算成这里的形态。
import type {RawSegment, RawTimeline} from './frame-model.mjs';

/** 数据从哪里来。界面据此如实提示，不把合成数据或“未接通”冒充成真实留存。 */
export type DeskSource = 'fixture' | 'pending-backend';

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

export type DeskData = {
  source: DeskSource;
  /** source 为 pending-backend 时说明缺什么。 */
  pendingReason?: string;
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
  shots: DeskShot[];
  segments: DeskSegment[];
};

export type DeskVideo = {
  id: string; projectId: string; name: string; mediaUrl: string; thumbnailUrl?: string | null;
  revision: number; durationMs: number; bytes: number; codec: string; status: string; supported: boolean;
};

export interface DirectorDeskApi {
  readonly source: DeskSource;
  /** 只读：审片绝不写正式分镜、提示词、采用关系或剪辑片段。 */
  load(video: DeskVideo, signal?: AbortSignal): Promise<DeskData>;
}

/** 打点：普通预览按 M 记下的时刻。首版只存在本机内存/会话里，不写后端。 */
export type ReviewMark = {id: string; time: number; createdAt: number};
