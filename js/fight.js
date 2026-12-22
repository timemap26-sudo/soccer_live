// Boxing rules: what the opponent does and what every punch is worth.
// Pure logic, no DOM. Times in seconds.
export const FIGHT_SECONDS = 90;
export const DODGE = 0.28; // lean needed to slip a punch

const LEVELS = {
  //         stamina  wind-up   pause between attacks   damage  share of time covering up
  easy: { hp: 100, tell: 1.05, wait: [1.8, 2.9], hurt: 9, cover: 0.3 },
  pro: { hp: 140, tell: 0.8, wait: [1.2, 2.2], hurt: 12, cover: 0.42 },
  legend: { hp: 180, tell: 0.62, wait: [0.8, 1.6], hurt: 15, cover: 0.52 },
};
const STRIKE = 0.16;

export class Fight {
  constructor(level = 'easy', random = Math.random) {
    this.level = LEVELS[level] ?? LEVELS.easy;
    this.random = random;
    this.me = 100;
    this.foe = this.level.hp;
    this.left = FIGHT_SECONDS;
    this.combo = 0; this.best = 0; this.landed = 0; this.thrown = 0; this.dodged = 0;
    this.sinceHit = 9;
    this.busy = 0;       // the player's own fist is out: no guard for a moment
    this.result = null;  // 'ko' | 'win' | 'draw' | 'lose' | 'down'
    this.events = [];
    this.rest();
  }

  between([a, b]) { return a + this.random() * (b - a); }

  rest() { this.state = 'idle'; this.t = 0; this.until = this.between(this.level.wait); this.covering = false; this.coverT = this.between([0.4, 0.9]); }

  go(state, until) { this.state = state; this.t = 0; this.until = until; }

  /** @param me {{guard:boolean, lean:number}} what the player's body is doing */
  step(dt, me) {
    if (this.result) return;
    this.t += dt; this.sinceHit += dt;
    this.busy = Math.max(0, this.busy - dt);
    if (this.sinceHit > 1.6) this.combo = 0;
    this.left = Math.max(0, this.left - dt);
    if (this.left <= 0) {
      const mine = this.me / 100, theirs = this.foe / this.level.hp;
      this.end(Math.abs(mine - theirs) < 0.03 ? 'draw' : mine > theirs ? 'win' : 'lose');
      return;
    }
    if (this.state === 'idle') {
      this.coverT -= dt;
      if (this.coverT <= 0) {
        this.covering = !this.covering && this.random() < this.level.cover * 1.6;
        this.coverT = this.between([0.5, 1.1]);
      }
      if (this.t >= this.until) {
        this.covering = false;
        this.side = this.random() < 0.5 ? 'left' : 'right';
        this.go('tell', this.level.tell);
        this.events.push({ type: 'tell', side: this.side });
      }
    } else if (this.state === 'tell') {
      if (this.t >= this.until) this.go('strike', STRIKE);
    } else if (this.state === 'strike') {
      if (this.t >= this.until) this.land(me);
    } else if (this.t >= this.until) this.rest(); // 'open'
  }

  land(me) {
    if (Math.abs(me.lean) >= DODGE) {
      this.dodged++;
      this.go('open', 1.5);
      this.bonus = true;
      this.events.push({ type: 'dodged' });
      return;
    }
    const blocked = me.guard && !this.busy;
    this.me = Math.max(0, this.me - this.level.hurt * (blocked ? 0.2 : 1));
    if (!blocked) this.combo = 0;
    this.bonus = false;
    this.go('open', 0.75);
    this.events.push({ type: blocked ? 'blocked' : 'hurt', side: this.side });
    if (this.me <= 0) this.end('down');
  }

  /** The player throws a punch. Returns what became of it. */
  punch({ side, power }) {
    if (this.result) return null;
    this.thrown++;
    this.busy = 0.3;
    if (this.covering) {
      this.combo = 0;
      this.foe = Math.max(1, this.foe - 0.5);
      return { type: 'cover', side, damage: 0 };
    }
    const open = this.state === 'open';
    this.combo++; this.landed++; this.sinceHit = 0;
    this.best = Math.max(this.best, this.combo);
    const counter = open && this.bonus;
    const damage = (4 + 4 * power) * (counter ? 1.8 : open ? 1.3 : 1) * (1 + 0.08 * Math.min(5, this.combo - 1));
    this.foe = Math.max(0, this.foe - damage);
    if (this.foe <= 0) this.end('ko');
    return { type: counter ? 'counter' : 'hit', side, damage };
  }

  end(result) { this.result = result; this.events.push({ type: 'end', result }); }
}
