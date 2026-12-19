// 本地打点的存取和分桶（纯逻辑，可在 Node 里测）。勘误第 17、18 条：
// - 按库、项目、源和内容版本证据分桶：只有导演台确认播放的就是某个内容版本时，点才归到那个版本；
//   否则（普通预览、只看片、还没核对）是“待核”，按源修订和本地提示（字节数/时长/编码）分开，提示不算内容证明。
// - 存一份不覆盖的扁平列表：换片、内容变化后再加点，旧点仍在，可以在“待核”里找回。
// - 按键时刻同时存成 {ticks: round(秒×10⁶), timeBase: 1/1000000}，原点不变。
export const STORE_KEY = 'shiguang.reviewMarks.v3';
export const STORE_LIMIT = 2000;

export function toMicroTime(value) {
  if (!Number.isFinite(value) || value < 0) return null;
  return {ticks: String(Math.round(value * 1e6)), timeBase: {num: '1', den: '1000000'}};
}

/** 生成一条本地点；时刻非法返回 null。没有确认的内容版本时，帧证据一律 null + unknown，时间表修订也不记。 */
export function makeMark(input, {id, now}) {
  const captureTime = toMicroTime(input.time);
  if (!captureTime || !input.projectId || !input.sourceId || !Number.isInteger(input.sourceRevision)) return null;
  const confirmed = typeof input.contentVersionId === 'string' && input.contentVersionId !== '';
  const presented = confirmed && input.frameObservation === 'presented' && Number.isInteger(input.observedFrameIndex) && input.observedFrameIndex >= 0;
  return {
    id, clientNoteId: id, libraryId: input.libraryId || null, projectId: input.projectId, sourceId: input.sourceId, sourceRevision: input.sourceRevision,
    time: input.time, captureTime,
    observedFrameIndex: presented ? input.observedFrameIndex : null, frameObservation: presented ? 'presented' : 'unknown',
    contentVersionId: confirmed ? input.contentVersionId : null, timingRevision: presented ? input.timingRevision || null : null,
    preparationOperationId: confirmed ? input.preparationOperationId || null : null,
    ...(confirmed&&input.snapshotId!==undefined?{snapshotId:input.snapshotId,mappingId:input.mappingId??null}:{}),
    localHint: String(input.localHint || ''), author: {kind: 'user'}, createdAt: now, saved: false,
  };
}

/** 桶：已确认内容版本的点按版本；其余按源修订 + 本地提示，都标待核。 */
export function bucketKey(mark) {
  const place = `${mark.libraryId || 'unknown-library'}|${mark.projectId}|${mark.sourceId}`;
  return mark.contentVersionId ? `${place}|cv:${mark.contentVersionId}` : `${place}|unverified:r${mark.sourceRevision}:${mark.localHint}`;
}

/**
 * 当前该显示哪些点：current 是当前桶（确认了版本就是这一版的点；没确认就是同源修订同提示的待核点），
 * others 是同库同项目同源的其他点（换过片、旧版本、待核），可以找回；别的库的同 ID 项目/源不混进来。
 */
export function marksView(all, where) {
  const place = m => (m.libraryId || 'unknown-library') === (where.libraryId || 'unknown-library') && m.projectId === where.projectId && m.sourceId === where.sourceId;
  const here = (all || []).filter(place).sort((a, b) => a.time - b.time || a.createdAt - b.createdAt);
  const key = bucketKey({libraryId: where.libraryId, projectId: where.projectId, sourceId: where.sourceId, contentVersionId: where.contentVersionId || null,
    sourceRevision: where.sourceRevision, localHint: String(where.localHint || '')});
  return {current: here.filter(m => bucketKey(m) === key), others: here.filter(m => bucketKey(m) !== key)};
}

/** 读存储；读不了或内容坏了都返回空列表并说明，不抛错。 */
export function loadMarks(storage) {
  try {
    const raw = storage?.getItem(STORE_KEY);
    if (!raw) return {marks: [], error: null};
    const value = JSON.parse(raw);
    return {marks: Array.isArray(value?.marks) ? value.marks.filter(m => m && typeof m.id === 'string') : [], error: null};
  } catch (error) { return {marks: [], error: error instanceof Error ? error.message : String(error)}; }
}
/** 写存储；被拒（隐私模式、配额）时返回错误，调用方继续用内存里的列表并提示。超过上限只丢最早的。 */
export function saveMarks(storage, marks) {
  const kept = marks.length > STORE_LIMIT ? marks.slice(marks.length - STORE_LIMIT) : marks;
  try { storage.setItem(STORE_KEY, JSON.stringify({version: 3, marks: kept})); return {marks: kept, error: null}; }
  catch (error) { return {marks: kept, error: error instanceof Error ? error.message : String(error)}; }
}
