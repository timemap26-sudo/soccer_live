import test from 'node:test';
import assert from 'node:assert/strict';
import { Shot, Keeper, GOAL, launch } from '../js/physics.js';

const run = (kick, opt) => { const s = new Shot(kick, opt); for (let i = 0; i < 960; i++) s.step(1 / 240); return s; };

test('a straight medium shot into an empty goal scores and stays in the net', () => {
  const s = run({ aim: 0.2, height: 0.3, power: 0.5, foot: 'right' });
  assert.equal(s.result, 'goal');
  assert.ok(s.pos.z < GOAL.z && s.pos.z > GOAL.z - GOAL.depth - 0.2 && Math.abs(s.pos.x) < GOAL.half);
});

test('the ball crosses the line where it was aimed', () => {
  for (const aim of [-0.8, -0.3, 0, 0.5, 0.8]) for (const height of [0.2, 0.6]) for (const power of [0.1, 0.9]) {
    const k = { aim, height, power, foot: 'right' }, s = run(k), a = launch(k).aim;
    assert.ok(Math.hypot(s.crossed.x - a.x, s.crossed.y - a.y) < 0.25, JSON.stringify([k, s.crossed, a]));
  }
});

test('a wild kick misses wide', () => {
  assert.notEqual(run({ aim: 1, height: 0.3, power: 1, foot: 'right' }).result, 'goal');
});

test('the crossbar and posts give the ball back', () => {
  let post = 0;
  for (let a = 0.8; a <= 1; a += 0.005) if (run({ aim: a, height: 0.4, power: 0.7, foot: 'left' }).hitFrame) post++;
  assert.ok(post > 0);
});

test('every shot ends, and keepers get harder', () => {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const rate = {};
  for (const level of ['easy', 'pro', 'legend']) {
    const n = 1500, tally = { goal: 0, save: 0, post: 0, miss: 0 };
    for (let i = 0; i < n; i++) {
      const s = run({ aim: (rnd() * 2 - 1) * 0.9, height: rnd() ** 1.5, power: 0.2 + rnd() * 0.8, foot: 'right' }, { keeper: new Keeper(level, rnd) });
      assert.ok(s.result);
      tally[s.result]++;
    }
    rate[level] = tally.goal / n;
    console.log(level, tally);
  }
  assert.ok(rate.easy > rate.pro && rate.pro > rate.legend, JSON.stringify(rate));
  assert.ok(rate.easy > 0.6 && rate.legend > 0.25, JSON.stringify(rate));
});
