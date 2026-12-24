// Follows the website: often while something is being built, seldom otherwise.
import { api, onChange } from './api';
import { getLang } from './lang';
import { session } from './session/session';
import { createState } from './state';
import { toast } from './toast';
import type { Status } from './types';

/** waiting: a change of this browser is not online yet. late: it takes suspiciously long. */
export interface SiteStatus extends Status { waiting: boolean; late: boolean; reachable: boolean }

const FAST = 1000;
const SLOW = 30_000;
const LATE = 60_000;
// Asking keeps the session alive. So an abandoned tab has to stop at some point.
const AWAY = 10 * 60_000;

const texts = {
  en: { ok: 'The change is online.', error: 'Saved, but the website could not be built. The previous version stays online.' },
  de: { ok: 'Die Änderung ist online.', error: 'Gespeichert, aber die Website konnte nicht gebaut werden. Die vorige Version bleibt online.' },
};

export const status = createState<SiteStatus>({ state: 'unknown', waiting: false, late: false, reachable: true });
export const useStatus = status.use;

// "old" is the first other change that was seen after saving. Any later one includes ours.
let watched: { change: string; since: number; old?: string | null } | null = null;
let timer = 0;
let asking = false;
let lastInput = Date.now();

function isDone(next: Status) {
  if (!watched) return false;
  const seen = next.change ?? null;
  if (seen !== watched.change) {
    if (watched.old === undefined) watched.old = seen;
    if (seen === watched.old) return false;
  }
  return next.state === 'ok' || next.state === 'error';
}

function plan(ms: number) {
  clearTimeout(timer);
  timer = window.setTimeout(refresh, ms);
}

export async function refresh() {
  clearTimeout(timer);
  if (asking || document.hidden || session.get()?.state !== 'ok') return;
  if (!watched && Date.now() - lastInput > AWAY) return;
  asking = true;
  try {
    const next = await api.get<Status>('/api/status');
    if (isDone(next)) {
      watched = null;
      toast(texts[getLang()][next.state === 'ok' ? 'ok' : 'error'], next.state === 'ok' ? 'ok' : 'error');
    }
    status.set({ ...next, waiting: !!watched, late: !!watched && Date.now() - watched.since > LATE, reachable: true });
  } catch {
    status.set({ ...status.get(), reachable: false });
  } finally {
    asking = false;
  }
  const { state, late, reachable } = status.get();
  if (late) watched = watched && Date.now() - watched.since > 5 * LATE ? null : watched;
  plan(reachable && !late && (watched || state === 'building') ? FAST : late ? 5000 : SLOW);
}

export function startStatus() {
  onChange((change) => {
    watched = { change, since: Date.now() };
    status.set({ ...status.get(), waiting: true, late: false });
    plan(300);
  });
  const awake = () => {
    const away = Date.now() - lastInput > AWAY;
    lastInput = Date.now();
    if (away) refresh();
  };
  for (const type of ['pointerdown', 'keydown']) addEventListener(type, awake, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  refresh();
}
