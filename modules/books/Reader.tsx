// One open book. The window scrolls the text, the bar with the buttons stays at the top.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import { Html, useFetch, type ModuleProps } from '@kit';
import type { Book, Chapter, Position, TocEntry } from './types';

type Props = Pick<ModuleProps, 'site' | 'strings' | 'active' | 'storage'> & { book: Book; start: Position; onShelf: () => void };
type Panel = 'contents' | 'text' | null;

const SIZES = [13, 15, 17, 20, 24];
const clamp = (v: number, max: number) => Math.max(0, Math.min(max, Number(v) || 0));

/** Progress in the whole book. A chapter that fits into the window counts as read. */
function percentOf({ chapters }: Book, chapter: number, read: number) {
  const size = (list: Book['chapters']) => list.reduce((n, c) => n + c.size + 1, 0);
  return Math.floor((100 * (size(chapters.slice(0, chapter)) + read * (chapters[chapter].size + 1))) / size(chapters));
}

export function Reader({ book, start, site, strings, active, storage, onShelf }: Props) {
  const { chapters, toc } = book;
  const [at, setAt] = useState(() => clamp(Math.floor(start.chapter), chapters.length - 1));
  const [shown, setShown] = useState<Chapter | null>(null);
  const [percent, setPercent] = useState(start.percent);
  const [panel, setPanel] = useState<Panel>(null);
  const [size, setSize] = useState(() => clamp(storage.get('size', 1), SIZES.length - 1));
  const [serif, setSerif] = useState(() => storage.get('serif', true));

  const root = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLDivElement>(null);
  const goal = useRef<{ ratio?: number; id?: string | null }>({ ratio: clamp(start.ratio, 1) });
  const place = useRef<Position | null>(null);
  const timer = useRef(0);
  const box = () => root.current!.closest<HTMLElement>('.win-content')!;

  const loaded = useFetch<Chapter>(chapters[at].url);
  useFetch<Chapter>(chapters[at + 1]?.url ?? null); // loads the next chapter in advance
  // The old chapter stays until the new one is there.
  if (loaded.status === 'ok' && loaded.data.chapter === at && loaded.data !== shown) setShown(loaded.data);

  const save = () => {
    clearTimeout(timer.current);
    if (place.current) storage.set(`at:${book.path}`, place.current);
  };
  // Reads the scroll position. A minimized window has no height and is ignored.
  const track = () => {
    const el = box();
    if (!shown || !el.clientHeight) return;
    const room = el.scrollHeight - el.clientHeight;
    const ratio = room > 1 ? clamp(el.scrollTop / room, 1) : 0;
    const next = percentOf(book, shown.chapter, room > 1 ? ratio : 1);
    place.current = { chapter: shown.chapter, ratio, percent: next };
    setPercent(next);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(save, 300);
  };
  const find = (id: string) => text.current?.querySelector(`#${CSS.escape(`bk-${id}`)}`);
  const scrollToGoal = () => {
    const el = box();
    const { id, ratio = 0 } = goal.current;
    const target = id ? find(id) : null;
    el.scrollTop = target
      ? target.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop - bar.current!.offsetHeight - 12
      : ratio * (el.scrollHeight - el.clientHeight);
    track();
  };
  const go = (chapter: number, id: string | null = null) => {
    if (!chapters[chapter]) return;
    setPanel(null);
    goal.current = { id };
    if (chapter === shown?.chapter && chapter === at) scrollToGoal();
    else setAt(chapter);
    box().focus({ preventScroll: true });
  };

  useLayoutEffect(() => { if (shown) scrollToGoal(); }, [shown]);

  useLayoutEffect(() => {
    if (!shown) return;
    const el = box();
    // Pictures, fonts and the size of the window change the height: stay at the same place in the text.
    const observer = new ResizeObserver(() => {
      if (el.clientHeight && place.current) el.scrollTop = place.current.ratio * (el.scrollHeight - el.clientHeight);
    });
    observer.observe(el);
    observer.observe(text.current!);
    el.addEventListener('scroll', track, { passive: true });
    addEventListener('pagehide', save);
    return () => {
      observer.disconnect();
      el.removeEventListener('scroll', track);
      removeEventListener('pagehide', save);
      save();
    };
  }, [shown]);

  useLayoutEffect(() => {
    const el = box();
    el.focus({ preventScroll: true });
    return () => { el.scrollTop = 0; };
  }, []);

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (target !== document.body && !box().contains(target)) return;
      if (e.key === 'Escape') setPanel(null);
      else if (e.key === 'ArrowLeft') go(at - 1);
      else if (e.key === 'ArrowRight') go(at + 1);
      else return;
      e.preventDefault();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  // Links between chapters look like "#ch=3&id=note1", see chapter.mjs.
  const onLink = (e: MouseEvent) => {
    const href = (e.target as HTMLElement).closest('a')?.getAttribute('href');
    if (!href?.startsWith('#')) return;
    e.preventDefault();
    const to = new URLSearchParams(href.slice(1));
    go(Number(to.get('ch')), to.get('id'));
  };

  const toggle = (p: Panel) => setPanel(panel === p ? null : p);
  const resize = (step: number) => {
    const next = clamp(size + step, SIZES.length - 1);
    setSize(next);
    storage.set('size', next);
  };
  const font = (next: boolean) => {
    setSerif(next);
    storage.set('serif', next);
  };
  // The last entry above the current position. One file can contain several of them.
  const isAbove = (e: TocEntry) => {
    const target = e.chapter === at && e.id ? find(e.id) : null;
    return e.chapter <= at && (!target || target.getBoundingClientRect().top < bar.current!.getBoundingClientRect().bottom + 40);
  };
  const current = panel === 'contents' ? toc.filter(isAbove).at(-1) : undefined;
  // Panels are never higher than the window.
  const room = { '--books-room': `${(root.current?.closest('.win-content')?.clientHeight ?? 400) - 70}px` } as CSSProperties;

  return (
    <div className="books-reader" ref={root}>
      <div className="books-bar" ref={bar} style={room}>
        <button className="btn" aria-label={strings.shelf} title={strings.shelf} onClick={onShelf}>▥</button>
        <button className="btn" aria-label={strings.contents} title={strings.contents} aria-expanded={panel === 'contents'} onClick={() => toggle('contents')}>☰</button>
        <button className="btn" aria-label={strings.text} title={strings.text} aria-expanded={panel === 'text'} onClick={() => toggle('text')}>Aa</button>
        <span className="books-where" lang={book.language ?? undefined}>{chapters[at].title}</span>
        <span className="books-percent" title={strings.progress} aria-label={`${strings.progress}: ${percent} %`} role="img">{percent} %</span>
        <button className="btn" aria-label={strings.previous} title={strings.previous} disabled={at === 0} onClick={() => go(at - 1)}>‹</button>
        <button className="btn" aria-label={strings.next} title={strings.next} disabled={at === chapters.length - 1} onClick={() => go(at + 1)}>›</button>
        {panel === 'contents' && <Contents toc={toc} current={current} label={strings.contents} lang={book.language} onOpen={(e) => go(e.chapter, e.id)} />}
        {panel === 'text' && (
          <div className="books-panel books-settings" role="group" aria-label={strings.text}>
            <button className="btn" aria-label={strings.smaller} disabled={size === 0} onClick={() => resize(-1)}>A−</button>
            <span>{size + 1}/{SIZES.length}</span>
            <button className="btn" aria-label={strings.larger} disabled={size === SIZES.length - 1} onClick={() => resize(1)}>A+</button>
            <button className="btn" aria-pressed={serif} onClick={() => font(true)}>{strings.serif}</button>
            <button className="btn" aria-pressed={!serif} onClick={() => font(false)}>{strings.mono}</button>
          </div>
        )}
      </div>
      {loaded.status === 'error' && (
        <p className="empty">{site.strings.load_failed} <button className="btn" onClick={loaded.reload}>{site.strings.retry}</button></p>
      )}
      {!shown && loaded.status !== 'error' && <p className="empty">{site.strings.loading}</p>}
      {shown && (
        <>
          <div className={`books-text${serif ? ' books-serif' : ''}`} style={{ fontSize: SIZES[size] }} lang={book.language ?? undefined} ref={text} onClick={onLink}>
            <Html html={shown.html} />
          </div>
          {at < chapters.length - 1 && <p className="books-end"><button className="btn" onClick={() => go(at + 1)}>{strings.next} ›</button></p>}
        </>
      )}
    </div>
  );
}

function Contents({ toc, current, label, lang, onOpen }: {
  toc: TocEntry[]; current?: TocEntry; label: string; lang: string | null; onOpen: (e: TocEntry) => void;
}) {
  const nav = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const here = nav.current!.querySelector<HTMLElement>('[aria-current]');
    if (here) nav.current!.scrollTop = here.offsetTop - 40;
  }, []);
  return (
    <nav className="books-panel" aria-label={label} ref={nav}>
      <ul className="list" lang={lang ?? undefined}>
        {toc.map((e, i) => (
          <li key={i}>
            <button className="books-line" style={{ paddingLeft: 10 + e.level * 16 }} aria-current={e === current || undefined} onClick={() => onOpen(e)}>{e.title}</button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
