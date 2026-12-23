import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { useTexts } from '../lang';
import { Button } from '../ui';
import { move } from './logic.mjs';

const texts = {
  en: {
    entry: 'Entry', add: 'Add entry', remove: 'Remove', up: 'Move up', down: 'Move down', drag: 'Move: drag, or use the arrow keys', none: 'No entries yet.',
    moved: (n: number, all: number) => `Now at position ${n} of ${all}`, removed: 'Entry removed',
  },
  de: {
    entry: 'Eintrag', add: 'Eintrag hinzufügen', remove: 'Entfernen', up: 'Nach oben', down: 'Nach unten', drag: 'Verschieben: ziehen oder Pfeiltasten', none: 'Noch keine Einträge.',
    moved: (n: number, all: number) => `Jetzt an Stelle ${n} von ${all}`, removed: 'Eintrag entfernt',
  },
};

export interface ListProps<T> {
  items: T[];
  onChange: (items: T[]) => void;
  /** Content of one entry. */
  children: (item: T, index: number) => ReactNode;
  /** Name of an entry. Entries without one get a number. */
  title?: (item: T, index: number) => string;
  /** Without it, there is no button for adding. */
  create?: () => T;
  addLabel?: string;
  /** Entries can be folded, new ones start open. */
  fold?: boolean;
  /** Errors: the text is shown in the entry, true only opens it. */
  problem?: (index: number) => string | boolean | undefined;
  removable?: boolean;
  disabled?: boolean;
}

let last = 0;
const newKey = () => ++last;

/** A list whose entries can be added, removed and moved: with buttons, the arrow keys on the handle, mouse and touch. */
export function ListInput<T>({ items, onChange, children, title, create, addLabel, fold, problem, removable = true, disabled }: ListProps<T>) {
  const t = useTexts(texts);
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  // The entries have no name of their own. These keys follow them, so that open entries and the focus stay right.
  const [keys, setKeys] = useState<number[]>(() => items.map(newKey));
  const [open, setOpen] = useState<Set<number>>(new Set());
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);
  const [said, setSaid] = useState('');
  const focus = useRef<string | null>(null);
  const shown = items.map((_, i) => keys[i] ?? -i - 1);

  useEffect(() => {
    if (keys.length !== items.length) setKeys(items.map((_, i) => keys[i] ?? newKey()));
  }, [items.length, keys]);
  // Entries with an error stay open after it is gone, so that they do not close while somebody types.
  const wrongKeys = fold ? shown.filter((_, i) => problem?.(i)).join() : '';
  useEffect(() => { if (wrongKeys) setOpen((old) => new Set([...old, ...wrongKeys.split(',').map(Number)])); }, [wrongKeys]);
  // Moving an element in the page takes its focus away.
  useEffect(() => {
    if (!focus.current) return;
    const target = box.current?.querySelector<HTMLElement>(focus.current);
    focus.current = null;
    target?.focus();
  });

  const go = (from: number, to: number, control: string) => {
    if (disabled || to < 0 || to >= items.length || from === to) return;
    setKeys(move(shown, from, to));
    focus.current = `[data-key="${shown[from]}"] > .entry-row [data-control="${control}"]`;
    setSaid(t.moved(to + 1, items.length));
    onChange(move(items, from, to));
  };
  const remove = (i: number) => {
    const rest = shown.filter((_, j) => j !== i);
    const next = rest[Math.min(i, rest.length - 1)];
    focus.current = next === undefined ? `[data-add="${id}"]` : `[data-key="${next}"] > .entry-row [data-control="remove"]`;
    setKeys(rest);
    setSaid(t.removed);
    onChange(items.filter((_, j) => j !== i));
  };
  const add = () => {
    const key = newKey();
    setKeys([...shown, key]);
    setOpen(new Set(open).add(key));
    focus.current = `[data-key="${key}"] .entry-body :is(input, textarea, select, button)`;
    onChange([...items, create!()]);
  };

  // The entries stay where they are while dragging, a line shows the target. Moving the handle would end the gesture.
  const target = (y: number) => {
    const rows = [...box.current!.querySelectorAll<HTMLElement>(':scope > ol > li')].map((r) => r.getBoundingClientRect());
    return rows.filter((r) => y > r.top + r.height / 2).length;
  };
  const handle = (i: number) => ({
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (disabled || e.button !== 0) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      setDrag({ from: i, to: i });
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => { if (drag) setDrag({ from: i, to: target(e.clientY) }); },
    onPointerUp: () => {
      if (drag) go(i, drag.to > i ? drag.to - 1 : drag.to, 'handle');
      setDrag(null);
    },
    onPointerCancel: () => setDrag(null),
    onKeyDown: (e: KeyboardEvent) => {
      if (e.key === 'Escape' && drag) { e.preventDefault(); setDrag(null); }
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      e.preventDefault();
      go(i, i + (e.key === 'ArrowUp' ? -1 : 1), 'handle');
    },
  });
  const line = (i: number) => {
    if (!drag || drag.to === drag.from || drag.to === drag.from + 1) return '';
    return drag.to === i ? 'drop-before' : drag.to === items.length && i === items.length - 1 ? 'drop-after' : '';
  };

  return (
    <div className="list" ref={box}>
      {items.length === 0 && <p className="muted">{t.none}</p>}
      <ol>
        {items.map((item, i) => {
          const key = shown[i];
          const wrong = problem?.(i);
          const name = title?.(item, i) || `${t.entry} ${i + 1}`;
          const isOpen = !fold || open.has(key) || !!wrong;
          const toggle = () => { const next = new Set(open); if (!next.delete(key)) next.add(key); setOpen(next); };
          return (
            <li key={key} data-key={key} className={`${fold ? 'card' : 'line'} ${drag?.from === i ? 'dragged' : ''} ${line(i)}`}>
              <div className={`entry-row ${typeof wrong === 'string' ? 'invalid' : ''}`}>
                {items.length > 1 && <button type="button" className="handle" data-control="handle" aria-label={`${t.drag} (${name})`} disabled={disabled} {...handle(i)}><span aria-hidden="true">⠿</span></button>}
                {fold ? (
                  <button type="button" className="fold grow" aria-expanded={isOpen} aria-controls={`${id}-${key}`} onClick={toggle}>
                    <span className="fold-mark" aria-hidden="true">{isOpen ? '▾' : '▸'}</span><span className="entry-title">{name}</span>
                  </button>
                ) : <div className="grow entry-body">{children(item, i)}</div>}
                <div className="entry-buttons">
                  {items.length > 1 && (
                    <>
                      <Button data-control="up" aria-label={`${t.up}: ${name}`} aria-disabled={i === 0} disabled={disabled} onClick={() => go(i, i - 1, 'up')}>↑</Button>
                      <Button data-control="down" aria-label={`${t.down}: ${name}`} aria-disabled={i === items.length - 1} disabled={disabled} onClick={() => go(i, i + 1, 'down')}>↓</Button>
                    </>
                  )}
                  {removable && <Button data-control="remove" aria-label={`${t.remove}: ${name}`} disabled={disabled} onClick={() => remove(i)}>×</Button>}
                </div>
              </div>
              {typeof wrong === 'string' && <p className="field-error">{wrong}</p>}
              {fold && <div className="entry-body" id={`${id}-${key}`} hidden={!isOpen}>{isOpen && children(item, i)}</div>}
            </li>
          );
        })}
      </ol>
      {create && <Button data-add={id} disabled={disabled} onClick={add}>+ {addLabel ?? t.add}</Button>}
      <span className="sr-only" role="status">{said}</span>
    </div>
  );
}
