import test from 'node:test';
import assert from 'node:assert/strict';
import { Fight, FIGHT_SECONDS } from '../js/fight.js';

const seeded = (s) => () => (s = (s * 16807) % 2147483647) / 2147483647;
const DT = 1 / 60;

/** Play a whole bout. `player(fight, t)` returns {guard, lean, punch}. */
function bout(level, player, seed = 7) {
  const f = new Fight(level, seeded(seed));
  for (let t = 0; !f.result && t < FIGHT_SECONDS + 5; t += DT) {
    const p = player(f, t);
    if (p.punch) f.punch({ side: 'left', power: 0.5 });
    f.step(DT, { guard: !!p.guard, lean: p.lean ?? 0 });
  }
  return f;
}
const every = (s) => { let next = 1; return (t) => t >= next && ((next = t + s), true); };

test('standing still loses, and the bout always ends', () => {
  for (const level of ['easy', 'pro', 'legend']) assert.ok(['down', 'lose'].includes(bout(level, () => ({})).result), level);
});

test('guarding only keeps you standing, but does not win', () => {
  const f = bout('legend', () => ({ guard: true }));
  assert.notEqual(f.result, 'down');
  assert.ok(!['ko', 'win'].includes(f.result));
});

test('punching with some defence wins on easy', () => {
  let wins = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const beat = every(0.8);
    if (['ko', 'win'].includes(bout('easy', (f, t) => ({ punch: beat(t), guard: true }), seed).result)) wins++;
  }
  assert.ok(wins >= 18, `${wins}/20`);
});

test('a dodge costs nothing and opens a counter worth more', () => {
  const f = new Fight('easy', seeded(3));
  while (f.state !== 'open') f.step(DT, { guard: false, lean: f.state === 'strike' ? 0.8 : 0 });
  assert.equal(f.me, 100);
  assert.equal(f.dodged, 1);
  const counter = f.punch({ side: 'right', power: 0.5 });
  assert.equal(counter.type, 'counter');
  const plain = new Fight('easy', seeded(3)).punch({ side: 'right', power: 0.5 });
  assert.ok(counter.damage > plain.damage * 1.5);
});

test('a covered opponent takes no real damage', () => {
  const f = new Fight('pro', seeded(5));
  f.covering = true;
  assert.equal(f.punch({ side: 'left', power: 1 }).type, 'cover');
  assert.ok(f.foe > f.level.hp - 1);
});

test('levels get harder', () => {
  const left = ['easy', 'pro', 'legend'].map((level) => {
    let sum = 0;
    for (let seed = 1; seed <= 20; seed++) { const beat = every(0.7); const f = bout(level, (_, t) => ({ punch: beat(t), guard: true }), seed); sum += f.me - (f.foe / f.level.hp) * 100; }
    return sum / 20;
  });
  assert.ok(left[0] > left[1] && left[1] > left[2], left.join(' '));
});
