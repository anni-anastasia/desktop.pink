// Addresses are #/page/rest. Leaving a page with unsaved changes asks first.
import { useEffect, useRef } from 'react';
import { confirmDialog } from './dialog';
import { getLang } from './lang';
import { createState } from './state';

const texts = {
  en: { title: 'Leave without saving?', text: 'Your changes are not saved yet and will be lost.', leave: 'Leave', stay: 'Stay' },
  de: { title: 'Ohne Speichern verlassen?', text: 'Deine Änderungen sind noch nicht gespeichert und gehen verloren.', leave: 'Verlassen', stay: 'Bleiben' },
};

export interface Address { path: string; rest: string[] }
const decode = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };
const read = (): Address => {
  const [path = '', ...rest] = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decode);
  return { path, rest };
};
const address = createState(read());
export const useAddress = address.use;

/** href('icons', 'music') → "#/icons/music" */
export const href = (...parts: string[]) => `#/${parts.map(encodeURIComponent).join('/')}`;
export const navigate = (...parts: string[]) => { location.hash = href(...parts); };

interface Unsaved { save?: () => unknown; text?: string }
const unsaved = new Map<symbol, Unsaved>();
const savers = new Map<symbol, () => unknown>();

/**
 * While dirty is true, leaving the page asks first. save is also called with Ctrl/Cmd+S.
 * text replaces the explanation in the question.
 */
export function useUnsaved(dirty: boolean, save?: () => unknown, text?: string) {
  const key = useRef(Symbol()).current;
  // Without dependencies: save is a new function each time.
  useEffect(() => {
    if (dirty) unsaved.set(key, { save, text }); else unsaved.delete(key);
    if (save) savers.set(key, save); else savers.delete(key);
  });
  useEffect(() => () => { unsaved.delete(key); savers.delete(key); }, [key]);
}

/** True if nothing is unsaved or the user agrees to lose it. */
export async function mayLeave() {
  if (!unsaved.size) return true;
  const t = texts[getLang()];
  const text = [...unsaved.values()].find((u) => u.text)?.text ?? t.text;
  if (!await confirmDialog({ title: t.title, text, confirm: t.leave, cancel: t.stay, danger: true })) return false;
  unsaved.clear();
  return true;
}

export function startRouter() {
  let step = Number(history.state?.step ?? 0);
  let last = location.hash;
  let skip = false;
  let asking = false;
  // A page that is drawn again after the answer would report its changes once more.
  let agreed = false;
  history.replaceState({ step }, '');

  addEventListener('hashchange', async () => {
    if (skip) { skip = false; return; }
    // A link creates an entry without a number, back and forward find theirs.
    const next = Number(history.state?.step ?? step + 1);
    history.replaceState({ step: next }, '');
    if (location.hash === last) { step = next; return; }
    if (unsaved.size && !agreed) {
      const way = next - step || 1;
      skip = true;
      history.go(-way);
      if (asking) return;
      asking = true;
      const leave = await mayLeave();
      asking = false;
      if (leave) { agreed = true; history.go(way); }
      return;
    }
    agreed = false;
    step = next;
    last = location.hash;
    address.set(read());
  });
  addEventListener('beforeunload', (e) => { if (unsaved.size) e.preventDefault(); });
  addEventListener('keydown', (e) => {
    if (e.key.toLowerCase() !== 's' || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
    e.preventDefault();
    if (document.querySelector('dialog[open]') || !savers.size) return;
    // Some fields take over what was typed when they lose the focus.
    const field = document.activeElement as HTMLElement | null;
    field?.blur();
    field?.focus({ preventScroll: true });
    setTimeout(() => [...savers.values()].at(-1)?.());
  });
}
