// 分镜导演台适配层（纯逻辑，无 DOM，可在 Node 里测）。
// 流程照后端合同 v0.2 第 0 节，并按云端后端 2026-12-16 15:34「PR160 · v0.2 接线勘误与 20 条结论」修订。
// 文中“第 N 条”都指那份勘误。所有请求经 transport（合成后端或以后的真请求），这里不碰 DOM、不写任何正式数据。

// ---------------------------------------------------------------- 错误（第 19、20 条）

export class ReviewError extends Error {
  constructor(status, code, message, resource = null) { super(message || code); this.status = status; this.code = code; this.resource = resource; }
}

const ERROR_TEXT = {
  storage: '审片存储暂不可用或未就绪',
  maintenance: '素材库正在维护或等待重启，审片暂停写入',
  'library-changed': '素材库已经切换，旧的对照资料已清除，请刷新页面后重新进入',
  session: '本机会话已失效，请刷新页面',
  forbidden: '没有权限读取这条视频的审片资料',
  'not-found': '找不到这条视频或它的审片资料',
  'content-changed': '视频内容和登记时不同，待核',
  busy: '另一处正在核对这条视频',
  network: '网络或本机服务暂时连不上',
  server: '审片服务出错',
};

/** 把任何失败归成一类：保留 HTTP 状态、code、message 和失败的资源，不把所有问题都说成缺表。 */
export function classifyError(error, resource = null) {
  const status = error && typeof error.status === 'number' ? error.status : 0;
  const code = error && typeof error.code === 'string' ? error.code : '';
  const message = error instanceof Error ? error.message : String(error || '');
  let kind;
  if (code === 'REVIEW_LIBRARY_CHANGED' || code === 'LOCAL_INSTANCE_CHANGED') kind = 'library-changed';
  else if (status === 423) kind = 'maintenance';
  else if (code === 'REVIEW_STORAGE_UNAVAILABLE') kind = 'storage';
  else if (status === 401) kind = 'session';
  else if (status === 403) kind = 'forbidden';
  else if (status === 404) kind = 'not-found';
  else if (code === 'REVIEW_CONTENT_CHANGED') kind = 'content-changed';
  else if (code === 'REVIEW_PREPARATION_BUSY') kind = 'busy';
  else if (!status || error?.name === 'TypeError') kind = 'network';
  else kind = 'server';
  const detail = kind === 'maintenance' && code && code !== 'REVIEW_STORAGE_UNAVAILABLE' ? `（${code}）` : '';
  return {kind, status, code, message, resource: error?.resource ?? resource, text: ERROR_TEXT[kind] + detail};
}

// ---------------------------------------------------------------- 有理数时间（第 11、12、17 条）

const INT = /^-?\d+$/;
function big(value) { if (typeof value !== 'string' || !INT.test(value)) throw new RangeError('not an integer string'); return BigInt(value); }

/** Time → 秒（只用于显示和交给播放器；权威值仍是 Time）。 */
export function seconds(time) {
  if (!time || !time.timeBase) return NaN;
  const ticks = Number(time.ticks), num = Number(time.timeBase.num), den = Number(time.timeBase.den);
  return Number.isFinite(ticks) && num > 0 && den > 0 ? ticks * num / den : NaN;
}
/** 两个 Time 精确比较（BigInt 交叉相乘），不经过浮点。不合法返回 null。 */
export function compareTime(a, b) {
  try {
    const left = big(a.ticks) * big(a.timeBase.num) * big(b.timeBase.den), right = big(b.ticks) * big(b.timeBase.num) * big(a.timeBase.den);
    if (big(a.timeBase.den) <= 0n || big(b.timeBase.den) <= 0n || big(a.timeBase.num) <= 0n || big(b.timeBase.num) <= 0n) return null;
    return left < right ? -1 : left > right ? 1 : 0;
  } catch { return null; }
}
/** 秒 → 微秒 Time：{ticks:String(round(sec*1e6)), timeBase:1/1000000}，原点不变（第 17 条）。 */
export function toMicroTime(value) {
  if (!Number.isFinite(value) || value < 0) return null;
  return {ticks: String(Math.round(value * 1e6)), timeBase: {num: '1', den: '1000000'}};
}
export function plannedSeconds(range) {
  if (!range) return null;
  const startTime = seconds({ticks: range.start, timeBase: range.timeBase}), endTime = seconds({ticks: range.end, timeBase: range.timeBase});
  return Number.isFinite(startTime) && Number.isFinite(endTime) && endTime > startTime ? {startTime, endTime} : null;
}
function gcd(a, b) { while (b) [a, b] = [b, a % b]; return a; }

// ---------------------------------------------------------------- 原文（第 6、8、9、10 条）

const decoderOptions = {fatal: true, ignoreBOM: true};
/**
 * 按 UTF-8 字节范围（左闭右开）从提交全文切出文字，多段按数组顺序以一个 LF 连接。
 * 保留 BOM、CRLF、多字节字符，不 trim、不改写；越界、重叠、切在字符中间都判为无效，不猜。
 */
export function decodeRanges(fullText, ranges) {
  if (typeof fullText !== 'string' || !Array.isArray(ranges)) return {ok: false, reason: 'no-text'};
  const bytes = new TextEncoder().encode(fullText);
  const checked = [];
  for (const r of ranges) {
    if (!r || !Number.isInteger(r.startByte) || !Number.isInteger(r.endByte) || r.startByte < 0 || r.endByte < r.startByte || r.endByte > bytes.length) return {ok: false, reason: 'out-of-range'};
    checked.push(r);
  }
  const sorted = checked.slice().sort((a, b) => a.startByte - b.startByte);
  for (let i = 1; i < sorted.length; i++) if (sorted[i].startByte < sorted[i - 1].endByte) return {ok: false, reason: 'overlap'};
  const parts = [];
  for (const r of checked) {
    try { parts.push(new TextDecoder('utf-8', decoderOptions).decode(bytes.subarray(r.startByte, r.endByte))); }
    catch { return {ok: false, reason: 'not-utf8-boundary'}; }
  }
  return {ok: true, text: parts.join('\n')};
}

const CLAIM_PATHS = {
  storyboard: {standard: ['storyboardDocument'], alias: ['storyboardDocument.text', 'designShots'], fallback: '当次分镜'},
  submission: {standard: ['submission.fullText'], alias: ['submission'], fallback: '当次提交'},
};
/**
 * 一侧原文的版本标签和核实状态：优先标准 fieldPath，没有标准项才用后端认可的别名。
 * 标签只取 basisLabel（空则显示“当次分镜／当次提交”）；多条冲突或有一条没核实都算未核实（第 8 条）。
 */
export function pickClaim(claims, side) {
  const paths = CLAIM_PATHS[side];
  const all = Array.isArray(claims) ? claims : [];
  let picked = all.filter(c => paths.standard.includes(c.fieldPath));
  if (!picked.length) picked = all.filter(c => paths.alias.includes(c.fieldPath));
  const labels = [...new Set(picked.map(c => (c.basisLabel || '').trim()).filter(Boolean))];
  const conflict = labels.length > 1 || new Set(picked.map(c => c.state)).size > 1;
  return {label: !conflict && labels.length === 1 ? labels[0] : paths.fallback, verified: picked.length > 0 && !conflict && picked.every(c => c.state === 'verified'), conflict};
}

function deskText(text, claim, recordMode) {
  // 只有确实有文字才标“事后补录”；缺稿保持缺，不因补录已保存就显示已核实（第 10 条）。
  return {text, version: claim.label, origin: recordMode === 'manual_backfill' ? 'backfill' : 'snapshot', verified: claim.verified};
}
/** 单镜原文：{state:"missing"} 才是缺稿；available 的空串是“原文为空”，不是缺（第 9 条）。 */
export function originalOf(original) {
  if (!original || original.state !== 'available' || typeof original.text !== 'string') return null;
  return original.text;
}
/** 只接受服务端返回的同源路径（保留 libraryId 等参数）或合成测试用的 data:image/；拒绝跨源地址。 */
function safePreviewUrl(url) {
  if (typeof url !== 'string' || !url) return null;
  if (url.startsWith('data:image/')) return url;
  if (url.startsWith('/')) return url.startsWith('//') ? null : url;
  if (typeof location !== 'undefined') {
    try {
      const parsed = new URL(url, location.origin);
      return parsed.origin === location.origin ? parsed.href : null;
    } catch { return null; }
  }
  return null;
}
function image(ref, fallbackLabel, fallbackIndex = 0) {
  const safeUrl = ref.availability === 'available' ? safePreviewUrl(ref.previewUrl) : null;
  const available = !!safeUrl;
  const prefix = Number.isInteger(ref.order) ? `ref-${ref.order}` : `cam-${fallbackIndex}`;
  const identity = ref.source === 'hosted' ? 'hosted:' + ref.mediaAssetId : ref.assetId + ':' + ref.assetVersionId;
  return {key: `${prefix}:${identity}:${ref.sha256}`, order: Number.isInteger(ref.order) ? ref.order : null, role: ref.role || 'camera_map',
    label: ref.originalLabel || fallbackLabel, availability: ref.availability === 'available' && !available ? 'missing' : ref.availability, previewUrl: available ? safeUrl : null, sha256: ref.sha256 ?? null};
}
function extractReferenceClaims(claims) {
  const out = {};
  for (const c of Array.isArray(claims) ? claims : []) {
    const m = /^references\.(\d+)$/.exec(String(c?.fieldPath || ''));
    if (!m) continue;
    const order = Number(m[1]);
    if (!Number.isInteger(order) || order < 1) continue;
    out[order] = {
      order,
      label: (c.basisLabel || '').trim() || `参考图 ${order}`,
      sha256: typeof c.basisSha256 === 'string' ? c.basisSha256 : null,
      state: String(c.state || 'unverified'),
    };
  }
  return out;
}
const NOTE_KIND = {marker: 'note', observation: 'seen', judgment: 'cause'};
export function noteByline(note) {
  const legacy=note.author?.kind==='user' && /^(Codex|Gemini|Claude)｜/.exec(note.text||'');
  const name=legacy?legacy[1]+'（原文署名）':note.author?.displayName||'未署名';
  return name+(note.blind?.stage==='first'?' · 首轮':note.blind?.stage==='follow'?' · 复核':'');
}
export function deskNote(note) {
  return {id: note.id, author: noteByline(note), authorKind: note.author?.kind === 'agent' ? 'agent' : 'user', kind: NOTE_KIND[note.kind] || 'note',
    text: typeof note.text === 'string' ? note.text : '', shotKeys: note.currentResolution?.designShotIds || [],
    frame: Number.isInteger(note.capture?.observedFrameIndex) ? note.capture.observedFrameIndex : null, time: seconds(note.capture?.time),
    createdAt: Number.isFinite(note.createdAt) ? new Date(note.createdAt).toISOString() : ''};
}
/** 多镜共一条意见时按 id 去重（第 16 条）。 */
export function uniqueNotes(lists) {
  const seen = new Set(), out = [];
  for (const list of lists) for (const note of list) if (!seen.has(note.id)) { seen.add(note.id); out.push(note); }
  return out;
}

/** 快照 → 导演台显示用的原文、按镜提示词、参考图和机位图。 */
export function snapshotView(snapshot, notes = []) {
  const storyboardClaim = pickClaim(snapshot.evidence?.claims, 'storyboard'), submissionClaim = pickClaim(snapshot.evidence?.claims, 'submission');
  const sub = snapshot.submission || {state: 'missing', fullText: null, segmentation: {mode: 'unsegmented', globalRanges: [], shotRanges: []}};
  const full = sub.state === 'available' && typeof sub.fullText === 'string' ? sub.fullText : null;
  const wholePrompt = full !== null ? deskText(full, submissionClaim, snapshot.recordMode) : null;
  let split = full !== null && sub.segmentation?.mode === 'verified_ranges' ? 'per-shot' : 'whole';
  let segmentationIssue = full !== null && sub.segmentation?.mode !== 'verified_ranges' ? 'unsegmented' : null;
  const prompts = new Map(); let shared = null;
  if (split === 'per-shot') {
    for (const entry of sub.segmentation.shotRanges || []) {
      const cut = decodeRanges(full, entry.ranges || []);
      if (!cut.ok) { split = 'whole'; segmentationIssue = cut.reason; break; }
      prompts.set(entry.shotId, cut.text);
    }
    if (split === 'per-shot' && (sub.segmentation.globalRanges || []).length) {
      const cut = decodeRanges(full, sub.segmentation.globalRanges);
      if (!cut.ok) { split = 'whole'; segmentationIssue = cut.reason; } else shared = cut.text;
    }
    if (split === 'whole') prompts.clear();
  }
  const deskNotes = (notes || []).map(deskNote);
  const doc = snapshot.storyboardDocument;
  return {
    promptSplit: split, segmentationIssue, wholePrompt,
    storyboardDocument: doc && doc.state === 'available' && typeof doc.text === 'string' ? deskText(doc.text, storyboardClaim, snapshot.recordMode) : null,
    sharedConstraints: shared !== null ? deskText(shared, submissionClaim, snapshot.recordMode) : null,
    provenance: snapshot.evidence ? {verifiedBy: snapshot.evidence.verifier?.displayName || '', verifiedAt: snapshot.evidence.verifiedAt ? new Date(snapshot.evidence.verifiedAt).toISOString() : ''} : null,
    references: (snapshot.references?.items || []).slice().sort((a, b) => a.order - b.order).map((r, i) => image(r, `参考图 ${r.order}`, i)),
    referenceClaims: extractReferenceClaims(snapshot.evidence?.claims),
    shots: (snapshot.designShots || []).map(shot => {
      const original = originalOf(shot.original);
      return {
        shotKey: shot.id, number: shot.shotNumber, title: shot.title ?? null, intent: shot.intent ?? null, plan: plannedSeconds(shot.plannedInClip),
        storyboard: original !== null ? deskText(original, storyboardClaim, snapshot.recordMode) : null,
        prompt: split === 'per-shot' && prompts.has(shot.id) ? deskText(prompts.get(shot.id), submissionClaim, snapshot.recordMode) : null,
        cameraMaps: (shot.cameraMapRefs || []).map((ref, i) => image(ref, `机位图 ${i + 1}`, i)),
        notes: deskNotes.filter(n => n.shotKeys.includes(shot.id)),
      };
    }),
  };
}

/** 段落：有映射用映射；第一批映射是空态，按快照里每镜的片内计划给估算段，没有计划的镜不进镜条（第 14 条）。 */
export function segmentsFromSnapshot(snapshot, mapping) {
  const title = ids => ids.map(id => snapshot.designShots.find(s => s.id === id)?.title).filter(Boolean).join(' + ') || (ids.length ? '未命名镜头' : '额外镜');
  if (mapping && Array.isArray(mapping.segments) && mapping.segments.length) return mapping.segments.map(seg => {
    const verified = seg.state === 'corrected' && !!seg.frameRange;
    const range = seg.range ? {startTime: seconds(seg.range.start), endTime: seconds(seg.range.endExclusive)} : null;
    return {key: seg.id, shotKeys: seg.designShotIds, label: title(seg.designShotIds), cutStatus: verified ? 'verified' : 'estimated',
      startFrame: seg.frameRange?.startFrame ?? null, endFrame: seg.frameRange?.endFrameExclusive ?? null, plan: range};
  });
  return (snapshot.designShots || []).map(shot => ({shot, plan: plannedSeconds(shot.plannedInClip)}))
    .filter(x => !!x.plan)
    .sort((a, b) => a.plan.startTime - b.plan.startTime)
    .map(({shot, plan}) => ({key: `plan-${shot.id}`, shotKeys: [shot.id], label: shot.title || `镜 ${shot.shotNumber}`, cutStatus: 'estimated', plan}));
}

// ---------------------------------------------------------------- notices（第 7、15 条）

const NOTICE_TEXT = {
  REVIEW_MAPPING_SNAPSHOT_OUTDATED: '切点仍对应旧稿。新版已存入历史，请在校正切点中重新对应。',
  REVIEW_MAPPING_TIMING_OUTDATED: '当前切点使用此前核准的帧表。',
  REVIEW_SNAPSHOT_MISSING: '这条视频还没有补录当次原文。',
  REVIEW_MAPPING_NOT_IMPLEMENTED: '实片切点校正在下一批接入，镜条按片内计划估算。',
  REVIEW_NOTES_NOT_IMPLEMENTED: '服务端意见记录在下一批接入，现在读不到（不等于没有意见）。',
};
export function noticeText(code) {
  if (typeof code !== 'string' || !code) return '后端给了一条无法识别的提示。';
  return NOTICE_TEXT[code] || `后端提示：${code}`;
}

// ---------------------------------------------------------------- 帧表（第 11、12、13 条）

const PAGE_LIMIT = 1000;
/**
 * 按同一 timingRevision 分页取齐逐帧表，并核对完整性：
 * 每页的修订、offset、total 对得上；frameIndex 连续；上一帧 endExclusive 等于下一帧 start；最后一帧终点等于 videoEnd。
 * 任何一项不符就整份不用（不拿缺页、重号、倒序、换代的表冒充精确）。
 */
export async function readFrameTable(transport, V, timing, signal) {
  const total = timing.totalFrames, revision = timing.timingRevision, frameTimes = [];
  if (!Number.isInteger(total) || total <= 0 || !revision || !timing.videoEnd) return {ok: false, reason: 'no-index'};
  let previousEnd = null;
  for (let offset = 0; offset < total;) {
    const page = await transport.get(`${V}/frames?timingRevision=${encodeURIComponent(revision)}&offset=${offset}&limit=${PAGE_LIMIT}`, signal);
    if (!page || page.timingRevision !== revision) return {ok: false, reason: 'page-revision-changed'};
    if (page.offset !== offset || page.total !== total) return {ok: false, reason: 'page-mismatch'};
    const items = Array.isArray(page.items) ? page.items : [];
    if (!items.length || items.length > PAGE_LIMIT || offset + items.length > total) return {ok: false, reason: 'page-missing'};
    for (let k = 0; k < items.length; k++) {
      const item = items[k];
      if (item.frameIndex !== offset + k) return {ok: false, reason: 'frame-index-gap'};
      if (compareTime(item.start, item.endExclusive) !== -1) return {ok: false, reason: 'frame-not-positive'};
      if (previousEnd && compareTime(previousEnd, item.start) !== 0) return {ok: false, reason: 'time-discontinuous'};
      previousEnd = item.endExclusive;
      frameTimes.push(seconds(item.start));
    }
    offset += items.length;
  }
  if (compareTime(previousEnd, timing.videoEnd) !== 0) return {ok: false, reason: 'end-mismatch'};
  if (frameTimes[0] !== 0) return {ok: false, reason: 'origin-not-zero'};
  return {ok: true, frameTimes, endTime: seconds(timing.videoEnd)};
}

/**
 * 帧表 → 播放器时间轴。不信 nominalFrameRate：有逐帧表就读表（恒定帧率也一样）；
 * 没有逐帧表时，只有核准过、原点为 0 的 CFR 才用 videoEnd / totalFrames 推间隔。
 * 返回精度：frame_index_verified（拿到可用时间轴）/ time_only / estimated，附原因。
 */
export async function timelineFrom(transport, V, timing, signal) {
  if (!timing || timing.state !== 'ready') return {timeline: null, precision: timing?.precision === 'estimated' ? 'estimated' : 'time_only', reason: timing?.reasonCode || timing?.state || 'not-ready'};
  if (timing.precision !== 'frame_index_verified') return {timeline: null, precision: timing.precision === 'estimated' ? 'estimated' : 'time_only', reason: timing.reasonCode || timing.precision};
  if (timing.frameIndexAvailable) {
    const table = await readFrameTable(transport, V, timing, signal);
    if (!table.ok) return {timeline: null, precision: 'time_only', reason: table.reason};
    return {timeline: {mode: 'vfr', verified: true, frameTimes: table.frameTimes, endTime: table.endTime}, precision: 'frame_index_verified', reason: null};
  }
  if (timing.frameRateMode === 'cfr' && Number.isInteger(timing.totalFrames) && timing.totalFrames > 0 && timing.videoEnd) {
    try {
      const ticks = big(timing.videoEnd.ticks), num = big(timing.videoEnd.timeBase.num), den = big(timing.videoEnd.timeBase.den);
      if (ticks <= 0n || num <= 0n || den <= 0n) throw RangeError('bad end');
      let fpsNum = BigInt(timing.totalFrames) * den, fpsDen = ticks * num; const g = gcd(fpsNum, fpsDen); fpsNum /= g; fpsDen /= g;
      if (fpsNum > BigInt(Number.MAX_SAFE_INTEGER) || fpsDen > BigInt(Number.MAX_SAFE_INTEGER)) throw RangeError('too large');
      return {timeline: {mode: 'cfr', verified: true, fpsNum: Number(fpsNum), fpsDen: Number(fpsDen), frameCount: timing.totalFrames, startTime: 0}, precision: 'frame_index_verified', reason: null};
    } catch { return {timeline: null, precision: 'time_only', reason: 'cfr-end-invalid'}; }
  }
  return {timeline: null, precision: 'time_only', reason: 'no-index'};
}

/**
 * 界面上的精度字样（第 13 条）：只有时间轴可用、浏览器能读画面回调、播放的确是这一内容版本、当前帧真读到了，才是“帧已核准”。
 */
export function precisionLabel({precision, timelineOk, frameCallback, mediaConfirmed, exact}) {
  if (timelineOk && frameCallback && mediaConfirmed && exact) return {kind: 'verified', text: '帧已核准'};
  if (precision === 'estimated' || !precision) return {kind: 'estimated', text: '估算'};
  return {kind: 'time-only', text: '仅时间／帧未核准'};
}

// ---------------------------------------------------------------- 流程（第 1–5 条）

export const STEP_TIMEOUT_MS = 30000;
const defaultSleep = (ms, signal) => new Promise((resolve, reject) => {
  const id = setTimeout(resolve, ms);
  signal?.addEventListener('abort', () => { clearTimeout(id); reject(Object.assign(new Error('aborted'), {name: 'AbortError'})); }, {once: true});
});

function baseStatus(video) {
  return {phase: 'checking', reason: null, message: '', versionMedia: null, timing: 'not_requested', timingPrecision: null, timingReason: null, timingRevision: null,
    notes: 'not_implemented', notices: [], snapshot: 'unknown', contentVersionId: null, preparationOperationId: null, preparationRequestId: null, sourceRevision: video.revision};
}
export function emptyData(video, source, contentKey) {
  return {source, status: baseStatus(video), videoId: video.id, contentKey, timeline: null, promptSplit: 'per-shot', segmentationIssue: null, wholePrompt: null,
    storyboardDocument: null, sharedConstraints: null, provenance: null, references: [], referenceClaims: {}, shots: [], segments: []};
}
const CLEARED = {timeline: null, shots: [], segments: [], references: [], referenceClaims: {}, wholePrompt: null, storyboardDocument: null, sharedConstraints: null, provenance: null, segmentationIssue: null};

/**
 * 打开一条视频的对照。onData 每前进一步收到一份完整数据。
 * 第 5 条：只有拿到“这一内容版本的媒体地址”（V/media HEAD 成功）才往下读原文和帧表；
 * 但真正解锁对照还要导演台确认这个地址实际播放成功（GET 也可能 409），这一步在组件里做。
 * options: pollMs（默认 800）、stepTimeoutMs（每步总等待，默认 30 秒）、initialTime（读 workspace 的当前时刻）、retryTiming（失败后显式重试帧表）。
 */
export async function openWithTransport(transport, source, video, onData, signal, options = {}) {
  const pollMs = options.pollMs ?? 800, stepTimeoutMs = options.stepTimeoutMs ?? STEP_TIMEOUT_MS, sleep = options.sleep || defaultSleep, now = options.now || (() => Date.now());
  const P = `/api/director-review/projects/${encodeURIComponent(video.projectId)}/videos/${encodeURIComponent(video.id)}`;
  let data = emptyData(video, source, options.contentKey || '');
  const live = () => !signal?.aborted;
  const emit = (patch = {}, status = {}) => { data = {...data, ...patch, status: {...data.status, ...status}}; if (live()) onData(data); };
  /** 只看片：清掉原文对照、帧轴、镜号推断和版本归属，只留播放（第 4、5 条）。 */
  const watchOnly = (reason, message = '', extra = {}) => emit(CLEARED, {phase: 'watch-only', reason, message, versionMedia: null, contentVersionId: null, timing: 'not_requested', timingPrecision: null, timingRevision: null, ...extra});
  const failWith = (error, resource) => {
    if (!live() || error?.name === 'AbortError') return;
    const c = classifyError(error, resource);
    const reason = c.kind === 'content-changed' ? 'content-changed' : c.kind;
    watchOnly(reason, c.text, {errorStatus: c.status, errorCode: c.code, errorResource: c.resource});
  };
  const readEntry = () => transport.get(`${P}/entry`, signal);

  /** 轮询原操作直到终态或超时（第 1 条）：超时保留原 requestId/operationId，不换新 UUID 重发。 */
  const poll = async operationId => {
    const deadline = now() + stepTimeoutMs;
    for (;;) {
      const state = await transport.get(`${P}/preparations/${encodeURIComponent(operationId)}`, signal);
      if (state.status === 'succeeded' || state.status === 'failed' || state.status === 'unknown') return state;
      if (now() + pollMs > deadline) return {status: 'timeout', contentVersionId: null, timingRevision: null, error: null};
      await sleep(pollMs, signal);
    }
  };
  /** 发起或接上一次准备：先复用入口里的进行中操作；202 丢失或 409 busy 时重读入口、查原请求，不盲目重发。 */
  const startPreparation = async (body) => {
    const fresh = await readEntry();
    if (fresh.operationId) return {operationId: fresh.operationId, requestId: null, entry: fresh};
    const requestId = options.newRequestId ? options.newRequestId() : globalThis.crypto.randomUUID();
    try {
      const accepted = await transport.post(`${P}/preparations`, {...body, requestId, expectedSourceRevision: fresh.sourceRevision}, signal);
      return {operationId: accepted.operationId, requestId, entry: fresh};
    } catch (error) {
      if (error?.name === 'AbortError') throw error;
      const c = classifyError(error, 'preparation');
      if (c.kind !== 'busy' && c.kind !== 'network') throw error;
      const again = await readEntry();
      if (again.operationId) return {operationId: again.operationId, requestId, entry: again};
      if (c.kind === 'network') {
        const receipt = await transport.get(`${P}/requests/${encodeURIComponent(requestId)}?operation=prepare`, signal).catch(() => null);
        if (receipt?.receipt?.operationId) return {operationId: receipt.receipt.operationId, requestId, entry: again};
      }
      throw error;
    }
  };

  // ---- 入口
  let entry;
  try { entry = await readEntry(); } catch (error) { return failWith(error, 'entry'); }
  emit({}, {sourceRevision: entry.sourceRevision});
  if (entry.contentIdentityState === 'changed') return watchOnly('content-changed', ERROR_TEXT['content-changed']);

  // ---- 第一步：内容身份
  let versionId = entry.currentContentVersionId;
  if (!versionId) {
    emit({}, {phase: 'checking'});
    let started;
    try { started = await startPreparation({expectedContentVersionId: null, includeFrameIndex: false}); }
    catch (error) { return failWith(error, 'preparation'); }
    emit({}, {preparationOperationId: started.operationId, preparationRequestId: started.requestId});
    let done;
    try { done = await poll(started.operationId); } catch (error) { return failWith(error, 'preparation'); }
    if (done.status === 'timeout') return watchOnly('preparation-timeout', '内容身份核对还没结束（原任务保留，重新打开对照会接着查，不会重发）。');
    if (done.status !== 'succeeded' || !done.contentVersionId) {
      if (done.error?.code === 'REVIEW_CONTENT_CHANGED') return watchOnly('content-changed', ERROR_TEXT['content-changed']);
      return watchOnly('preparation-failed', done.error?.message || '内容身份核对没有完成。');
    }
    versionId = done.contentVersionId;
    // 首步后重读入口：源被替换（修订变了、状态变了、当前版本不是刚登记的那个）就不配原文（第 2、5 条）。
    let after;
    try { after = await readEntry(); } catch (error) { return failWith(error, 'entry'); }
    if (after.contentIdentityState === 'changed' || after.sourceRevision !== started.entry.sourceRevision || after.currentContentVersionId && after.currentContentVersionId !== versionId)
      return watchOnly('source-replaced', '核对过程中这条视频的源文件或记录变了，旧的核对结果不配到现在的画面。');
    entry = after;
  }

  // ---- 这一内容版本的媒体
  const V = `${P}/versions/${encodeURIComponent(versionId)}`;
  let pinned = false;
  try { pinned = await transport.head(`${V}/media`, signal); } catch (error) { if (error?.name === 'AbortError') return; pinned = false; }
  if (!pinned) return watchOnly('media-unverified', '播放的画面还不能确认就是这一版，暂时只能看片。');
  emit({}, {contentVersionId: versionId, sourceRevision: entry.sourceRevision, versionMedia: {url: transport.mediaUrl(`${V}/media`), contentVersionId: versionId}});

  // ---- 工作区和快照（原文不等帧表）
  let workspace, snapshot = null;
  try {
    const t = toMicroTime(options.initialTime ?? 0) || toMicroTime(0);
    workspace = await transport.get(`${V}/workspace?timeTicks=${t.ticks}&timeBaseNum=1&timeBaseDen=1000000`, signal);
    if (workspace.snapshotSummary?.id) snapshot = await transport.get(`${V}/snapshots/${encodeURIComponent(workspace.snapshotSummary.id)}`, signal);
  } catch (error) { return failWith(error, 'workspace'); }
  const notes = workspace.notes?.state === 'ready' ? workspace.notes.current?.items || [] : [];
  // 意见“未接入”已由意见区显示，不再重复成一条提示。
  const notices = (Array.isArray(workspace.notices) ? workspace.notices : []).filter(code => code !== 'REVIEW_NOTES_NOT_IMPLEMENTED').map(noticeText);
  const notesState = workspace.notes?.state === 'ready' ? 'ready' : 'not_implemented';
  if (source === 'api') {
    if (workspace.contentVersion?.id !== versionId) return watchOnly('source-replaced', '工作区与播放版本不一致。');
    emit({review:{snapshot, mapping:workspace.mapping, blind:workspace.blind}});
  }
  if (snapshot) {
    const view = snapshotView(snapshot, notes);
    emit({...view, segments: segmentsFromSnapshot(snapshot, workspace.mapping)}, {phase: 'ready', snapshot: 'available', notes: notesState, notices});
  } else emit({}, {phase: 'ready', snapshot: 'missing', notes: notesState, notices: notices.length ? notices : [noticeText('REVIEW_SNAPSHOT_MISSING')]});

  // ---- 第二步：帧表（第 2 条：只在 not_prepared 且无在途时自动请求；失败、unverified 只在显式重试时再发）
  try {
    let timing = workspace.timing;
    const canStart = timing?.state === 'not_prepared' || (options.retryTiming && (timing?.state === 'failed' || timing?.state === 'unverified'));
    if (timing?.state === 'pending' || canStart) {
      emit({}, {timing: 'pending'});
      let operationId = null;
      const fresh = await readEntry();
      if (fresh.currentContentVersionId && fresh.currentContentVersionId !== versionId || fresh.contentIdentityState === 'changed')
        return watchOnly('source-replaced', '核对过程中这条视频的源文件或记录变了，旧的核对结果不配到现在的画面。');
      if (fresh.operationId) operationId = fresh.operationId;
      else if (canStart) operationId = (await startPreparation({expectedContentVersionId: versionId, includeFrameIndex: true})).operationId;
      if (!operationId) return emit({}, {timing: 'pending', timingPrecision: 'time_only', timingReason: 'pending-without-operation'});
      const done = await poll(operationId);
      if (done.status === 'timeout') return emit({}, {timing: 'timeout', timingPrecision: 'time_only', timingReason: 'timeout'});
      if (done.status !== 'succeeded') return emit({}, {timing: 'failed', timingPrecision: 'time_only', timingReason: done.error?.code || done.status});
      if (done.contentVersionId && done.contentVersionId !== versionId) return emit({}, {timing: 'failed', timingPrecision: 'time_only', timingReason: 'version-mismatch'});
      if (!done.timingRevision) return emit({}, {timing: 'failed', timingPrecision: 'time_only', timingReason: 'no-timing-revision'});
      timing = await transport.get(`${V}/timing?timingRevision=${encodeURIComponent(done.timingRevision)}`, signal);
      if (timing.timingRevision !== done.timingRevision) return emit({}, {timing: 'failed', timingPrecision: 'time_only', timingReason: 'timing-revision-mismatch'});
    }
    if (!timing || timing.state === 'failed' || timing.state === 'unverified')
      return emit({}, {timing: timing?.state === 'unverified' ? 'unverified' : 'failed', timingPrecision: 'time_only', timingReason: timing?.reasonCode || timing?.state || 'no-timing'});
    const result = await timelineFrom(transport, V, timing, signal);
    emit({timeline: result.timeline}, {timing: 'ready', timingPrecision: result.precision, timingReason: result.reason, timingRevision: result.timeline ? timing.timingRevision : null});
  } catch (error) {
    if (error?.name === 'AbortError' || !live()) return;
    const c = classifyError(error, 'timing');
    if (c.kind === 'library-changed' || c.kind === 'content-changed') return failWith(error, 'timing');
    emit({}, {timing: 'failed', timingPrecision: 'time_only', timingReason: c.code || c.kind, message: c.text});
  }
}
