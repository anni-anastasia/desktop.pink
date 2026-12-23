import { useEffect, useRef, useState } from 'react';
import { type ModuleProps } from '@kit';
import './style.css';

const WIDTH = 320;
const HEIGHT = 120;
const FIELD = 60;
const BAR = 6;

export default function View({ settings, strings, active, storage }: ModuleProps<{ speed: number }>) {
  const canvas = useRef<HTMLCanvasElement>(null);
  // Changes in every frame, so it is not a React state.
  const game = useRef({ x: 0, direction: 1, field: 130 });
  const [running, setRunning] = useState(false);
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(() => storage.get('best', 0));

  // The loop only runs during a game, and pauses while the window is not active.
  useEffect(() => {
    const ctx = canvas.current!.getContext('2d')!;
    const theme = getComputedStyle(canvas.current!);
    const speed = settings.speed * 30 + score * 20; // pixels per second
    let frame = 0;
    let last = 0;
    const draw = (now: number) => {
      const g = game.current;
      if (running && active) {
        const seconds = last ? Math.min(now - last, 50) / 1000 : 0;
        last = now;
        g.x += g.direction * speed * seconds;
        if (g.x <= 0) g.direction = 1;
        if (g.x >= WIDTH - BAR) g.direction = -1;
        frame = requestAnimationFrame(draw);
      }
      ctx.clearRect(0, 0, WIDTH, HEIGHT);
      ctx.fillStyle = theme.getPropertyValue('--raised');
      ctx.fillRect(g.field, 0, FIELD, HEIGHT);
      ctx.fillStyle = theme.getPropertyValue('--accent');
      ctx.fillRect(g.x, 0, BAR, HEIGHT);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [running, active, score, settings.speed]);

  const press = () => {
    const g = game.current;
    if (!running) {
      g.x = 0;
      setScore(0);
      setRunning(true);
    } else if (g.x + BAR > g.field && g.x < g.field + FIELD) {
      g.field = Math.random() * (WIDTH - FIELD);
      setScore(score + 1);
    } else {
      setRunning(false);
      if (score > best) {
        setBest(score);
        storage.set('best', score);
      }
    }
  };

  // One button is enough for mouse, keyboard and touch.
  return (
    <div className="__CLASS__-game">
      <p className="statusline"><span>{strings.score}: {score}</span><span>{strings.best}: {best}</span></p>
      <canvas ref={canvas} width={WIDTH} height={HEIGHT} aria-hidden="true" />
      <button className="btn" onClick={press}>{running ? strings.stop : strings.start}</button>
      <p className="empty">{strings.help}</p>
    </div>
  );
}
