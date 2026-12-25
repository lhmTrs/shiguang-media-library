import React, {forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState} from 'react';
import {AlertCircle} from 'lucide-react';
import {clampFrame, frameAt, frameMid, loopLookahead, loopShouldWrap, videoEnd, type ResolvedSegment, type Timeline} from './frame-model.mjs';

/** 播放器报给导演台的位置。frame 只在帧时间表核准、且浏览器能读到画面时间戳时才有值。 */
export type PlayerPosition = {time: number; frame: number | null; playing: boolean; exact: boolean};
export type PlayRange = {startFrame: number | null; endFrame: number | null; startTime: number; endTime: number};

export type FramePlayerHandle = {
  seekFrame(frame: number, play?: boolean): void;
  seekTime(seconds: number, play?: boolean): void;
  step(delta: number): void;
  play(): void;
  pause(): void;
  toggle(): void;
  /** 从 range 起点播到终点（不含）后停在最后一帧，用于“连看切点两侧”。会接管单镜循环：同一时刻只有一个播放范围生效。 */
  playOnce(range: PlayRange): void;
  /** 取消正在进行的“连看切点”，照当前状态继续（不暂停、不跳）。 */
  cancelOnce(): void;
  position(): PlayerPosition;
};

type Props = {
  src: string; poster?: string | null; label: string;
  timeline: Timeline | null;
  /**
   * 单镜循环的范围；null 表示不循环。这是导演台在用户开循环或主动换镜时锁定的范围，
   * 播放器绝不按画面回调里读到的帧去改它（勘误后独验 P2-2）。
   */
  loop: PlayRange | null;
  /** “连看切点”结束：finished 是播到终点停下，cancelled 是被用户的跳转、换镜、开循环或再点一次取消。 */
  onOnceEnd?: (reason: 'finished' | 'cancelled') => void;
  rate: number;
  initial: {frame: number | null; time: number | null; playing: boolean};
  onPosition: (position: PlayerPosition) => void;
  /** 每个播放地址实际读成功（loadedmetadata）或失败时回报：导演台据此确认“播的就是这一版”（勘误第 5 条）并获取视频原始宽高比。 */
  onMedia?: (event: {url: string; state: 'loaded' | 'error'; width?: number; height?: number}) => void;
};

const hasFrameCallback = typeof HTMLVideoElement !== 'undefined' && 'requestVideoFrameCallback' in HTMLVideoElement.prototype;
/** 浏览器能否读到实际呈现的画面时间戳；不能时帧号一律不算核准（勘误第 13 条）。 */
export const frameCallbackSupported = hasFrameCallback;
/** 跳转用：时间落在画面终点或音频尾（frameAt 为 -1）时停在最后一帧，早于第一帧时停在第一帧。 */
function seekFrameFor(t: Timeline, time: number) {
  const n = frameAt(t, time);
  return n >= 0 ? n : time >= videoEnd(t) ? t.frameCount - 1 : 0;
}
const MARGIN = 0.0005;

function protectedURL(value: string) {
  try { const url = new URL(value, location.origin); return url.origin === location.origin && url.pathname.startsWith('/api/') ? url.href : ''; }
  catch { return ''; }
}

/**
 * 帧精度播放器：当前帧一律由 requestVideoFrameCallback 的 mediaTime 推出，不用 timeupdate。
 * 单镜循环和“连看切点”到达范围最后一帧时，先把这一帧画到盖板上再跳回，下一镜的帧即使被解码出来也不会露出。
 */
export const FramePlayer = forwardRef<FramePlayerHandle, Props>(function FramePlayer({src, poster, label, timeline, loop, rate, initial, onPosition, onMedia, onOnceEnd}, ref) {
  const video = useRef<HTMLVideoElement>(null), cover = useRef<HTMLCanvasElement>(null);
  const [failedUrl, setFailedUrl] = useState(''), [ready, setReady] = useState(false), [notice, setNotice] = useState('');
  const mediaReport = useRef(onMedia); mediaReport.current = onMedia;
  // 换播放地址（现有地址 ⇄ 钉住的版本地址）：记下当时的位置和播放状态，新地址读好后接着放，不重新从头。
  const lastUrl = useRef<string | null>(null), resume = useRef<{time: number; playing: boolean} | null>(null);
  const pos = useRef<PlayerPosition>({time: 0, frame: null, playing: false, exact: false});
  const report = useRef(onPosition); report.current = onPosition;
  const tl = useRef(timeline); tl.current = timeline;
  const rateRef = useRef(rate); rateRef.current = rate;
  const onceEnd = useRef(onOnceEnd); onceEnd.current = onOnceEnd;
  /**
   * 唯一生效的播放范围（独验 P2-1）：单镜循环或连看切点，二者互斥。
   * 只在用户操作时改：导演台锁定/换掉循环范围、点连看、跳转或取消；画面回调只读不改。
   */
  const active = useRef<{kind: 'loop' | 'once'; range: PlayRange} | null>(null);
  // 盖板状态：回绕时盖板显示最近一张核对过的本镜帧，直到跳回后真正呈现出本镜里（且不在回绕区）的帧。
  const covering = useRef<{range: PlayRange; since: number} | null>(null);
  const url = protectedURL(src), posterUrl = poster ? protectedURL(poster) : '';
  const failed = !!url && failedUrl === url;
  if (lastUrl.current !== null && lastUrl.current !== url) resume.current = {time: pos.current.time, playing: pos.current.playing};
  lastUrl.current = url;

  // 播放被随后的暂停或跳转打断（AbortError）不是失败，不提示。
  const playFailed = (error: unknown) => { if (!(error instanceof DOMException && error.name === 'AbortError')) setNotice('浏览器未能开始播放，请再点一次播放。'); };
  const emit = useCallback((patch: Partial<PlayerPosition>) => {
    pos.current = {...pos.current, ...patch}; report.current(pos.current);
  }, []);

  // 盖板只存“确认在本镜范围内”的帧：每呈现一帧，按取到的那一帧自己的时间戳核对，合格才画上去。
  // 直接取视频画面在快放或卡顿时可能已经是后一两帧（实测 2× 时会晚一到两帧），所以不在回绕那一刻现取。
  const coverReady = useRef(false);
  const captureSafe = (element: HTMLVideoElement, range: PlayRange, t: Timeline | null) => {
    const canvas = cover.current; if (!canvas || !element.videoWidth) return;
    if (canvas.width !== element.videoWidth || canvas.height !== element.videoHeight) { canvas.width = element.videoWidth; canvas.height = element.videoHeight; coverReady.current = false; }
    const ctx = canvas.getContext('2d'); if (!ctx) return;
    if (typeof VideoFrame === 'undefined') { // 没有 WebCodecs 的浏览器：退回直接取画面，不能核对时间戳
      try { ctx.drawImage(element, 0, 0, canvas.width, canvas.height); coverReady.current = true; } catch { /* 取不到就不盖 */ }
      return;
    }
    let still: VideoFrame | null = null;
    try {
      still = new VideoFrame(element);
      const seconds = still.timestamp / 1e6, n = t && range.startFrame !== null ? frameAt(t, seconds) : null;
      const inside = n !== null ? n >= range.startFrame! && n < range.endFrame! : seconds >= range.startTime - MARGIN && seconds < range.endTime;
      if (inside) { ctx.drawImage(still, 0, 0, canvas.width, canvas.height); coverReady.current = true; }
    } catch { /* 取不到就保留上一张合格的 */ } finally { still?.close(); }
  };
  const showCover = () => { if (cover.current && coverReady.current) cover.current.dataset.visible = 'true'; };
  const hideCover = () => { covering.current = null; if (cover.current) cover.current.dataset.visible = 'false'; };

  const seek = useCallback((seconds: number) => {
    const element = video.current; if (!element || !Number.isFinite(seconds)) return;
    const end = tl.current ? videoEnd(tl.current) : element.duration;
    element.currentTime = Math.max(0, Number.isFinite(end) ? Math.min(seconds, end - MARGIN) : seconds);
  }, []);

  /** 结束连看（如果正在连看）。 */
  const endOnce = (reason: 'finished' | 'cancelled') => {
    if (active.current?.kind !== 'once') return;
    active.current = null; onceEnd.current?.(reason);
  };
  const loopStart = (range: PlayRange, t: Timeline | null) => t && range.startFrame !== null ? frameMid(t, range.startFrame) : range.startTime + MARGIN;

  const handle: FramePlayerHandle = {
    seekFrame(frame, play = false) {
      const t = tl.current; if (!t) return;
      const n = clampFrame(t, frame); endOnce('cancelled'); hideCover();
      if (!play) video.current?.pause();
      seek(frameMid(t, n));
      if (play) void video.current?.play().catch(playFailed);
    },
    seekTime(seconds, play = false) {
      endOnce('cancelled'); hideCover();
      if (!play) video.current?.pause();
      seek(seconds);
      if (play) void video.current?.play().catch(playFailed);
    },
    step(delta) {
      const element = video.current, t = tl.current; if (!element) return;
      element.pause(); endOnce('cancelled'); hideCover();
      if (t && pos.current.frame !== null) seek(frameMid(t, clampFrame(t, pos.current.frame + delta)));
      else seek(element.currentTime + delta / 24); // 帧未核准：只能按估算步进，界面已标“估算”
    },
    play() {
      setNotice('');
      // 循环中从本镜最后一帧（或镜外）开始播：先回镜首，否则下一帧就是下一镜。
      const a = active.current, t = tl.current, frame = pos.current.frame;
      if (a?.kind === 'loop' && t && a.range.startFrame !== null && frame !== null && loopShouldWrap(a.range as ResolvedSegment, frame, loopLookahead(t, rateRef.current))) seek(frameMid(t, a.range.startFrame));
      void video.current?.play().catch(playFailed); },
    pause() { video.current?.pause(); },
    toggle() { const element = video.current; if (!element) return; if (element.paused) handle.play(); else element.pause(); },
    playOnce(range) {
      // 连看接管循环：把唯一的播放范围换成这一段，旧循环不再参与回调里的判断。
      const t = tl.current; hideCover();
      active.current = {kind: 'once', range};
      seek(t && range.startFrame !== null ? frameMid(t, range.startFrame) : range.startTime);
      setNotice(''); void video.current?.play().catch(playFailed);
    },
    cancelOnce() { endOnce('cancelled'); },
    position() { return pos.current; },
  };
  useImperativeHandle(ref, () => handle);

  // 画面回调：每呈现一帧调用一次。这里是唯一读当前帧的地方。
  useEffect(() => {
    const element = video.current; if (!element || !url) return;
    let live = true, id = 0;
    const onFrame = (_now: number, meta: VideoFrameCallbackMetadata) => {
      if (!live) return;
      const t = tl.current, time = meta.mediaTime, frame = t ? frameAt(t, time) : null;
      const exact = !!t && frame !== null && frame >= 0;
      const a = active.current, lookahead = loopLookahead(t, rateRef.current);
      const frameBased = (r: PlayRange) => exact && r.startFrame !== null && r.endFrame !== null;
      const inside = (r: PlayRange) => frameBased(r) ? frame! >= r.startFrame! && frame! < r.endFrame! : time >= r.startTime - 0.05 && time < r.endTime;
      /** 跳回后“真正回到本镜”：在范围里，且不在回绕区（避免把跳回前残留的最后几帧当成回来了）。 */
      const settledIn = (r: PlayRange) => frameBased(r) ? frame! >= r.startFrame! && !loopShouldWrap(r as ResolvedSegment, frame!, lookahead) : time >= r.startTime - 0.05 && time < r.endTime - 0.05;
      // 盖板还盖着：这一帧是跳回途中呈现的（可能是下一镜的帧），不报给界面。
      let hiddenFrame = false;
      if (covering.current) {
        if (settledIn(covering.current.range)) hideCover();
        else {
          hiddenFrame = true;
          // 跳转迟迟不生效（例如卡顿吞掉了这次跳转）：重新跳一次，不卡死在盖板上。
          if (performance.now() - covering.current.since > 600) { covering.current.since = performance.now(); seek(loopStart(covering.current.range, t)); }
        }
      }
      if (a && !element.paused && !covering.current) {
        if (a.kind === 'loop') {
          const r = a.range, isIn = inside(r);
          if (isIn) captureSafe(element, r, t);
          const wrap = frameBased(r) ? loopShouldWrap(r as ResolvedSegment, frame!, lookahead) : time >= r.endTime - 0.05 || time < r.startTime - 0.05;
          if (wrap) {
            // 卡顿后第一次回调可能已经在镜外：照样盖上最近一张核对过的本镜帧、跳回锁定范围的起点；
            // 不把镜外这一帧报给界面，也不据此改动循环范围。
            showCover();
            covering.current = {range: r, since: performance.now()};
            seek(loopStart(r, t));
            if (!isIn) hiddenFrame = true;
          }
        } else {
          const r = a.range;
          const done = frameBased(r) ? frame! >= r.endFrame! - 1 : time >= r.endTime - 0.05;
          if (done) {
            element.pause();
            // 停在范围最后一帧：暂停时播放头可能已越过，按帧中点重新定位。
            if (frameBased(r)) seek(frameMid(t, r.endFrame! - 1)); else seek(r.endTime - 0.02);
            endOnce('finished');
          }
        }
      }
      if (!hiddenFrame) emit({time, frame: exact ? frame : null, exact});
      id = element.requestVideoFrameCallback(onFrame);
    };
    if (hasFrameCallback) id = element.requestVideoFrameCallback(onFrame);
    return () => { live = false; if (hasFrameCallback) element.cancelVideoFrameCallback(id); };
  }, [url, emit]);

  useEffect(() => { if (video.current) video.current.playbackRate = rate; }, [rate, ready]);
  // 帧表比视频晚到（合同 v0.2：第二步单独请求）：暂停中不会有新画面回调，主动定位到当前帧中点，读出实际呈现帧。
  useEffect(() => {
    const element = video.current;
    if (!timeline || !ready || !element || !element.paused) return;
    seek(frameMid(timeline, seekFrameFor(timeline, element.currentTime)));
  }, [timeline, ready, seek]);
  // 导演台锁定或换掉循环范围（只在用户开循环、主动换镜时发生）：开循环会接管正在进行的连看；旧盖板作废。
  useEffect(() => {
    hideCover(); coverReady.current = false;
    if (loop) {
      endOnce('cancelled');
      active.current = {kind: 'loop', range: loop};
      const element = video.current;
      if (element && element.paused) captureSafe(element, loop, tl.current); // 暂停时开循环：先存一张本镜帧备用
    } else if (active.current?.kind === 'loop') active.current = null;
  }, [loop?.startFrame, loop?.endFrame, loop?.startTime, loop?.endTime]);

  // 卸载即停：同一时间只有一个播放器出声。
  useEffect(() => () => { const element = video.current; if (element) { element.pause(); element.removeAttribute('src'); element.load(); } }, []);

  const onLoaded = () => {
    const element = video.current!, t = tl.current, again = resume.current;
    element.playbackRate = rateRef.current;
    resume.current = null;
    const from = again ? {frame: null, time: again.time, playing: again.playing} : initial;
    const start = t && from.frame !== null ? frameMid(t, clampFrame(t, from.frame))
      : t && from.time !== null ? frameMid(t, seekFrameFor(t, from.time))
      : from.time ?? 0;
    seek(start); setReady(true);
    if (!hasFrameCallback) emit({time: start, frame: null, exact: false});
    if (from.playing) handle.play();
    mediaReport.current?.({url, state: 'loaded', width: element.videoWidth || undefined, height: element.videoHeight || undefined});
  };

  if (!url || failed) return <div className="dd-stage dd-stage-empty" role="alert"><AlertCircle size={28}/><p>{failed ? '浏览器无法播放这条视频，请返回生成视频核对文件。' : '没有可用的受保护视频地址，请返回生成视频刷新资料。'}</p></div>;
  return <div className="dd-stage" data-ready={ready || undefined}>
    <video ref={video} src={url} poster={posterUrl || undefined} playsInline preload="auto" aria-label={label}
      onLoadedMetadata={onLoaded} onError={() => { resume.current = resume.current || {time: pos.current.time, playing: pos.current.playing}; setFailedUrl(url); mediaReport.current?.({url, state: 'error'}); }}
      onPlay={() => emit({playing: true})} onPause={() => emit({playing: false})}
      onSeeked={() => { if (!hasFrameCallback && video.current) emit({time: video.current.currentTime}); }}
      onTimeUpdate={() => { if (!hasFrameCallback && video.current) emit({time: video.current.currentTime, frame: null, exact: false}); }}
      onClick={() => handle.toggle()}/>
    <canvas ref={cover} className="dd-cover" data-visible="false" aria-hidden="true"/>
    {!ready && <p className="dd-stage-note" role="status">正在读取实片…</p>}
    {notice && <p className="dd-stage-note" role="status">{notice}</p>}
    {!hasFrameCallback && <p className="dd-stage-note dd-stage-warn" role="status">这个浏览器不能逐帧读取画面时间：只显示时间，帧未核准。</p>}
  </div>;
});
