import { useEffect, useState } from 'react';
import { createState } from './state';
import { useTexts } from './lang';

export type ToastKind = 'info' | 'ok' | 'error';
interface Toast { id: number; text: string; kind: ToastKind }
const toasts = createState<Toast[]>([]);
let last = 0;
const drop = (id: number) => toasts.set(toasts.get().filter((t) => t.id !== id));

/** Shows a short message. Errors stay longer. */
export function toast(text: string, kind: ToastKind = 'info') {
  toasts.set([...toasts.get().filter((t) => t.text !== text).slice(-2), { id: ++last, text, kind }]);
}

const texts = { en: { close: 'Close message' }, de: { close: 'Meldung schließen' } };

function Item({ id, text, kind }: Toast) {
  const t = useTexts(texts);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (paused) return;
    const timer = setTimeout(() => drop(id), kind === 'error' ? 12_000 : 5000);
    return () => clearTimeout(timer);
  }, [paused, id, kind]);
  return (
    <div className={`toast ${kind}`} onPointerEnter={() => setPaused(true)} onPointerLeave={() => setPaused(false)} onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}>
      <span className="toast-text">{text}</span>
      <button type="button" className="tbtn" aria-label={t.close} onClick={() => drop(id)}>×</button>
    </div>
  );
}

// The region is always there. Otherwise screen readers miss the first message.
export function Toasts() {
  const list = toasts.use();
  return <div className="toasts" role="status" aria-live="polite">{list.map((t) => <Item key={t.id} {...t} />)}</div>;
}
