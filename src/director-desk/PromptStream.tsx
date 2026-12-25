import {thumbnailUrl,useImageFailure} from './referencePreview';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, RotateCcw } from 'lucide-react';
import { formatFrame, formatTime, type ResolvedSegment } from './frame-model.mjs';
import { RichPromptPre } from './promptFormat';
import type { ResolvedRefEntry } from './ImageFloater';
import type { DeskData, DeskImage, DeskShot, DeskText } from './types';

const IMAGE_ROLE: Record<string, string> = {
  reference: '参考图',
  first_frame: '首帧',
  last_frame: '尾帧',
  camera_map: '机位图',
};

const ISSUE_TEXT: Record<string, string> = {
  unsegmented: '这次提交没有按镜拆分，下面是整份实际提交（未分镜）。',
  'out-of-range': '按镜范围超出了提交全文，没法可靠拆分，下面是整份实际提交。',
  overlap: '按镜范围互相重叠，没法可靠拆分，下面是整份实际提交。',
  'not-utf8-boundary': '按镜范围切在字符中间，没法可靠拆分，下面是整份实际提交。',
};

function segmentLabel(seg: ResolvedSegment) {
  if (seg.startFrame !== null && seg.endFrame !== null) {
    return `${formatFrame(seg.startFrame)}–${formatFrame(seg.endFrame - 1)}`;
  }
  return `${formatTime(seg.startTime)}–${formatTime(seg.endTime)}`;
}

async function copyPlainText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* fallback below */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

/** 单张参考图/机位图条项（保留原 data-state 与降级文案，支持点击打开浮窗看图器）。 */
function ImageItem({ item, onOpenImage }: { item: DeskImage; onOpenImage?: (item: DeskImage) => void }) {
  const {failure:failed,reject}=useImageFailure(item.key+'|'+item.previewUrl,item.previewUrl);
  const show = item.availability === 'available' && !!item.previewUrl && !failed;
  return (
    <li data-state={failed ? 'rejected' : item.availability}>
      {show ? (
        <button
          type="button"
          className="dd-ref-thumb-btn"
          title="点击打开非阻塞浮窗看图器（支持缩放与小窗对照）"
          onClick={() => onOpenImage?.(item)}
        >
          <img src={thumbnailUrl(item.previewUrl!)} alt={item.label} loading="lazy" onError={reject} />
        </button>
      ) : (
        <button
          type="button"
          className="dd-ref-missing"
          title="查看当次参考图记录与摘要"
          onClick={() => onOpenImage?.(item)}
        >
          {failed ? failed : item.availability === 'mismatch' ? '不符' : '缺失'}
        </button>
      )}
      <span>
        {item.order !== null && <b>{item.order} · </b>}
        {IMAGE_ROLE[item.role] || item.role} · {item.label}
      </span>
      {!show && (
        <small className="dd-muted">
          {failed
            ? '取图被拒或字节对不上，请重新核对；不换成最新版。'
            : item.availability === 'mismatch'
              ? '这一版本的字节和当次记录不一致，不换成最新版。'
              : '这一版本已经找不到，不换成最新版。'}
        </small>
      )}
    </li>
  );
}

export function Images({ title, items, onOpenImage }: { title: string; items: DeskImage[]; onOpenImage?: (item: DeskImage) => void }) {
  if (!items.length) return null;
  return (
    <details className="dd-shared dd-refs">
      <summary>{title} {items.length} 张</summary>
      <ol>{items.map(item => <ImageItem key={item.key} item={item} onOpenImage={onOpenImage} />)}</ol>
    </details>
  );
}

function CopyButton({ text, label = '复制原文' }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const handle = (e: React.MouseEvent) => {
    e.stopPropagation();
    void copyPlainText(text).then(ok => {
      if (!ok) return;
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    });
  };
  return (
    <button type="button" className="dd-copy-btn" title={label} aria-label={label} onClick={handle}>
      {copied ? <><Check size={12} />已复制</> : <><Copy size={12} />复制</>}
    </button>
  );
}

/**
 * 原文块：仅当 asRegion=true（当前激活镜或整份提交）时渲染 <section aria-label={title}>，
 * 非当前流卡片使用 <div>，保证 getByRole('region', { name: '原分镜' / '当次实发提示词' }) 始终唯一命中当前镜。
 */
function OriginalText({
  title,
  asRegion,
  value,
  missing,
  highlight,
  extraTag,
  hasRefImage,
  onRefClick,
  onRefHover,
  children,
}: {
  title: string;
  asRegion: boolean;
  value: DeskText | null;
  missing: string;
  highlight: boolean;
  extraTag?: string;
  hasRefImage?: (order: number) => 'available' | 'missing' | 'mismatch' | 'claim-only';
  onRefClick?: (order: number, anchor: HTMLElement) => void;
  onRefHover?: (order: number | null, anchor: HTMLElement | null) => void;
  children?: React.ReactNode;
}) {
  const body = (
    <>
      <header>
        {asRegion ? <h3>{title}</h3> : <h4>{title}</h4>}
        <div className="dd-original-tags">
          {extraTag && <span className="dd-tag">{extraTag}</span>}
          {value ? (
            <span className="dd-tag">
              {value.version}
              {value.origin === 'backfill' ? ' · 事后补录' : ''}
              {value.verified ? '' : ' · 未核实'}
            </span>
          ) : (
            <span className="dd-tag" data-tone="bad">缺</span>
          )}
          {value && value.text !== '' && <CopyButton text={value.text} label={`复制${title}`} />}
        </div>
      </header>
      {children}
      {value ? (
        value.text === '' ? (
          <p className="dd-muted">（原文为空）</p>
        ) : (
          <RichPromptPre
            text={value.text}
            highlight={highlight}
            hasRefImage={hasRefImage}
            onRefClick={onRefClick}
            onRefHover={onRefHover}
          />
        )
      ) : (
        <p className="dd-missing"><strong>缺</strong>{missing}</p>
      )}
    </>
  );

  if (asRegion) {
    return (
      <section className="dd-original" aria-label={title}>
        {body}
      </section>
    );
  }
  return (
    <div className="dd-original" data-block={title}>
      {body}
    </div>
  );
}

/** 仅在两侧均为非空可用原文、且 trim() 一致时合并展示；缺稿(null)与空串("")严格区分，绝不拿原稿顶替缺失实发。 */
export function isDuplicateShotText(
  promptSplit: DeskData['promptSplit'],
  storyboard: DeskText | null,
  prompt: DeskText | null,
): boolean {
  if (promptSplit !== 'per-shot' || storyboard === null || prompt === null) return false;
  if (storyboard.text === '' || prompt.text === '') return false;
  const trimmedBoard = storyboard.text.trim();
  return trimmedBoard !== '' && trimmedBoard === prompt.text.trim();
}

type ShotStreamItem = {
  shot: DeskShot;
  /** 按最早起点排好序的关联实片段落列表（保证点镜卡去最早关联首帧）。 */
  linkedSegments: { index: number; seg: ResolvedSegment }[];
};

type CardProps = {
  item: ShotStreamItem;
  isHighlighted: boolean;
  isSingleActive: boolean;
  activeSegment: ResolvedSegment | undefined;
  progressPct: number;
  dimInactive: boolean;
  highlight: boolean;
  promptSplit: DeskData['promptSplit'];
  wholePrompt: DeskText | null;
  hasRefImage: (order: number) => 'available' | 'missing' | 'mismatch' | 'claim-only';
  onJumpSegment: (segIndex: number) => void;
  onSeekFrame: (frame: number) => void;
  onRefClick: (order: number, anchor: HTMLElement) => void;
  onRefHover: (order: number | null, anchor: HTMLElement | null) => void;
  onOpenImage: (item: DeskImage) => void;
  registerEl: (key: string, el: HTMLElement | null) => void;
};

const ShotStreamCard = React.memo(function ShotStreamCard({
  item,
  isHighlighted,
  isSingleActive,
  activeSegment,
  progressPct,
  dimInactive,
  highlight,
  promptSplit,
  wholePrompt,
  hasRefImage,
  onJumpSegment,
  onSeekFrame,
  onRefClick,
  onRefHover,
  onOpenImage,
  registerEl,
}: CardProps) {
  const { shot, linkedSegments } = item;
  const [showDuplicateOriginal, setShowDuplicateOriginal] = useState(false);

  const primarySeg = isHighlighted && activeSegment
    ? activeSegment
    : linkedSegments[0]?.seg;

  const isDuplicateText = isDuplicateShotText(promptSplit, shot.storyboard, shot.prompt);

  const handleCardClick = (e: React.MouseEvent<HTMLElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest('button, [role=button], summary, a, input, textarea, select')) return;
    if (window.getSelection()?.toString()) return;
    // 无映射镜头绝不猜帧；有映射时跳到最早关联实片段落的首帧。
    if (linkedSegments.length > 0) {
      onJumpSegment(linkedSegments[0].index);
    }
  };

  return (
    <article
      ref={el => registerEl(shot.shotKey, el)}
      className={`dd-stream-card${isHighlighted ? ' is-active' : dimInactive ? ' is-dimmed' : ''}${linkedSegments.length === 0 ? ' is-unmapped' : ''}`}
      data-shot-key={shot.shotKey}
      data-shot-number={shot.number}
      data-active={isHighlighted ? 'true' : 'false'}
      data-unmapped={linkedSegments.length === 0 ? 'true' : 'false'}
      onClick={handleCardClick}
    >
      <div className="dd-card-accent" aria-hidden="true" />
      <header className={isSingleActive ? 'dd-shot-head' : 'dd-card-head'}>
        {isSingleActive ? (
          <h2>
            镜 {shot.number}
            {shot.title ? <span>{shot.title}</span> : null}
          </h2>
        ) : (
          <h3>
            <span className="dd-card-no">镜 {shot.number}</span>
            {shot.title ? <span className="dd-card-title">{shot.title}</span> : null}
          </h3>
        )}
        <p className="dd-shot-range">
          {primarySeg ? (
            <>
              <span className="dd-tag" data-tone={primarySeg.estimated ? 'warn' : undefined}>
                {primarySeg.estimated ? '按计划估算' : '切点已核准'}
              </span>
              <span>
                实片 <b className="dd-timecode">{segmentLabel(primarySeg)}</b>
                {linkedSegments.length > 1 && <small className="dd-muted">（共 {linkedSegments.length} 段）</small>}
              </span>
              {isSingleActive && primarySeg.startFrame !== null && primarySeg.endFrame !== null && (
                <span className="dd-jumps">
                  <button type="button" onClick={e => { e.stopPropagation(); onSeekFrame(primarySeg.startFrame!); }}>
                    首帧 {formatFrame(primarySeg.startFrame)}
                  </button>
                  <button type="button" onClick={e => { e.stopPropagation(); onSeekFrame(primarySeg.endFrame! - 1); }}>
                    末帧 {formatFrame(primarySeg.endFrame! - 1)}
                  </button>
                </span>
              )}
            </>
          ) : (
            <span className="dd-tag" data-tone="warn">未对应实片段落</span>
          )}
          {isHighlighted && <span className="dd-active-dot">● 当前镜</span>}
        </p>
        {linkedSegments.length > 1 && (
          <div className="dd-subseg-bar">
            {linkedSegments.map((ls, idx) => (
              <button
                key={ls.seg.key}
                type="button"
                className="dd-subseg-pill"
                aria-current={isHighlighted && activeSegment?.key === ls.seg.key ? 'true' : undefined}
                onClick={e => { e.stopPropagation(); onJumpSegment(ls.index); }}
              >
                段 {idx + 1} · {segmentLabel(ls.seg)}
              </button>
            ))}
          </div>
        )}
        {shot.plan && (
          <p className="dd-muted">
            镜 {shot.number} 计划片内 <span className="dd-timecode">{formatTime(shot.plan.startTime)}–{formatTime(shot.plan.endTime)}</span>
          </p>
        )}
      </header>

      <div className={isSingleActive ? 'dd-shot' : 'dd-card-body'}>
        {shot.intent && (
          <p className="dd-intent">
            <span>原稿意图</span>
            {shot.intent}
          </p>
        )}

        {isDuplicateText ? (
          <>
            <OriginalText
              title="当次实发提示词"
              asRegion={isSingleActive}
              value={shot.prompt}
              extraTag="原分镜与实发一致"
              missing=""
              highlight={highlight}
              hasRefImage={hasRefImage}
              onRefClick={onRefClick}
              onRefHover={onRefHover}
            >
              <div className="dd-dedup-row">
                <span className="dd-muted">与原分镜正文一致，已自动合并展示。</span>
                <button
                  type="button"
                  className="dd-link"
                  onClick={e => { e.stopPropagation(); setShowDuplicateOriginal(v => !v); }}
                >
                  {showDuplicateOriginal ? '收起原分镜对照' : '展开原分镜对照'}
                </button>
              </div>
            </OriginalText>
            {showDuplicateOriginal && (
              <OriginalText
                title="原分镜"
                asRegion={isSingleActive}
                value={shot.storyboard}
                missing=""
                highlight={highlight}
                hasRefImage={hasRefImage}
                onRefClick={onRefClick}
                onRefHover={onRefHover}
              />
            )}
          </>
        ) : (
          <>
            <OriginalText
              title="原分镜"
              asRegion={isSingleActive}
              value={shot.storyboard}
              missing="这一镜没有留存当时的分镜原文；不拿最新版或整集稿代替。"
              highlight={highlight}
              hasRefImage={hasRefImage}
              onRefClick={onRefClick}
              onRefHover={onRefHover}
            />
            {promptSplit === 'per-shot' && (
              <OriginalText
                title="当次实发提示词"
                asRegion={isSingleActive}
                value={shot.prompt}
                missing="这一镜没有核准的提示词范围；不借邻镜，不拿最新版或摘要代替。"
                highlight={highlight}
                hasRefImage={hasRefImage}
                onRefClick={onRefClick}
                onRefHover={onRefHover}
              >
                {!shot.prompt && wholePrompt && (
                  <details className="dd-shared">
                    <summary>查看同版整份提交</summary>
                    <RichPromptPre
                      text={wholePrompt.text}
                      highlight={highlight}
                      hasRefImage={hasRefImage}
                      onRefClick={onRefClick}
                      onRefHover={onRefHover}
                    />
                  </details>
                )}
              </OriginalText>
            )}
          </>
        )}

        {isHighlighted && <Images title={`镜 ${shot.number} 机位图`} items={shot.cameraMaps} onOpenImage={onOpenImage} />}
      </div>

      <div className="dd-card-progress" aria-hidden="true">
        <div className="dd-card-progress-fill" style={{ width: isHighlighted ? `${progressPct}%` : '0%' }} />
      </div>
    </article>
  );
});

export type PromptStreamProps = {
  data: DeskData;
  scopeKey: string;
  segments: ResolvedSegment[];
  currentSegIndex: number;
  resolutionState: string;
  candidateShots: DeskShot[];
  activeShots: DeskShot[];
  currentTime: number;
  highlight: boolean;
  dimInactive: boolean;
  refEntries: ResolvedRefEntry[];
  hasRefImage: (order: number) => 'available' | 'missing' | 'mismatch' | 'claim-only';
  onJumpSegment: (segIndex: number) => void;
  onSeekFrame: (frame: number) => void;
  onRefClick: (order: number, anchor: HTMLElement) => void;
  onRefHover: (order: number | null, anchor: HTMLElement | null) => void;
  onOpenImage: (item: DeskImage) => void;
  extraHeaderSlot?: React.ReactNode;
};

export function PromptStream({
  data,
  scopeKey,
  segments,
  currentSegIndex,
  resolutionState,
  candidateShots,
  activeShots,
  currentTime,
  highlight,
  dimInactive,
  refEntries,
  hasRefImage,
  onJumpSegment,
  onSeekFrame,
  onRefClick,
  onRefHover,
  onOpenImage,
  extraHeaderSlot,
}: PromptStreamProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const cardEls = useRef<Map<string, HTMLElement>>(new Map());
  const [userScrolledAway, setUserScrolledAway] = useState(false);
  const userScrolledAwayRef = useRef(false);
  const animatingRef = useRef(false);
  const rafRef = useRef<number | null>(null);
  const expectedScrollTop = useRef(0);
  const lastLayoutRef = useRef({ clientWidth: 0, clientHeight: 0, scrollHeight: 0 });
  const layoutGraceUntilRef = useRef(0);
  const lastScrolledShotKey = useRef<string>('');

  const setManualMode = React.useCallback((next: boolean) => {
    userScrolledAwayRef.current = next;
    setUserScrolledAway(next);
  }, []);

  const stopAutoScroll = React.useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    animatingRef.current = false;
  }, []);

  // 切换视频或快照时重置手滚状态并中止旧动画
  useEffect(() => {
    stopAutoScroll();
    setManualMode(false);
    lastScrolledShotKey.current = '';
    expectedScrollTop.current = 0;
    layoutGraceUntilRef.current = 0;
    if (scrollRef.current) {
      lastLayoutRef.current = {
        clientWidth: scrollRef.current.clientWidth,
        clientHeight: scrollRef.current.clientHeight,
        scrollHeight: scrollRef.current.scrollHeight,
      };
    } else {
      lastLayoutRef.current = { clientWidth: 0, clientHeight: 0, scrollHeight: 0 };
    }
  }, [scopeKey, stopAutoScroll, setManualMode]);

  useEffect(() => () => stopAutoScroll(), [stopAutoScroll]);

  const registerEl = React.useCallback((key: string, el: HTMLElement | null) => {
    if (el) cardEls.current.set(key, el);
    else cardEls.current.delete(key);
  }, []);

  // 按 designShots 主序构建提词流条目，聚合每镜对应的全部实片段落并按最早起点排序（完美适配 6 镜拆 12 段及不连续分段）。
  const streamItems = useMemo<ShotStreamItem[]>(() => {
    return data.shots.map(shot => {
      const linked: { index: number; seg: ResolvedSegment }[] = [];
      segments.forEach((seg, index) => {
        const rawSeg = data.segments[index];
        if (rawSeg?.shotKeys.includes(shot.shotKey)) {
          linked.push({ index, seg });
        }
      });
      linked.sort((a, b) => {
        if (a.seg.startFrame !== null && b.seg.startFrame !== null) {
          return a.seg.startFrame - b.seg.startFrame;
        }
        return (Number.isFinite(a.seg.startTime) ? a.seg.startTime : Infinity) -
          (Number.isFinite(b.seg.startTime) ? b.seg.startTime : Infinity);
      });
      return { shot, linkedSegments: linked };
    });
  }, [data.shots, data.segments, segments]);

  const activeSegment = currentSegIndex >= 0 ? segments[currentSegIndex] : undefined;
  const activeShotKeys = useMemo(() => new Set(activeShots.map(s => s.shotKey)), [activeShots]);
  const primaryActiveShotKey = activeShots[0]?.shotKey || '';

  const activeProgressPct = useMemo(() => {
    if (!activeSegment || !Number.isFinite(activeSegment.startTime) || !Number.isFinite(activeSegment.endTime)) return 0;
    const dur = Math.max(0.001, activeSegment.endTime - activeSegment.startTime);
    return Math.max(0, Math.min(100, ((currentTime - activeSegment.startTime) / dur) * 100));
  }, [activeSegment, currentTime]);

  const primaryActiveShotKeyRef = useRef(primaryActiveShotKey);
  primaryActiveShotKeyRef.current = primaryActiveShotKey;

  const measureCardTarget = (container: HTMLDivElement, shotKey: string) => {
    const card = cardEls.current.get(shotKey);
    if (!card) return null;
    const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
    const relTop = card.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop;
    return Math.max(0, Math.min(maxScroll, Math.round(relTop - 12)));
  };

  const syncLayoutSnapshot = (el: HTMLDivElement) => {
    lastLayoutRef.current = {
      clientWidth: el.clientWidth,
      clientHeight: el.clientHeight,
      scrollHeight: el.scrollHeight,
    };
  };

  const scrollToActive = React.useCallback((smooth = true) => {
    const container = scrollRef.current;
    const shotKey = primaryActiveShotKeyRef.current;
    if (!container || !shotKey) return;
    const target = measureCardTarget(container, shotKey);
    if (target === null) return;

    stopAutoScroll();
    const startTop = container.scrollTop;
    const delta = target - startTop;
    const reducedMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (!smooth || reducedMotion || Math.abs(delta) < 2) {
      container.scrollTop = target;
      expectedScrollTop.current = container.scrollTop;
      syncLayoutSnapshot(container);
      return;
    }

    // 自管 rAF 平滑滚动并逐帧登记 expectedScrollTop：彻底消除固定时长定时器对长距离滚动的误判，
    // 若动画期间发生布局重排则按实际新布局动态校准终点，且允许真实手势在任意一帧立即打断接管。
    const duration = Math.max(200, Math.min(440, Math.round(Math.abs(delta) * 0.28)));
    const startTime = performance.now();
    animatingRef.current = true;
    expectedScrollTop.current = startTop;
    syncLayoutSnapshot(container);

    const step = (now: number) => {
      if (!animatingRef.current || !scrollRef.current) return;
      const el = scrollRef.current;
      const liveTarget = measureCardTarget(el, shotKey) ?? target;
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const nextTop = t >= 1 ? liveTarget : Math.round(startTop + (liveTarget - startTop) * eased);
      el.scrollTop = nextTop;
      expectedScrollTop.current = el.scrollTop;
      syncLayoutSnapshot(el);
      if (t < 1) {
        rafRef.current = window.requestAnimationFrame(step);
      } else {
        rafRef.current = null;
        animatingRef.current = false;
      }
    };
    rafRef.current = window.requestAnimationFrame(step);
  }, [stopAutoScroll]);

  const scrollToActiveRef = useRef(scrollToActive);
  scrollToActiveRef.current = scrollToActive;

  // 监听提词流容器尺寸变化（缩窗、拖分隔条、收起/展开批注栏）：
  // 自动跟随模式下重排后立即按新布局核对当前镜位置，既不误停跟随也防止无滚动锚定时标题被顶边裁切；
  // 手动模式下保留读者位置不强行跳动。
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    syncLayoutSnapshot(el);
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      const node = scrollRef.current;
      if (!node) return;
      const prev = lastLayoutRef.current;
      const sizeChanged = node.clientWidth !== prev.clientWidth || node.clientHeight !== prev.clientHeight;
      syncLayoutSnapshot(node);
      if (!sizeChanged) return;
      layoutGraceUntilRef.current = performance.now() + 150;
      if (!userScrolledAwayRef.current) {
        if (!animatingRef.current && primaryActiveShotKeyRef.current) {
          scrollToActiveRef.current(false);
        } else {
          expectedScrollTop.current = node.scrollTop;
        }
      } else {
        expectedScrollTop.current = node.scrollTop;
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // 播放进入新镜时自动平滑滚入视线焦区；手滚让出后绝不抢滚，点「回到当前镜」才恢复。
  useEffect(() => {
    if (!primaryActiveShotKey || primaryActiveShotKey === lastScrolledShotKey.current) return;
    const isInitial = lastScrolledShotKey.current === '';
    lastScrolledShotKey.current = primaryActiveShotKey;
    if (!userScrolledAwayRef.current) {
      scrollToActive(!isInitial);
    }
  }, [primaryActiveShotKey, scrollToActive]);

  // 真实用户手势（滚轮、触摸、滚动条拖动）无论是否正处于自动滚动或布局重排中途，都必须立即打断并让出控制权。
  const interruptForManual = React.useCallback(() => {
    stopAutoScroll();
    layoutGraceUntilRef.current = 0;
    if (scrollRef.current) {
      expectedScrollTop.current = scrollRef.current.scrollTop;
      syncLayoutSnapshot(scrollRef.current);
    }
    setManualMode(true);
  }, [stopAutoScroll, setManualMode]);

  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    const top = el.scrollTop;
    const prevExpected = expectedScrollTop.current;
    const prev = lastLayoutRef.current;
    const sizeChanged = el.clientWidth !== prev.clientWidth || el.clientHeight !== prev.clientHeight;
    const heightDelta = Math.abs(el.scrollHeight - prev.scrollHeight);
    syncLayoutSnapshot(el);

    // 1. 容器宽高变化触发的重排与浏览器滚动锚定：不误判为手动；自动跟随时核对当前镜在视口内。
    if (sizeChanged) {
      layoutGraceUntilRef.current = performance.now() + 150;
      expectedScrollTop.current = top;
      if (!userScrolledAwayRef.current && !animatingRef.current && primaryActiveShotKeyRef.current) {
        scrollToActiveRef.current(false);
      }
      return;
    }

    // 2. 自动滚动每帧写入后都会同步 expectedScrollTop；误差 <= 4px 属于本组件自己的滚动，绝不误判为手动。
    if (Math.abs(top - prevExpected) <= 4) {
      expectedScrollTop.current = top;
      return;
    }

    // 3. ResizeObserver 刚捕获到容器尺寸变化后的同帧/下一帧滚动锚定尾事件，不误判为手动。
    if (!userScrolledAwayRef.current && performance.now() <= layoutGraceUntilRef.current) {
      expectedScrollTop.current = top;
      return;
    }

    // 4. 内容高度增减引起的浏览器滚动锚定或底部自然夹紧（位移不超过内容高度变化幅度），不误判为手动。
    if (!animatingRef.current && prev.scrollHeight > 0 && heightDelta > 0 && Math.abs(top - prevExpected) <= heightDelta + 8) {
      expectedScrollTop.current = top;
      return;
    }

    // 5. 稳态布局下的非预期位移（拖拽滚动条、PageDown 或直接改 scrollTop）：立即停动画并进入手动模式。
    stopAutoScroll();
    expectedScrollTop.current = top;
    setManualMode(true);
  };

  const promptIssue = data.segmentationIssue
    ? ISSUE_TEXT[data.segmentationIssue] || `按镜范围核对不通过（${data.segmentationIssue}），下面是整份实际提交。`
    : '';

  const wholeDocs = (heading: string) => (
    <div className="dd-stream-fallback">
      <p className="dd-muted">{heading}</p>
      <OriginalText
        title="原分镜（整份）"
        asRegion={true}
        value={data.storyboardDocument ?? null}
        missing="这次没有留存整份分镜稿。"
        highlight={highlight}
        hasRefImage={hasRefImage}
        onRefClick={onRefClick}
        onRefHover={onRefHover}
      />
      <OriginalText
        title="当次实发提示词（整份）"
        asRegion={true}
        value={data.wholePrompt ?? null}
        missing="这次没有留存实际发出的提示词。"
        highlight={highlight}
        hasRefImage={hasRefImage}
        onRefClick={onRefClick}
        onRefHover={onRefHover}
      />
    </div>
  );

  const isMergedActive = activeShots.length > 1;
  const isExtraSegment = !!activeSegment && activeShots.length === 0;
  const numberedRefEntries = useMemo(() => refEntries.filter(e => e.order !== null), [refEntries]);

  return (
    <div className="dd-stream-shell">
      {/* 顶栏可折叠全局约束与参考图抽屉（不挤占主阅读视口） */}
      <div className="dd-stream-top">
        {extraHeaderSlot}
        {data.sharedConstraints && (
          <details className="dd-shared">
            <summary>全片共用约束 · {data.sharedConstraints.version}</summary>
            <RichPromptPre
              text={data.sharedConstraints.text}
              highlight={highlight}
              hasRefImage={hasRefImage}
              onRefClick={onRefClick}
              onRefHover={onRefHover}
            />
          </details>
        )}
        <Images title="参考图 · 按当次顺序" items={data.references} onOpenImage={onOpenImage} />
        {data.references.length === 0 && numberedRefEntries.length > 0 && (
          <details className="dd-shared dd-ref-claims-drawer">
            <summary>当次参考图记录 {numberedRefEntries.length} 张（未关联图源，点击查看证据）</summary>
            <div className="dd-ref-chip-bar">
              {numberedRefEntries.map(entry => (
                <button
                  key={entry.entryKey}
                  type="button"
                  className="dd-ref-pill"
                  data-ref-order={entry.order ?? undefined}
                  data-ref-state={entry.availability}
                  onClick={e => entry.order !== null && onRefClick(entry.order, e.currentTarget)}
                  onMouseEnter={e => entry.order !== null && onRefHover(entry.order, e.currentTarget)}
                  onMouseLeave={() => onRefHover(null, null)}
                >
                  {entry.badge} · {entry.label.slice(0, 18)}
                </button>
              ))}
            </div>
          </details>
        )}
      </div>

      {/* 手动翻看别处时浮出「回到当前镜」胶囊（点击后才恢复自动跟随） */}
      {userScrolledAway && primaryActiveShotKey && (
        <button
          type="button"
          className="dd-snap-back"
          onClick={() => {
            setManualMode(false);
            scrollToActive(true);
          }}
        >
          <RotateCcw size={13} /> 回到当前镜
        </button>
      )}

      {/* 连续可滑动的聚光提词流 */}
      <div
        ref={scrollRef}
        className="dd-stream-list"
        aria-label="同步提词流"
        onWheel={interruptForManual}
        onTouchMove={interruptForManual}
        onScroll={handleScroll}
        onPointerDown={e => {
          const el = e.currentTarget;
          if (e.clientX >= el.getBoundingClientRect().right - 18) interruptForManual();
        }}
      >
        {data.status.snapshot === 'missing' ? null : resolutionState === 'ambiguous' ? (
          <>
            <header className="dd-shot-head">
              <h2>计划时段重叠</h2>
              <p className="dd-shot-range">
                <span className="dd-tag" data-tone="warn">无法确定是哪一镜</span>
                <span>候选：{candidateShots.map(s => `镜 ${s.number}`).join(' / ')}</span>
              </p>
            </header>
            {wholeDocs('片内计划在这里重叠，不替你选一镜；下面是整份原文。')}
          </>
        ) : !activeSegment && !streamItems.length ? (
          <>
            <header className="dd-shot-head"><h2>这里不在任何计划段里</h2></header>
            {wholeDocs('这一时刻没有对应的计划时段，不吸附到最近的镜；下面是整份原文。')}
          </>
        ) : (
          <>
            {!activeSegment && (
              <div className="dd-stream-banner">
                <header className="dd-shot-head"><h2>这里不在任何计划段里</h2></header>
                <p className="dd-muted">当前播放位置不在任何计划段内，不吸附到最近的镜；下方仍可浏览全部设计镜。</p>
              </div>
            )}
            {isExtraSegment && (
              <div className="dd-stream-banner">
                <header className="dd-shot-head">
                  <h2>额外镜</h2>
                  <p className="dd-shot-range">
                    <span className="dd-tag" data-tone={activeSegment.estimated ? 'warn' : undefined}>
                      {activeSegment.estimated ? '按计划估算' : '切点已核准'}
                    </span>
                    <span>实片 <b className="dd-timecode">{segmentLabel(activeSegment)}</b></span>
                  </p>
                </header>
                <p className="dd-missing"><strong>缺</strong>这一段实片在原分镜里没有对应的镜（额外镜）。</p>
              </div>
            )}
            {isMergedActive && activeSegment && (
              <div className="dd-stream-banner">
                <header className="dd-shot-head">
                  <h2>{activeShots.map(s => `镜 ${s.number}`).join(' + ')}</h2>
                  <p className="dd-shot-range">
                    <span className="dd-tag" data-tone={activeSegment.estimated ? 'warn' : undefined}>
                      {activeSegment.estimated ? '按计划估算' : '切点已核准'}
                    </span>
                    <span>实片 <b className="dd-timecode">{segmentLabel(activeSegment)}</b></span>
                    {activeSegment.startFrame !== null && activeSegment.endFrame !== null && (
                      <span className="dd-jumps">
                        <button type="button" onClick={() => onSeekFrame(activeSegment.startFrame!)}>
                          首帧 {formatFrame(activeSegment.startFrame)}
                        </button>
                        <button type="button" onClick={() => onSeekFrame(activeSegment.endFrame! - 1)}>
                          末帧 {formatFrame(activeSegment.endFrame! - 1)}
                        </button>
                      </span>
                    )}
                  </p>
                </header>
              </div>
            )}
            {/* 未按镜拆分的整段实发提示词只展示一份，不在每张镜卡里重复印多遍 */}
            {data.promptSplit === 'whole' && (
              <div className="dd-whole-prompt-card">
                <OriginalText
                  title="当次实发提示词"
                  asRegion={true}
                  value={data.wholePrompt}
                  missing="没有留存这次实际发出的提示词；不拿最新版代替。"
                  highlight={highlight}
                  hasRefImage={hasRefImage}
                  onRefClick={onRefClick}
                  onRefHover={onRefHover}
                >
                  {promptIssue && <p className="dd-muted">{promptIssue}</p>}
                </OriginalText>
              </div>
            )}
            {streamItems.map(item => {
              const highlighted = activeShotKeys.has(item.shot.shotKey);
              return (
                <ShotStreamCard
                  key={item.shot.shotKey}
                  item={item}
                  isHighlighted={highlighted}
                  isSingleActive={!isMergedActive && highlighted}
                  activeSegment={activeSegment}
                  progressPct={activeProgressPct}
                  dimInactive={dimInactive && activeShotKeys.size > 0 && !highlighted}
                  highlight={highlight}
                  promptSplit={data.promptSplit}
                  wholePrompt={data.wholePrompt}
                  hasRefImage={hasRefImage}
                  onJumpSegment={onJumpSegment}
                  onSeekFrame={onSeekFrame}
                  onRefClick={onRefClick}
                  onRefHover={onRefHover}
                  onOpenImage={onOpenImage}
                  registerEl={registerEl}
                />
              );
            })}
            <div className="dd-stream-spacer" aria-hidden="true" />
          </>
        )}
      </div>
    </div>
  );
}
