import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newGame, step, stepTime, turn } from './game.mjs';

const first = () => 0; // the food is always on the first free field
const game = (more = {}) => ({ ...newGame({ grid: 10, walls: true }, first), ...more });
const cells = (...list) => list.map(([x, y]) => ({ x, y }));

test('the snake moves, and its length stays the same', () => {
  const g = step(game());
  assert.deepEqual(g.snake, cells([6, 5], [5, 5], [4, 5]));
  assert.equal(g.over, false);
});

test('two quick keys are played one after the other, never backwards', () => {
  assert.deepEqual(turn(game(), 'left').queue, []);
  let g = turn(turn(turn(game(), 'up'), 'left'), 'down');
  assert.deepEqual(g.queue, ['up', 'left']);
  g = step(step(g));
  assert.deepEqual(g.snake[0], { x: 4, y: 4 });
  assert.equal(g.over, false);
});

test('food makes the snake longer and appears on a free field', () => {
  const g = step(game({ food: { x: 6, y: 5 } }), first);
  assert.equal(g.score, 1);
  assert.equal(g.snake.length, 4);
  assert.deepEqual(g.food, { x: 0, y: 0 });
});

test('walls are deadly or lead to the other side', () => {
  const edge = { snake: cells([9, 5], [8, 5], [7, 5]) };
  assert.equal(step(game(edge)).over, true);
  const g = step(game({ ...edge, walls: false }));
  assert.equal(g.over, false);
  assert.deepEqual(g.snake[0], { x: 0, y: 5 });
});

test('the snake dies when it bites itself, but may follow its tail', () => {
  const square = cells([5, 5], [5, 6], [4, 6], [4, 5]);
  assert.equal(step(game({ snake: square, dir: 'up', queue: ['left'] })).over, false);
  const longer = step(game({ snake: [...square, { x: 4, y: 4 }], dir: 'up', queue: ['left'] }));
  assert.equal(longer.over, true);
  assert.equal(step(longer), longer);
});

test('a full field ends the game', () => {
  const snake = cells([0, 0], [0, 1], [1, 1]);
  const g = step(game({ size: 2, snake, food: { x: 1, y: 0 } }));
  assert.deepEqual([g.score, g.food, g.over], [1, null, true]);
});

test('a higher speed means shorter steps', () => assert.ok(stepTime(10) < stepTime(1) && stepTime(10) > 0));
