// 分镜导演台的前端适配层：导演台只从这里取数据。
// 后端合同（当次原文快照、实片段落、ffprobe 帧时间表）还没出，这一批只有两种来源：
//   1. 合成样例（fixture）：本机打开开关后才用，界面明确标“合成样例数据”；
//   2. 未接通（pending-backend）：默认。只放实片和时间，原文、切点、帧时间表全部标缺。
// 接真接口时只改这个文件：把后端响应换算成 types.ts 的 DeskData，组件不动。
import {builtInFixture} from './fixture';
import type {DeskData, DeskVideo, DirectorDeskApi} from './types';

/** 本机开关：localStorage 里设为 '1' 才用合成样例。不随代码默认打开。 */
export const FIXTURE_FLAG = 'shiguang.directorDesk.fixture';

declare global {
  interface Window { __shiguangDirectorDeskFixture?: Partial<DeskData> }
}

export function fixtureEnabled() {
  try { return localStorage.getItem(FIXTURE_FLAG) === '1'; } catch { return false; }
}

/** 视频内容版本：和生成视频页记住播放位置用的同一组字段，内容一变旧位置和批注就不沿用。 */
export function contentKeyOf(video: DeskVideo) { return JSON.stringify([video.bytes, video.durationMs, video.codec]); }

function pendingData(video: DeskVideo): DeskData {
  return {
    source: 'pending-backend', videoId: video.id, contentKey: contentKeyOf(video),
    pendingReason: '后端还没有提供这条视频的当次分镜、实发提示词、实片切点和帧时间表。现在只能看实片和时间。',
    timeline: null, promptSplit: 'per-shot', wholePrompt: null, sharedConstraints: null, provenance: null, shots: [], segments: [],
  };
}

export function createDirectorDeskApi(): DirectorDeskApi {
  if (fixtureEnabled()) return {
    source: 'fixture',
    async load(video) {
      const base = builtInFixture(video.id, contentKeyOf(video));
      const override = typeof window !== 'undefined' ? window.__shiguangDirectorDeskFixture : undefined;
      return override ? {...base, ...override, source: 'fixture', videoId: video.id, contentKey: base.contentKey} : base;
    },
  };
  return {source: 'pending-backend', async load(video) { return pendingData(video); }};
}
