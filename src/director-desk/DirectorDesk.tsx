import React, {useEffect, useMemo, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {AlertTriangle, ArrowLeft, ChevronDown, ChevronLeft, ChevronRight, Flag, Pause, Play, Repeat, ScanLine, SkipBack, SkipForward, StepBack} from 'lucide-react';
import {FramePlayer, type FramePlayerHandle, type PlayerPosition, type PlayRange} from './FramePlayer';
import {firstFrameFrom, formatFrame, formatTime, frameAt, frameCount, frameStart, nearestCut, normalizeTimeline, resolveSegments, segmentIndexAt, videoEnd, type ResolvedSegment} from './frame-model.mjs';
import type {DeskData, DeskNote, DeskShot, DeskText, DeskVideo, DirectorDeskApi, ReviewMark} from './types';
import './director-desk.css';

export type DeskExit = {time: number; frame: number | null; playing: boolean};
type Props = {
  video: DeskVideo; api: DirectorDeskApi;
  initial: {frame: number | null; time: number | null; playing: boolean};
  marks: ReviewMark[];
  onMark: (time: number) => void;
  onPosition: (position: PlayerPosition) => void;
  onClose: (exit: DeskExit) => void;
};

const RATES = [0.25, 0.5, 1, 1.5, 2];
const CUT_SIDE_SECONDS = 1;
const noteKind: Record<DeskNote['kind'], string> = {seen: '实际所见', cause: '原因推测', note: '批注'};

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

  useEffect(() => {
    const controller = new AbortController();
    api.load(video, controller.signal).then(value => { if (!controller.signal.aborted) setData(value); })
      .catch(e => { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : String(e)); });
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
  const report = (next: PlayerPosition) => { setPosition(next); onPosition(next); };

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
  const mark = () => onMark(positionRef.current.time);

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
      {data?.provenance && <span className="dd-provenance">当次资料核实：{data.provenance.verifiedBy}</span>}
    </header>
    <div className="dd-body">
      <section className="dd-left" aria-label="实片">
        {/* 帧时间表到手后再装播放器：沿用的位置要按核准的帧换算，不能先按时间落点。 */}
        {data || error ? <FramePlayer ref={player} src={video.mediaUrl} poster={video.thumbnailUrl} label={`实片：${video.name}`} timeline={timeline}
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
          {marks.map(m => { const f = timeline ? frameAt(timeline, m.time) : -1; return <li key={m.id}><button type="button" onClick={() => { if (timeline && f >= 0) player.current?.seekFrame(f); else player.current?.seekTime(m.time); }}>
            <Flag size={12}/><span className="dd-timecode">{formatTime(m.time)}</span>{f >= 0 && <span className="dd-frame">{formatFrame(f)}</span>}</button></li>; })}
          </ul> : <span className="dd-muted">按 M 在当前位置打点，播放不停。</span>}
          {!!marks.length && <span className="dd-muted">打点只留在这次打开期间，补原话和保存在下一批。</span>}
        </div>
      </section>
      <aside className="dd-right" aria-label="当前镜原文">
        {error ? <p className="dd-missing" role="alert"><AlertTriangle size={15}/>读取当次资料失败：{error}</p>
          : !data ? <p className="dd-muted" role="status">正在读取当次资料…</p>
          : data.source === 'pending-backend' ? <div className="dd-pending" role="status"><AlertTriangle size={16}/><div><strong>当次原文还没有来源</strong><p>{data.pendingReason}</p><p>原分镜：<b>缺</b>　当次实发提示词：<b>缺</b>　实片切点：<b>缺</b></p></div></div>
          : <>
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
            {shots.length > 0 && <section className="dd-notes" aria-label="已有观察与判断">
              <button type="button" className="dd-notes-toggle" aria-expanded={notesOpen} onClick={() => setNotesOpen(open => !open)}>
                <ChevronDown size={14} className={notesOpen ? undefined : 'dd-rotated'}/>已有观察与判断<small>{shots.reduce((n, s) => n + s.notes.length, 0)} 条</small></button>
              {notesOpen && (shots.some(s => s.notes.length) ? <ul>{shots.flatMap(s => s.notes.map(note => <li key={note.id} data-kind={note.kind}>
                <header><span className="dd-tag" data-tone={note.kind === 'cause' ? 'warn' : undefined}>{noteKind[note.kind]}</span><strong>{note.author}</strong>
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
      {data && !segments.length && <p className="dd-muted">{data.source === 'pending-backend' ? '镜条：缺实片段落，后端接通后显示。' : '这条视频还没有实片段落。'}</p>}
    </nav>
  </dialog>, document.body);
}
