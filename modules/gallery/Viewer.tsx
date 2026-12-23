// Shows one picture, with buttons, arrow keys, swiping and a slideshow.
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { caption, type Picture } from './picture';

interface Props {
  /** All pictures of the folder. */
  pictures: Picture[];
  path: string;
  onPath: (path: string) => void;
  onClose: () => void;
  seconds: number;
  active: boolean;
  strings: Record<string, string>;
  loading: string;
}

const SWIPE = 40; // pixels

export function Viewer({ pictures, path, onPath, onClose, seconds, active, strings, loading }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const touch = useRef<{ id: number; x: number; y: number } | null>(null);
  const [playing, setPlaying] = useState(false);
  const [full, setFull] = useState(false);
  // Belongs to a path, so that it is out of date as soon as another picture is shown.
  const [done, setDone] = useState<{ path: string; ok: boolean } | null>(null);

  const index = pictures.findIndex((p) => p.path === path);
  const picture = pictures[index];
  const many = pictures.length > 1;
  const at = (step: number) => pictures[(index + step + pictures.length) % pictures.length];
  const go = (step: number) => { if (many) onPath(at(step).path); };
  const state = done?.path === path ? done : null;

  useEffect(() => root.current?.focus(), []);

  // Works in the whole window, but not while the start menu or the taskbar has the focus.
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as Node;
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (!root.current?.contains(target) && !target.contains(root.current)) return;
      if (e.key === 'ArrowLeft') go(-1);
      else if (e.key === 'ArrowRight') go(1);
      else if (e.key === 'Escape' && !document.fullscreenElement) onClose();
      else return;
      e.preventDefault();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  useEffect(() => {
    const onChange = () => setFull(!!root.current && document.fullscreenElement === root.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  // The neighbours are loaded after the picture itself.
  useEffect(() => {
    if (!state || !many) return;
    for (const step of [1, -1]) new Image().src = at(step).src;
  }, [state]);

  // The time starts when the picture is visible. A broken picture does not stop the slideshow.
  useEffect(() => {
    if (!playing || !active || !state) return;
    const t = setTimeout(() => go(1), seconds * 1000);
    return () => clearTimeout(t);
  }, [playing, active, state, seconds]);

  const onDown = (e: PointerEvent) => {
    // A second finger zooms, and a zoomed page is moved with one finger.
    const single = e.pointerType === 'touch' && e.isPrimary && (window.visualViewport?.scale ?? 1) < 1.05;
    touch.current = single ? { id: e.pointerId, x: e.clientX, y: e.clientY } : null;
  };
  const onUp = (e: PointerEvent) => {
    const start = touch.current;
    touch.current = null;
    if (start?.id !== e.pointerId) return;
    const dx = e.clientX - start.x;
    if (Math.abs(dx) > SWIPE && Math.abs(dx) > Math.abs(e.clientY - start.y)) go(dx < 0 ? 1 : -1);
  };

  const toggleFull = () => {
    const change = document.fullscreenElement ? document.exitFullscreen() : root.current?.requestFullscreen();
    change?.catch(() => {}); // The browser can refuse it.
  };

  const name = caption(picture);
  return (
    <div className="gallery-viewer" ref={root} tabIndex={-1} role="group" aria-label={name}>
      <div className="gallery-bar">
        <button className="btn" aria-label={strings.back} title={strings.back} onClick={onClose}>↑</button>
        <span className="gallery-title" aria-live={playing ? 'off' : 'polite'}>
          <span className="gallery-name">{name}</span>
          <span className="gallery-position">{index + 1} / {pictures.length}</span>
        </span>
      </div>
      <div className="gallery-stage" onPointerDown={onDown} onPointerUp={onUp} onPointerCancel={() => { touch.current = null; }}>
        {!state && <p className="empty">{loading}</p>}
        {state?.ok === false ? <p className="empty">{strings.failed}</p> : (
          <img
            key={path} src={picture.src} width={picture.width} height={picture.height} alt={name} draggable={false}
            onLoad={() => setDone({ path, ok: true })} onError={() => setDone({ path, ok: false })}
          />
        )}
      </div>
      <div className="gallery-bar gallery-buttons">
        <button className="btn" disabled={!many} aria-label={strings.previous} title={strings.previous} onClick={() => go(-1)}>◄</button>
        {many && (
          <button className="btn" aria-label={playing ? strings.pause : strings.play} title={playing ? strings.pause : strings.play} onClick={() => setPlaying(!playing)}>
            <svg viewBox="0 0 12 12" aria-hidden="true"><path d={playing ? 'M2 1h3v10H2zM7 1h3v10H7z' : 'M2 1l9 5-9 5z'} /></svg>
          </button>
        )}
        <button className="btn" disabled={!many} aria-label={strings.next} title={strings.next} onClick={() => go(1)}>►</button>
        {document.fullscreenEnabled && (
          <button className="btn" aria-pressed={full} aria-label={strings.fullscreen} title={strings.fullscreen} onClick={toggleFull}>
            <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M0 0h4v2H2v2H0zM8 0h4v4h-2V2H8zM0 8h2v2h2v2H0zM10 8h2v4H8v-2h2z" /></svg>
          </button>
        )}
        {picture.original && <a className="btn gallery-original" href={picture.original} download aria-label={strings.original} title={strings.original}>↓</a>}
      </div>
    </div>
  );
}
