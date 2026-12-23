import { createState } from '../state';
import type { Session } from '../types';

/** null: not known yet. The login is shown on top of the pages for every state other than "ok". */
export const session = createState<Session | null>(null);

/** Counts the logins, so that a late 401 from before the last login does not ask for the password again. */
let logins = 0;
export const loginCount = () => logins;

let waiting: (() => void)[] = [];
export function setSession(next: Session) {
  if (next.state === 'ok' && session.get()?.state !== 'ok') logins += 1;
  session.set(next);
  if (next.state !== 'ok') return;
  const ready = waiting;
  waiting = [];
  for (const go of ready) go();
}

/** Shows the login and waits until it is done. */
export function loginAgain(state: 'login' | 'change-password' = 'login'): Promise<void> {
  const old = session.get();
  if (!old || old.state === 'ok') session.set({ state, secure: old?.secure ?? true });
  return new Promise((resolve) => { waiting.push(resolve); });
}
