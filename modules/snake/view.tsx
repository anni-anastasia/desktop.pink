import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { ModuleProps } from '@kit';
import { newGame, step, stepTime, turn, type Dir, type Game, type Rules } from './game.mjs';
import './style.css';

const KEYS: Record<string, Dir> = {
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
  KeyW: 'up', KeyS: 'down', KeyA: 'left', KeyD: 'right',
};
// \uFE0E: phones must not replace the arrows with emoji.
const PAD: [Dir, string][] = [['up', '▲\uFE0E'], ['left', '◀\uFE0E'], ['right', '▶\uFE0E'], ['down', '▼\uFE0E']];
const SWIPE = 24;
const BORDER = 4; // both sides together, see style.css

// "cell" is the size of a field in real pixels of the display.
function draw(canvas: HTMLCanvasElement, { size, snake, food, over }: Game, cell: number) {
  const c = canvas.getContext('2d')!;
  const theme = getComputedStyle(canvas);
  const color = (name: string) => theme.getPropertyValue(name).trim();
  const gap = Math.max(1, Math.round(cell / 12));
  const dot = Math.max(1, Math.round(cell / 6));
  c.fillStyle = color('--panel');
  c.fillRect(0, 0, size * cell, size * cell);
  snake.forEach(({ x, y }, i) => {
    c.fillStyle = color(over ? '--muted' : i ? '--accent' : '--accent-light');
    c.fillRect(x * cell + gap, y * cell + gap, cell - 2 * gap, cell - 2 * gap);
  });
  // Eyes
  c.fillStyle = color('--panel');
  for (const side of [1, 3]) c.fillRect(snake[0].x * cell + side * dot + gap, snake[0].y * cell + 2 * dot, dot, dot);
  // The food is a cross, so that the shape differs too, not only the color.
  if (!food) return;
  c.fillStyle = color('--soft');
  const third = Math.round(cell / 3);
  c.fillRect(food.x * cell + third, food.y * cell + gap, cell - 2 * third, cell - 2 * gap);
  c.fillRect(food.x * cell + gap, food.y * cell + third, cell - 2 * gap, cell - 2 * third);
}

export default function Snake({ settings, strings, active, storage }: ModuleProps<Rules & { speed: number }>) {
  const [game, setGame] = useState(() => newGame(settings));
  const [phase, setPhase] = useState<'ready' | 'running' | 'paused'>('ready');
  const [best, setBest] = useState(() => storage.get('best', 0));
  const [cell, setCell] = useState(0);
  const stage = useRef<HTMLDivElement>(null);
  const board = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const state = game.over ? 'over' : phase;
  const running = state === 'running';
  const ratio = window.devicePixelRatio || 1;

  useEffect(() => {
    if (!running || !active) return;
    const t = setInterval(() => setGame((g) => step(g)), stepTime(settings.speed));
    return () => clearInterval(t);
  }, [running, active, settings.speed]);

  // Only the player continues a paused game.
  useEffect(() => {
    if (!active) {
      setPhase((p) => (p === 'running' ? 'paused' : p));
      return;
    }
    // Later, because the click that activates the window moves the focus too.
    const t = setTimeout(() => board.current?.focus({ preventScroll: true }));
    return () => clearTimeout(t);
  }, [active]);

  useEffect(() => {
    if (game.score <= best) return;
    setBest(game.score);
    storage.set('best', game.score);
  }, [game.score, best, storage]);

  // Every field gets a whole number of real pixels, so that the edges stay sharp.
  useEffect(() => {
    const measure = () => {
      const { clientWidth: w, clientHeight: h } = stage.current!;
      setCell(Math.max(1, Math.floor(((Math.min(w, h) - BORDER) * (window.devicePixelRatio || 1)) / game.size)));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(stage.current!);
    addEventListener('resize', measure); // zoom
    return () => { observer.disconnect(); removeEventListener('resize', measure); };
  }, [game.size]);

  useEffect(() => { if (cell) draw(canvas.current!, game, cell); }, [game, cell]);

  const start = () => {
    if (game.over) setGame(newGame(settings));
    setPhase('running');
    board.current?.focus({ preventScroll: true });
  };
  const toggle = () => (running ? setPhase('paused') : start());
  const steer = (dir: Dir) => {
    if (game.over) return;
    setGame((g) => turn(g, dir));
    setPhase('running');
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const dir = KEYS[e.code];
    if (dir) steer(dir);
    else if (e.code === 'Space' || e.code === 'KeyP') { if (!e.repeat && !game.over) toggle(); }
    else if (e.key === 'Enter') { if (!e.repeat && !running) start(); }
    else return;
    e.preventDefault();
  };
  const onPointerMove = (e: PointerEvent) => {
    if (!swipe.current) return;
    const dx = e.clientX - swipe.current.x;
    const dy = e.clientY - swipe.current.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE) return;
    steer(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up'));
    swipe.current = { x: e.clientX, y: e.clientY }; // the next turn needs no new touch
  };
  const endSwipe = () => { swipe.current = null; };

  const side = game.size * cell;
  const action = { ready: strings.start, running: strings.pause, paused: strings.resume, over: strings.again }[state];
  return (
    <div className="snake">
      <div className="statusline">
        <span>{strings.score}: {game.score}</span>
        <span>{strings.best}: {Math.max(best, game.score)}</span>
      </div>
      <div className="snake-main">
        <div
          className="snake-stage" ref={stage}
          onPointerDown={(e) => { if (e.pointerType !== 'mouse') swipe.current = { x: e.clientX, y: e.clientY }; }}
          onPointerMove={onPointerMove} onPointerUp={endSwipe} onPointerCancel={endSwipe}
        >
          <div
            className={`snake-board${game.walls ? ' snake-walls' : ''}`} ref={board}
            tabIndex={0} role="application" aria-label={`${strings.board}. ${strings.keys}`} onKeyDown={onKeyDown}
          >
            <canvas ref={canvas} width={side} height={side} style={{ width: side / ratio, height: side / ratio }} />
          </div>
          <div className={`snake-overlay${running ? '' : ' snake-shown'}`}>
            {/* Always there, because screen readers only announce changes. */}
            <div role="status">
              {!running && <strong>{strings[state]}</strong>}
              {state === 'over' && <div>{strings.score}: {game.score}</div>}
            </div>
            {!running && <button className="btn" onClick={start}>{action}</button>}
            {state === 'ready' && (
              <div className="snake-hint">
                <span className="snake-keys">{strings.keys}</span>
                <span className="snake-touch">{strings.touch}</span>
              </div>
            )}
          </div>
        </div>
        <div className="snake-pad">
          {PAD.map(([dir, arrow]) => (
            // Reacts to the touch, not to its end. A click without a pointer comes from the keyboard or a screen reader.
            <button
              key={dir} className={`btn snake-${dir}`} aria-label={strings[dir]}
              onPointerDown={() => steer(dir)} onClick={(e) => { if (e.detail === 0) steer(dir); }}
            >
              {arrow}
            </button>
          ))}
          <button className="btn snake-toggle" aria-label={action} onClick={toggle}>{running ? 'II' : '●'}</button>
        </div>
      </div>
    </div>
  );
}
