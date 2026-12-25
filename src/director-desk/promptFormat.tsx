import React from 'react';

export type PromptToken =
  | { kind: 'text'; raw: string }
  | { kind: 'dialogue'; raw: string; inner: PromptToken[] }
  | { kind: 'ref'; raw: string; order: number; label: string };

const REF_RE = /\[(?:参考)?图\s*(\d+)\]/g;
const DIALOGUE_RE = /(“[^”\n]{1,600}”|"[^"\n]{1,600}")/g;

function tokenizeRefs(input: string): PromptToken[] {
  const out: PromptToken[] = [];
  let last = 0;
  for (const m of input.matchAll(REF_RE)) {
    const idx = m.index ?? 0;
    if (idx > last) out.push({ kind: 'text', raw: input.slice(last, idx) });
    const raw = m[0];
    const order = Number(m[1]);
    if (Number.isInteger(order) && order > 0) {
      out.push({ kind: 'ref', raw, order, label: `图${order}` });
    } else {
      out.push({ kind: 'text', raw });
    }
    last = idx + raw.length;
  }
  if (last < input.length) out.push({ kind: 'text', raw: input.slice(last) });
  return out;
}

/** 将提示词拆成纯文本、引号台词、参考图引用三类结构化节点，保留完整 raw 原文以支持无污染复制。 */
export function tokenizePrompt(input: string): PromptToken[] {
  if (!input) return [];
  const out: PromptToken[] = [];
  let last = 0;
  for (const m of input.matchAll(DIALOGUE_RE)) {
    const idx = m.index ?? 0;
    if (idx > last) out.push(...tokenizeRefs(input.slice(last, idx)));
    const raw = m[0];
    out.push({ kind: 'dialogue', raw, inner: tokenizeRefs(raw) });
    last = idx + raw.length;
  }
  if (last < input.length) out.push(...tokenizeRefs(input.slice(last)));
  return out;
}

export function extractRefOrders(input: string): number[] {
  const orders = new Set<number>();
  for (const m of String(input || '').matchAll(REF_RE)) {
    const num = Number(m[1]);
    if (Number.isInteger(num) && num > 0) orders.add(num);
  }
  return [...orders].sort((a, b) => a - b);
}

/**
 * 复制选区时把所有 [data-raw] 徽章节点还原为原始纯文本，不夹带 UI 装饰字符，
 * 同时完整保留选区内的空白和换行，仅复制被选中的局部文本。
 */
export function cleanSelectionText(container: HTMLElement): string | null {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;
  const range = sel.getRangeAt(0);
  if (!container.contains(range.commonAncestorContainer)) return null;
  const ancestorEl =
    range.commonAncestorContainer.nodeType === Node.ELEMENT_NODE
      ? (range.commonAncestorContainer as Element)
      : range.commonAncestorContainer.parentElement;
  const singlePill = ancestorEl?.closest<HTMLElement>('[data-raw]');
  if (singlePill && container.contains(singlePill)) {
    return singlePill.dataset.raw ?? singlePill.textContent ?? null;
  }
  const frag = range.cloneContents();
  frag.querySelectorAll<HTMLElement>('[data-raw]').forEach(el => {
    el.replaceWith(document.createTextNode(el.dataset.raw ?? el.textContent ?? ''));
  });
  return frag.textContent ?? null;
}

type Props = {
  text: string;
  highlight: boolean;
  hasRefImage?: (order: number) => 'available' | 'missing' | 'mismatch' | 'claim-only';
  onRefClick?: (order: number, anchor: HTMLElement) => void;
  onRefHover?: (order: number | null, anchor: HTMLElement | null) => void;
};

export function RichPromptPre({ text, highlight, hasRefImage, onRefClick, onRefHover }: Props) {
  const preRef = React.useRef<HTMLPreElement>(null);
  const tokens = React.useMemo(() => (highlight ? tokenizePrompt(text) : []), [text, highlight]);

  const handleCopy = (e: React.ClipboardEvent<HTMLPreElement>) => {
    if (!highlight || !preRef.current) return;
    const cleaned = cleanSelectionText(preRef.current);
    if (cleaned !== null) {
      e.preventDefault();
      e.clipboardData.setData('text/plain', cleaned);
    }
  };

  if (!highlight) {
    return <pre ref={preRef} className="dd-prompt-pre">{text}</pre>;
  }

  const renderNode = (tok: PromptToken, key: string): React.ReactNode => {
    if (tok.kind === 'text') return <React.Fragment key={key}>{tok.raw}</React.Fragment>;
    if (tok.kind === 'dialogue') {
      return (
        <span key={key} className="dd-hl-dialogue">
          {tok.inner.map((c, j) => renderNode(c, `${key}-${j}`))}
        </span>
      );
    }
    const state = hasRefImage ? hasRefImage(tok.order) : 'claim-only';
    // 用可聚焦 span[role=button] 而非 <button>，确保鼠标划选文本跨过徽章时不中断选区，局部复制精确无污染。
    return (
      <span
        key={key}
        role="button"
        tabIndex={0}
        className="dd-ref-pill"
        data-ref-order={tok.order}
        data-ref-state={state}
        data-raw={tok.raw}
        title={`点击查看 ${tok.raw}（支持缩放与角落小窗对照）`}
        onClick={e => {
          e.stopPropagation();
          onRefClick?.(tok.order, e.currentTarget);
        }}
        onKeyDown={e => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            e.stopPropagation();
            onRefClick?.(tok.order, e.currentTarget);
          }
        }}
        onMouseEnter={e => onRefHover?.(tok.order, e.currentTarget)}
        onMouseLeave={() => onRefHover?.(null, null)}
        onFocus={e => onRefHover?.(tok.order, e.currentTarget)}
        onBlur={() => onRefHover?.(null, null)}
      >
        {tok.label}
      </span>
    );
  };

  return (
    <pre ref={preRef} className="dd-prompt-pre" onCopy={handleCopy}>
      {tokens.map((tok, i) => renderNode(tok, `t-${i}`))}
    </pre>
  );
}
