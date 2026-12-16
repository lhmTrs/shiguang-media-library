// 分镜导演台的前端适配层入口：导演台只从这里取数据。
// 流程和所有换算在 desk-adapter.mjs（按后端合同 v0.2 和 12-16 15:34 勘误）；合成样例后端在 fixture-backend.mjs。
// 接真接口时要另写一个真请求的 DeskTransport（带 X-Shiguang-Library-Id、规范化错误的 status/code/message、
// 媒体与图片地址带 libraryId 查询参数），勘误也提醒：接真接口不能只换传输层就算完成，要按真实回包重新做组合验收。
import {emptyData, openWithTransport} from './desk-adapter.mjs';
import {createFixtureTransport, type FixtureOverride} from './fixture-backend.mjs';
import type {DeskData, DeskVideo, DirectorDeskApi} from './types';

/** 本机开关：localStorage 里设为 '1'（照后端第一批）或 'preview'（第二批预览）才用合成样例。不随代码默认打开。 */
export const FIXTURE_FLAG = 'shiguang.directorDesk.fixture';

declare global { interface Window { __shiguangDirectorDeskFixture?: FixtureOverride } }

export function fixtureMode(): 'batch1' | 'preview' | null {
  try { const value = localStorage.getItem(FIXTURE_FLAG); return value === 'preview' ? 'preview' : value === '1' ? 'batch1' : null; } catch { return null; }
}

/** 本地提示：字节数、时长、编码。只能提示“可能是同一个文件”，不能证明内容相同（勘误第 17 条）。 */
export function contentKeyOf(video: DeskVideo) { return JSON.stringify([video.bytes, video.durationMs, video.codec]); }

function pendingData(video: DeskVideo): DeskData {
  const data = emptyData(video, 'pending-backend', contentKeyOf(video));
  return {...data, status: {...data.status, phase: 'watch-only', reason: null},
    pendingReason: '后端还没有提供这条视频的当次分镜、实发提示词、实片切点和帧时间表。现在只能看实片和时间。'};
}

export function createDirectorDeskApi(): DirectorDeskApi {
  const mode = fixtureMode();
  if (mode) return {source: 'fixture', open: (video, onData, signal, options = {}) => {
    const override = typeof window !== 'undefined' ? window.__shiguangDirectorDeskFixture || {} : {};
    const stepTimeoutMs = (override as {stepTimeoutMs?: number}).stepTimeoutMs;
    return openWithTransport(createFixtureTransport(video, mode, override), 'fixture', video, onData, signal,
      {pollMs: 50, contentKey: contentKeyOf(video), ...(stepTimeoutMs ? {stepTimeoutMs} : {}), ...options});
  }};
  return {source: 'pending-backend', async open(video, onData) { onData(pendingData(video)); }};
}
