import { useEffect, useMemo, useReducer, useRef, useState, type CSSProperties } from 'react';
import type { AppEntry, Boot } from './types';
import { createReducer, focused, pathFor, persist, split, windowFor, type Win } from './wm';
import { Window } from './Window';
import { Sky } from './Sky';
import { Glyph } from './Glyph';
import { hasTray, ModuleTray, ModuleView, preload } from './modules';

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
  const [visible, setVisible] = useState(!document.hidden);
  const mobile = view.w <= MOBILE;
  const top = focused(wins);
  const icons = site.apps.filter((a) => !a.hidden);

  const appOf = (id: string) => site.apps.find((a) => a.id === id);
  const routeOf = (id: string) => {
    const [appId, sub] = split(id);
    return sub ? appOf(appId)?.routes.find((r) => r.path === sub) : undefined;
  };
  const titleOf = (id: string) => {
    const route = routeOf(id);
    return route ? route.windowTitle ?? route.title : appOf(id)?.title ?? strings.error_title;
  };
  const launch = (id: string) => {
    const [appId, sub] = split(id);
    const app = appOf(appId);
    if (!app || app.url || (sub && !routeOf(id))) return;
    dispatch({ type: 'open', id });
    setMenu(false);
  };
  const close = (id: string) => dispatch({ type: 'close', id });

  useEffect(() => {
    const t = setTimeout(() => preload(site.apps), 300);
    return () => clearTimeout(t);
  }, [site]);

  useEffect(() => {
    const onResize = () => setView(viewport());
    const onPop = () => {
      const step = Number(history.state?.step ?? 0);
      const back = step < nav.current.step;
      Object.assign(nav.current, { skip: true, step });
      dispatch({ type: 'history', id: windowFor(site, location.pathname), back });
    };
    const onVisible = () => setVisible(!document.hidden);
    document.addEventListener('visibilitychange', onVisible);
    addEventListener('resize', onResize);
    addEventListener('popstate', onPop);
    return () => { document.removeEventListener('visibilitychange', onVisible); removeEventListener('resize', onResize); removeEventListener('popstate', onPop); };
  }, [site]);

  // Address and title follow the active window, so that every window can be linked.
  useEffect(() => {
    const n = nav.current;
    const { skip } = n;
    const isNew = !!top && !n.ids.has(top.id);
    n.skip = false;
    n.ids = new Set(wins.map((w) => w.id));
    if (top?.id === 'error') return;
    const name = top && (routeOf(top.id)?.title ?? appOf(top.id)?.label);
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
    const [appId, sub] = split(id);
    const app = appOf(appId);
    if (app) {
      return (
        <ModuleView
          boot={boot} app={app} sub={sub} active={visible && top?.id === id}
          open={launch} close={() => close(id)} toast={setToast}
        />
      );
    }
    return (
      <>
        <p><strong>{strings.not_found}</strong></p>
        <p>{strings.not_found_text} <code>{location.pathname}</code></p>
        <p><a href={`${site.base}/`}>{strings.back}</a></p>
      </>
    );
  };

  const launcher = (a: AppEntry, className?: string) => {
    const inner = <><Glyph icon={a.icon} /><span className="label">{a.label}</span></>;
    return a.url
      ? <a className={className} key={a.id} href={a.url} target="_blank" rel="noopener noreferrer" onClick={() => setMenu(false)}>{inner}</a>
      : <button className={className} key={a.id} onClick={() => launch(a.id)}>{inner}</button>;
  };

  const wallpaper: CSSProperties | undefined = bg.type === 'image'
    ? { backgroundImage: `url("${bg.src}")`, ...(bg.tile ? {} : { backgroundSize: 'cover', backgroundPosition: 'center' }) }
    : undefined;

  return (
    <>
      <main className="desktop" style={wallpaper}>
        {bg.type === 'stars' && <Sky config={bg} />}
        <div className="desktop-icons">{icons.map((a) => launcher(a, 'icon'))}</div>
        {wins.map((w) => (
          <Window key={w.id} win={w} title={titleOf(w.id)} active={top?.id === w.id} mobile={mobile} view={view} strings={strings} dispatch={dispatch}>
            {content(w.id)}
          </Window>
        ))}
      </main>

      {menu && (
        <nav className="startmenu" ref={menuRef} aria-label={strings.start_menu}>
          <div className="menu-head">{site.title}</div>
          <div className="menu-items">{icons.map((a) => launcher(a))}</div>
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
        <div className="tray">
          {site.apps.filter(hasTray).map((a) => (
            <ModuleTray key={a.id} boot={boot} app={a} active={visible} open={launch} close={() => close(a.id)} toast={setToast} />
          ))}
          <span className="net-dot" aria-hidden="true">◈</span><Clock lang={site.lang} />
        </div>
      </div>

      <div className="toast" role="status" hidden={!toast}>{toast}</div>
    </>
  );
}
