// 分镜导演台的帧计算（纯函数，无 DOM）。
// 约定：帧从 0 编号；区间一律含起点、不含终点 [start, end)；跳转定到帧中点；
// 当前帧只由画面实际时间戳（requestVideoFrameCallback 的 mediaTime）推出。
// 变帧率视频只认逐帧时间表，绝不按平均帧率推算。帧未核准时不给帧号，只给时间。

/** 帧时间戳与边界比较时允许的误差（秒）。浏览器报的 mediaTime 精确到微秒。 */
const TIME_EPSILON = 1e-5;

function finite(value) { return typeof value === 'number' && Number.isFinite(value); }

/**
 * 校验并规整后端（或合成数据）给的帧时间表。不合格一律返回 null，界面按“帧未核准”处理。
 * - cfr：{mode:'cfr', fpsNum, fpsDen, frameCount, startTime?}
 * - vfr：{mode:'vfr', frameTimes:[每帧起点秒数，严格递增], endTime}（endTime 是最后一帧的终点）
 * verified 不为 true 时同样视为未核准。
 */
export function normalizeTimeline(raw) {
  if (!raw || typeof raw !== 'object' || raw.verified !== true) return null;
  if (raw.mode === 'cfr') {
    const {fpsNum, fpsDen, frameCount} = raw, startTime = raw.startTime ?? 0;
    if (!Number.isInteger(fpsNum) || !Number.isInteger(fpsDen) || fpsNum <= 0 || fpsDen <= 0) return null;
    if (!Number.isInteger(frameCount) || frameCount <= 0 || !finite(startTime) || startTime < 0) return null;
    return {mode: 'cfr', fpsNum, fpsDen, frameCount, startTime};
  }
  if (raw.mode === 'vfr') {
    const times = raw.frameTimes, endTime = raw.endTime;
    if (!Array.isArray(times) || !times.length || !finite(endTime)) return null;
    for (let i = 0; i < times.length; i++) {
      if (!finite(times[i]) || times[i] < 0 || i && times[i] <= times[i - 1] + TIME_EPSILON) return null;
    }
    if (endTime <= times[times.length - 1] + TIME_EPSILON) return null;
    return {mode: 'vfr', frameTimes: times.slice(), endTime, frameCount: times.length};
  }
  return null;
}

export function frameCount(timeline) { return timeline ? timeline.frameCount : 0; }

/** 第 n 帧的起点；n 等于帧数时返回最后一帧的终点（即画面结束时刻）。 */
export function frameStart(timeline, n) {
  if (!timeline || !Number.isInteger(n) || n < 0 || n > timeline.frameCount) return NaN;
  if (timeline.mode === 'cfr') return timeline.startTime + n * timeline.fpsDen / timeline.fpsNum;
  return n === timeline.frameCount ? timeline.endTime : timeline.frameTimes[n];
}

export function frameEnd(timeline, n) { return frameStart(timeline, n + 1); }

/** 跳转目标：帧中点。避开边界，浏览器按任意舍入都落在同一帧。 */
export function frameMid(timeline, n) {
  const start = frameStart(timeline, n), end = frameEnd(timeline, n);
  return Number.isFinite(start) && Number.isFinite(end) ? (start + end) / 2 : NaN;
}

/**
 * 画面时间 → 帧号：起点不晚于该时间的最后一帧。早于第一帧、等于或晚于画面终点（含视频轨结束后的音频尾部）都返回 -1：
 * 画面区间是 [0, videoEnd)，终点是结束哨兵，不映到末帧（勘误第 11 条）。要定位到末帧请用 clampFrame。
 */
export function frameAt(timeline, seconds) {
  if (!timeline || !finite(seconds)) return -1;
  const t = seconds + TIME_EPSILON;
  if (seconds >= videoEnd(timeline) - TIME_EPSILON) return -1;
  if (timeline.mode === 'cfr') {
    if (t < timeline.startTime) return -1;
    const n = Math.floor((t - timeline.startTime) * timeline.fpsNum / timeline.fpsDen);
    return Math.min(n, timeline.frameCount - 1);
  }
  const times = timeline.frameTimes;
  if (t < times[0]) return -1;
  let lo = 0, hi = times.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (times[mid] <= t) lo = mid; else hi = mid - 1; }
  return lo;
}

/** 起点不早于该时间的第一帧（计划秒数换算镜头边界用）；超出画面返回帧数。 */
export function firstFrameFrom(timeline, seconds) {
  if (!timeline || !finite(seconds)) return -1;
  if (seconds >= videoEnd(timeline) - TIME_EPSILON) return timeline.frameCount;
  const n = frameAt(timeline, seconds);
  if (n < 0) return 0;
  return frameStart(timeline, n) >= seconds - TIME_EPSILON ? n : Math.min(n + 1, timeline.frameCount);
}

export function clampFrame(timeline, n) {
  if (!timeline) return -1;
  return Math.max(0, Math.min(timeline.frameCount - 1, Math.trunc(n)));
}

/** 画面结束时刻（最后一帧终点）。容器或音轨可能更长，不用它判断画面范围。 */
export function videoEnd(timeline) { return timeline ? frameStart(timeline, timeline.frameCount) : NaN; }

/**
 * 把实片段落规整成统一形态。
 * 段落给了帧（核准过的切点）且时间表已核准 → 按帧；只给计划秒数 → 标“按计划估算”。
 * 返回 [{key, startTime, endTime, startFrame, endFrame, estimated}]；帧未核准时帧为 null。
 */
export function resolveSegments(timeline, segments) {
  const out = [];
  for (const seg of segments || []) {
    const hasFrames = Number.isInteger(seg.startFrame) && Number.isInteger(seg.endFrame) && seg.endFrame > seg.startFrame;
    if (timeline && hasFrames && seg.cutStatus === 'verified' && seg.endFrame <= timeline.frameCount) {
      out.push({key: seg.key, startFrame: seg.startFrame, endFrame: seg.endFrame,
        startTime: frameStart(timeline, seg.startFrame), endTime: frameStart(timeline, seg.endFrame), estimated: false});
      continue;
    }
    const plan = seg.plan;
    if (!plan || !finite(plan.startTime) || !finite(plan.endTime) || plan.endTime <= plan.startTime) {
      out.push({key: seg.key, startFrame: null, endFrame: null, startTime: NaN, endTime: NaN, estimated: true});
      continue;
    }
    const startFrame = timeline ? firstFrameFrom(timeline, plan.startTime) : null;
    const endFrame = timeline ? firstFrameFrom(timeline, plan.endTime) : null;
    const usable = timeline && endFrame > startFrame;
    out.push({key: seg.key, startFrame: usable ? startFrame : null, endFrame: usable ? endFrame : null,
      startTime: usable ? frameStart(timeline, startFrame) : plan.startTime,
      endTime: usable ? frameStart(timeline, endFrame) : plan.endTime, estimated: true});
  }
  return out;
}

/** 当前位置命中的全部段落序号（按计划估算时段落可能重叠）。有帧时按帧判断，否则按时间；左闭右开。 */
export function segmentsAt(resolved, frame, seconds) {
  const hits = [];
  for (let i = 0; i < resolved.length; i++) {
    const s = resolved[i];
    if (Number.isInteger(frame) && frame >= 0 && s.startFrame !== null) {
      if (frame >= s.startFrame && frame < s.endFrame) hits.push(i);
    } else if (finite(seconds) && finite(s.startTime) && seconds + TIME_EPSILON >= s.startTime && seconds + TIME_EPSILON < s.endTime) hits.push(i);
  }
  return hits;
}

/**
 * 当前位置唯一所在的段落序号；落在空隙（unmapped）或多段重叠（ambiguous）都返回 -1，
 * 不选第一个当“当前镜”，也不据此给打点归镜（勘误第 14 条）。
 */
export function segmentIndexAt(resolved, frame, seconds) {
  const hits = segmentsAt(resolved, frame, seconds);
  return hits.length === 1 ? hits[0] : -1;
}

/** 位置归属：estimated（唯一估算段）/ corrected（唯一已校正段）/ ambiguous / unmapped。 */
export function resolutionAt(resolved, frame, seconds) {
  const hits = segmentsAt(resolved, frame, seconds);
  if (hits.length > 1) return {state: 'ambiguous', indices: hits};
  if (!hits.length) return {state: 'unmapped', indices: []};
  return {state: resolved[hits[0]].estimated ? 'estimated' : 'corrected', indices: hits};
}

/**
 * 单镜循环：刚呈现的帧是否已到本镜最后一帧（或已在镜外），需要立刻盖住画面并回到镜首。
 * lookahead 是一次画面回调可能跨过的帧数，倍速高于显示刷新时需要提前。
 */
export function loopShouldWrap(segment, frame, lookahead = 1) {
  if (!segment || segment.startFrame === null || !Number.isInteger(frame)) return false;
  return frame < segment.startFrame || frame >= segment.endFrame - Math.max(1, lookahead);
}

/** 回绕要提前几帧：显示刷新约 60Hz 时一次回调最多跨过的帧数，快放时再多留一帧余量。 */
export function loopLookahead(timeline, rate, refreshHz = 60) {
  if (!timeline) return 1;
  const fps = timeline.mode === 'cfr' ? timeline.fpsNum / timeline.fpsDen : timeline.frameCount / Math.max(1e-6, timeline.endTime - timeline.frameTimes[0]);
  // 快于 1× 时多提前一帧：回调读到第 n 帧时，视频可能已经解码到 n+1，盖板若在那时取画面会取到镜外帧。
  return Math.max(1, Math.ceil(fps * Math.max(rate, 0.01) / refreshHz)) + (rate > 1 ? 1 : 0);
}

/** 离当前位置最近的切点（段落之间的边界），返回切点后第一帧序号；没有返回 -1。 */
export function nearestCut(resolved, frame) {
  let best = -1, gap = Infinity;
  for (let i = 1; i < resolved.length; i++) {
    const cut = resolved[i].startFrame;
    if (cut === null || resolved[i - 1].endFrame !== cut) continue;
    const d = Math.abs(cut - 0.5 - frame);
    if (d < gap) { gap = d; best = cut; }
  }
  return best;
}

/** 连看切点两侧：切点前后各 side 帧，区间 [cut-side, cut+side)，夹在画面范围内。 */
export function cutWindow(timeline, cut, side) {
  if (!timeline || cut < 0) return null;
  return {startFrame: Math.max(0, cut - side), endFrame: Math.min(timeline.frameCount, cut + side)};
}

function pad(value, width) { return String(value).padStart(width, '0'); }

/** 时间码：分:秒.毫秒，如 00:15.625。超过一小时加时。 */
export function formatTime(seconds) {
  if (!finite(seconds) || seconds < 0) return '--:--.---';
  const ms = Math.round(seconds * 1000), h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, s = Math.floor(ms / 1000) % 60;
  return `${h ? `${h}:${pad(m, 2)}` : pad(m, 2)}:${pad(s, 2)}.${pad(ms % 1000, 3)}`;
}

/** 帧号：F375（帧未核准返回空串，由界面改标“估算”）。 */
export function formatFrame(frame) { return Number.isInteger(frame) && frame >= 0 ? `F${frame}` : ''; }

/** 地址栏里的导演台位置：有核准帧用 frame，否则用 time（毫秒精度）。 */
export function deskSearch(search, value) {
  const params = new URLSearchParams(search);
  for (const key of ['deskProject', 'deskVideo', 'deskFrame', 'deskTime']) params.delete(key);
  if (value) {
    params.set('deskProject', value.projectId); params.set('deskVideo', value.videoId);
    if (Number.isInteger(value.frame) && value.frame >= 0) params.set('deskFrame', String(value.frame));
    else if (finite(value.time) && value.time >= 0) params.set('deskTime', value.time.toFixed(3));
  }
  const text = params.toString();
  return text ? `?${text}` : '';
}

export function readDeskSearch(search) {
  const params = new URLSearchParams(search), projectId = params.get('deskProject') || '', videoId = params.get('deskVideo') || '';
  if (!projectId || !videoId) return null;
  const frameText = params.get('deskFrame'), timeText = params.get('deskTime');
  const frame = frameText !== null && /^\d{1,7}$/.test(frameText) ? Number(frameText) : null;
  const time = frame === null && timeText !== null && /^\d{1,6}(\.\d{1,6})?$/.test(timeText) ? Number(timeText) : null;
  return {projectId, videoId, frame, time};
}
