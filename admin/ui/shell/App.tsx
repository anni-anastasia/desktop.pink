import { useEffect, useRef, useState } from 'react';
import { ApiError, messageOf, request } from '../api';
import { Dialogs } from '../dialog';
import { useLang, useTexts } from '../lang';
import { href, mayLeave, useAddress } from '../router';
import { Login } from '../session/Login';
import { session, setSession } from '../session/session';
import { startStatus } from '../status';
import { toast, Toasts } from '../toast';
import type { Session } from '../types';
import { Button, ErrorBoundary, Notice } from '../ui';
import { LangButton } from './LangButton';
import type { Page } from './pages';
import { StatusLine } from './StatusLine';

const texts = {
  en: {
    main: 'Website', content: 'Content', system: 'System', menu: 'Menu', nav: 'Pages', logout: 'Log out', skip: 'Skip to content',
    unknown: 'This page does not exist', back: 'To the start page', retry: 'Try again', offline: 'The panel does not answer',
    crash: 'This page has a problem', crashText: 'The other pages still work. What was not saved here is lost.', loading: 'Loading …',
  },
  de: {
    main: 'Website', content: 'Inhalte', system: 'System', menu: 'Menü', nav: 'Seiten', logout: 'Abmelden', skip: 'Zum Inhalt',
    unknown: 'Diese Seite gibt es nicht', back: 'Zur Startseite', retry: 'Nochmal versuchen', offline: 'Das Panel antwortet nicht',
    crash: 'Diese Seite hat ein Problem', crashText: 'Die anderen Seiten funktionieren weiter. Was hier nicht gespeichert war, ist verloren.', loading: 'Lädt …',
  },
};
const GROUPS = ['main', 'content', 'system'] as const;

export function App({ pages }: { pages: Page[] }) {
  const t = useTexts(texts);
  const current = session.use();
  const [error, setError] = useState('');
  // The pages stay after the session has ended, so that nothing typed gets lost.
  const [entered, setEntered] = useState(false);

  const load = () => {
    setError('');
    request<Session>('GET', '/api/session').then(setSession, (e) => setError(messageOf(e)));
  };
  useEffect(load, []);
  useEffect(() => { if (current?.state === 'ok') setEntered(true); }, [current]);

  if (!current) {
    return (
      <main className="alone">
        {error ? <Notice kind="error" title={t.offline}><p>{error}</p><Button onClick={load}>{t.retry}</Button></Notice> : <p className="muted" role="status">{t.loading}</p>}
      </main>
    );
  }
  return (
    <>
      {entered && <Shell pages={pages} />}
      {current.state !== 'ok' && <Login />}
      <Dialogs />
      <Toasts />
    </>
  );
}

function Shell({ pages }: { pages: Page[] }) {
  const t = useTexts(texts);
  const lang = useLang();
  const address = useAddress();
  const [menu, setMenu] = useState(false);
  const main = useRef<HTMLElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const first = useRef(true);
  const page = address.path ? pages.find((p) => p.path === address.path) : pages.find((p) => p.path === 'overview') ?? pages[0];
  const title = page?.label[lang] ?? t.unknown;
  const place = [address.path, ...address.rest].join('/');

  useEffect(startStatus, []);
  useEffect(() => { document.title = `${title} – Admin`; }, [title]);
  // Another address is like a new page: start at the top, and let screen readers know.
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    setMenu(false);
    main.current?.scrollTo(0, 0);
    main.current?.focus();
  }, [place]);
  useEffect(() => {
    if (!menu) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setMenu(false); menuButton.current?.focus(); } };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [menu]);

  const logout = async () => {
    if (!await mayLeave()) return;
    try {
      await request('POST', '/api/logout', {});
    } catch (e) {
      // 401: the session had already ended, which is what was asked for.
      if (!(e instanceof ApiError) || e.status !== 401) { toast(messageOf(e), 'error'); return; }
    }
    // A fresh start, so that nothing of the pages stays in memory.
    location.reload();
  };

  return (
    <div className="shell">
      <button type="button" className="skip" onClick={() => main.current?.focus()}>{t.skip}</button>
      <header className="titlebar shell-bar">
        <Button ref={menuButton} className="menu-button" aria-expanded={menu} aria-controls="nav" onClick={() => setMenu(!menu)}><span aria-hidden="true">≡</span> {t.menu}</Button>
        <h1 className="title"><span className="brand">desktop.pink</span> <span className="shell-page">{title}</span></h1>
        <LangButton />
        <Button onClick={logout}>{t.logout}</Button>
      </header>
      <div className="shell-body">
        <nav id="nav" className={`shell-nav ${menu ? 'open' : ''}`} aria-label={t.nav}>
          {GROUPS.map((g) => {
            const list = pages.filter((p) => p.group === g && !p.under);
            return list.length > 0 && (
              <div key={g} role="group" aria-labelledby={`nav-${g}`}>
                <div className="nav-head" id={`nav-${g}`}>{t[g]}</div>
                <ul>
                  {list.map((p) => (
                    <li key={p.path}>
                      <a href={href(p.path)} aria-current={p === page ? 'page' : p.path === page?.under ? 'true' : undefined} onClick={() => setMenu(false)}>
                        <span className="nav-icon" aria-hidden="true">{p.icon}</span>{p.label[lang]}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </nav>
        <main ref={main} className="shell-main" tabIndex={-1} aria-label={title}>
          {page ? (
            <ErrorBoundary
              key={place}
              fallback={(e, retry) => <Notice kind="error" title={t.crash}><p>{t.crashText}</p><p><code>{e.message}</code></p><Button onClick={retry}>{t.retry}</Button></Notice>}
            >
              <page.component key={page.path} rest={address.path ? address.rest : []} />
            </ErrorBoundary>
          ) : <Notice kind="warning" title={t.unknown}><p><a href={href()}>{t.back}</a></p></Notice>}
        </main>
      </div>
      <StatusLine />
    </div>
  );
}
