// The rules, without drawing or timers. Every function returns a new state.
// Plain JavaScript, so that the test runs in every supported version of Node.js. Types: game.d.mts
const MOVES = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
const same = (a, b) => a.x === b.x && a.y === b.y;

function placeFood(size, snake, random) {
  const free = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) if (!snake.some((s) => same(s, { x, y }))) free.push({ x, y });
  }
  return free[Math.floor(random() * free.length)] ?? null;
}

export function newGame({ grid, walls }, random = Math.random) {
  const size = Math.floor(grid);
  const mid = Math.floor(size / 2);
  const snake = [0, 1, 2].map((n) => ({ x: mid - n, y: mid })); // the head comes first
  return { size, walls, snake, dir: 'right', queue: [], food: placeFood(size, snake, random), score: 0, over: false };
}

// Remembers up to two turns, one per step. So two quick keys never turn the snake into itself.
export function turn(game, dir) {
  const last = game.queue.at(-1) ?? game.dir;
  const sameAxis = (MOVES[last][0] === 0) === (MOVES[dir][0] === 0);
  return sameAxis || game.queue.length >= 2 ? game : { ...game, queue: [...game.queue, dir] };
}

export function step(game, random = Math.random) {
  if (game.over) return game;
  const { size, walls, snake, food } = game;
  const [dir = game.dir, ...queue] = game.queue;
  const [dx, dy] = MOVES[dir];
  let head = { x: snake[0].x + dx, y: snake[0].y + dy };
  if (!walls) head = { x: (head.x + size) % size, y: (head.y + size) % size };
  const outside = head.x < 0 || head.y < 0 || head.x >= size || head.y >= size;
  const ate = food !== null && same(head, food);
  const body = ate ? snake : snake.slice(0, -1); // the last field becomes free in the same step
  if (outside || body.some((s) => same(s, head))) return { ...game, dir, queue, over: true };
  const next = { ...game, dir, queue, snake: [head, ...body] };
  if (!ate) return next;
  const more = placeFood(size, next.snake, random);
  return { ...next, food: more, score: game.score + 1, over: more === null }; // no free field: won
}

export const stepTime = (speed) => 260 - speed * 20; // milliseconds
