// Pixel night sky: a small canvas, scaled up by CSS without smoothing.
import { useEffect, useRef } from 'react';
import type { Stars } from './types';

const FPS = 15; // Low on purpose: looks more like pixel art and saves battery.
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const LAYERS = [
  { share: 0.62, speed: 0.35, max: 1 },
  { share: 0.28, speed: 0.9, max: 2 },
  { share: 0.1, speed: 2, max: 3 },
];

interface Star { x: number; y: number; speed: number; max: number; tone: number; phase: number; period: number; cross: boolean }

const rand = (a: number, b: number) => a + Math.random() * (b - a);

function makeStar(): Star {
  const r = Math.random();
  const layer = r < LAYERS[0].share ? LAYERS[0] : r < LAYERS[0].share + LAYERS[1].share ? LAYERS[1] : LAYERS[2];
  const t = Math.random();
  return {
    x: Math.random(), y: Math.random(), speed: layer.speed, max: layer.max,
    tone: t < 0.6 ? 0 : t < 0.82 ? 1 : 2,
    phase: Math.random(), period: rand(2, 7),
    cross: layer.max === 3 && Math.random() < 0.45,
  };
}

/* ---------- Nebula: noise, dithered to a few colors ---------- */

function hash(x: number, y: number) {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function noise(x: number, y: number) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const fx = x - xi, fy = y - yi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash(xi, yi) * (1 - u) + hash(xi + 1, yi) * u;
  const b = hash(xi, yi + 1) * (1 - u) + hash(xi + 1, yi + 1) * u;
  return a * (1 - v) + b * v;
}

function paintNebula(w: number, h: number, colors: number[][]) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const n = noise(x / 70, y / 70) * 0.55 + noise(x / 28, y / 28) * 0.3 + noise(x / 11, y / 11) * 0.15;
      // Diagonal band like a milky way, from bottom left to top right.
      const d = (x / w + y / h - 1) * 2.1 + (n - 0.5) * 0.7;
      const v = Math.min(1, 0.1 + Math.exp(-d * d * 2.2) * Math.max(0, n - 0.2) * 1.25);
      const s = v * (colors.length - 1);
      const i = Math.floor(s);
      const up = s - i > (BAYER[(y % 4) * 4 + (x % 4)] + 0.5) / 16 ? 1 : 0;
      const c = colors[Math.min(colors.length - 1, i + up)];
      const o = (y * w + x) * 4;
      img.data[o] = c[0];
      img.data[o + 1] = c[1];
      img.data[o + 2] = c[2];
      img.data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

export function Sky({ config, paused }: { config: Stars; paused: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  useEffect(() => {
    const { nebula: nebulaColors, tones, density, speed, pixelSize, shootingStars } = config;
    const canvas = ref.current!;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const still = matchMedia('(prefers-reduced-motion: reduce)');
    const stars: Star[] = [];
    let nebula: HTMLCanvasElement;
    let count = 0;
    let raf = 0;
    let last = 0;
    let time = 0;
    let meteor: { x: number; y: number; dir: number; age: number; life: number } | null = null;
    let nextMeteor = shootingStars ? rand(2, 5) : Infinity;

    const draw = () => {
      const { width: w, height: h } = canvas;
      ctx.drawImage(nebula, 0, 0);
      for (let i = 0; i < count; i++) {
        const s = stars[i];
        const x = Math.floor((s.x * w + time * s.speed * speed) % w);
        const y = Math.floor(s.y * h);
        const wave = Math.sin((time / s.period + s.phase) * Math.PI * 2);
        const level = Math.max(0, s.max - (wave < -0.6 ? 2 : wave < 0.1 ? 1 : 0));
        const tone = tones[s.tone];
        ctx.fillStyle = tone[level];
        ctx.fillRect(x, y, 1, 1);
        if (s.cross && level > 1) {
          const arm = level - 1;
          ctx.fillStyle = tone[level - 1];
          ctx.fillRect(x - arm, y, arm, 1);
          ctx.fillRect(x + 1, y, arm, 1);
          ctx.fillRect(x, y - arm, 1, arm);
          ctx.fillRect(x, y + 1, 1, arm);
        }
      }
      if (meteor) {
        const head = meteor.age * 6;
        for (let i = 0; i < 26; i++) {
          const step = head - i;
          if (step < 0) break;
          ctx.fillStyle = i < 3 ? '#ffffff' : tones[1][i < 9 ? 3 : i < 16 ? 2 : i < 21 ? 1 : 0];
          ctx.fillRect(Math.floor(meteor.x + step * meteor.dir), Math.floor(meteor.y + step / 2), 1, 1);
        }
      }
    };

    const resize = () => {
      const px = pixelSize || (innerWidth > 2200 ? 4 : 3);
      const w = Math.ceil(innerWidth / px);
      const h = Math.ceil(innerHeight / px);
      if (nebula && w === canvas.width && h === canvas.height) return;
      canvas.width = w;
      canvas.height = h;
      canvas.style.width = `${w * px}px`;
      canvas.style.height = `${h * px}px`;
      nebula = paintNebula(w, h, nebulaColors);
      // Keep existing stars, so that nothing jumps while resizing.
      count = Math.round(((w * h) / 380) * density);
      while (stars.length < count) stars.push(makeStar());
      draw();
    };

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (now - last < 1000 / FPS - 2) return;
      const dt = Math.min(0.2, (now - last) / 1000);
      last = now;
      if (pausedRef.current) return;
      time += dt;
      if (meteor && ++meteor.age > meteor.life) {
        meteor = null;
        nextMeteor = time + rand(5, 14);
      } else if (!meteor && time > nextMeteor) {
        const dir = Math.random() < 0.5 ? 1 : -1;
        const x = canvas.width * (dir > 0 ? rand(0, 0.6) : rand(0.4, 1));
        meteor = { x, y: canvas.height * rand(0, 0.45), dir, age: 0, life: Math.round(rand(16, 28)) };
      }
      draw();
    };

    const start = () => {
      cancelAnimationFrame(raf);
      if (still.matches) draw();
      else raf = requestAnimationFrame(tick);
    };

    resize();
    start();
    addEventListener('resize', resize);
    still.addEventListener('change', start);
    return () => {
      cancelAnimationFrame(raf);
      removeEventListener('resize', resize);
      still.removeEventListener('change', start);
    };
  }, [config]);

  return <canvas className="sky" ref={ref} aria-hidden="true" />;
}
