import { useEffect, useMemo, useReducer, useRef, useState, type CSSProperties } from 'react';
import type { AppEntry, Boot } from './types';
import { createReducer, focused, pathFor, persist, slugOf, windowFor, type Win } from './wm';
import { Window } from './Window';
import { Sky } from './Sky';
import { Glyph } from './Glyph';
import { Blog, Html, PostView, Projects, Socials } from './apps';

const MOBILE = 760;
const viewport = () => ({ w: window.innerWidth, h: window.innerHeight });

function Clock({ lang }: { lang: string }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 5000);
    return () => clearInterval(t);
  }, []);
  return <time>{now.toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' })}</time>;
}

export function App({ boot }: { boot: Boot }) {
  const { site } = boot;
  const { strings, background: bg } = site;
  const reducer = useMemo(() => createReducer(site), [site]);
  const [wins, dispatch] = useReducer(reducer, null, (): Win[] => {
    const add = (list: Win[], id: string) => reducer(list, { type: 'open', id });
    if (boot.notFound) return add([], 'error');
    const direct = windowFor(site, location.pathname);
    if (direct) return add([], direct);
    // Reverse order: the first window in the config ends up on top.
    const start = window.innerWidth <= MOBILE ? site.startWindows.slice(0, 1) : site.startWindows;
    return [...start].reverse().reduce(add, []);
  });
  const [view, setView] = useState(viewport);
  const [menu, setMenu] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const menuRef = useRef<HTMLElement>(null);
  const startRef = useRef<HTMLButtonElement>(null);
  const nav = useRef({ skip: true, ids: new Set<string>(), step: Number(history.state?.step ?? 0) });
  const mobile = view.w <= MOBILE;
  const top = focused(wins);

  const appOf = (id: string) => site.apps.find((a) => a.id === id);
  const titleOf = (id: string) => {
    const slug = slugOf(id);
    return slug ? `${slug}.md` : appOf(id)?.title ?? strings.error_title;
  };
  const launch = (id: string) => { dispatch({ type: 'open', id }); setMenu(false); };

  useEffect(() => {
    const onResize = () => setView(viewport());
    const onPop = () => {
      const step = Number(history.state?.step ?? 0);
      const back = step < nav.current.step;
      Object.assign(nav.current, { skip: true, step });
      dispatch({ type: 'history', id: windowFor(site, location.pathname), back });
    };
    addEventListener('resize', onResize);
    addEventListener('popstate', onPop);
    return () => { removeEventListener('resize', onResize); removeEventListener('popstate', onPop); };
  }, [site]);

  // Address and title follow the active window, so that every window can be linked.
  useEffect(() => {
    const n = nav.current;
    const { skip } = n;
    const isNew = !!top && !n.ids.has(top.id);
    n.skip = false;
    n.ids = new Set(wins.map((w) => w.id));
    if (top?.id === 'error') return;
    const slug = top && slugOf(top.id);
    const name = slug ? site.posts.find((p) => p.slug === slug)?.title : top && appOf(top.id)?.label;
    const path = pathFor(site, top);
    // The start page keeps its address until a window is opened or focused.
    if (skip) {
      document.title = name && windowFor(site, location.pathname) ? `${name} – ${site.title}` : site.title;
      return;
    }
    document.title = name ? `${name} – ${site.title}` : site.title;
    if (location.pathname.replace(/(.)\/$/, '$1') === path.replace(/(.)\/$/, '$1')) return;
    if (isNew) n.step += 1;
    history[isNew ? 'pushState' : 'replaceState']({ step: n.step }, '', path);
  }, [wins]);

  useEffect(() => {
    if (mobile) return;
    const t = setTimeout(() => persist(site, wins), 300);
    return () => clearTimeout(t);
  }, [site, wins, mobile]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    if (!menu) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!menuRef.current?.contains(t) && !startRef.current?.contains(t)) setMenu(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setMenu(false); startRef.current?.focus(); }
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey); };
  }, [menu]);

  const content = (id: string) => {
    const slug = slugOf(id);
    if (slug) return <PostView slug={slug} site={site} initial={boot.post} />;
    const app = appOf(id);
    switch (app?.kind) {
      case 'page': return <Html html={app.html ?? ''} />;
      case 'projects': return <Projects site={site} />;
      case 'socials': return <Socials site={site} />;
      case 'blog': return <Blog site={site} onOpen={(s) => launch(`post:${s}`)} />;
      default: return (
        <>
          <p><strong>{strings.not_found}</strong></p>
          <p>{strings.not_found_text} <code>{location.pathname}</code></p>
          <p><a href={`${site.base}/`}>{strings.back}</a></p>
        </>
      );
    }
  };

  const launcher = (a: AppEntry, className?: string) => {
    const inner = <><Glyph icon={a.icon} /><span className="label">{a.label}</span></>;
    return a.kind === 'link'
      ? <a className={className} key={a.id} href={a.url} target="_blank" rel="noopener noreferrer" onClick={() => setMenu(false)}>{inner}</a>
      : <button className={className} key={a.id} onClick={() => launch(a.id)}>{inner}</button>;
  };

  const wallpaper: CSSProperties | undefined = bg.type === 'image'
    ? { backgroundImage: `url("${bg.src}")`, ...(bg.tile ? {} : { backgroundSize: 'cover', backgroundPosition: 'center' }) }
    : undefined;

  return (
    <>
      <main className="desktop" style={wallpaper}>
        {bg.type === 'stars' && <Sky config={bg} paused={mobile && !!top} />}
        <div className="desktop-icons">{site.apps.map((a) => launcher(a, 'icon'))}</div>
        {wins.map((w) => (
          <Window key={w.id} win={w} title={titleOf(w.id)} active={top?.id === w.id} mobile={mobile} view={view} strings={strings} dispatch={dispatch}>
            {content(w.id)}
          </Window>
        ))}
      </main>

      {menu && (
        <nav className="startmenu" ref={menuRef} aria-label={strings.start_menu}>
          <div className="menu-head">{site.title}</div>
          <div className="menu-items">{site.apps.map((a) => launcher(a))}</div>
          {site.dontClick.length > 0 && (
            <>
              <div className="divider" />
              <button onClick={() => { setToast(site.dontClick[Math.floor(Math.random() * site.dontClick.length)]); setMenu(false); }}>
                <Glyph icon={{ text: '⚠' }} /><span className="label">{strings.dont_click}</span>
              </button>
            </>
          )}
        </nav>
      )}

      <div className="taskbar">
        <button className="startbtn" ref={startRef} aria-expanded={menu} onClick={() => setMenu(!menu)}>
          <span className="logo" aria-hidden="true">▚</span>{strings.start}
        </button>
        <div className="taskbuttons">
          {wins.map((w) => (
            <button
              key={w.id}
              className={`taskbtn${top?.id === w.id ? ' active' : ''}`}
              onClick={() => dispatch({ type: top?.id === w.id ? 'minimize' : 'focus', id: w.id })}
            >
              {titleOf(w.id)}
            </button>
          ))}
        </div>
        <div className="tray"><span className="net-dot" aria-hidden="true">◈</span><Clock lang={site.lang} /></div>
      </div>

      <div className="toast" role="status" hidden={!toast}>{toast}</div>
    </>
  );
}
