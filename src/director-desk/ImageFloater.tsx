import {thumbnailUrl,useImageFailure,versionImage} from './referencePreview';
import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Maximize2, Minimize2, PictureInPicture2, RotateCcw, X, ZoomIn, ZoomOut } from 'lucide-react';
import type { DeskImage, ReferenceClaimHint } from './types';

export type ResolvedRefEntry = {
  entryKey: string;
  order: number | null;
  badge: string;
  role: string;
  label: string;
  availability: 'available' | 'missing' | 'mismatch' | 'claim-only';
  previewUrl: string | null;
  sha256: string | null;
};

const ROLE_CN: Record<string, string> = {
  reference: '参考图',
  first_frame: '首帧',
  last_frame: '尾帧',
  camera_map: '机位图',
};

export function refEntryKey(order: number) {
  return `ref-${order}`;
}

/**
 * 合并当次参考图（按 order 顺序，同图多序号独立成项）、旧快照 evidence.claims 降级提示与可选机位图，
 * 返回可独立切换的条目列表；从不按文件名猜配。
 */
export function buildRefEntries(
  references: DeskImage[],
  claims: Record<number, ReferenceClaimHint> | undefined,
  mentionedOrders: number[] = [],
  extraImages: DeskImage[] = [],
): ResolvedRefEntry[] {
  const byOrder = new Map<number, ResolvedRefEntry>();
  for (const r of references) {
    if (r.order === null) continue;
    byOrder.set(r.order, {
      entryKey: refEntryKey(r.order),
      order: r.order,
      badge: `图${r.order}`,
      role: ROLE_CN[r.role] || r.role || '参考图',
      label: r.label,
      availability: r.availability,
      previewUrl: r.previewUrl,
      sha256: r.sha256 ?? null,
    });
  }
  for (const hint of Object.values(claims || {})) {
    if (!byOrder.has(hint.order)) {
      byOrder.set(hint.order, {
        entryKey: refEntryKey(hint.order),
        order: hint.order,
        badge: `图${hint.order}`,
        role: '参考图',
        label: hint.label,
        availability: 'claim-only',
        previewUrl: null,
        sha256: hint.sha256,
      });
    }
  }
  for (const ord of mentionedOrders) {
    if (!byOrder.has(ord)) {
      byOrder.set(ord, {
        entryKey: refEntryKey(ord),
        order: ord,
        badge: `图${ord}`,
        role: '参考图',
        label: `参考图 ${ord}`,
        availability: 'claim-only',
        previewUrl: null,
        sha256: null,
      });
    }
  }
  const ordered = [...byOrder.values()].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const seen = new Set(ordered.map(e => e.entryKey));
  for (const img of extraImages) {
    if (img.order !== null || seen.has(img.key)) continue;
    seen.add(img.key);
    ordered.push({
      entryKey: img.key,
      order: null,
      badge: ROLE_CN[img.role] || '机位图',
      role: ROLE_CN[img.role] || img.role || '机位图',
      label: img.label,
      availability: img.availability,
      previewUrl: img.previewUrl,
      sha256: img.sha256 ?? null,
    });
  }
  return ordered;
}

export function RefHoverCard({ entry, rect, scopeKey }: { entry: ResolvedRefEntry; rect: DOMRect; scopeKey: string }) {
  const {failure,reject}=useImageFailure(scopeKey+'|'+entry.entryKey+'|'+entry.previewUrl,entry.previewUrl);
  const top = Math.max(12, Math.min(window.innerHeight - 200, rect.bottom + 8));
  const left = Math.max(12, Math.min(window.innerWidth - 268, rect.left));
  const canShow = entry.availability === 'available' && !!entry.previewUrl && !failure;
  return (
    <div className="dd-ref-hover" style={{ top, left }} role="tooltip" aria-hidden="true">
      {canShow ? (
        <img
          key={`${scopeKey}:${entry.entryKey}:${entry.previewUrl}`}
          src={thumbnailUrl(entry.previewUrl!)}
          alt={entry.label}
          onError={reject}
        />
      ) : (
        <div className="dd-ref-hover-empty">
          {failure
            ? failure
            : entry.availability === 'mismatch'
              ? '摘要不符'
              : entry.availability === 'missing'
                ? '图源缺失'
                : '未关联图源'}
        </div>
      )}
      <div className="dd-ref-hover-meta">
        <strong>{entry.badge} · {entry.role}</strong>
        <span>{entry.label}</span>
        {entry.sha256 && <small className="dd-timecode">SHA256 {entry.sha256.slice(0, 12)}…</small>}
      </div>
    </div>
  );
}

type ViewerProps = {
  entries: ResolvedRefEntry[];
  activeKey: string;
  scopeKey: string;
  onSelectKey: (key: string) => void;
  onClose: () => void;
};

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/**
 * 类 Updream 非阻塞浮窗看图器：
 * - 渲染在导演台 <dialog> 内部，无锁屏遮罩，不打断视频播放与逐帧操作；
 * - 支持滚轮/按钮 25%–300% 缩放、1:1、适合窗口、缩小成角落小窗边播边对照；
 * - 支持拖顶栏移位、放大后图内平移、多图快切（同图多序号独立切换）；
 * - 仅在本浮窗获焦时接管 ←/→ 切图，焦点在浮窗外时视频逐帧不受影响；Esc 先关浮窗；
 * - 切换快照或条目时卸载旧 <img>，避免旧图残留与迟到响应污染。
 */
export function RefFloatingViewer({ entries, activeKey, scopeKey, onSelectKey, onClose }: ViewerProps) {
  const idx = Math.max(0, entries.findIndex(e => e.entryKey === activeKey));
  const entry: ResolvedRefEntry = entries[idx] ?? {
    entryKey: activeKey,
    order: null,
    badge: '参考图',
    role: '参考图',
    label: activeKey,
    availability: 'claim-only',
    previewUrl: null,
    sha256: null,
  };

  const [mini, setMini] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [fitMode, setFitMode] = useState<'fit' | 'actual'>('fit');
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [pos, setPos] = useState(() => ({
    x: Math.max(20, Math.round(window.innerWidth - 520)),
    y: 64,
  }));

  const rootRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ kind: 'win' | 'pan'; startX: number; startY: number; origX: number; origY: number } | null>(null);
  const imgToken = `${scopeKey}:${entry.entryKey}:${entry.previewUrl || ''}`;
  const {failure,reject}=useImageFailure(imgToken,entry.previewUrl);
  // Reopening a reviewed image must verify its bytes again, even if the
  // document still holds a decoded copy. Keep the URL stable during playback.
  const fullUrl=React.useMemo(()=>{
    const url=entry.previewUrl;
    return url && versionImage(url) ? url+'&view='+crypto.randomUUID() : url;
  },[imgToken,entry.previewUrl]);
  const currentTokenRef = useRef(imgToken);
  currentTokenRef.current = imgToken;

  // 打开浮窗时将焦点落入看图器，方便立刻使用 ←/→ 切图与 Esc 关闭；点到视频区后焦点自然离开。
  useEffect(() => {
    rootRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    setZoom(1);
    setFitMode('fit');
    setPan({ x: 0, y: 0 });
  }, [imgToken]);

  const toggleMini = () => {
    setMini(prev => {
      const next = !prev;
      setZoom(1);
      setFitMode('fit');
      setPan({ x: 0, y: 0 });
      if (next) {
        setPos({ x: Math.max(16, window.innerWidth - 290), y: Math.max(60, window.innerHeight - 360) });
      } else {
        setPos({
          x: Math.max(20, Math.min(pos.x, window.innerWidth - 520)),
          y: Math.max(56, Math.min(pos.y, window.innerHeight - 460)),
        });
      }
      return next;
    });
  };

  const onHeaderDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { kind: 'win', startX: e.clientX, startY: e.clientY, origX: pos.x, origY: pos.y };
  };

  const onHeaderMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d || d.kind !== 'win') return;
    const width = mini ? 268 : 490;
    const nx = clamp(d.origX + (e.clientX - d.startX), 8, Math.max(8, window.innerWidth - width - 8));
    const ny = clamp(d.origY + (e.clientY - d.startY), 8, Math.max(8, window.innerHeight - 120));
    setPos({ x: nx, y: ny });
  };

  const onStageDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (zoom <= 1 && fitMode === 'fit') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { kind: 'pan', startX: e.clientX, startY: e.clientY, origX: pan.x, origY: pan.y };
  };

  const onStageMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d || d.kind !== 'pan') return;
    setPan({ x: d.origX + (e.clientX - d.startX), y: d.origY + (e.clientY - d.startY) });
  };

  const stopDrag = () => { dragRef.current = null; };

  const adjustZoom = (delta: number) => {
    setFitMode('fit');
    setZoom(z => {
      const next = Math.round(clamp(z + delta, 0.25, 3) * 100) / 100;
      if (next <= 1) setPan({ x: 0, y: 0 });
      return next;
    });
  };

  const onWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    adjustZoom(e.deltaY < 0 ? 0.15 : -0.15);
  };

  const goDelta = (delta: number) => {
    if (entries.length <= 1) return;
    const nextIdx = (idx + delta + entries.length) % entries.length;
    onSelectKey(entries[nextIdx].entryKey);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      e.stopPropagation();
      goDelta(-1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      e.stopPropagation();
      goDelta(1);
    } else if (e.key === '+' || e.key === '=') {
      e.preventDefault();
      e.stopPropagation();
      adjustZoom(0.25);
    } else if (e.key === '-') {
      e.preventDefault();
      e.stopPropagation();
      adjustZoom(-0.25);
    }
  };

  const rejected = !!failure && !!entry.previewUrl;
  const canShowImg = entry.availability === 'available' && !!entry.previewUrl && !rejected;

  return (
    <section
      ref={rootRef}
      className={`dd-floater${mini ? ' is-mini' : ''}`}
      data-entry-key={entry.entryKey}
      data-availability={rejected ? 'rejected' : entry.availability}
      style={{ left: pos.x, top: pos.y }}
      role="region"
      aria-label="参考图浮窗看图器"
      tabIndex={0}
      onKeyDown={onKeyDown}
    >
      <header
        className="dd-floater-head"
        onPointerDown={onHeaderDown}
        onPointerMove={onHeaderMove}
        onPointerUp={stopDrag}
        onPointerCancel={stopDrag}
        title="按住拖动浮窗位置，不阻挡后方视频播放"
      >
        <div className="dd-floater-title">
          <span className="dd-tag">{entry.badge}</span>
          <strong title={entry.label}>{entry.role} · {entry.label}</strong>
        </div>
        <div className="dd-floater-actions">
          <button type="button" title={mini ? '还原标准浮窗' : '缩小为角落小窗（边播边对照）'} aria-label={mini ? '还原浮窗' : '缩小为小窗'} onClick={toggleMini}>
            {mini ? <Maximize2 size={14} /> : <PictureInPicture2 size={14} />}
          </button>
          <button type="button" title="关闭看图器" aria-label="关闭看图器" onClick={onClose}>
            <X size={14} />
          </button>
        </div>
      </header>

      <div
        className={`dd-floater-stage${zoom > 1 || fitMode === 'actual' ? ' is-pannable' : ''}`}
        onWheel={onWheel}
        onPointerDown={onStageDown}
        onPointerMove={onStageMove}
        onPointerUp={stopDrag}
        onPointerCancel={stopDrag}
      >
        {canShowImg ? (
          <img
            key={imgToken}
            src={fullUrl!}
            alt={entry.label}
            draggable={false}
            className={fitMode === 'actual' ? 'is-actual' : undefined}
            style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}
            onError={() => {
              if (currentTokenRef.current === imgToken) reject();
            }}
          />
        ) : (
          <div className="dd-floater-empty">
            <strong>
              {rejected
                ? failure+'（请核对当次原图）'
                : entry.availability === 'mismatch'
                  ? '摘要不符（原图字节与当次记录不一致，不换成最新版）'
                  : entry.availability === 'missing'
                    ? '图源缺失（该参考图版本在图库中已找不到，不换成最新版）'
                    : '未关联图源（旧快照仅留存参考图证据）'}
            </strong>
            <p>{entry.order !== null ? `序号 ${entry.order} · ` : ''}{entry.label}</p>
            {entry.sha256 && <p className="dd-timecode dd-muted">SHA256：{entry.sha256}</p>}
            {entry.availability === 'claim-only' && (
              <p className="dd-muted">该旧快照未绑定可读图源，不按文件名猜配；可以在当次资料中补录带图的新版本。</p>
            )}
          </div>
        )}
      </div>

      <footer className="dd-floater-bar">
        <span className="dd-group">
          <button type="button" aria-label="上一张参考图" disabled={entries.length <= 1} onClick={() => goDelta(-1)}><ChevronLeft size={14} /></button>
          <span className="dd-timecode dd-muted" data-testid="dd-floater-index">{entries.length ? `${idx + 1}/${entries.length}` : '1/1'}</span>
          <button type="button" aria-label="下一张参考图" disabled={entries.length <= 1} onClick={() => goDelta(1)}><ChevronRight size={14} /></button>
        </span>
        <span className="dd-group">
          <button type="button" aria-label="缩小" title="缩小" onClick={() => adjustZoom(-0.25)}><ZoomOut size={13} /></button>
          <span className="dd-timecode dd-floater-pct" data-testid="dd-floater-zoom">{Math.round(zoom * 100)}%</span>
          <button type="button" aria-label="放大" title="放大" onClick={() => adjustZoom(0.25)}><ZoomIn size={13} /></button>
          <button type="button" title="适合窗口" onClick={() => { setFitMode('fit'); setZoom(1); setPan({ x: 0, y: 0 }); }}><RotateCcw size={12} />适合</button>
          {!mini && (
            <button type="button" aria-pressed={fitMode === 'actual'} title="按原图 1:1 查看" onClick={() => { setFitMode(m => m === 'actual' ? 'fit' : 'actual'); setZoom(1); setPan({ x: 0, y: 0 }); }}>1:1</button>
          )}
          <button type="button" aria-pressed={mini} title="缩小成角落小窗" onClick={toggleMini}>
            <Minimize2 size={12} />{mini ? '展开' : '小窗'}
          </button>
        </span>
      </footer>

      {!mini && entries.length > 1 && (
        <div className="dd-floater-strip" aria-label="切换参考图">
          {entries.map(item => (
            <button
              key={item.entryKey}
              type="button"
              className="dd-floater-thumb"
              data-entry-key={item.entryKey}
              aria-current={item.entryKey === entry.entryKey ? 'true' : undefined}
              title={`${item.badge} · ${item.role} · ${item.label}`}
              onClick={() => onSelectKey(item.entryKey)}
            >
              {item.availability === 'available' && item.previewUrl ? (
                <img src={thumbnailUrl(item.previewUrl)} loading="lazy" alt={item.badge} />
              ) : (
                <span>{item.badge}</span>
              )}
              <small>{item.badge}</small>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
