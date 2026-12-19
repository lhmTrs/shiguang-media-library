import React, {useEffect, useMemo, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {AlertTriangle, ArrowLeft, ChevronDown, ChevronLeft, ChevronRight, Flag, Pause, Play, RefreshCw, Repeat, ScanLine, SkipBack, SkipForward, StepBack} from 'lucide-react';
import {FramePlayer, frameCallbackSupported, type FramePlayerHandle, type PlayerPosition, type PlayRange} from './FramePlayer';
import {firstFrameFrom, formatFrame, formatTime, frameAt, frameCount, frameStart, nearestCut, normalizeTimeline, resolutionAt, resolveSegments, videoEnd, type ResolvedSegment} from './frame-model.mjs';
import {useShotThumbnails} from './shotThumbnails';
import {ReviewPanel} from './ReviewPanel';
import {versionPath} from './reviewClient';
import {pages,type SavedNote} from './reviewModel';
import {precisionLabel, uniqueNotes,deskNote,seconds} from './desk-adapter.mjs';
import type {DeskData, DeskImage, DeskNote, DeskShot, DeskText, DeskVideo, DirectorDeskApi, ReviewMark, WatchReason} from './types';
import './director-desk.css';

export type DeskExit = {time: number; frame: number | null; playing: boolean};
/** 按 M 那一刻的证据：帧号和内容版本只在“播的确是这一版”且读到实际呈现帧时才给（勘误第 5、13、17 条）。 */
export type MarkEvidence = {time: number; observedFrameIndex: number | null; frameObservation: 'presented' | 'unknown';
  snapshotId?:string|null;mappingId?:string|null;
  contentVersionId: string | null; timingRevision: string | null; preparationOperationId: string | null};
type Props = {
  video: DeskVideo; api: DirectorDeskApi;
  initial: {frame: number | null; time: number | null; playing: boolean};
  /** 按确认的内容版本取本地点：current 是这一版（或未核对时同源修订的待核点），others 是同源的其他点。 */
  onSaved:(id:string)=>void;
  marksFor: (contentVersionId: string | null) => {current: ReviewMark[]; others: ReviewMark[]};
  storageError: string | null;
  onMark: (evidence: MarkEvidence) => void;
  onPosition: (position: PlayerPosition) => void;
  onClose: (exit: DeskExit) => void;
};

const RATES = [0.25, 0.5, 1, 1.5, 2];
const CUT_SIDE_SECONDS = 1;
const noteKind: Record<DeskNote['kind'], string> = {seen: '实际所见', cause: '原因推测', note: '批注'};
const imageRole: Record<string, string> = {reference: '参考图', first_frame: '首帧', last_frame: '尾帧', camera_map: '机位图'};
const WATCH_TEXT: Record<WatchReason, string> = {
  'content-changed': '视频内容和登记时不同，待核',
  'source-replaced': '核对过程中源文件或记录变了',
  'media-unverified': '还不能确认播放的就是这一版',
  'preparation-timeout': '内容身份核对还没结束',
  'preparation-failed': '内容身份核对没有完成',
  storage: '审片存储暂不可用或未就绪',
  maintenance: '素材库正在维护或等待重启',
  'library-changed': '素材库已经切换',
  session: '本机会话已失效',
  forbidden: '没有权限读取审片资料',
  'not-found': '找不到这条视频或审片资料',
  network: '网络或本机服务暂时连不上',
  server: '审片服务出错',
  busy: '另一处正在核对这条视频',
};
const ISSUE_TEXT: Record<string, string> = {
  unsegmented: '这次提交没有按镜拆分，下面是整份实际提交（未分镜）。',
  'out-of-range': '按镜范围超出了提交全文，没法可靠拆分，下面是整份实际提交。',
  overlap: '按镜范围互相重叠，没法可靠拆分，下面是整份实际提交。',
  'not-utf8-boundary': '按镜范围切在字符中间，没法可靠拆分，下面是整份实际提交。',
};
const absolute = (url: string) => { try { return new URL(url, location.origin).href; } catch { return url; } };

function OriginalText({title, value, missing, children}: {title: string; value: DeskText | null; missing: string; children?: React.ReactNode}) {
  return <section className="dd-original" aria-label={title}>
    <header><h3>{title}</h3>{value ? <span className="dd-tag">{value.version}{value.origin === 'backfill' ? ' · 事后补录' : ''}{value.verified ? '' : ' · 未核实'}</span> : <span className="dd-tag" data-tone="bad">缺</span>}</header>
    {children}
    {value ? value.text === '' ? <p className="dd-muted">（原文为空）</p> : <pre>{value.text}</pre> : <p className="dd-missing"><strong>缺</strong>{missing}</p>}
  </section>;
}

/** 一张参考图或机位图：只用后端给的地址；取图失败（被拒、不符）就显示读不到，不换最新版。 */
function ImageItem({item}: {item: DeskImage}) {
  const [failed, setFailed] = useState(false);
  const show = item.availability === 'available' && !!item.previewUrl && !failed;
  return <li data-state={failed ? 'rejected' : item.availability}>
    {show ? <img src={item.previewUrl!} alt={item.label} loading="lazy" onError={() => setFailed(true)}/> : <span className="dd-ref-missing">{failed ? '读不到' : item.availability === 'mismatch' ? '不符' : '缺失'}</span>}
    <span>{item.order !== null && <b>{item.order} · </b>}{imageRole[item.role] || item.role} · {item.label}</span>
    {!show && <small className="dd-muted">{failed ? '取图被拒或字节对不上，请重新核对；不换成最新版。' : item.availability === 'mismatch' ? '这一版本的字节和当次记录不一致，不换成最新版。' : '这一版本已经找不到，不换成最新版。'}</small>}
  </li>;
}
function Images({title, items}: {title: string; items: DeskImage[]}) {
  if (!items.length) return null;
  return <details className="dd-shared dd-refs"><summary>{title} {items.length} 张</summary><ol>{items.map(item => <ImageItem key={item.key} item={item}/>)}</ol></details>;
}

function segmentLabel(seg: ResolvedSegment) {
  if (seg.startFrame !== null && seg.endFrame !== null) return `${formatFrame(seg.startFrame)}–${formatFrame(seg.endFrame - 1)}`;
  return `${formatTime(seg.startTime)}–${formatTime(seg.endTime)}`;
}

/** 分镜导演台：叠在生成视频列表上面的同窗口全屏层，只读对照当次原文。 */
export function DirectorDesk({video, api, initial, onSaved, marksFor, storageError, onMark, onPosition, onClose}: Props) {
  const dialog = useRef<HTMLDialogElement>(null), player = useRef<FramePlayerHandle>(null);
  const [data, setData] = useState<DeskData | null>(null), [error, setError] = useState('');
  const [position, setPosition] = useState<PlayerPosition>({time: initial.time ?? 0, frame: null, playing: false, exact: false});
  /**
   * 单镜循环锁定的范围：只在用户开循环、主动换镜或跳到别的镜时改，画面回调绝不改它（独验 P2-2）。
   * 连看切点进行中时不循环：两者互斥，同一时刻只有一个播放范围（独验 P2-1）。
   */
  const [loopRange, setLoopRange] = useState<ResolvedSegment | null>(null), [cutRunning, setCutRunning] = useState(false);
  const [rate, setRate] = useState(1), [notesOpen, setNotesOpen] = useState(true), [othersOpen, setOthersOpen] = useState(false);
  const positionRef = useRef(position); positionRef.current = position;
  const closeRef = useRef(onClose); closeRef.current = onClose;
  // 每次“重新打开对照”都重走一遍入口和准备；播放器不卸载，接着放。
  const refreshVersion=useRef<string|null>(null);
  const [openKey, setOpenKey] = useState(0), [retryTiming, setRetryTiming] = useState(false), [mounted, setMounted] = useState(false);
  /** 实际读成功的地址、读失败的版本地址（勘误第 5 条：对照要等版本地址真的放得出来）。 */
  const [loadedUrls, setLoadedUrls] = useState<string[]>([]), [failedVersionUrl, setFailedVersionUrl] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    setError(''); setFailedVersionUrl('');
    // A metadata save must not replace the decoder with the unverified preview while the same version is re-read.
    const pinned=refreshVersion.current;
    api.open(video, value => {
      if(pinned && value.status.phase==='checking')return;
      if(pinned && value.status.phase==='ready' && value.status.contentVersionId===pinned &&
        ['not_requested','pending'].includes(value.status.timing))return;
      refreshVersion.current=null;
      setData(value);setMounted(true);
    }, controller.signal, {initialTime: positionRef.current.time || initial.time || 0, retryTiming})
      .catch(e => { if (!controller.signal.aborted) { setError(e instanceof Error ? e.message : String(e)); setMounted(true); } });
    return () => controller.abort();
  }, [api, video.id, video.revision, openKey]);

  useEffect(() => {
    const node = dialog.current!, overflow = document.body.style.overflow, scrollX = window.scrollX, scrollY = window.scrollY;
    node.showModal(); document.body.style.overflow = 'hidden';
    return () => { node.close(); document.body.style.overflow = overflow; window.scrollTo(scrollX, scrollY); };
  }, []);

  const status = data?.status;
  const versionUrl = status?.versionMedia?.url || '';
  const versionFailed = !!versionUrl && failedVersionUrl === absolute(versionUrl);
  const playUrl = versionUrl && !versionFailed ? versionUrl : video.mediaUrl;
  const mediaConfirmed = !!versionUrl && !versionFailed && loadedUrls.includes(absolute(versionUrl));
  /** 能对照：原文就位，且播放器确实在放这一内容版本。否则只看片：不显示原文、不做帧映射、不把点归到版本。 */
  const compare = !error && status?.phase === 'ready' && mediaConfirmed;
  const watchReason: WatchReason | null = status?.phase === 'watch-only' ? status.reason : versionFailed ? 'media-unverified' : null;

  const timeline = useMemo(() => compare ? normalizeTimeline(data?.timeline) : null, [data, compare]);
  const segments = useMemo(() => compare && data ? resolveSegments(timeline, data.segments) : [], [data, timeline, compare]);
  const shotByKey = useMemo(() => new Map((data?.shots || []).map(shot => [shot.shotKey, shot])), [data]);
  const resolution = resolutionAt(segments, position.frame, position.time);
  const current = resolution.indices.length === 1 ? resolution.indices[0] : -1;
  const strip=useShotThumbnails(compare&&data?.client?versionUrl:'',segments,timeline,current);
  const segment = current >= 0 ? segments[current] : undefined;
  const shotsOf = (index: number) => (data?.segments[index]?.shotKeys || []).map(key => shotByKey.get(key)).filter((shot): shot is DeskShot => !!shot);
  const shots = current >= 0 ? shotsOf(current) : [];
  const candidates = resolution.state === 'ambiguous' ? resolution.indices.flatMap(shotsOf) : [];
  const total = frameCount(timeline);
  const end = timeline ? videoEnd(timeline) : video.durationMs / 1000;
  const label = precisionLabel({precision: !data || data.source === 'pending-backend' || watchReason ? 'time_only' : status?.timingPrecision ?? 'time_only',
    timelineOk: !!timeline, frameCallback: frameCallbackSupported, mediaConfirmed: compare, exact: position.exact && position.frame !== null});
  const atEnd = !!timeline && !position.exact && position.time >= videoEnd(timeline) - 1e-5;

  const exit = (): DeskExit => ({time: positionRef.current.time, frame: positionRef.current.frame, playing: positionRef.current.playing});
  const close = () => closeRef.current(exit());
  const reopen = (timing = false) => { setRetryTiming(timing); setOpenKey(k => k + 1); };
  // 地址栏里带着帧号进来（刷新、前进）时，帧表可能晚于视频到手：到手后再定位到那一帧，定位前不改写地址栏。
  const initialApplied = useRef(initial.frame === null);
  const settled = !!data && (data.source === 'pending-backend' || status?.phase === 'watch-only' || versionFailed || compare && ['ready', 'failed', 'unverified', 'timeout'].includes(status!.timing));
  useEffect(() => {
    if (initialApplied.current || !player.current) return;
    if (timeline && initial.frame !== null) player.current.seekFrame(initial.frame, initial.playing);
    else if (settled) initialApplied.current = true;
  }, [timeline, settled, mounted]);
  const report = (next: PlayerPosition) => {
    setPosition(next);
    if (!initialApplied.current && next.exact && next.frame === initial.frame) initialApplied.current = true;
    if (initialApplied.current) onPosition(next);
  };
  const onMedia = (event: {url: string; state: 'loaded' | 'error'}) => {
    if (event.state === 'loaded') setLoadedUrls(old => old.includes(event.url) ? old : [...old, event.url]);
    else if (versionUrl && event.url === absolute(versionUrl)) setFailedVersionUrl(event.url);
  };

  /** 用户主动跳到某处：开着循环就把循环换到那一镜（没有唯一镜就关掉循环）。 */
  const relock = (frame: number | null, time: number) => {
    if (!loopRange) return;
    const hit = resolutionAt(segments, frame, time);
    setLoopRange(hit.indices.length === 1 ? segments[hit.indices[0]] : null);
  };
  const userSeekFrame = (n: number, play = false) => { relock(n, timeline ? frameStart(timeline, n) : NaN); player.current?.seekFrame(n, play); };
  const userSeekTime = (t: number, play = false) => { relock(timeline ? frameAt(timeline, t) : null, t); player.current?.seekTime(t, play); };
  const userStep = (delta: number) => {
    const p = positionRef.current;
    if (timeline && p.frame !== null) { const n = Math.max(0, Math.min(total - 1, p.frame + delta)); relock(n, frameStart(timeline, n)); }
    player.current?.step(delta);
  };
  const toggleLoop = () => {
    if (loopRange) { setLoopRange(null); return; }
    if (segment && Number.isFinite(segment.startTime)) { setLoopRange(segment); setCutRunning(false); } // 开循环接管连看（播放器会结束连看）
  };
  // 帧表晚到时段落会重算：按原来的段落标识换成新对象，范围不变（这不是回调改范围）。
  useEffect(() => { setLoopRange(old => old ? segments.find(s => s.key === old.key) || null : old); }, [segments]);
  // 退出对照（只看片）时循环一并停用。
  useEffect(() => { if (!compare) setLoopRange(null); }, [compare]);

  const goSegment = (index: number, play = positionRef.current.playing) => {
    const target = segments[index]; if (!target || !player.current) return;
    if (loopRange) setLoopRange(target); // 用户主动换镜：循环换到这一镜
    if (target.startFrame !== null && timeline) player.current.seekFrame(target.startFrame, play);
    else if (Number.isFinite(target.startTime)) player.current.seekTime(target.startTime, play);
  };
  const fromShotStart = () => { if (segment) goSegment(current, true); };
  const cutCheck = () => {
    if (!timeline || !player.current) return;
    if (cutRunning) { player.current.cancelOnce(); return; } // 再点一次取消连看
    setLoopRange(null); // 连看接管循环
    const cut = nearestCut(segments, position.frame ?? frameAt(timeline, position.time));
    if (cut < 0) return;
    const cutTime = frameStart(timeline, cut);
    const startFrame = Math.max(0, frameAt(timeline, cutTime - CUT_SIDE_SECONDS)), endFrame = Math.min(total, firstFrameFrom(timeline, cutTime + CUT_SIDE_SECONDS));
    setCutRunning(true);
    player.current.playOnce({startFrame, endFrame, startTime: frameStart(timeline, startFrame), endTime: frameStart(timeline, endFrame)});
  };
  const cutTarget = timeline && segments.length ? nearestCut(segments, position.frame ?? frameAt(timeline, position.time)) : -1;
  const [chosen,setChosen]=useState('');
  const [saved,setSaved]=useState<SavedNote[]>([]);
  const [notesReady,setReady]=useState(false),[noteError,setNoteError]=useState('');
  const [readKey,readAgain]=useState(0);
  const review=compare?data?.review:null,client=data?.client;
  useEffect(()=>{
    setSaved([]);setReady(false);setNoteError('');
    if(!client||!review||!status?.contentVersionId||status.notes!=='ready')return;
    const controller=new AbortController();
    const version=status.contentVersionId;
    pages<SavedNote>(client,versionPath(video,version)+'/notes',controller.signal,review.mapping.id).then(list=>{
      if(controller.signal.aborted)return;
      if(list.some(n=>n.contentVersionId!==version)||new Set(list.map(n=>n.id)).size!==list.length)throw Error('批注归属有变化，请刷新。');
      setSaved(list.sort((a,b)=>seconds(a.capture.time)-seconds(b.capture.time)));setReady(true);
    }).catch(e=>{if(!controller.signal.aborted)setNoteError(e.message);});
    return ()=>controller.abort();
  },[review,client,status?.contentVersionId,status?.notes,readKey]);
  const mark = () => {
    const p = positionRef.current, exact = compare && p.exact && p.frame !== null;
    onMark({snapshotId:review?.snapshot?.id??null,mappingId:review?.mapping.id??null,time: p.time, observedFrameIndex: exact ? p.frame : null, frameObservation: exact ? 'presented' : 'unknown',
      contentVersionId: compare ? status?.contentVersionId ?? null : null, timingRevision: exact ? status?.timingRevision ?? null : null,
      preparationOperationId: compare ? status?.preparationOperationId ?? null : null});
  };
  const marks = marksFor(compare ? status?.contentVersionId ?? null : null);

  function keys(e: React.KeyboardEvent<HTMLDialogElement>) {
    const target = e.target as HTMLElement;
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || target.closest('input, select, textarea, [contenteditable="true"]')) return;
    const p = player.current; if (!p) return;
    const key = e.key.toLowerCase();
    if (e.key === ' ' && !target.closest('button, summary')) { e.preventDefault(); if (!e.repeat) p.toggle(); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      if (e.shiftKey) { if (current >= 0) goSegment(Math.max(0, current + (e.key === 'ArrowLeft' ? -1 : 1))); }
      else userStep(e.key === 'ArrowLeft' ? -1 : 1);
    }
    else if (key === 'm' && !e.repeat) { e.preventDefault(); mark(); }
    else if (key === 'l' && !e.repeat) { e.preventDefault(); toggleLoop(); }
  }

  const scrubMax = timeline ? total - 1 : Math.max(0.001, end);
  const scrubValue = timeline ? Math.max(0, position.frame ?? frameAt(timeline, position.time)) : position.time;
  const pct = (seconds: number) => `${Math.max(0, Math.min(100, seconds / Math.max(end, 0.001) * 100))}%`;
  const promptIssue = data?.segmentationIssue ? ISSUE_TEXT[data.segmentationIssue] || `按镜范围核对不通过（${data.segmentationIssue}），下面是整份实际提交。` : '';
  const shownNotes = (list: DeskShot[]) => review ? saved.filter(n=>{
    if(!review.snapshot||!segments.length)return true;
    const r=n.currentResolution;
    if(segment&&r.segmentIds?.length)return r.segmentIds.includes(segment.key);
    if(!segment&&!list.length)return !r.segmentIds?.length&&!r.designShotIds.length;
    return list.some(s=>r.designShotIds.includes(s.shotKey));
  }).map(deskNote) : uniqueNotes(list.map(s => s.notes));

  const reopenButton = <button type="button" className="dd-reopen" onClick={() => reopen()}><RefreshCw size={14}/>重新打开对照</button>;
  const watchPanel = (reason: WatchReason | null, message: string) => <div className="dd-pending" role={reason === 'library-changed' || reason === 'session' ? 'alert' : 'status'}>
    <AlertTriangle size={16}/><div><strong>{reason ? WATCH_TEXT[reason] : '只看片'}，现在只能看片</strong>
      {message && (!reason || message !== WATCH_TEXT[reason]) && <p>{message}</p>}
      <p className="dd-muted">原文对照、逐帧定位、把打点归到这一版都已停用；视频按生成视频里的现状播放（如果仍有权限）。</p>
      {reason === 'library-changed' || reason === 'session' ? <button type="button" className="dd-reopen" onClick={() => location.reload()}><RefreshCw size={14}/>刷新页面</button> : reopenButton}</div></div>;
  const wholeDocs = (heading: string) => <>
    <p className="dd-muted">{heading}</p>
    <OriginalText title="原分镜（整份）" value={data?.storyboardDocument ?? null} missing="这次没有留存整份分镜稿。"/>
    <OriginalText title="当次实发提示词（整份）" value={data?.wholePrompt ?? null} missing="这次没有留存实际发出的提示词。"/>
  </>;
  const notesBlock = (list: DeskShot[]) => <section className="dd-notes" aria-label="已有观察与判断">
    {data?.status.notes !== 'ready' ? <p className="dd-muted">已有观察与判断：服务端意见记录在下一批接入，现在读不到（不等于没有意见）。</p> : <>
      <button type="button" className="dd-notes-toggle" aria-expanded={notesOpen} onClick={() => setNotesOpen(open => !open)}>
        <ChevronDown size={14} className={notesOpen ? undefined : 'dd-rotated'}/>{review&&!segments.length?'全片观察与判断':'已有观察与判断'}</button>
      {notesOpen && (shownNotes(list).length ? <ul>{shownNotes(list).map(note => <li key={note.id} data-kind={note.kind}>
        <header><span className="dd-tag" data-tone={note.kind === 'cause' ? 'warn' : undefined}>{noteKind[note.kind]}</span><strong>{note.author}</strong>{note.authorKind === 'agent' && <span className="dd-tag">AI 执行者</span>}
          {(Number.isInteger(note.frame) || Number.isFinite(note.time)) && <button type="button" className="dd-note-at" onClick={() => { if (timeline && Number.isInteger(note.frame)) userSeekFrame(note.frame!); else if (Number.isFinite(note.time)) userSeekTime(note.time); }}>
            {Number.isInteger(note.frame) && timeline ? formatFrame(note.frame) : formatTime(note.time)}</button>}</header>
        <p>{note.text || <span className="dd-muted">（未写原话）</span>}</p></li>)}</ul> : <p className="dd-muted">这一镜在服务端还没有观察或批注。</p>)}
    </>}
  </section>;

  return createPortal(<dialog ref={dialog} className="dd-desk" aria-label="分镜导演台" onKeyDown={keys}
    onCancel={e => { e.preventDefault(); close(); }}>
    <header className="dd-top">
      <button type="button" className="dd-back" onClick={close} autoFocus><ArrowLeft size={16}/>返回生成视频</button>
      <div className="dd-title"><small>分镜导演台</small><strong title={video.name}>{video.name}</strong></div>
      <span className="dd-readonly" title="审片只读：不会修改正式分镜、提示词、采用关系或剪辑片段">{review?'原稿只读':'只读审片'}</span>
      {data?.source === 'fixture' && <span className="dd-tag" data-tone="warn" title="本机开关打开的合成数据，不是这条视频的真实留存">合成样例数据</span>}
      {data && data.source !== 'pending-backend' && !compare && <span className="dd-tag" data-tone="warn" title="还不能确认播放的画面就是当次内容版本">只看片 · 不是钉住的版本</span>}
      {compare && data?.provenance && <span className="dd-provenance">资料记录人 · {data.provenance.verifiedBy}</span>}
    </header>
    <div className="dd-body">
      <section className="dd-left" aria-label="实片">
        {mounted ? <FramePlayer ref={player} src={playUrl} poster={video.thumbnailUrl} label={`实片：${video.name}`} timeline={timeline}
          loop={loopRange} rate={rate} initial={initial} onPosition={report} onMedia={onMedia} onOnceEnd={() => setCutRunning(false)}/>
          : <div className="dd-stage"><p className="dd-stage-note" role="status">正在读取…</p></div>}
        <div className="dd-scrub">
          <div className="dd-scrub-marks" aria-hidden="true">
            {segments.slice(1).map(seg => Number.isFinite(seg.startTime) && <span key={seg.key} className="dd-scrub-cut" style={{left: pct(seg.startTime)}}/>)}
            {marks.current.map(m => <span key={m.id} className="dd-scrub-mark" style={{left: pct(m.time)}}/>)}
          </div>
          <input type="range" aria-label={timeline ? '定位到帧' : '定位到时间'} min={0} max={scrubMax} step={timeline ? 1 : 0.001} value={scrubValue}
            onChange={e => { const value = Number(e.target.value); if (timeline) userSeekFrame(value); else userSeekTime(value); }}/>
        </div>
        <div className="dd-controls" role="toolbar" aria-label="播放控制">
          <span className="dd-readout" aria-live="off">
            <span className="dd-timecode" data-testid="dd-time">{formatTime(position.time)}</span>
            {label.kind === 'verified' && <span className="dd-frame" data-testid="dd-frame">{formatFrame(position.frame)}<small> / {total}</small></span>}
            <span className="dd-tag" data-testid="dd-precision" data-tone={label.kind === 'verified' ? undefined : 'warn'}>{atEnd ? '画面已结束（音频尾）' : label.text}</span>
            {compare && !timeline && status?.timing === 'pending' && <span className="dd-muted" role="status">帧表核对中</span>}
            {compare && !timeline && ['failed', 'unverified', 'timeout'].includes(status?.timing || '') && <button type="button" className="dd-link" onClick={() => reopen(true)}>重试帧表</button>}
          </span>
          <span className="dd-group">
            <button type="button" aria-label="上一镜" title="上一镜（⇧←）" disabled={current <= 0} onClick={() => goSegment(current - 1)}><SkipBack size={15}/></button>
            <button type="button" aria-label="上一帧" title="上一帧（←）" onClick={() => userStep(-1)}><ChevronLeft size={16}/></button>
            <button type="button" className="dd-play" aria-label={position.playing ? '暂停' : '播放'} title="播放 / 暂停（空格）" onClick={() => player.current?.toggle()}>{position.playing ? <Pause size={16}/> : <Play size={16}/>}</button>
            <button type="button" aria-label="下一帧" title="下一帧（→）" onClick={() => userStep(1)}><ChevronRight size={16}/></button>
            <button type="button" aria-label="下一镜" title="下一镜（⇧→）" disabled={current < 0 || current >= segments.length - 1} onClick={() => goSegment(current + 1)}><SkipForward size={15}/></button>
          </span>
          <span className="dd-group">
            <button type="button" disabled={!segment} onClick={fromShotStart}><StepBack size={14}/>从本镜开头</button>
            <button type="button" aria-pressed={!!loopRange} disabled={!segment && !loopRange} title="单镜循环（L）：锁定在开启时这一镜，只在本镜范围内循环，不混入下一镜；开启会取消正在进行的连看" onClick={toggleLoop}><Repeat size={14}/>单镜循环</button>
            <button type="button" aria-pressed={cutRunning} disabled={!cutRunning && cutTarget < 0} title={cutRunning ? '正在连看，再点一次取消' : cutTarget >= 0 ? `连看 ${formatFrame(cutTarget - 1)} | ${formatFrame(cutTarget)} 切点前后各 ${CUT_SIDE_SECONDS} 秒；会关掉单镜循环` : '没有已知切点'} onClick={cutCheck}><ScanLine size={14}/>连看切点</button>
          </span>
          <label className="dd-rate">倍速<select value={rate} onChange={e => setRate(Number(e.target.value))}>{RATES.map(r => <option key={r} value={r}>{r}×</option>)}</select></label>
        </div>
        <div className="dd-marks-row">
          <button type="button" className="dd-mark" title="在当前位置打点（M），播放不停" onClick={mark}><Flag size={14}/>打点</button>
          {marks.current.length ? <ul className="dd-marks" aria-label="本次打点">
            {marks.current.map(m => <li key={m.id}><button type="button" title={m.observedFrameIndex === null ? '按键时没有确认的实际帧，只记了时间' : '按键时实际呈现的帧'} onClick={() => { if(review)setChosen(m.id); const f = timeline ? m.observedFrameIndex??frameAt(timeline, m.time) : -1; if (timeline && f >= 0) userSeekFrame(f); else userSeekTime(m.time); }}>
              <Flag size={12}/><span className="dd-timecode">{formatTime(m.time)}</span>{m.observedFrameIndex !== null && <span className="dd-frame">{formatFrame(m.observedFrameIndex)}</span>}<span className="dd-tag" data-tone="warn">{m.contentVersionId ? '未保存' : '未保存 · 待核'}</span></button></li>)}
          </ul> : <span className="dd-muted">按 M 在当前位置打点，播放不停。</span>}
          {!!marks.others.length && <button type="button" className="dd-link" aria-expanded={othersOpen} onClick={() => setOthersOpen(o => !o)}>待核的其他点 {marks.others.length} 条</button>}
          <span className="dd-muted" role="note">{storageError ? `${storageError}。` : ''}{review?'点击时间补原话。未保存的点仅保留到关闭标签页。':'打点只存在本机、未保存；关闭标签页会丢失未保存的点。'}</span>
          {othersOpen && <ul className="dd-marks" aria-label="待核的其他点">{marks.others.map(m => <li key={m.id}><span className="dd-tag" data-tone="warn" title="换过片、旧版本或没核对过的点：不能自动归到现在这一版">
            <span className="dd-timecode">{formatTime(m.time)}</span> · 修订 {m.sourceRevision}{m.contentVersionId ? ' · 另一版本' : ' · 未核对'}</span>
              {review&&!m.contentVersionId&&m.sourceRevision===status!.sourceRevision&&<button type="button" onClick={()=>userSeekTime(m.time)}>按时间查看</button>}</li>)}</ul>}
        </div>
      </section>
      <aside className="dd-right" aria-label="当前镜原文">
        {error ? <div className="dd-pending" role="alert"><AlertTriangle size={15}/><div><strong>读取当次资料失败</strong><p>{error}</p>{reopenButton}</div></div>
          : !data ? <p className="dd-muted" role="status">正在读取当次资料…</p>
          : data.source === 'pending-backend' ? <div className="dd-pending" role="status"><AlertTriangle size={16}/><div><strong>当次原文还没有来源</strong><p>{data.pendingReason}</p><p>原分镜：<b>缺</b>　当次实发提示词：<b>缺</b>　实片切点：<b>缺</b></p></div></div>
          : watchReason ? watchPanel(watchReason, versionFailed ? '这一版的播放地址先前确认能放，真正读取时被拒，已退回生成视频里的当前文件。' : status?.message || '')
          : status?.phase === 'checking' ? <div className="dd-pending" role="status"><AlertTriangle size={16}/><div><strong>正在核对</strong><p>正在核对这条视频的内容身份，核对完就显示当次原文（不用等帧表）。</p></div></div>
          : !compare ? <div className="dd-pending" role="status"><AlertTriangle size={16}/><div><strong>正在确认播放的就是这一版</strong><p>确认前不显示原文，也不做帧映射。</p></div></div>
          : <>
            {review&&client&&<ReviewPanel key={status!.contentVersionId} data={data} video={video} frame={position.exact?position.frame:null} total={total} seek={userSeekFrame} jump={userSeekTime}
              marks={marks.current} onSaved={onSaved} refresh={()=>{setLoopRange(null);setCutRunning(false);setChosen('');refreshVersion.current=status!.contentVersionId;reopen();}} chosen={chosen} setChosen={setChosen}
              notes={saved} notesReady={notesReady} reloadNotes={()=>readAgain(k=>k+1)}/>}
            {review&&noteError&&<p role="alert">{noteError} <button onClick={()=>readAgain(k=>k+1)}>重新读取批注</button></p>}
            {review&&<details className="dd-shared"><summary>当次提交全文与机位图</summary>
              <pre>{data.wholePrompt?.text??'缺实发原文'}</pre>
              {review.snapshot?.wholeClipIntent&&<p>{review.snapshot.wholeClipIntent}</p>}
              {data.shots.map(s=><Images key={s.shotKey} title={'镜 '+s.number+' 机位图'} items={s.cameraMaps}/>)}
            </details>}
            {status!.notices.map(text => <p key={text} className="dd-pending dd-notice" role="status"><AlertTriangle size={15}/>{text}</p>)}
            {status!.snapshot === 'missing' ? null
              : resolution.state === 'ambiguous' ? <>
                <header className="dd-shot-head"><h2>计划时段重叠</h2><p className="dd-shot-range"><span className="dd-tag" data-tone="warn">无法确定是哪一镜</span>
                  <span>候选：{candidates.map(s => `镜 ${s.number}`).join(' / ')}</span></p></header>
                {wholeDocs('片内计划在这里重叠，不替你选一镜；下面是整份原文。')}
              </> : !segment ? <>
                <header className="dd-shot-head"><h2>这里不在任何计划段里</h2></header>
                {wholeDocs('这一时刻没有对应的计划时段，不吸附到最近的镜；下面是整份原文。')}
              </> : <>
                <header className="dd-shot-head">
                  <h2>{shots.length ? shots.map(s => `镜 ${s.number}`).join(' + ') : '额外镜'}{shots.length === 1 && shots[0].title ? <span>{shots[0].title}</span> : null}</h2>
                  <p className="dd-shot-range">
                    <span className="dd-tag" data-tone={segment.estimated ? 'warn' : undefined}>{segment.estimated ? '按计划估算' : '切点已核准'}</span>
                    <span>实片 <b className="dd-timecode">{segmentLabel(segment)}</b></span>
                    {segment.startFrame !== null && <span className="dd-jumps">
                      <button type="button" onClick={() => userSeekFrame(segment.startFrame!)}>首帧 {formatFrame(segment.startFrame)}</button>
                      <button type="button" onClick={() => userSeekFrame(segment.endFrame! - 1)}>末帧 {formatFrame(segment.endFrame! - 1)}</button></span>}
                  </p>
                  {shots.map(s => s.plan && <p key={s.shotKey} className="dd-muted">镜 {s.number} 计划片内 <span className="dd-timecode">{formatTime(s.plan.startTime)}–{formatTime(s.plan.endTime)}</span></p>)}
                </header>
                {!shots.length && <p className="dd-missing"><strong>缺</strong>这一段实片在原分镜里没有对应的镜（额外镜）。</p>}
                {shots.map(shot => <div key={shot.shotKey} className="dd-shot">
                  {shots.length > 1 && <h3 className="dd-shot-sub">镜 {shot.number}{shot.title ? ` · ${shot.title}` : ''}</h3>}
                  {shot.intent && <p className="dd-intent"><span>原稿意图</span>{shot.intent}</p>}
                  <OriginalText title="原分镜" value={shot.storyboard} missing="这一镜没有留存当时的分镜原文；不拿最新版或整集稿代替。"/>
                  {data.promptSplit === 'whole'
                    ? <OriginalText title="当次实发提示词" value={data.wholePrompt} missing="没有留存这次实际发出的提示词；不拿最新版代替。"><p className="dd-muted">{promptIssue}</p></OriginalText>
                    : <OriginalText title="当次实发提示词" value={shot.prompt} missing="这一镜没有核准的提示词范围；不借邻镜，不拿最新版或摘要代替。">
                      {!shot.prompt && data.wholePrompt && <details className="dd-shared"><summary>查看同版整份提交</summary><pre>{data.wholePrompt.text}</pre></details>}
                    </OriginalText>}
                  <Images title={`镜 ${shot.number} 机位图`} items={shot.cameraMaps}/>
                </div>)}
              </>}
            {data.sharedConstraints && <details className="dd-shared"><summary>全片共用约束 · {data.sharedConstraints.version}</summary><pre>{data.sharedConstraints.text}</pre></details>}
            <Images title="参考图 · 按当次顺序" items={data.references}/>
            {(!review||notesReady)&&notesBlock(resolution.state === 'ambiguous' ? candidates : shots)}
          </>}
      </aside>
    </div>
    <nav ref={strip} className="dd-strip" aria-label="镜条">
      {segments.map((seg, i) => { const data0 = data!.segments[i]; const keys0 = data0.shotKeys.map(k => shotByKey.get(k)?.number || '?');
        return <button key={seg.key} type="button" className="dd-strip-card" aria-current={i === current ? 'true' : undefined} data-candidate={resolution.state === 'ambiguous' && resolution.indices.includes(i) || undefined} onClick={() => goSegment(i, false)}>
          {review&&timeline&&seg.startFrame!==null&&<canvas aria-hidden="true" className="dd-thumb" width={208} height={116} data-shot={i}/>}
          <span className="dd-strip-no">{keys0.length ? `镜 ${keys0.join('+')}` : '额外'}</span><span className="dd-strip-label">{data0.label}</span>
          <span className="dd-timecode">{formatTime(seg.startTime)}</span>{seg.estimated && <span className="dd-tag" data-tone="warn">按计划估算</span>}</button>; })}
      {data && !segments.length && <p className="dd-muted">{data.source === 'pending-backend' ? '镜条：缺实片段落，后端接通后显示。' : !compare ? '镜条：确认播放的就是这一版、原文就位后显示。' : '这条视频还没有可用的计划时段。'}</p>}
    </nav>
  </dialog>, document.body);
}
