import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Link2, PanelLeft, BookOpen, ArrowDownToLine, Plus } from 'lucide-react';
import { libraryRoute, viewHash, readMemory, readTextPreference, saveStored } from '../browser-preferences';
import './reader.css';

type Request = <T>(path: string, body?: unknown, method?: string) => Promise<T>;
type Props = { project: string; library: string; episode?: number | null; request: Request };
type Shot = {
  number: string;
  setting: { location?: string };
  shot: {
    id: string;
    framing?: string;
    action?: string;
    camera?: string;
    first_frame?: string;
    sound?: string;
    dialogue?: { text: string }[];
  };
};
type Page = {
  id: string;
  revision: number;
  note: string;
  changed: boolean;
  shots: Shot[];
  panels: { box?: number[]; shotIds?: string[] }[];
};
type Edition = { book: string; title: string; version: number };
type Book = Edition & { revision: number; project: string; latest: number; pages: Page[] };
type Address = { book: string; v?: number; page: number; scroll: boolean; side: boolean };
function readAddress(project: string): Address {
  const r = libraryRoute(location.hash);
  const q = new URLSearchParams(r?.view === 'comic' && r.project === project ? location.hash.split('?')[1] : '');
  const rememberScroll = !q.size && readMemory().display && readTextPreference('shiguang.comicScroll') === 'true';
  return {
    book: q.get('book') ?? 'main',
    v: q.has('v') ? Number(q.get('v')) : undefined,
    page: Number(q.get('page') ?? 1),
    scroll: rememberScroll || q.get('mode') === 'scroll',
    side: q.get('side') === '1',
  };
}
function address(p: string, a: Address) {
  const q = new URLSearchParams({ book: a.book });
  if (a.v) q.set('v', String(a.v));
  q.set('page', String(a.page));
  if (a.scroll) q.set('mode', 'scroll');
  if (a.side) q.set('side', '1');
  return viewHash('comic', p) + '?' + q;
}
async function upload(request: Request, path: string, library: string, project: string, file: File) {
  if (file.size > 25 * 1024 * 1024) throw Error('每张图片最大 25 MB');
  const digest = async (blob: Blob) =>
    Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())), (x) =>
      x.toString(16).padStart(2, '0'),
    ).join('');
  const sha256 = await digest(file),
    proof = await digest(new Blob([JSON.stringify([library, project, 'comic']) + '\n', file]));
  type Result = { state: string; ref: unknown };
  let result = await request<Result>(path + '/photos/resolve', { sha256, proof, byteSize: file.size });
  if (result.state === 'upload') result = await request<Result>(path + '/photos/' + sha256, file, 'PUT');
  return { ref: result.ref, proof };
}
function pageStep(image: HTMLImageElement, clientX: number, page: number, count: number) {
  const { left, width } = image.getBoundingClientRect();
  const x = (clientX - left) / width;
  if (x >= 0 && x < 0.3 && page > 1) return -1;
  if (x >= 0.7 && x <= 1 && page < count) return 1;
  return 0;
}

export function ComicReader({ project, library, request, episode }: Props) {
  const path = '/comics/projects/' + project;
  const [pos, setPos] = useState(() => readAddress(project));
  const [book, setBook] = useState<Book>();
  const [reload, setReload] = useState(0);
  const [editions, setEditions] = useState<Edition[]>([]);
  const [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false);
  const [focus, setFocus] = useState(''),
    [notes, setNotes] = useState(false);
  const [panel, setPanel] = useState<number>();
  const [source, setSource] = useState<{ revision: number; shots: Shot[] }>();
  const [liveText, setLiveText] = useState(false);
  const strip = useRef<HTMLDivElement>(null),
    list = useRef<HTMLDivElement>(null),
    picker = useRef<HTMLInputElement>(null);
  const pin = useRef<number | null>(pos.page);
  const wheel = useRef({ last: 0, total: 0, turned: false });
  const active = useRef(pos);
  const followPage = useRef<{ at: Address; id?: string }>();
  const count = book?.pages.length ?? 0;
  const current = book?.pages[pos.page - 1];
  const latest = Math.max(editions.find((e) => e.book === pos.book)?.version ?? 0, book?.latest ?? 0);
  const backup = useRef<HTMLDialogElement>(null);
  const [restoreFrom, setRestoreFrom] = useState<Book>();
  const label = episode != null ? '第' + episode + '集' : book?.project;
  useLayoutEffect(() => {
    const item = document.querySelector<HTMLElement>('.sidebar-scroll .nav-item[aria-current=page]');
    const parent = item?.closest<HTMLElement>('.sidebar-scroll');
    if (!parent || !item) return;
    const reveal = () => {
      const box = item.getBoundingClientRect(),
        viewport = parent.getBoundingClientRect();
      if (box.bottom > viewport.bottom) parent.scrollTop += box.bottom - viewport.bottom + 10;
      else if (box.top < viewport.top) parent.scrollTop -= viewport.top - box.top + 10;
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(parent);
    return () => observer.disconnect();
  }, []);
  function move(change: Partial<Address>, push = false, align = true) {
    const route = libraryRoute(location.hash);
    if (route?.view !== 'comic' || route.project !== project) return;
    const next = { ...active.current, ...change };
    if (change.scroll !== undefined && readMemory().display) saveStored('shiguang.comicScroll', change.scroll);
    active.current = next;
    if (align) pin.current = next.page;
    if (push) history.pushState(history.state, '', address(project, next));
    else history.replaceState(history.state, '', address(project, next));
    setPos(next);
  }
  function changeEdition(v: number | undefined, page: number, id?: string) {
    const route = libraryRoute(location.hash);
    if (!backup.current || route?.view !== 'comic' || route.project !== project) return;
    // The history entry we leave should still reopen the edition we were comparing.
    if (v === undefined && book?.version && active.current.v === undefined) {
      history.replaceState(history.state, '', address(project, { ...active.current, v: book.version }));
    }
    move({ v, page }, true);
    followPage.current = { at: active.current, id };
    setReload((n) => n + 1);
  }
  function open(book: string, v?: number) {
    move({ book, v, page: 1 }, true);
  }
  function switchVersion(v: number) {
    changeEdition(v === latest ? undefined : v, pos.page, current?.id);
  }
  function turn(n: number, id = '', panelIndex?: number) {
    if (n <= 0 || n > count) return;
    setPanel(panelIndex);
    setFocus(id);
    move({ page: n });
  }
  useEffect(() => {
    function sync() {
      const r = libraryRoute(location.hash);
      if (r?.view !== 'comic' || r.project !== project) return;
      const next = readAddress(project);
      active.current = next;
      pin.current = next.page;
      setPos(next);
      setFocus('');
      setPanel(undefined);
    }
    window.addEventListener('hashchange', sync);
    window.addEventListener('popstate', sync);
    return () => {
      window.removeEventListener('hashchange', sync);
      window.removeEventListener('popstate', sync);
    };
  }, [project]);
  useEffect(() => {
    if (!project || !library) return;
    let live = true;
    let seq = 0;
    async function poll() {
      const id = ++seq;
      try {
        const r = await request<{ revision: number; editions: Edition[] }>(path + '/index');
        if (!live || id !== seq) return;
        setEditions(r.editions);
        // No reading position to interrupt when the first edition arrives.
        if (book?.version === 0 && r.editions.some((e) => e.book === book.book)) {
          setReload((n) => n + 1);
          return;
        }
        // A reader already comparing pages gets an update prompt, not a forced jump.
        if (book?.version && book.revision !== r.revision) {
          const updated = await request<Book>(path + '?book=' + book.book + '&v=' + book.version);
          if (live && id === seq) setBook((shown) => (shown === book ? updated : shown));
        }
      } catch {
        /* Keep the displayed edition if the library is temporarily offline. */
      }
    }
    poll();
    const timer = setInterval(() => {
      if (!document.hidden) void poll();
    }, 12000);
    window.addEventListener('focus', poll);
    return () => {
      live = false;
      clearInterval(timer);
      window.removeEventListener('focus', poll);
    };
  }, [path, library, book]);
  useEffect(() => {
    if (!project || !library) return;
    let live = true;
    setError('');
    setBook(undefined);
    setRestoreFrom(undefined);
    setPanel(undefined);
    setNotes(false);
    setFocus('');
    setNotice('');
    const q = new URLSearchParams({ book: pos.book });
    if (pos.v !== undefined) q.set('v', String(pos.v));
    request<Book>(path + '?' + q)
      .then((result) => {
        if (!live) return;
        setBook(result);
        // Resolve a retained page against the edition actually rendered, even if another
        // release arrived in flight. A fresh navigation must not inherit this target.
        const follow = followPage.current?.at === active.current ? followPage.current : undefined;
        followPage.current = undefined;
        if (result.pages.length && (follow || pos.v === undefined)) {
          const same = follow?.id ? result.pages.findIndex((p) => p.id === follow.id) : -1;
          const page = same >= 0 ? same + 1 : Math.min(active.current.page, result.pages.length);
          if (page !== active.current.page) move({ page });
        }
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [path, library, pos.book, pos.v, reload]);
  useEffect(() => {
    if (!pos.side || !liveText || !project) return;
    let live = true;
    request<{ revision: number; shots: Shot[] }>(path + '/source')
      .then((s) => {
        if (live) setSource(s);
      })
      .catch((e) => {
        if (live) {
          setNotice(e.message);
          setLiveText(false);
        }
      });
    return () => {
      live = false;
    };
  }, [pos.side, liveText, path, book?.version, book?.revision]);
  // The reading line stays at the same fraction of the current page on reflow.
  // A resize can clamp scrollTop and dispatch scroll before ResizeObserver runs.
  const anchor = useRef<{ page: number; fraction: number; geometry: string }>();
  function geometry(area: HTMLElement, item: HTMLElement) {
    return [area.clientWidth, area.clientHeight, item.offsetTop, item.offsetHeight].join('/');
  }
  function remember(area: HTMLElement, page: number) {
    const item = area.children[page - 1] as HTMLElement | undefined;
    if (!item) return;
    const fraction = (area.scrollTop + area.clientHeight * 0.48 - item.offsetTop) / Math.max(1, item.offsetHeight);
    anchor.current = { page, fraction: Math.min(0.99, Math.max(0.01, fraction)), geometry: geometry(area, item) };
  }
  function alignPage() {
    const area = strip.current;
    if (!area || !active.current.scroll || !pin.current) return;
    const item = area.children[pin.current - 1] as HTMLElement | undefined;
    if (item) {
      area.scrollTop = item.offsetTop;
      remember(area, pin.current);
    }
  }
  useLayoutEffect(() => {
    alignPage();
  }, [book, pos]);
  useLayoutEffect(() => {
    const area = strip.current;
    if (!area || !pos.scroll) return;
    const observer = new ResizeObserver(() => {
      if (pin.current !== null) return alignPage();
      const a = anchor.current;
      if (!a || a.page !== active.current.page) return;
      const item = area.children[a.page - 1] as HTMLElement | undefined;
      if (!item || geometry(area, item) === a.geometry) return;
      area.scrollTop = item.offsetTop + item.offsetHeight * a.fraction - area.clientHeight * 0.48;
      remember(area, a.page);
    });
    observer.observe(area);
    for (const el of Array.from(area.children)) observer.observe(el);
    return () => observer.disconnect();
  }, [book, pos.scroll]);
  useLayoutEffect(() => {
    const pane = list.current;
    if (!pane) return;
    const target = pane.querySelector<HTMLElement>('[aria-current="true"]');
    if (!target) return;
    const reveal = () => {
      pane.scrollTop = target.offsetTop - 12;
    };
    reveal();
    // Wrapping earlier shots changes the selected shot's offset even without a page turn.
    const observer = new ResizeObserver(reveal);
    observer.observe(pane);
    return () => observer.disconnect();
  }, [book, pos.page, pos.side, focus, source, liveText, panel]);
  function onScroll() {
    const area = strip.current;
    if (!area || !pos.scroll || pin.current !== null) return;
    const a = anchor.current;
    const item = a && (area.children[a.page - 1] as HTMLElement | undefined);
    if (a && item && a.page === active.current.page && a.geometry !== geometry(area, item)) return;
    const middle = area.scrollTop + area.clientHeight * 0.48;
    let n = 1;
    for (const el of Array.from(area.children)) {
      if ((el as HTMLElement).offsetTop > middle) break;
      n++;
    }
    const page = area.scrollTop + area.clientHeight >= area.scrollHeight - 1 ? count : Math.max(1, n - 1);
    remember(area, page);
    if (page !== active.current.page) {
      setPanel(undefined);
      setFocus('');
      move({ page }, false, false);
    }
  }
  useEffect(() => {
    if (!current) return;
    function key(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        document.querySelector('dialog[open]') ||
        (e.target as HTMLElement)?.closest('input,select,textarea,[contenteditable=true]')
      )
        return;
      if (['ArrowRight', 'ArrowLeft', 'PageDown', 'PageUp'].includes(e.key)) {
        e.preventDefault();
        turn(active.current.page + (['ArrowRight', 'PageDown'].includes(e.key) ? 1 : -1));
      }
    }
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [current, count]);
  async function restore() {
    if (!book || busy || !restoreFrom) return;
    const before = address(project, active.current);
    setBusy(true);
    setNotice('');
    try {
      await request<Edition>(path, {
        book: book.book,
        expectedVersion: restoreFrom.version,
        requestId: crypto.randomUUID(),
        start: 1,
        remove: restoreFrom.pages.length,
        pages: book.pages.map(({ id }) => ({ id })),
      });
      if (address(project, active.current) === before) changeEdition(undefined, pos.page, current?.id);
    } catch (e) {
      setNotice((e as Error).message);
    } finally {
      setBusy(false);
      backup.current?.close();
    }
  }
  async function append(file: File) {
    if (!book || busy) return;
    const before = address(project, active.current);
    setBusy(true);
    setNotice('');
    try {
      const uploaded = await upload(request, path, library, project, file);
      const saved = await request<Edition & { pageIds: string[] }>(path, {
        book: book.book,
        expectedVersion: book.version,
        requestId: crypto.randomUUID(),
        pages: [uploaded],
      });
      if (address(project, active.current) === before) changeEdition(undefined, count + 1, saved.pageIds[count]);
      else setNotice('已追加至第 ' + saved.version + ' 版');
    } catch (e) {
      setNotice((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const add = (
    <>
      <input
        ref={picker}
        hidden
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void append(file);
        }}
      />
      <button disabled={busy} onClick={() => picker.current?.click()} title="收纳到摄影照片，追加一页并保留旧版">
        <Plus size={16} />
        {busy ? '收纳中' : '追加一页'}
      </button>
    </>
  );
  const books = editions.filter((e, i) => e.book !== 'main' && editions.findIndex((x) => x.book === e.book) === i);
  const missing = book && count > 0 && !current;
  return (
    <section className="comic-reader" aria-label="漫画分镜">
      <div className="comic-tools">
        <strong>{book?.project || '漫画分镜'}</strong>
        {book && (
          <>
            <select aria-label="漫画册" value={pos.book} onChange={(e) => open(e.target.value)}>
              <option value="main">正册</option>
              {books.map((e) => (
                <option key={e.book} value={e.book}>
                  候选 · {e.title}
                </option>
              ))}
            </select>
            {!!count && (
              <select
                aria-label="整册版本"
                value={book.version}
                onChange={(e) => void switchVersion(Number(e.target.value))}
              >
                {editions
                  .filter((e) => e.book === pos.book)
                  .map((e) => (
                    <option key={e.version} value={e.version}>
                      第 {e.version} 版{e.version === latest ? ' · 最新' : ''}
                    </option>
                  ))}
              </select>
            )}
            {latest > book.version && (
              <button className="comic-new" onClick={() => void switchVersion(latest)}>
                查看新版 · {latest}
              </button>
            )}
            {!!count && (
              <>
                <button aria-pressed={pos.side} onClick={() => move({ side: !pos.side })}>
                  <PanelLeft size={16} />
                  对照分镜
                </button>
                <button aria-pressed={pos.scroll} onClick={() => move({ scroll: !pos.scroll })}>
                  {pos.scroll ? <BookOpen size={16} /> : <ArrowDownToLine size={16} />}
                  {pos.scroll ? '切到翻页' : '连续阅读'}
                </button>
                <button
                  onClick={async () => {
                    const fixed = new URL(location.href);
                    fixed.hash = address(project, { ...pos, v: book.version });
                    try {
                      await navigator.clipboard.writeText(fixed.href);
                      setNotice('已复制本版页链接');
                    } catch {
                      window.prompt('请手动复制本版页链接', fixed.href);
                    }
                  }}
                >
                  <Link2 size={16} />
                  复制本页
                </button>
              </>
            )}
            {latest <= book.version ? (
              add
            ) : (
              <button
                disabled={busy}
                onClick={async () => {
                  const before = address(project, active.current);
                  try {
                    const from = await request<Book>(path + '?book=' + book.book + '&v=' + latest);
                    if (before !== address(project, active.current)) return;
                    setRestoreFrom(from);
                    backup.current?.showModal();
                  } catch (e) {
                    setNotice((e as Error).message);
                  }
                }}
              >
                恢复此版
              </button>
            )}
          </>
        )}
      </div>
      <dialog ref={backup} className="comic-confirm">
        {book && restoreFrom && (
          <>
            <strong>
              将「{book.title}」第 {book.version} 版恢复为新版？
            </strong>
            <p>
              整册从 {restoreFrom.pages.length} 页变为 {count} 页。所有旧版和原图都会保留。
            </p>
            <button disabled={busy} onClick={() => backup.current?.close()}>
              取消
            </button>
            <button disabled={busy} className="primary" onClick={restore}>
              另存为第 {restoreFrom.version + 1} 版
            </button>
          </>
        )}
      </dialog>
      {notice && (
        <div role="status" className="comic-msg" onClick={() => setNotice('')}>
          {notice}
        </div>
      )}
      {error || missing ? (
        <div className="comic-empty">
          {error || '这一版中没有该页'}
          <button onClick={() => open('main')}>打开正册最新版</button>
        </div>
      ) : !current ? (
        <div className="comic-empty">
          <BookOpen size={36} />
          {!project ? '请先在上方选择项目' : !book ? '正在打开漫画…' : '还没有漫画页'}
          {book && <span>用「追加一页」收纳图片，或由主笔提交带分镜的页面。</span>}
        </div>
      ) : (
        <>
          <div className="comic-body">
            {pos.side && (
              <div className="comic-sidebar">
                <div className="comic-switch">
                  <button aria-pressed={!liveText} onClick={() => setLiveText(false)}>
                    画页原稿
                  </button>
                  <button aria-pressed={liveText} onClick={() => setLiveText(true)}>
                    整集现稿{liveText && source ? ' v' + source.revision : ''}
                  </button>
                </div>
                <div className="comic-shots" ref={list} aria-label={liveText ? '整集现稿' : '原分镜'}>
                  {liveText
                    ? !source
                      ? '正在读取…'
                      : !source.shots.length
                        ? '尚未初始化分镜'
                        : source.shots.map(({ number, shot }) => {
                            const pages = book.pages.flatMap((p, i) =>
                              p.shots.some((s) => s.shot.id === shot.id) ? [i + 1] : [],
                            );
                            const here = pages.includes(pos.page);
                            return (
                              <div
                                className="comic-live"
                                key={shot.id}
                                aria-current={here && (focus ? focus === shot.id : true)}
                              >
                                <b>
                                  镜 {number}　{shot.framing}
                                </b>
                                <div>{shot.camera}</div>
                                <div>{shot.action}</div>
                                {pages.map((n) => (
                                  <button key={n} onClick={() => turn(n, shot.id)}>
                                    第 {n} 页
                                  </button>
                                ))}
                              </div>
                            );
                          })
                    : book.pages.map((p, i) => (
                        <div key={p.id}>
                          <button
                            className="comic-chapter"
                            onClick={() => turn(i + 1)}
                            aria-current={i + 1 === pos.page && !focus}
                          >
                            第 {i + 1} 页 {p.shots.length ? ' · 分镜 v' + p.revision : ' · 独立画页'}
                          </button>
                          {p.shots.map(({ number, shot, setting }) => (
                            <button
                              className="comic-shot"
                              key={shot.id}
                              aria-current={
                                i + 1 === pos.page &&
                                (panel === undefined
                                  ? focus === shot.id
                                  : !!p.panels[panel]?.shotIds?.includes(shot.id))
                              }
                              onClick={() => turn(i + 1, shot.id)}
                            >
                              <b>
                                镜 {number}　{shot.framing}
                              </b>
                              {p.panels.some((panel) => panel.shotIds?.includes(shot.id)) && (
                                <small>
                                  第{' '}
                                  {p.panels
                                    .flatMap((panel, j) => (panel.shotIds?.includes(shot.id) ? [j + 1] : []))
                                    .join('、')}{' '}
                                  格
                                </small>
                              )}
                              <small>
                                {String(setting.location ?? '')}　{shot.camera}
                              </small>
                              {shot.first_frame && <span>{shot.first_frame}</span>}
                              <span>{shot.action}</span>
                              {Array.isArray(shot.dialogue) &&
                                shot.dialogue.map((d, j) => <span key={j}>{String(d?.text ?? '')}</span>)}
                              {shot.sound && <small>{shot.sound}</small>}
                            </button>
                          ))}
                        </div>
                      ))}
                </div>
              </div>
            )}
            <div
              ref={strip}
              className={'comic-strip' + (pos.scroll ? ' is-scroll' : '')}
              onScroll={onScroll}
              onPointerDown={() => (pin.current = null)}
              onTouchStart={() => (pin.current = null)}
              onWheel={(e) => {
                if (e.ctrlKey) return;
                if (pos.scroll) {
                  pin.current = null;
                  return;
                }
                const w = wheel.current,
                  now = performance.now();
                if (now - w.last > 180) {
                  w.total = 0;
                  w.turned = false;
                }
                w.last = now;
                w.total += e.deltaY * (e.deltaMode ? 24 : 1);
                if (!w.turned && Math.abs(w.total) > 30) {
                  w.turned = true;
                  turn(active.current.page + Math.sign(w.total));
                }
              }}
            >
              {book.pages.map((p, i) =>
                !pos.scroll && pos.page !== i + 1 ? null : (
                  <figure key={p.id}>
                    <div className="comic-art">
                      <img
                        alt={'第 ' + (i + 1) + ' 页原图'}
                        loading={pos.scroll ? 'lazy' : 'eager'}
                        onLoad={alignPage}
                        onPointerMove={(e) => {
                          const image = e.currentTarget;
                          const step = e.pointerType === 'touch' || e.buttons ? 0 : pageStep(image, e.clientX, i + 1, count);
                          if (!step) {
                            delete image.dataset.turn;
                            return;
                          }
                          image.dataset.turn = step < 0 ? 'prev' : 'next';
                          image.parentElement?.style.setProperty('--hint-y', e.nativeEvent.offsetY + 'px');
                        }}
                        onPointerLeave={(e) => {
                          delete e.currentTarget.dataset.turn;
                        }}
                        onClick={(e) => {
                          if (e.button || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
                          const step = pageStep(e.currentTarget, e.clientX, i + 1, count);
                          if (step) turn(i + 1 + step);
                        }}
                        src={'/api' + path + '/pages/' + p.id + '/image?libraryId=' + encodeURIComponent(library)}
                        onError={(e) => {
                          e.currentTarget.alt = '原图缺失或已变化，请核对摄影照片';
                        }}
                      />
                      <ChevronLeft className="comic-hint comic-prev" aria-hidden="true" />
                      <ChevronRight className="comic-hint comic-next" aria-hidden="true" />
                      {pos.side &&
                        p.panels.map(({ box, shotIds }, j) =>
                          box && shotIds?.length ? (
                            <button
                              key={j}
                              aria-label={'第 ' + (i + 1) + ' 页第 ' + (j + 1) + ' 格'}
                              className="comic-box"
                              aria-pressed={
                                pos.page === i + 1 && (panel === undefined ? shotIds.includes(focus) : panel === j)
                              }
                              style={{
                                left: box[0] * 100 + '%',
                                top: box[1] * 100 + '%',
                                width: box[2] * 100 + '%',
                                height: box[3] * 100 + '%',
                              }}
                              title={
                                '镜 ' +
                                p.shots
                                  .filter((s) => shotIds.includes(s.shot.id))
                                  .map((s) => s.number)
                                  .join('、')
                              }
                              onClick={() => {
                                setLiveText(false);
                                turn(i + 1, shotIds[0], j);
                              }}
                            />
                          ) : null,
                        )}
                    </div>
                    <figcaption>
                      {label} · {pos.book !== 'main' ? book.title + ' · ' : ''}第 {i + 1} 页 / 共 {count} 页 · 第{' '}
                      {book.version} 版
                    </figcaption>
                  </figure>
                ),
              )}
            </div>
          </div>
          <footer className="comic-bar">
            <button aria-label="上一页" disabled={pos.page === 1} onClick={() => turn(pos.page - 1)}>
              <ChevronLeft size={18} />
            </button>
            <select aria-label="跳到漫画页" value={pos.page} onChange={(e) => turn(Number(e.target.value))}>
              {book.pages.map((p, i) => (
                <option key={p.id} value={i + 1}>
                  {i + 1} / {count}
                </option>
              ))}
            </select>
            <button aria-label="下一页" disabled={pos.page === count} onClick={() => turn(pos.page + 1)}>
              <ChevronRight size={18} />
            </button>
            {pos.side && panel !== undefined && current.panels[panel] && (
              <span>
                第 {panel + 1} 格 · 镜{' '}
                {current.shots
                  .filter((s) => current.panels[panel].shotIds?.includes(s.shot.id))
                  .map((s) => s.number)
                  .join('、')}
              </span>
            )}
            {pos.book !== 'main' && <span>候选册 · 未改动正册</span>}
            {current.changed && <span>关联分镜有更新 · 此处保留原稿</span>}
            {current.note && (
              <button aria-pressed={notes} onClick={() => setNotes(!notes)}>
                页说明
              </button>
            )}
          </footer>
          {notes && current.note && <div className="comic-note">{current.note}</div>}
        </>
      )}
    </section>
  );
}
