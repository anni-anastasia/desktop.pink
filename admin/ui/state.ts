import { useSyncExternalStore } from 'react';

/** A value outside of React that components can follow. */
export function createState<T>(value: T) {
  const listeners = new Set<() => void>();
  const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
  const get = () => value;
  return {
    get,
    set: (next: T) => { value = next; for (const l of [...listeners]) l(); },
    use: () => useSyncExternalStore(subscribe, get),
  };
}

const PREFIX = 'desktop.pink:admin:';
export function remembered(key: string): string | null {
  try { return localStorage.getItem(PREFIX + key); } catch { return null; }
}
export function remember(key: string, value: string) {
  try { localStorage.setItem(PREFIX + key, value); } catch { /* blocked: simply not remembered */ }
}
