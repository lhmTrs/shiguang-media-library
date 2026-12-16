import React, {useEffect, useMemo, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {AlertTriangle, ArrowLeft, ChevronDown, ChevronLeft, ChevronRight, Flag, Pause, Play, Repeat, ScanLine, SkipBack, SkipForward, StepBack} from 'lucide-react';
import {FramePlayer, type FramePlayerHandle, type PlayerPosition, type PlayRange} from './FramePlayer';
import {firstFrameFrom, formatFrame, formatTime, frameAt, frameCount, frameStart, nearestCut, normalizeTimeline, resolveSegments, segmentIndexAt, videoEnd, type ResolvedSegment} from './frame-model.mjs';
import type {DeskData, DeskImage, DeskNote, DeskShot, DeskText, DeskVideo, DirectorDeskApi, ReviewMark} from './types';
import './director-desk.css';

export type DeskExit = {time: number; frame: number | null; playing: boolean};
/** 按 M 那一刻的证据：帧号只在帧表核准、播放器读到实际呈现帧时给，否则 null + unknown。 */
export type MarkEvidence = {time: number; observedFrameIndex: number | null; frameObservation: 'presented' | 'unknown';
  contentVersionId: string | null; timingRevision: string | null; preparationOperationId: string | null};
type Props = {
  video: DeskVideo; api: DirectorDeskApi;
  initial: {frame: number | null; time: number | null; playing: boolean};
  marks: ReviewMark[];
  onMark: (evidence: MarkEvidence) => void;
  onPosition: (position: PlayerPosition) => void;
  onClose: (exit: DeskExit) => void;
};

const RATES = [0.25, 0.5, 1, 1.5, 2];
const CUT_SIDE_SECONDS = 1;
const noteKind: Record<DeskNote['kind'], string> = {seen: '实际所见', cause: '原因推测', note: '批注'};
const imageRole: Record<string, string> = {reference: '参考图', first_frame: '首帧', last_frame: '尾帧'};

function References({items}: {items: DeskImage[]}) {
  if (!items.length) return null;
  return <details className="dd-shared dd-refs"><summary>参考图 · 按当次顺序 {items.length} 张</summary>
    <ol>{items.map(item => <li key={item.order}>
      {item.availability === 'available' && item.previewUrl ? <img src={item.previewUrl} alt={item.label} loading="lazy"/> : <span className="dd-ref-missing">{item.availability === 'mismatch' ? '不符' : '缺失'}</span>}
      <span><b>{item.order}</b> · {imageRole[item.role] || item.role} · {item.label}</span>
      {item.availability !== 'available' && <small className="dd-muted">{item.availability === 'mismatch' ? '这一版本的字节和当次记录不一致，不换成最新版。' : '这一版本已经找不到，不换成最新版。'}</small>}
    </li>)}</ol></details>;
}

function OriginalText({title, value, missing, children}: {title: string; value: DeskText | null; missing: string; children?: React.ReactNode}) {
  return <section className="dd-original" aria-label={title}>
    <header><h3>{title}</h3>{value ? <span className="dd-tag">{value.version}{value.origin === 'backfill' ? ' · 事后补录' : ''}{value.verified ? '' : ' · 未核实'}</span> : <span className="dd-tag" data-tone="bad">缺</span>}</header>
    {children}
    {value ? <pre>{value.text}</pre> : <p className="dd-missing"><strong>缺</strong>{missing}</p>}
  </section>;
}

function segmentLabel(seg: ResolvedSegment) {
  if (seg.startFrame !== null && seg.endFrame !== null) return `${formatFrame(seg.startFrame)}–${formatFrame(seg.endFrame - 1)}`;
  return `${formatTime(seg.startTime)}–${formatTime(seg.endTime)}`;
}

/** 分镜导演台：叠在生成视频列表上面的同窗口全屏层，只读对照当次原文。 */
export function DirectorDesk({video, api, initial, marks, onMark, onPosition, onClose}: Props) {
  const dialog = useRef<HTMLDialogElement>(null), player = useRef<FramePlayerHandle>(null);
  const [data, setData] = useState<DeskData | null>(null), [error, setError] = useState('');
  const [position, setPosition] = useState<PlayerPosition>({time: initial.time ?? 0, frame: null, playing: false, exact: false});
  const [loop, setLoop] = useState(false), [rate, setRate] = useState(1), [notesOpen, setNotesOpen] = useState(true);
  const positionRef = useRef(position); positionRef.current = position;
  const closeRef = useRef(onClose); closeRef.current = onClose;

  // 播放地址只在第一份数据到手时定一次：播放中途换地址会让视频重新加载。
  const [media, setMedia] = useState<{url: string; pinned: boolean} | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    api.open(video, value => { setData(value); setMedia(old => old || value.status.media); }, controller.signal)
      .catch(e => { if (!controller.signal.aborted) { setError(e instanceof Error ? e.message : String(e)); setMedia(old => old || {url: video.mediaUrl, pinned: false}); } });
    return () => controller.abort();
  }, [api, video.id, video.revision]);

  useEffect(() => {
    const node = dialog.current!, overflow = document.body.style.overflow, scrollX = window.scrollX, scrollY = window.scrollY;
    node.showModal(); document.body.style.overflow = 'hidden';
    return () => { node.close(); document.body.style.overflow = overflow; window.scrollTo(scrollX, scrollY); };
  }, []);

  const timeline = useMemo(() => normalizeTimeline(data?.timeline), [data]);
  const segments = useMemo(() => data ? resolveSegments(timeline, data.segments) : [], [data, timeline]);
  const shotByKey = useMemo(() => new Map((data?.shots || []).map(shot => [shot.shotKey, shot])), [data]);
  const current = segmentIndexAt(segments, position.frame, position.time);
  const segment = current >= 0 ? segments[current] : undefined;
  const segmentData = current >= 0 ? data?.segments[current] : undefined;
  const shots = (segmentData?.shotKeys || []).map(key => shotByKey.get(key)).filter((shot): shot is DeskShot => !!shot);
  const loopRange: PlayRange | null = loop && segment && Number.isFinite(segment.startTime) ? segment : null;
  const total = frameCount(timeline), exactFrame = position.exact && position.frame !== null;
  const end = timeline ? videoEnd(timeline) : video.durationMs / 1000;

  const exit = (): DeskExit => ({time: positionRef.current.time, frame: positionRef.current.frame, playing: positionRef.current.playing});
  const close = () => closeRef.current(exit());
  // 地址栏里带着帧号进来（刷新、前进）时，帧表可能晚于视频到手：到手后再定位到那一帧，定位前不改写地址栏。
  const initialApplied = useRef(initial.frame === null);
  const timingSettled = data ? data.status.timing === 'ready' || data.status.timing === 'unavailable' || data.source === 'pending-backend' || data.status.storage === 'unavailable' || data.status.identity === 'changed' || data.status.identity === 'failed' : false;
  useEffect(() => {
    if (initialApplied.current || !player.current) return;
    if (timeline && initial.frame !== null) player.current.seekFrame(initial.frame, initial.playing);
    else if (timingSettled) initialApplied.current = true;
  }, [timeline, timingSettled, media]);
  const report = (next: PlayerPosition) => {
    setPosition(next);
    if (!initialApplied.current && next.exact && next.frame === initial.frame) initialApplied.current = true;
    if (initialApplied.current) onPosition(next);
  };

  const goSegment = (index: number, play = positionRef.current.playing) => {
    const target = segments[index]; if (!target || !player.current) return;
    if (target.startFrame !== null && timeline) player.current.seekFrame(target.startFrame, play);
    else if (Number.isFinite(target.startTime)) player.current.seekTime(target.startTime, play);
  };
  const fromShotStart = () => { if (segment) goSegment(current, true); };
  const cutCheck = () => {
    if (!timeline || !player.current) return;
    const cut = nearestCut(segments, position.frame ?? frameAt(timeline, position.time));
    if (cut < 0) return;
    const cutTime = frameStart(timeline, cut);
    const startFrame = Math.max(0, frameAt(timeline, cutTime - CUT_SIDE_SECONDS)), endFrame = Math.min(total, firstFrameFrom(timeline, cutTime + CUT_SIDE_SECONDS));
    player.current.playOnce({startFrame, endFrame, startTime: frameStart(timeline, startFrame), endTime: frameStart(timeline, endFrame)});
  };
  const cutTarget = timeline && segments.length ? nearestCut(segments, position.frame ?? frameAt(timeline, position.time)) : -1;
  const mark = () => {
    const p = positionRef.current, status = data?.status;
    onMark({time: p.time, observedFrameIndex: p.exact ? p.frame : null, frameObservation: p.exact && p.frame !== null ? 'presented' : 'unknown',
      contentVersionId: status?.contentVersionId ?? null, timingRevision: p.exact ? status?.timingRevision ?? null : null, preparationOperationId: status?.preparationOperationId ?? null});
  };
  const status = data?.status;

  function keys(e: React.KeyboardEvent<HTMLDialogElement>) {
    const target = e.target as HTMLElement;
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || target.closest('input, select, textarea, [contenteditable="true"]')) return;
    const p = player.current; if (!p) return;
    const key = e.key.toLowerCase();
    if (e.key === ' ' && !target.closest('button, summary')) { e.preventDefault(); if (!e.repeat) p.toggle(); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      if (e.shiftKey) goSegment(Math.max(0, current + (e.key === 'ArrowLeft' ? -1 : 1)));
      else p.step(e.key === 'ArrowLeft' ? -1 : 1);
    }
    else if (key === 'm' && !e.repeat) { e.preventDefault(); mark(); }
    else if (key === 'l' && !e.repeat) { e.preventDefault(); setLoop(on => !on); }
  }

  const sharedNote = data?.promptSplit === 'whole' ? '这次提交没有按镜拆分提示词，下面是整份实际提交（未分镜）。' : '';
  const scrubMax = timeline ? total - 1 : Math.max(0.001, end);
  const scrubValue = timeline ? Math.max(0, position.frame ?? frameAt(timeline, position.time)) : position.time;
  const pct = (seconds: number) => `${Math.max(0, Math.min(100, seconds / Math.max(end, 0.001) * 100))}%`;

  return createPortal(<dialog ref={dialog} className="dd-desk" aria-label="分镜导演台" onKeyDown={keys}
    onCancel={e => { e.preventDefault(); close(); }}>
    <header className="dd-top">
      <button type="button" className="dd-back" onClick={close} autoFocus><ArrowLeft size={16}/>返回生成视频</button>
      <div className="dd-title"><small>分镜导演台</small><strong title={video.name}>{video.name}</strong></div>
      <span className="dd-readonly" title="审片只读：不会修改正式分镜、提示词、采用关系或剪辑片段">只读审片</span>
      {data?.source === 'fixture' && <span className="dd-tag" data-tone="warn" title="本机开关打开的合成数据，不是这条视频的真实留存">合成样例数据</span>}
      {media && !media.pinned && data && data.source !== 'pending-backend' && <span className="dd-tag" data-tone="warn" title="后端还不能把这个播放地址钉到当次内容版本，现在播的是生成视频里的当前文件">当前文件 · 非钉住的历史版本</span>}
      {data?.provenance && <span className="dd-provenance">当次资料核实：{data.provenance.verifiedBy}</span>}
    </header>
    <div className="dd-body">
      <section className="dd-left" aria-label="实片">
        {/* 第一份数据（入口与播放地址）到手后再装播放器；帧表晚到时由上面的逻辑补定位。 */}
        {media ? <FramePlayer ref={player} src={media.url} poster={video.thumbnailUrl} label={`实片：${video.name}`} timeline={timeline}
          loop={loopRange} rate={rate} initial={initial} onPosition={report}/>
          : <div className="dd-stage"><p className="dd-stage-note" role="status">正在读取当次资料…</p></div>}
        <div className="dd-scrub">
          <div className="dd-scrub-marks" aria-hidden="true">
            {segments.slice(1).map(seg => Number.isFinite(seg.startTime) && <span key={seg.key} className="dd-scrub-cut" style={{left: pct(seg.startTime)}}/>)}
            {marks.map(m => <span key={m.id} className="dd-scrub-mark" style={{left: pct(m.time)}}/>)}
          </div>
          <input type="range" aria-label={timeline ? '定位到帧' : '定位到时间（估算）'} min={0} max={scrubMax} step={timeline ? 1 : 0.001} value={scrubValue}
            onChange={e => { const value = Number(e.target.value); if (timeline) player.current?.seekFrame(value); else player.current?.seekTime(value); }}/>
        </div>
        <div className="dd-controls" role="toolbar" aria-label="播放控制">
          <span className="dd-readout" aria-live="off">
            <span className="dd-timecode" data-testid="dd-time">{formatTime(position.time)}</span>
            {exactFrame ? <span className="dd-frame" data-testid="dd-frame">{formatFrame(position.frame)}<small> / {total}</small></span>
              : <span className="dd-tag" data-tone="warn" title={timeline ? '画面时间戳还没读到' : '帧率和逐帧时间表尚未核准，只显示时间'}>估算</span>}
            {!timeline && status?.timing === 'pending' && <span className="dd-muted" role="status">帧表核对中，先只显示时间</span>}
            {!timeline && status?.timing === 'ready' && status.timingPrecision !== 'frame_index_verified' && <span className="dd-muted">这条视频的帧不能逐帧核准，只显示时间</span>}
          </span>
          <span className="dd-group">
            <button type="button" aria-label="上一镜" title="上一镜（⇧←）" disabled={current <= 0} onClick={() => goSegment(current - 1)}><SkipBack size={15}/></button>
            <button type="button" aria-label="上一帧" title="上一帧（←）" onClick={() => player.current?.step(-1)}><ChevronLeft size={16}/></button>
            <button type="button" className="dd-play" aria-label={position.playing ? '暂停' : '播放'} title="播放 / 暂停（空格）" onClick={() => player.current?.toggle()}>{position.playing ? <Pause size={16}/> : <Play size={16}/>}</button>
            <button type="button" aria-label="下一帧" title="下一帧（→）" onClick={() => player.current?.step(1)}><ChevronRight size={16}/></button>
            <button type="button" aria-label="下一镜" title="下一镜（⇧→）" disabled={current < 0 || current >= segments.length - 1} onClick={() => goSegment(current + 1)}><SkipForward size={15}/></button>
          </span>
          <span className="dd-group">
            <button type="button" disabled={!segment} onClick={fromShotStart}><StepBack size={14}/>从本镜开头</button>
            <button type="button" aria-pressed={loop} disabled={!segment} title="单镜循环（L）：只在本镜范围内循环，不混入下一镜" onClick={() => setLoop(on => !on)}><Repeat size={14}/>单镜循环</button>
            <button type="button" disabled={cutTarget < 0} title={cutTarget >= 0 ? `连看 ${formatFrame(cutTarget - 1)} | ${formatFrame(cutTarget)} 切点前后各 ${CUT_SIDE_SECONDS} 秒` : '没有已知切点'} onClick={cutCheck}><ScanLine size={14}/>连看切点</button>
          </span>
          <label className="dd-rate">倍速<select value={rate} onChange={e => setRate(Number(e.target.value))}>{RATES.map(r => <option key={r} value={r}>{r}×</option>)}</select></label>
        </div>
        <div className="dd-marks-row">
          <button type="button" className="dd-mark" title="在当前位置打点（M），播放不停" onClick={mark}><Flag size={14}/>打点</button>
          {marks.length ? <ul className="dd-marks" aria-label="本次打点">
          {marks.map(m => { const f = timeline ? frameAt(timeline, m.time) : -1; return <li key={m.id}><button type="button" title={m.observedFrameIndex === null ? '按键时没有读到核准的实际帧，只记了时间' : '按键时实际呈现的帧'} onClick={() => { if (timeline && f >= 0) player.current?.seekFrame(f); else player.current?.seekTime(m.time); }}>
            <Flag size={12}/><span className="dd-timecode">{formatTime(m.time)}</span>{m.observedFrameIndex !== null && <span className="dd-frame">{formatFrame(m.observedFrameIndex)}</span>}<span className="dd-tag" data-tone="warn">未保存</span></button></li>; })}
          </ul> : <span className="dd-muted">按 M 在当前位置打点，播放不停。</span>}
          {!!marks.length && <span className="dd-muted">打点只存在本机，未保存到素材库；补存和补原话在下一批。</span>}
        </div>
      </section>
      <aside className="dd-right" aria-label="当前镜原文">
        {error ? <p className="dd-missing" role="alert"><AlertTriangle size={15}/>读取当次资料失败：{error}</p>
          : !data ? <p className="dd-muted" role="status">正在读取当次资料…</p>
          : data.source === 'pending-backend' ? <div className="dd-pending" role="status"><AlertTriangle size={16}/><div><strong>当次原文还没有来源</strong><p>{data.pendingReason}</p><p>原分镜：<b>缺</b>　当次实发提示词：<b>缺</b>　实片切点：<b>缺</b></p></div></div>
          : data.status.storage === 'unavailable' ? <div className="dd-pending" role="status"><AlertTriangle size={16}/><div><strong>审片存储未就绪</strong><p>视频照常播放，当次原文暂时读不到。打点只存在本机。</p></div></div>
          : data.status.identity === 'changed' ? <div className="dd-pending" role="status"><AlertTriangle size={16}/><div><strong>视频内容和登记时不同，待核</strong><p>原文暂不显示，也不会自动换到别的版本。视频按生成视频里的现状播放。</p></div></div>
          : data.status.identity === 'failed' ? <div className="dd-pending" role="alert"><AlertTriangle size={16}/><div><strong>内容身份核对没有完成</strong><p>{data.status.message || '请稍后重新进入。'}视频照常播放。</p></div></div>
          : data.status.identity !== 'verified' ? <div className="dd-pending" role="status"><AlertTriangle size={16}/><div><strong>正在核对</strong><p>正在核对这条视频的内容身份，核对完就显示当次原文（不用等帧表）。</p></div></div>
          : <>
            {data.status.notices.map(text => <p key={text} className="dd-pending" role="status"><AlertTriangle size={15}/>{text}</p>)}
            <header className="dd-shot-head">
              {segment ? <>
                <h2>{shots.length ? shots.map(s => `镜 ${s.number}`).join(' + ') : '额外镜'}{shots.length === 1 && shots[0].title ? <span>{shots[0].title}</span> : null}</h2>
                <p className="dd-shot-range">
                  <span className="dd-tag" data-tone={segment.estimated ? 'warn' : undefined}>{segment.estimated ? '按计划估算' : '切点已核准'}</span>
                  <span>实片 <b className="dd-timecode">{segmentLabel(segment)}</b></span>
                  {segment.startFrame !== null && <span className="dd-jumps">
                    <button type="button" onClick={() => player.current?.seekFrame(segment.startFrame!)}>首帧 {formatFrame(segment.startFrame)}</button>
                    <button type="button" onClick={() => player.current?.seekFrame(segment.endFrame! - 1)}>末帧 {formatFrame(segment.endFrame! - 1)}</button></span>}
                </p>
                {shots.map(s => s.plan && <p key={s.shotKey} className="dd-muted">镜 {s.number} 计划片内 <span className="dd-timecode">{formatTime(s.plan.startTime)}–{formatTime(s.plan.endTime)}</span></p>)}
              </> : <h2>这里不在任何实片段落里</h2>}
            </header>
            {!shots.length && segment && <p className="dd-missing"><strong>缺</strong>这一段实片在原分镜里没有对应的镜（额外镜）。</p>}
            {shots.map(shot => <div key={shot.shotKey} className="dd-shot">
              {shots.length > 1 && <h3 className="dd-shot-sub">镜 {shot.number}{shot.title ? ` · ${shot.title}` : ''}</h3>}
              {shot.intent && <p className="dd-intent"><span>原稿意图</span>{shot.intent}</p>}
              <OriginalText title="原分镜" value={shot.storyboard} missing="这一镜没有留存当时的分镜原文；不拿最新版代替。"/>
              {data.promptSplit === 'whole'
                ? <OriginalText title="当次实发提示词" value={data.wholePrompt} missing="没有留存这次实际发出的提示词；不拿最新版代替。"><p className="dd-muted">{sharedNote}</p></OriginalText>
                : <OriginalText title="当次实发提示词" value={shot.prompt} missing="这一镜没有留存当次实际发出的提示词；不拿最新版或摘要代替。"/>}
            </div>)}
            {data.sharedConstraints && <details className="dd-shared"><summary>全片共用约束 · {data.sharedConstraints.version}</summary><pre>{data.sharedConstraints.text}</pre></details>}
            <References items={data.references}/>
            {shots.length > 0 && data.status.notes === 'not_implemented' && <section className="dd-notes" aria-label="已有观察与判断">
              <p className="dd-muted">已有观察与判断：服务端意见记录在下一批接入，现在读不到（不等于没有意见）。</p></section>}
            {shots.length > 0 && data.status.notes === 'ready' && <section className="dd-notes" aria-label="已有观察与判断">
              <button type="button" className="dd-notes-toggle" aria-expanded={notesOpen} onClick={() => setNotesOpen(open => !open)}>
                <ChevronDown size={14} className={notesOpen ? undefined : 'dd-rotated'}/>已有观察与判断<small>{shots.reduce((n, s) => n + s.notes.length, 0)} 条</small></button>
              {notesOpen && (shots.some(s => s.notes.length) ? <ul>{shots.flatMap(s => s.notes.map(note => <li key={note.id} data-kind={note.kind}>
                <header><span className="dd-tag" data-tone={note.kind === 'cause' ? 'warn' : undefined}>{noteKind[note.kind]}</span><strong>{note.author}</strong>{note.authorKind === 'agent' && <span className="dd-tag">AI 执行者</span>}
                  {(Number.isInteger(note.frame) || Number.isFinite(note.time)) && <button type="button" className="dd-note-at" onClick={() => { if (timeline && Number.isInteger(note.frame)) player.current?.seekFrame(note.frame!); else if (Number.isFinite(note.time)) player.current?.seekTime(note.time!); }}>
                    {Number.isInteger(note.frame) && timeline ? formatFrame(note.frame) : formatTime(note.time!)}</button>}</header>
                <p>{note.text}</p></li>))}</ul> : <p className="dd-muted">这一镜还没有观察或批注。</p>)}
            </section>}
          </>}
      </aside>
    </div>
    <nav className="dd-strip" aria-label="镜条">
      {segments.map((seg, i) => { const data0 = data!.segments[i]; const keys0 = data0.shotKeys.map(k => shotByKey.get(k)?.number || '?');
        return <button key={seg.key} type="button" className="dd-strip-card" aria-current={i === current ? 'true' : undefined} onClick={() => goSegment(i, false)}>
          <span className="dd-strip-no">{keys0.length ? `镜 ${keys0.join('+')}` : '额外'}</span><span className="dd-strip-label">{data0.label}</span>
          <span className="dd-timecode">{formatTime(seg.startTime)}</span>{seg.estimated && <span className="dd-tag" data-tone="warn">按计划估算</span>}</button>; })}
      {data && !segments.length && <p className="dd-muted">{data.source === 'pending-backend' ? '镜条：缺实片段落，后端接通后显示。' : data.status.identity !== 'verified' || data.status.storage !== 'ready' ? '镜条：当次原文核对后显示。' : '这条视频还没有实片段落。'}</p>}
    </nav>
  </dialog>, document.body);
}
