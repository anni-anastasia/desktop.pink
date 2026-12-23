// Everything modules may use from the desktop: import { … } from '@kit'
import { useEffect, useState, type MouseEvent } from 'react';
import type { Storage } from './types';

export { FileBrowser, baseName, folderOf, listFolder } from './FileBrowser';
export { Glyph } from './Glyph';
export type { AppEntry, Icon, ModuleProps, Route, Site, Storage } from './types';

/** HTML that the generator has already cleaned with ctx.markdown(). Never use it for answers of an API. */
export const Html = ({ html }: { html: string }) => (
  <div className="prose" dangerouslySetInnerHTML={{ __html: html }} />
);

/** Attributes for links to other websites. */
export const external = (url: string) => (/^https?:/.test(url) ? { target: '_blank', rel: 'noopener noreferrer' } : {});

/** For links that open a window: Ctrl, Cmd and Shift still open a new tab. */
export const onPlainClick = (action: () => void) => (e: MouseEvent) => {
  if (e.metaKey || e.ctrlKey || e.shiftKey) return;
  e.preventDefault();
  action();
};

export function createStorage(base: string, id: string): Storage {
  const key = (k: string) => `desktop.pink:${base}/${id}:${k}`;
  return {
    get: (k, fallback) => {
      try {
        const raw = localStorage.getItem(key(k));
        return raw === null ? fallback : JSON.parse(raw);
      } catch {
        return fallback;
      }
    },
    set: (k, value) => {
      try {
        localStorage.setItem(key(k), JSON.stringify(value));
      } catch {
        // Storage full or blocked: the value is simply not remembered.
      }
    },
  };
}

export type Loaded<T> = { status: 'loading' } | { status: 'error'; message: string; code?: number } | { status: 'ok'; data: T };

const answers = new Map<string, { time: number; data: unknown }>();

/**
 * Loads JSON in the browser of the visitor. Other websites must be listed under "connect" in module.mjs.
 * Answers are kept for some minutes, also after a reload. null as address loads nothing.
 */
export function useFetch<T>(url: string | null, { minutes = 10 }: { minutes?: number } = {}): Loaded<T> & { reload: () => void } {
  // With its address, so that a new address never shows the old answer.
  const [answer, setAnswer] = useState<{ url: string | null; state: Loaded<T> }>({ url, state: { status: 'loading' } });
  const state: Loaded<T> = answer.url === url ? answer.state : { status: 'loading' };
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!url) return;
    const setState = (next: Loaded<T>) => setAnswer({ url, state: next });
    const key = `desktop.pink:fetch:${url}`;
    let old = answers.get(url);
    try {
      old ??= JSON.parse(sessionStorage.getItem(key) ?? 'null') ?? undefined;
    } catch { /* storage is blocked */ }
    if (old && Date.now() - old.time < minutes * 60_000) {
      setState({ status: 'ok', data: old.data as T });
      return;
    }
    const ctl = new AbortController();
    setState({ status: 'loading' });
    fetch(url, { signal: ctl.signal, credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : Promise.reject(Object.assign(new Error(`HTTP ${r.status}`), { code: r.status }))))
      .then((data: T) => {
        const entry = { time: Date.now(), data };
        answers.set(url, entry);
        try {
          sessionStorage.setItem(key, JSON.stringify(entry));
        } catch { /* storage is full or blocked */ }
        setState({ status: 'ok', data });
      })
      .catch((e: Error & { code?: number }) => {
        // DOMException has a "code" too, but it is not from the server.
        if (!ctl.signal.aborted) setState({ status: 'error', message: e.message, code: e instanceof DOMException ? undefined : e.code });
      });
    return () => ctl.abort();
  }, [url, minutes, attempt]);
  return { ...state, reload: () => setAttempt((n) => n + 1) };
}
