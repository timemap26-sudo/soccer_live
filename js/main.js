import { Stadium } from './scene.js';
import { Shot, Keeper, GOAL } from './physics.js';
import { KickDetector, SENSITIVITY } from './kick.js';
import { Tracker } from './pose.js';
import { PunchDetector } from './punch.js';
import { Fight, FIGHT_SECONDS } from './fight.js';
import { play, unlock, setMuted } from './audio.js';

const $ = (id) => document.getElementById(id);
const picked = (name) => document.querySelector(`input[name=${name}]:checked`).value;
const store = {
  get: (k) => { try { return localStorage.getItem('airkick.' + k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem('airkick.' + k, v); } catch { /* private mode */ } },
  del: (k) => { try { localStorage.removeItem('airkick.' + k); } catch { /* private mode */ } },
};

const PK_SHOTS = 5, RUSH_SECONDS = 60;
const HINTS = {
  none: '看不到你，站到鏡頭前',
  feet: '腳沒入鏡，再退後一步',
  head: '頭沒入鏡，再退後一步',
  side: '往中間站一點',
  far: '太遠了，靠近一點',
  near: '太近了，再退後一步',
};
const COPY = {
  kick: {
    lead: '把 iPad 立起來，退後幾步，真的踢一腳。', cam: '開啟相機，用腳踢', sens: '踢球感應', still: '很好，雙腳站穩別動',
    steps: ['iPad 直立放在桌上或椅子上，螢幕朝向你。', '退後 2 到 3 公尺，讓頭和腳都入鏡。', '清空腳邊的東西。只踢空氣，不要踢真的球。'],
  },
  box: {
    lead: '把 iPad 立起來，退後幾步，對空氣揮拳。', cam: '開啟相機，用拳頭打', sens: '揮拳感應', still: '很好，舉起雙拳擋在臉前',
    steps: ['iPad 直立放在桌上，和胸口差不多高。', '退後 2 公尺，讓頭到腰都入鏡。伸直手也碰不到任何人和東西。', '揮拳攻擊，收拳舉手是防守，身體往旁邊倒是閃躲。'],
  },
};

const stadium = new Stadium($('stage'));
const tracker = new Tracker($('cam'));
const kicker = new KickDetector(), boxer = new PunchDetector();
let detector = kicker;        // whichever the chosen game listens to
const boxing = () => picked('mode') === 'box';
const keeper = new Keeper('easy');

let screen = 'menu';
let input = 'touch';          // 'camera' | 'touch'
let game = null;
let handsSince = 0;

function show(name) {
  screen = document.body.dataset.screen = name;
  stadium.frameBeside(name === 'menu' ? document.querySelector('.menu-body') : null);
  handsSince = 0;
}

// ---------- menu ----------

function refreshMenu() {
  const rush = picked('mode') === 'rush', box = boxing(), copy = COPY[box ? 'box' : 'kick'];
  detector = box ? boxer : kicker;
  stadium.setBoxing(box);
  $('lead').textContent = copy.lead;
  $('playCam').textContent = copy.cam;
  $('sensLegend').textContent = copy.sens;
  $('steps').replaceChildren(...copy.steps.map((t) => Object.assign(document.createElement('li'), { textContent: t })));
  document.querySelector('.menu-body').classList.toggle('rush', rush);
  const b = store.get(rush ? 'rush' : (box ? 'box.' : 'pk.') + picked('level'));
  $('best').textContent = !b ? '' : box ? `最快擊倒：${b} 秒` : `最佳紀錄：${b}${rush ? ' 分' : ` / ${PK_SHOTS} 球`}`;
  stadium.showKeeper(!rush && !box);
  if (screen === 'menu') stadium.frameBeside(document.querySelector('.menu-body'));
}
for (const name of ['mode', 'level', 'sens']) {
  const saved = store.get('pick.' + name);
  const el = saved && document.querySelector(`input[name=${name}][value=${CSS.escape(saved)}]`);
  if (el) el.checked = true;
  document.querySelectorAll(`input[name=${name}]`).forEach((r) => r.addEventListener('change', () => {
    store.set('pick.' + name, r.value);
    if (name === 'sens') kicker.sensitivity = boxer.sensitivity = SENSITIVITY[r.value];
    else refreshMenu();
  }));
}
kicker.sensitivity = boxer.sensitivity = SENSITIVITY[picked('sens')];

// ---------- the opponent's face ----------

function wearFace(img) {
  stadium.setFace(img);
  $('facePic').replaceChildren(...(img ? [img] : []));
  $('facePic').classList.toggle('none', !img);
  $('faceOff').hidden = !img;
  $('faceAdd').textContent = img ? '換照片' : '選照片';
}
function faceText(t) { $('faceText').textContent = t; }
const FACE_HELP = '放一張照片，對手就會換成那張臉。', FACE_ON = '對手已經換上這張臉。';

function chooseFace(head) {
  wearFace(head);
  faceText(FACE_ON);
  store.set('face', head.toDataURL('image/png'));
}

let faceRun = 0;
$('faceFile').onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = ''; // so the same photo can be picked again
  if (!file) return;
  const run = ++faceRun;
  $('faceBox').classList.add('busy');
  $('facePick').hidden = true;
  faceText('正在照片裡找頭…');
  try {
    const { headsFrom } = await import('./face.js');
    const heads = await headsFrom(file, (p) => {
      if (run === faceRun) faceText(p < 1 ? `第一次使用，正在下載辨識工具 ${Math.floor(p * 100)}%` : '正在照片裡找頭…');
    });
    if (run !== faceRun) return;
    if (!heads.length) { faceText('這張照片找不到臉。換一張正面、清楚一點的。'); return; }
    chooseFace(heads[0]);
    if (heads.length > 1) {
      faceText('找到好幾個人，選一個當對手。');
      $('facePick').hidden = false;
      $('facePick').replaceChildren(...heads.map((h, i) => {
        const b = document.createElement('button'), c = document.createElement('canvas');
        c.width = h.width; c.height = h.height; c.getContext('2d').drawImage(h, 0, 0);
        b.setAttribute('aria-label', `第 ${i + 1} 個人`);
        b.setAttribute('aria-pressed', i === 0);
        b.append(c);
        b.onclick = () => { chooseFace(h); for (const o of $('facePick').children) o.setAttribute('aria-pressed', o === b); };
        return b;
      }));
    }
  } catch (err) {
    console.error(err);
    if (run === faceRun) faceText(err.name === 'EncodingError' ? '打不開這個檔案，換一張照片試試。' : '沒有成功，檢查網路後再試一次。');
  } finally {
    if (run === faceRun) { $('faceBox').classList.remove('busy'); refreshMenu(); }
  }
};
$('faceOff').onclick = () => { faceRun++; wearFace(null); store.del('face'); $('facePick').hidden = true; faceText(FACE_HELP); refreshMenu(); };
if (store.get('face')) {
  const img = new Image();
  img.onload = () => { if (!faceRun) { wearFace(img); faceText(FACE_ON); } };
  img.src = store.get('face');
}

$('playTouch').onclick = () => { unlock(); startGame('touch'); };
$('playCam').onclick = () => { unlock(); openSetup(); };

// ---------- camera setup ----------

let setupOk = 0, setupFailed = false, setupRun = 0;

async function openSetup() {
  const run = ++setupRun;
  show('setup');
  setupOk = 0; setupFailed = false;
  detector.reset();
  $('count').hidden = true;
  $('setupTitle').textContent = '站到鏡頭前';
  hint('正在開啟相機…');
  $('loadWrap').hidden = false;
  try {
    if (!tracker.stream) await tracker.openCamera();
    if (run !== setupRun) { return; }
    hint('正在準備動作偵測，第一次約 20 MB…');
    await tracker.load((p) => { $('loadBar').style.transform = `scaleX(${p})`; });
    if (run !== setupRun) return;
    $('loadWrap').hidden = true;
  } catch (e) {
    if (run === setupRun) cameraProblem(e);
  }
}

function hint(text) { if ($('setupHint').textContent !== text) $('setupHint').textContent = text; }

function cameraProblem(e) {
  console.error(e);
  setupFailed = true;
  $('loadWrap').hidden = true;
  $('setupTitle').textContent = '相機還不能用';
  hint({
    NotAllowedError: '沒有相機權限。點網址列左邊的圖示，允許相機後再試一次。',
    NotFoundError: '這台裝置找不到相機，可以改用手指玩。',
    NotReadableError: '相機正被其他 App 使用，關掉後再試一次。',
    NotSupportedError: '這個瀏覽器不能開相機。請用 Safari 開啟。',
    OverconstrainedError: '這台裝置沒有另一個鏡頭。',
  }[e.name] ?? '動作偵測載入失敗，檢查網路後返回再試一次。');
}

function leaveSetup() { setupRun++; $('count').hidden = true; }
$('setupBack').onclick = () => { leaveSetup(); tracker.closeCamera(); show('menu'); };
$('setupTouch').onclick = () => { leaveSetup(); tracker.closeCamera(); startGame('touch'); };
$('flip').onclick = async () => {
  const to = tracker.facing === 'user' ? 'environment' : 'user';
  tracker.closeCamera();
  try { await tracker.openCamera(to); } catch { tracker.facing = 'user'; }
  openSetup();
};

const dots = () => (detector === boxer ? [15, 16] : [27, 28]);

function setupFrame(t) {
  tracker.draw($('preview'), { dots: dots() });
  if (!tracker.landmarker || setupFailed) return;
  const { ok, reason } = detector.body;
  const good = ok && detector.ready;
  document.querySelector('.preview').classList.toggle('good', good);
  if (!good) {
    // Forgive a flicker so the countdown does not restart on every wobble.
    if (setupOk && t - lastGood < 450) return;
    setupOk = 0;
    $('count').hidden = true;
    hint(ok ? COPY[detector === boxer ? 'box' : 'kick'].still : HINTS[reason]);
    return;
  }
  lastGood = t;
  if (!setupOk) { setupOk = t; lastCount = 4; }
  const left = 3 - Math.floor((t - setupOk) / 800);
  if (left <= 0) { play('go'); leaveSetup(); startGame('camera'); return; }
  if (left !== lastCount) { lastCount = left; play('tick'); }
  hint('準備開始');
  $('count').hidden = false;
  $('count').textContent = left;
}
let lastGood = 0, lastCount = 0;

// ---------- the match ----------

const SPOTS = [
  { x: -2.85, y: 1.9, r: 0.46, points: 300 }, { x: 2.85, y: 1.9, r: 0.46, points: 300 },
  { x: -2.75, y: 0.6, r: 0.52, points: 200 }, { x: 2.75, y: 0.6, r: 0.52, points: 200 },
  { x: -1.25, y: 1.3, r: 0.6, points: 100 }, { x: 1.25, y: 1.3, r: 0.6, points: 100 },
  { x: 0, y: 0.75, r: 0.6, points: 100 },
];

function newTargets(keep = []) {
  const used = new Set(keep.map((t) => t.spot));
  const free = SPOTS.map((_, i) => i).filter((i) => !used.has(i)).sort(() => Math.random() - 0.5);
  const list = [...keep];
  while (list.length < 3) { const i = free.pop(); list.push({ ...SPOTS[i], x0: SPOTS[i].x, spot: i, phase: Math.random() * 6 }); }
  return list;
}

function startGame(how) {
  input = how;
  const mode = picked('mode'), box = mode === 'box';
  for (const [id, off] of [['bars', !box], ['board', box]]) $(id).hidden = off;
  $('hud').classList.toggle('box', box);
  $('cue').textContent = '';
  if (box) return startFight();
  keeper.level = new Keeper(picked('level')).level;
  game = {
    mode, level: picked('level'), score: 0, streak: 0, shots: [], left: RUSH_SECONDS,
    phase: 'wait', phaseT: 0, shot: null, targets: mode === 'rush' ? newTargets() : null, over: false,
  };
  $('scoreLabel').textContent = mode === 'pk' ? '進球' : '分';
  $('clock').hidden = mode === 'pk';
  $('clock').textContent = RUSH_SECONDS;
  $('clock').classList.remove('low');
  $('dots').hidden = mode !== 'pk';
  $('dots').innerHTML = '<i></i>'.repeat(PK_SHOTS);
  $('score').textContent = 0;
  $('call').className = 'call';
  stadium.showKeeper(mode === 'pk');
  stadium.setTargets(game.targets ?? []);
  show('play');
  keepAwake();
  setTimeout(() => game && play('whistle'), 250);
  nextBall();
}

// ---------- boxing ----------

function startFight() {
  const fight = new Fight(picked('level'));
  // The first bell rings after a moment to settle into the stance.
  game = { mode: 'box', level: picked('level'), fight, shots: [], phase: 'intro', phaseT: 0, over: false, dodge: 0, dodgeT: 0, holding: false, score: 0 };
  tracker.paused = false;
  stadium.fight = null;
  stadium.ring3d.reset();
  stadium.setTargets([]);
  showBars();
  $('fightClock').textContent = FIGHT_SECONDS;
  $('fightClock').classList.remove('low');
  $('clock').hidden = true;
  $('hud').classList.remove('ouch');
  show('play');
  keepAwake();
  setCall('準備', '');
}

function showBars() {
  const f = game.fight;
  $('meBar').style.transform = `scaleX(${f.me / 100})`;
  $('foeBar').style.transform = `scaleX(${f.foe / f.level.hp})`;
}

/** What the player's body (or finger) is doing right now. */
function stance() {
  if (input === 'touch') return { guard: game.holding, lean: game.dodge };
  return { guard: boxer.guard, lean: boxer.lean };
}

function throwPunch(p) {
  const g = game;
  if (!g || g.mode !== 'box' || g.phase !== 'fight' || g.over) return;
  const r = g.fight.punch(p);
  if (!r) return;
  const landed = r.type !== 'cover';
  stadium.ring3d.swing(p.side, landed, p.power);
  if (!landed) { play('block'); setCall('被擋住', 'hit'); return; }
  play('punch', p.power);
  stadium.cheer(0.3 + 0.12 * Math.min(5, g.fight.combo));
  const n = g.fight.combo;
  setCall(r.type === 'counter' ? '反擊！' : n >= 3 ? `${n} 連擊！` : '命中！', `hit ${r.type === 'counter' || n >= 3 ? 'goal' : ''}`);
  if (input === 'camera' && (r.type === 'counter' || n >= 3 || p.power > 0.7) && (!g.photoT || performance.now() - g.photoT > 2500) && g.shots.length < 12) {
    g.photoT = performance.now();
    g.shots.push({ r: true, damage: r.damage, label: r.type === 'counter' ? '反擊' : n >= 3 ? `${n} 連擊` : '重拳', photo: snapshot() });
  }
  showBars();
}

function tickFight(dt) {
  const g = game, f = g.fight, before = Math.ceil(f.left);
  g.phaseT += dt;
  if ((g.dodgeT -= dt) <= 0) g.dodge = 0;
  stadium.me = stance();
  if (g.phase === 'intro') {
    if (g.phaseT > 1.5) { g.phase = 'fight'; g.phaseT = 0; stadium.fight = f; play('bell'); setCall('開打！', 'goal'); }
    return;
  }
  if (g.phase === 'fight') f.step(dt, stadium.me);
  const now = Math.ceil(f.left);
  if (now !== before) {
    $('fightClock').textContent = now;
    $('fightClock').classList.toggle('low', now <= 10);
    if (now <= 5 && now > 0) play('tick');
  }
  for (const e of f.events.splice(0)) {
    if (e.type === 'tell') play('tell');
    if (e.type === 'dodged') { play('dodge'); setCall('閃過了！', 'hit goal', '快反擊'); }
    if (e.type === 'blocked') { play('block'); setCall('擋住了', 'hit'); }
    if (e.type === 'hurt') {
      play('ouch'); setCall('中拳！', 'hit bad'); stadium.ring3d.hurt(e.side);
      const h = $('hud'); h.classList.remove('ouch'); void h.offsetWidth; h.classList.add('ouch');
    }
    if (e.type === 'end') {
      g.phase = 'result'; g.phaseT = 0;
      play('bell');
      const won = e.result === 'ko' || e.result === 'win';
      if (won) stadium.cheer(1);
      setCall({ ko: '擊倒！', win: '時間到', draw: '時間到', lose: '時間到', down: '體力用完了' }[e.result], won ? 'goal' : '');
    }
    showBars();
  }
  if (g.phase === 'result' && g.phaseT > (f.result === 'ko' ? 3 : 1.8)) finishFight();
}

function finishFight() {
  const g = game, f = g.fight, ko = f.result === 'ko';
  g.over = true;
  $('call').className = 'call';
  const secs = Math.max(1, Math.round(FIGHT_SECONDS - f.left)), key = 'box.' + g.level;
  const best = Number(store.get(key) ?? 0), record = ko && (!best || secs < best);
  if (record) store.set(key, secs);
  $('overTitle').textContent = {
    ko: record && best ? '刷新最快擊倒紀錄！' : '擊倒獲勝！', win: '判定獲勝！', draw: '平手，再戰一場', lose: '差一點，判定落敗', down: '體力用完了，再來一場',
  }[f.result];
  $('finalScore').textContent = ko ? secs : f.landed;
  $('finalUnit').textContent = ko ? '秒擊倒' : '拳命中';
  $('finalNote').textContent = [`揮出 ${f.thrown} 拳，命中 ${f.landed} 拳`, f.best > 1 ? `最多 ${f.best} 連擊` : '', f.dodged ? `閃過 ${f.dodged} 拳` : ''].filter(Boolean).join('　');
  showPhotos(g.shots.sort((a, b) => b.damage - a.damage).map((s) => ({ ...s, value: '' })));
  $('handsHint').hidden = input !== 'camera';
  show('over');
}

function showPhotos(list) {
  $('shots').replaceChildren(...list.filter((s) => s.photo).slice(0, 5).map((s) => {
    const f = document.createElement('figure'), c = document.createElement('figcaption');
    f.className = s.r ? 'goal' : '';
    c.append(...[s.label, s.value].filter((t) => t !== '').map((t) => Object.assign(document.createElement('span'), { textContent: t })));
    if (s.title) c.title = s.title;
    f.append(s.photo, c);
    return f;
  }));
}

// ---------- kicking ----------

function nextBall() {
  game.phase = 'ready'; game.phaseT = 0; game.shot = null;
  keeper.reset();
  stadium.placeBall();
  tracker.paused = false;
}

function setCall(text, cls = '', small = '') {
  const el = $('call');
  el.className = 'call';
  void el.offsetWidth; // restart the animation
  el.textContent = text;
  if (small) el.append(Object.assign(document.createElement('small'), { textContent: small }));
  el.className = `call on ${cls}`;
}

function strike(kick) {
  if (!game || game.mode === 'box' || game.phase !== 'ready' || game.over) return;
  // The gentlest detected kick should still reach the goal with some life.
  kick = { ...kick, power: Math.max(0.12, kick.power) };
  game.phase = 'flight'; game.phaseT = 0;
  game.shot = new Shot(kick, { keeper: game.mode === 'pk' ? keeper : null, targets: game.targets });
  game.photo = input === 'camera' ? snapshot() : null;
  tracker.paused = true; // give the flight every frame
  stadium.followTo = 1;
  play('kick', kick.power);
}

function snapshot() {
  const c = document.createElement('canvas');
  c.width = 320; c.height = 240;
  tracker.draw(c, { skeleton: false });
  return c;
}

function settle(shot) {
  const g = game, r = shot.result;
  g.phase = 'result'; g.phaseT = 0;
  const speed = `${shot.kmh} km/h`;
  let points = 0;
  if (r === 'goal') {
    stadium.cheer(1);
    if (g.mode === 'pk') {
      points = 1; play('goal'); setCall('進球！', 'goal', speed);
      stadium.burst(shot.crossed.x, shot.crossed.y);
      stadium.shake = 0.05;
    } else if (shot.target) {
      g.streak++;
      points = shot.target.points * Math.min(g.streak, 4);
      play('target', g.streak); setCall(`+${points}`, 'goal', g.streak > 1 ? `連續命中 ${g.streak} 次` : speed);
      stadium.burst(shot.crossed.x, shot.crossed.y);
      shot.target.hit = true;
    } else { g.streak = 0; points = 20; play('miss'); setCall('+20', '', '進了，但沒中靶'); }
  } else {
    g.streak = 0;
    stadium.cheer(0.35);
    const [text, sound] = { save: ['被撲到了', 'save'], post: ['中門框！', 'miss'], miss: ['踢偏了', 'miss'] }[r];
    play(sound); setCall(text, '', speed);
  }
  g.score += points;
  g.shots.push({ r: g.mode === 'pk' ? r === 'goal' : !!shot.target, points, kmh: shot.kmh, photo: g.photo });
  $('score').textContent = g.score;
  const dot = $('dots').children[g.shots.length - 1];
  if (g.mode === 'pk' && dot) dot.className = r === 'goal' ? 'goal' : 'no';
  tracker.paused = false;
}

function afterResult() {
  const g = game;
  $('call').className = 'call';
  if (g.mode === 'pk' ? g.shots.length >= PK_SHOTS : g.left <= 0) return finish();
  if (g.mode === 'rush' && g.targets.some((t) => t.hit)) {
    g.targets = newTargets(g.targets.filter((t) => !t.hit));
    stadium.setTargets(g.targets);
  }
  nextBall();
}

function finish() {
  const g = game;
  g.over = true;
  play('end');
  stadium.cheer(0.9);
  const pk = g.mode === 'pk', key = pk ? 'pk.' + g.level : 'rush';
  const best = Number(store.get(key) ?? -1), record = g.score > best && g.score > 0;
  if (record) store.set(key, g.score);
  const hits = g.shots.filter((s) => s.r).length;
  $('overTitle').textContent = pk
    ? ['守門員今天放假都不用擔心', '開張了，再熱身一下', '腳感來了', '贏球的節奏', '差一球就完美', '五球全進，神射手！'][g.score]
    : g.score >= 4000 ? '靶場被你清空了' : g.score >= 1800 ? '準到嚇人' : g.score >= 600 ? '越踢越準' : '時間到，再試一次';
  $('finalScore').textContent = g.score;
  $('finalUnit').textContent = pk ? `/ ${PK_SHOTS} 球` : '分';
  const top = Math.max(0, ...g.shots.map((s) => s.kmh));
  $('finalNote').textContent = [
    record && best >= 0 ? '刷新最佳紀錄！' : '',
    pk ? '' : `踢了 ${g.shots.length} 球，命中 ${hits} 次`,
    top ? `最快一腳 ${top} km/h` : '',
  ].filter(Boolean).join('　');
  showPhotos(g.shots.sort((a, b) => (pk ? 0 : b.points - a.points)).map((s) => ({ ...s, label: pk ? (s.r ? '進球' : '沒進') : `+${s.points}`, value: s.kmh, title: `${s.kmh} km/h` })));
  $('handsHint').hidden = input !== 'camera';
  show('over');
}

function goHome() {
  game = null;
  stadium.fight = null; stadium.me = null; stadium.ring3d.reset();
  setupRun++;
  tracker.closeCamera();
  tracker.paused = false;
  stadium.setTargets([]);
  stadium.placeBall();
  keeper.reset();
  $('call').className = 'call';
  show('menu');
  refreshMenu();
  sleepOk();
}
$('again').onclick = () => { unlock(); startGame(input); };
$('home').onclick = goHome;
$('quit').onclick = goHome;
$('mute').onclick = () => {
  const m = $('mute').getAttribute('aria-pressed') !== 'true';
  $('mute').setAttribute('aria-pressed', m);
  $('mute').setAttribute('aria-label', m ? '開啟聲音' : '關閉聲音');
  unlock(); setMuted(m);
};

// ---------- body input ----------

tracker.onframe = (t) => {
  let move = null;
  if (!tracker.paused) move = detector.update(t, tracker.landmarks ?? undefined, tracker.world ?? undefined, tracker.aspect);
  if (screen === 'setup') setupFrame(t);
  if (screen === 'play') {
    drawBigScreen();
    if (move) (detector === boxer ? throwPunch : strike)(move);
  }
  if (screen === 'over' && t > 0) {
    if (!detector.handsUp) handsSince = 0;
    else if (!handsSince) handsSince = t;
    else if (t - handsSince > 1000) startGame('camera');
  }
};

function drawBigScreen() {
  const c = stadium.screenCanvas;
  tracker.draw(c, { skeleton: !tracker.paused, backdrop: '#14241c', dots: dots() });
  stadium.refreshScreen();
}

// Without a camera the big screen shows a tracked figure mid-kick.
function idleScreen() {
  const g = stadium.screenCanvas.getContext('2d');
  g.fillStyle = '#14241c'; g.fillRect(0, 0, 640, 360);
  g.lineCap = g.lineJoin = 'round';
  g.lineWidth = 13; g.strokeStyle = '#ffd21f';
  const path = (...p) => { g.beginPath(); p.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); };
  path([268, 118], [262, 206], [250, 262], [236, 326]);          // body and standing leg
  path([262, 206], [318, 232], [376, 262]);                      // striking leg
  path([268, 124], [214, 146], [186, 108]);
  path([268, 124], [318, 156], [346, 128]);
  g.beginPath(); g.arc(276, 74, 24, 0, 7); g.stroke();
  g.fillStyle = '#ff4b2b';
  for (const [x, y] of [[236, 326], [376, 262]]) { g.beginPath(); g.arc(x, y, 17, 0, 7); g.fill(); }
  g.fillStyle = '#f6f1e3'; g.beginPath(); g.arc(482, 214, 25, 0, 7); g.fill();
  g.lineWidth = 7; g.strokeStyle = 'rgba(246,241,227,.55)';
  for (const d of [-16, 2, 20]) path([412, 252 + d], [440, 238 + d]);
  stadium.refreshScreen();
}

// ---------- finger input ----------

let swipe = null;
const stage = $('stage');
stage.addEventListener('pointerdown', (e) => {
  if (screen !== 'play' || input !== 'touch') return;
  swipe = [{ x: e.clientX, y: e.clientY, t: e.timeStamp }];
  if (game?.mode === 'box') { const mine = swipe; setTimeout(() => { if (swipe === mine && game?.mode === 'box' && !game.dodge) game.holding = true; }, 170); }
  try { stage.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
});
stage.addEventListener('pointermove', (e) => {
  swipe?.push({ x: e.clientX, y: e.clientY, t: e.timeStamp });
  if (swipe && game?.mode === 'box' && !swipe.used) {
    const dx = e.clientX - swipe[0].x;
    if (Math.abs(dx) > Math.min(innerWidth, innerHeight) * 0.09) {
      swipe.used = true;
      const g = game;
      g.holding = false; g.dodge = Math.sign(dx); g.dodgeT = 0.8;
    }
  }
});
stage.addEventListener('pointercancel', () => { swipe = null; if (game) game.holding = false; });
stage.addEventListener('pointerup', (e) => {
  if (!swipe) return;
  if (game?.mode === 'box') {
    // Tap = punch with that side's fist, hold = guard, sideways swipe = dodge.
    if (!swipe.used && !game.holding) throwPunch({ side: e.clientX < innerWidth / 2 ? 'left' : 'right', power: 0.45 });
    game.holding = false; swipe = null;
    return;
  }
  const end = { x: e.clientX, y: e.clientY, t: e.timeStamp };
  // Only the last quarter second counts, so a slow wind-up is harmless.
  let from = swipe.find((p) => end.t - p.t < 250) ?? swipe[0];
  if (from.y - end.y < innerHeight * 0.08) from = swipe[0]; // a slow, careful stroke
  swipe = null;
  const dx = end.x - from.x, up = from.y - end.y, dt = Math.max(16, end.t - from.t) / 1000;
  if (up < innerHeight * 0.05) return;
  // Extend the stroke from the ball to the goal: that is where it goes.
  const ball = stadium.toScreen(0, 0.11, 0), line = stadium.toScreen(0, 0), post = stadium.toScreen(GOAL.half, 0);
  const at = (dx / up) * (ball.y - line.y);
  const speed = Math.hypot(dx, up) / innerHeight / dt;
  strike({
    aim: Math.max(-1, Math.min(1, at / ((post.x - line.x) * 0.97))),
    height: Math.max(0, Math.min(1, (up / innerHeight - 0.12) / 0.45)),
    power: Math.max(0, Math.min(1, (speed - 0.6) / 2.6)),
    foot: dx < 0 ? 'left' : 'right',
  });
});

// ---------- loop ----------

let lock = null;
async function keepAwake() { try { lock ??= await navigator.wakeLock?.request('screen'); lock?.addEventListener('release', () => { lock = null; }); } catch { lock = null; } }
function sleepOk() { lock?.release().catch(() => {}); lock = null; }
document.addEventListener('visibilitychange', () => { if (!document.hidden && screen === 'play') keepAwake(); });
addEventListener('resize', () => stadium.resize());
document.addEventListener('gesturestart', (e) => e.preventDefault());

function cue() {
  const el = $('cue');
  let text = '', go = false;
  if (game.mode === 'box') {
    const f = game.fight;
    if (game.phase === 'intro') text = input === 'touch' ? '點左右出拳　按住防守　左右滑閃躲' : '舉起雙拳';
    else if (game.phase === 'fight') {
      if (input === 'camera' && !boxer.body.ok) text = HINTS[boxer.body.reason] ?? HINTS.none;
      else if (f.state === 'tell' || f.state === 'strike') text = input === 'touch' ? '左右滑閃躲！' : '側身閃！';
      else if (f.state === 'open' && f.bonus) { text = '快反擊！'; go = true; }
      else if (f.covering) text = '他在防守，等一下';
      else { text = '出拳！'; go = true; }
    }
    if (text && el.textContent !== text) el.textContent = text;
    el.style.top = '';
    el.className = `cue ${f.state === 'tell' || f.state === 'strike' ? 'warn' : go ? 'go' : ''} ${text ? '' : 'off'}`;
    return;
  }
  if (game.phase === 'ready') {
    if (input === 'touch') { text = '從球往球門滑'; go = true; }
    else if (!detector.body.ok) text = HINTS[detector.body.reason] ?? HINTS.none;
    else if (!detector.ready) text = '雙腳站穩';
    else { text = '踢！'; go = true; }
  }
  if (text && el.textContent !== text) el.textContent = text;
  // Sit on the grass between the ball and the goal line.
  if (game.phase === 'ready' && game.phaseT < 1) el.style.top = `${(stadium.toScreen(0, 0).y * 0.52 + stadium.toScreen(0, 0.2, 0).y * 0.48)}px`;
  el.className = `cue ${go ? 'go' : ''} ${text ? '' : 'off'}`;
  stadium.ringOn = go;
}

const STEP = 1 / 240, PACE = 0.88;
let prev = performance.now(), acc = 0;

function tickGame(dt) {
  const g = game;
  if (g.mode === 'box') return tickFight(dt);
  g.phaseT += dt;
  if (g.mode === 'rush' && !g.over) {
    const before = Math.ceil(g.left);
    g.left = Math.max(0, g.left - dt);
    const now = Math.ceil(g.left);
    if (now !== before) {
      $('clock').textContent = now;
      $('clock').classList.toggle('low', now <= 10);
      if (now <= 5 && now > 0) play('tick');
    }
    // Targets start to drift once the player has warmed up.
    const drift = Math.min(1, Math.max(0, (35 - g.left) / 10)) * 0.45;
    for (const t of g.targets) t.x = Math.max(-3.1, Math.min(3.1, t.x0 + Math.sin(g.left * 1.6 + t.phase) * drift));
    if (g.left <= 0 && g.phase === 'ready') return finish();
  }
  if (g.shot) {
    acc += dt * PACE;
    while (acc >= STEP) { g.shot.step(STEP); acc -= STEP; }
    stadium.moveBall(g.shot.pos, g.shot.vel, dt);
    for (const e of g.shot.events.splice(0)) {
      if (e.type === 'clang' || e.type === 'bounce') play(e.type);
      if (e.type === 'clang') stadium.shake = 0.04;
      if (e.type === 'net') stadium.strikeNet(e.x, e.y, e.v);
    }
    if (g.phase === 'flight' && g.shot.result) settle(g.shot);
  }
  if (g.phase === 'result' && g.phaseT > (g.mode === 'pk' ? 1.9 : 0.85)) afterResult();
}

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - prev) / 1000);
  prev = now;
  if (screen === 'setup') return; // the preview covers the pitch; leave the GPU to tracking
  if (game && screen === 'play') { tickGame(dt); if (screen === 'play') cue(); }
  if (screen !== 'play') stadium.ringOn = false;
  if (stadium.keeper.visible) stadium.poseKeeper(keeper.pose, !keeper.plan || keeper.t < keeper.level.react);
  if (screen !== 'play' || input === 'touch') { if (!idleDrawn) { idleScreen(); idleDrawn = true; } } else idleDrawn = false;
  stadium.render(dt);
}
let idleDrawn = false;

refreshMenu();
requestAnimationFrame(frame);

// Test hook: ?debug exposes the internals.
if (new URLSearchParams(location.search).has('debug')) window.__airkick = { strike, throwPunch, tracker, get detector() { return detector; }, stadium, keeper, get game() { return game; }, get screen() { return screen; } };
