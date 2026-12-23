import { useRef, type Dispatch, type PointerEvent, type ReactNode } from 'react';
import type { Action, Win } from './wm';

interface Props {
  win: Win;
  title: string;
  active: boolean;
  mobile: boolean;
  view: { w: number; h: number };
  strings: Record<string, string>;
  dispatch: Dispatch<Action>;
  children: ReactNode;
}

const TASKBAR = 54;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, Math.max(lo, hi)));

export function Window({ win, title, active, mobile, view, strings, dispatch, children }: Props) {
  const drag = useRef<{ mode: 'move' | 'size'; dx: number; dy: number } | null>(null);
  const full = mobile || win.max;
  const { id } = win;

  // Limit while drawing: windows stay reachable after the browser gets smaller.
  const w = Math.min(win.w, view.w - 16);
  const h = Math.min(win.h, view.h - TASKBAR - 16);
  const x = clamp(win.x, 120 - w, view.w - 120);
  const y = clamp(win.y, 0, view.h - TASKBAR - 40);

  const start = (mode: 'move' | 'size') => (e: PointerEvent<HTMLElement>) => {
    if (full || e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
    drag.current = mode === 'move'
      ? { mode, dx: e.clientX - x, dy: e.clientY - y }
      : { mode, dx: e.clientX - w, dy: e.clientY - h };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e: PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d) return;
    const a = e.clientX - d.dx;
    const b = e.clientY - d.dy;
    dispatch({
      type: 'rect',
      id,
      rect: d.mode === 'move'
        ? { x: clamp(a, 120 - w, view.w - 120), y: clamp(b, 0, view.h - TASKBAR - 40) }
        : { w: clamp(a, 260, view.w - 16), h: clamp(b, 160, view.h - TASKBAR - 16) },
    });
  };
  const end = () => { drag.current = null; };
  const handlers = { onPointerMove: move, onPointerUp: end, onPointerCancel: end };

  return (
    <section
      className={`window${active ? ' focused' : ''}${full ? ' full' : ''}`}
      style={full ? { zIndex: 100 + win.z } : { left: x, top: y, width: w, height: h, zIndex: 100 + win.z }}
      hidden={win.min}
      aria-label={title}
      onPointerDown={() => dispatch({ type: 'focus', id })}
    >
      <div
        className="titlebar"
        onPointerDown={start('move')}
        // Moving a window must not take the keyboard away from its content, for example from a game.
        onMouseDown={(e) => { if (e.currentTarget.parentElement?.contains(document.activeElement)) e.preventDefault(); }}
        onDoubleClick={(e) => {
          if (!mobile && !(e.target as HTMLElement).closest('button')) dispatch({ type: 'toggleMax', id });
        }}
        {...handlers}
      >
        <span className="title">{title}</span>
        <button className="tbtn" aria-label={strings.minimize} onClick={() => dispatch({ type: 'minimize', id })}>–</button>
        {!mobile && (
          <button className="tbtn" aria-label={win.max ? strings.restore : strings.maximize} onClick={() => dispatch({ type: 'toggleMax', id })}>□</button>
        )}
        <button className="tbtn close" aria-label={strings.close} onClick={() => dispatch({ type: 'close', id })}>×</button>
      </div>
      <div className="win-content" tabIndex={0}>{children}</div>
      {!full && <div className="resize" aria-hidden="true" onPointerDown={start('size')} {...handlers} />}
    </section>
  );
}
