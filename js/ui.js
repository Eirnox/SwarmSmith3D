// ui.js — everything on screen that isn't 3D: stats, health, tank, rocket aiming, combo, goal, banners, buttons, prompts, summary.

import { SHAPES } from './shapes.js';

const $ = (id) => document.getElementById(id);
const el = {
  hud: $('hud'), kliks: $('hud-kliks'), wave: $('hud-wave'), scrap: $('hud-scrap'), time: $('hud-time'),
  combo: $('combo'), comboMult: $('combo-mult'), comboFill: $('combo-fill'),
  goal: $('goal'), goalText: $('goal-text'), goalFill: $('goal-fill'),
  health: $('health'), hpFill: $('hp-fill'), hpText: $('hp-text'), hpRegen: $('hp-regen'), heal: $('heal-btn'),
  lowhp: $('lowhp'),
  banner: $('banner'), crosshair: $('crosshair'), lockHint: $('lock-hint'), shapeBar: $('shape-bar'),
  start: $('start'), title: $('title'), play: $('play-btn'),
  summary: $('summary'), summaryTitle: $('summary-title'), summaryStats: $('summary-stats'), again: $('again-btn'),
};

const cache = {};
let shapeBtns = [];
let bannerTimeout = null;
let hitTimeout = null;
let hudShown = false;

// Only touch the page when a value actually changes (keeps phones fast)
function setText(node, key, value) {
  if (cache[key] !== value) { cache[key] = value; node.textContent = value; }
}
function setClass(node, key, cls, on) {
  if (cache[key] !== on) { cache[key] = on; node.classList.toggle(cls, on); }
}

function gardenButton(text) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'big-btn hidden';
  b.textContent = text;
  Object.assign(b.style, {
    display: 'block', margin: '12px auto 0', fontSize: '16px', padding: '10px 26px',
    background: 'linear-gradient(#9dffb8, #3fcf75)', color: '#06200f',
  });
  return b;
}

export function fmtTime(sec) {
  const s = Math.floor(sec);
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}

export function initUI(onShapeClick) {
  shapeBtns = SHAPES.map((s, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'shape-btn';
    b.style.setProperty('--c', s.color);
    const key = document.createElement('span');
    key.className = 'key';
    key.textContent = s.key;
    const name = document.createElement('span');
    name.textContent = s.name;
    b.append(key, name);
    if (s.special) {
      // Small status line under the tank's name
      const st = document.createElement('span');
      Object.assign(st.style, { fontSize: '8px', opacity: '0.85', marginTop: '1px', letterSpacing: '0.5px' });
      b.append(st);
      el.tankBtn = b;
      el.tankStatus = st;
    }
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      onShapeClick(i);
    });
    el.shapeBar.appendChild(b);
    return b;
  });

  // Tank health bar (top-right)
  el.tankBar = document.createElement('div');
  el.tankBar.className = 'hidden';
  Object.assign(el.tankBar.style, {
    position: 'fixed', top: 'calc(10px + env(safe-area-inset-top))', right: 'calc(12px + env(safe-area-inset-right))',
    width: '210px', background: 'rgba(8, 18, 32, 0.82)', border: '1px solid #7fe0ff', borderRadius: '10px',
    padding: '6px 10px', pointerEvents: 'none',
  });
  el.tankText = document.createElement('div');
  Object.assign(el.tankText.style, { fontSize: '14px', fontWeight: '900', color: '#7fe0ff', letterSpacing: '1px' });
  const track = document.createElement('div');
  Object.assign(track.style, { height: '8px', background: 'rgba(255,255,255,0.15)', borderRadius: '4px', overflow: 'hidden', margin: '4px 0' });
  el.tankFill = document.createElement('div');
  Object.assign(el.tankFill.style, { height: '100%', width: '100%', background: '#7fe0ff', transition: 'width 0.15s linear' });
  track.append(el.tankFill);
  el.rocketText = document.createElement('div');
  Object.assign(el.rocketText.style, { fontSize: '11px', fontWeight: '800', color: '#ffd84a' });
  el.tankBar.append(el.tankText, track, el.rocketText);
  document.body.appendChild(el.tankBar);

  // Rocket aiming panel (top-centre): range + controls
  el.aim = document.createElement('div');
  el.aim.className = 'hidden';
  Object.assign(el.aim.style, {
    position: 'fixed', left: '50%', top: 'calc(64px + env(safe-area-inset-top))', transform: 'translateX(-50%)',
    background: 'rgba(40, 6, 6, 0.85)', border: '2px solid #ff3a2a', borderRadius: '12px',
    padding: '6px 16px', textAlign: 'center', pointerEvents: 'none', boxShadow: '0 0 18px rgba(255, 50, 30, 0.45)',
  });
  el.aimRange = document.createElement('div');
  Object.assign(el.aimRange.style, { fontSize: '18px', fontWeight: '900', color: '#ff6a5a', letterSpacing: '2px' });
  el.aimHint = document.createElement('div');
  Object.assign(el.aimHint.style, { fontSize: '12px', fontWeight: '700', color: '#ffd0c8', marginTop: '2px' });
  el.aim.append(el.aimRange, el.aimHint);
  document.body.appendChild(el.aim);

  // FIRE button for phones (only while aiming)
  el.fire = document.createElement('button');
  el.fire.type = 'button';
  el.fire.id = 'fire-btn';
  el.fire.className = 'touch-btn hidden';
  el.fire.textContent = 'FIRE';
  Object.assign(el.fire.style, {
    right: 'calc(22px + env(safe-area-inset-right))', bottom: 'calc(205px + env(safe-area-inset-bottom))',
    width: '86px', height: '86px', borderColor: '#ff3a2a', color: '#ff6a5a', fontSize: '16px', fontWeight: '900',
    background: 'rgba(80, 10, 10, 0.6)',
  });
  document.body.appendChild(el.fire);

  // Garden prompt ("Press E to pet the deer")
  el.prompt = document.createElement('div');
  el.prompt.className = 'hidden';
  Object.assign(el.prompt.style, {
    position: 'fixed', left: '50%', bottom: '150px', transform: 'translateX(-50%)',
    background: 'rgba(30, 12, 28, 0.85)', border: '1px solid #ff9ad6', color: '#ffd6ec',
    padding: '8px 16px', borderRadius: '10px', fontSize: '15px', fontWeight: '700', pointerEvents: 'none',
  });
  document.body.appendChild(el.prompt);

  // PET button for phones (only shows on touch screens, near an animal)
  el.pet = document.createElement('button');
  el.pet.type = 'button';
  el.pet.id = 'pet-btn';
  el.pet.className = 'touch-btn hidden';
  el.pet.textContent = 'PET';
  Object.assign(el.pet.style, {
    right: 'calc(22px + env(safe-area-inset-right))', bottom: 'calc(205px + env(safe-area-inset-bottom))',
    width: '72px', height: '72px', borderColor: '#ff9ad6', color: '#ff9ad6', fontSize: '13px',
  });
  document.body.appendChild(el.pet);

  // Garden buttons on the start screen and the summary
  el.cont = gardenButton('CONTINUE FROM GARDEN');
  el.play.insertAdjacentElement('afterend', el.cont);
  el.ret = gardenButton('RETURN TO THE GARDEN');
  el.again.insertAdjacentElement('afterend', el.ret);
}

export function setTitle(name) {
  el.title.textContent = name;
  document.title = name;
}

export function setPlayReady(onPlay) {
  el.play.disabled = false;
  el.play.textContent = 'PLAY';
  el.play.onclick = (e) => onPlay(e);
}

export function setPlayError(msg) {
  el.play.disabled = true;
  el.play.textContent = msg;
}

// Shows or hides "CONTINUE FROM GARDEN" on the start screen
export function setContinue(show, onClick) {
  if (!el.cont) return;
  el.cont.classList.toggle('hidden', !show);
  el.cont.onclick = show ? (e) => onClick(e) : null;
}

export function showStart(show) {
  el.start.classList.toggle('hidden', !show);
}

export function showHUD(show) {
  hudShown = show;
  for (const node of [el.hud, el.goal, el.crosshair, el.shapeBar, el.health]) node.classList.toggle('hidden', !show);
  cache.aimOn = undefined; // let showAim re-apply the crosshair next time
  if (!show) {
    el.combo.classList.add('hidden');
    cache.comboShow = false;
    setClass(el.lowhp, 'lowOn', 'on', false);
    showPrompt(null);
    showPetButton(false);
    setTankBar(false);
    showAim(false);
  }
}

export function setStats(kliks, wave, totalWaves, scrap, time) {
  setText(el.kliks, 'k', kliks.toLocaleString());
  setClass(el.kliks, 'low', 'low', kliks < 80);
  setText(el.wave, 'w', wave + '/' + totalWaves);
  setText(el.scrap, 's', scrap.toLocaleString());
  setText(el.time, 't', fmtTime(time));
}

// ----- Health (warm = Warm Heart shield from petting animals) -----
export function setHealth(hp, max, regenerating, warm) {
  const frac = Math.max(0, Math.min(1, hp / max));
  const w = (frac * 100).toFixed(1) + '%';
  if (cache.hpw !== w) { cache.hpw = w; el.hpFill.style.width = w; }
  const color = frac > 0.6 ? '#4dff88' : frac > 0.3 ? '#ffd84a' : '#ff4d5e';
  if (cache.hpc !== color) { cache.hpc = color; el.hpFill.style.backgroundColor = color; }
  const shield = warm && warm > 0 ? '   ♥' + Math.ceil(warm) : '';
  setText(el.hpText, 'hpt', 'HP ' + Math.ceil(hp) + ' / ' + max + shield);
  setClass(el.hpRegen, 'regen', 'hidden', !regenerating);
  const low = hp < 30;
  setClass(el.health, 'hpLow', 'low', low);
  setClass(el.lowhp, 'lowOn', 'on', low);
}

export function setHeal(canHeal, healing) {
  const disabled = !canHeal;
  if (cache.healDis !== disabled) { cache.healDis = disabled; el.heal.disabled = disabled; }
  setClass(el.heal, 'healing', 'healing', healing);
}

// Shakes the health bar when you take damage
export function flashHealth() {
  if (cache.hitOn) return;
  cache.hitOn = true;
  el.health.classList.add('hit');
  clearTimeout(hitTimeout);
  hitTimeout = setTimeout(() => { el.health.classList.remove('hit'); cache.hitOn = false; }, 250);
}

// ----- Tank -----
// frac = how full the tank bar is (1 = just built, 0 = about to break apart)
// label = rocket status text (older versions passed a number of seconds instead)
export function setTankBar(show, kliks, frac, label) {
  if (!el.tankBar) return;
  setClass(el.tankBar, 'tankHide', 'hidden', !show);
  const top = show ? 'calc(78px + env(safe-area-inset-top))' : '';
  if (cache.comboTop !== top) { cache.comboTop = top; el.combo.style.top = top; }
  if (!show) return;
  setText(el.tankText, 'tankT', 'TANK ' + Math.floor(kliks).toLocaleString());
  const w = Math.round(Math.max(0, Math.min(1, frac)) * 100) + '%';
  if (cache.tankW !== w) { cache.tankW = w; el.tankFill.style.width = w; }
  const color = frac > 0.3 ? '#7fe0ff' : '#ff4d5e';
  if (cache.tankC !== color) { cache.tankC = color; el.tankFill.style.background = color; }
  let text = label;
  if (typeof label !== 'string') text = label > 0 ? 'ROCKET ' + Math.ceil(label) + 's' : 'STRIKE TO BUILD ROCKET';
  setText(el.rocketText, 'rocketT', text);
}

// Status line on the tank button ("READY", "NEED 5000", "IN 2 WAVES", "ACTIVE")
export function setTankButton(text, ready) {
  if (!el.tankStatus) return;
  setText(el.tankStatus, 'tankStatus', text);
  setClass(el.tankBtn, 'tankLocked', 'locked', !ready);
}

// ----- Rocket aiming (high view) -----
export function showAim(show, range, touch) {
  if (!el.aim) return;
  if (cache.aimOn !== show) {
    cache.aimOn = show;
    el.aim.classList.toggle('hidden', !show);
    // Hide the normal crosshair while aiming from above
    el.crosshair.classList.toggle('hidden', show || !hudShown);
  }
  setClass(el.fire, 'fireHide', 'hidden', !(show && touch));
  if (!show) return;
  setText(el.aimRange, 'aimR', 'RANGE ' + Math.round(range || 0) + ' m');
  setText(el.aimHint, 'aimH', touch
    ? 'Joystick: move target · Drag: turn view · FIRE to launch'
    : 'WASD: move target · Mouse: turn view · R: fire · Right-click: cancel');
}

// Older name, kept so nothing breaks
export function showScope(show, range, touch) {
  showAim(show, range, touch);
}

// ----- Garden prompt and PET button -----
export function showPrompt(text) {
  if (!el.prompt) return;
  if (text) setText(el.prompt, 'prompt', text);
  setClass(el.prompt, 'promptHide', 'hidden', !text);
}

export function showPetButton(show) {
  if (!el.pet) return;
  setClass(el.pet, 'petHide', 'hidden', !show);
}

export function setShapes(active, unlockedWave) {
  const key = active + ':' + unlockedWave;
  if (cache.shapes === key) return;
  cache.shapes = key;
  shapeBtns.forEach((b, i) => {
    b.classList.toggle('active', i === active);
    if (!SHAPES[i].special) b.classList.toggle('locked', SHAPES[i].unlockWave > unlockedWave);
  });
}

export function setCombo(mult, frac) {
  const show = mult > 1;
  if (cache.comboShow !== show) { cache.comboShow = show; el.combo.classList.toggle('hidden', !show); }
  if (!show) return;
  setText(el.comboMult, 'cm', 'x' + mult);
  el.comboFill.style.width = Math.round(Math.max(0, Math.min(1, frac)) * 100) + '%';
}

export function pulseCombo() {
  el.combo.classList.remove('pulse');
  void el.combo.offsetWidth; // restarts the animation
  el.combo.classList.add('pulse');
}

export function setGoal(text, frac) {
  setText(el.goalText, 'g', text);
  const w = Math.round(Math.max(0, Math.min(1, frac)) * 100) + '%';
  if (cache.gw !== w) { cache.gw = w; el.goalFill.style.width = w; }
}

export function banner(text, isBoss, ms) {
  el.banner.textContent = text;
  el.banner.classList.toggle('boss', !!isBoss);
  el.banner.classList.add('show');
  clearTimeout(bannerTimeout);
  bannerTimeout = setTimeout(() => el.banner.classList.remove('show'), ms || 1800);
}

export function showLockHint(show, text) {
  if (text) setText(el.lockHint, 'lh', text);
  setClass(el.lockHint, 'lockShow', 'hidden', !show);
}

export function showSummary(d, onAgain, onReturn) {
  el.summaryTitle.textContent = d.title || (d.won ? 'City block cleared!' : 'Swarm scattered');
  const rows = [
    ['Waves cleared', d.wavesCleared + ' / ' + d.totalWaves],
    ['Time', fmtTime(d.time)],
    ['Drones smashed', d.kills],
    ['Best combo', 'x' + d.bestCombo],
    ['Biggest swarm', d.maxKliks.toLocaleString() + ' Kliks'],
    ['Near misses', d.nearMisses],
    ['HP healed', d.healed === undefined ? undefined : Math.round(d.healed), 'heal'],
    ['Kliks spent on healing', d.kliksSpent],
    ['Tanks built', d.tanks ? d.tanks : undefined],
    ['Butterflies caught', d.butterflies ? d.butterflies : undefined, 'heal'],
    ['Golden scrap found', d.golden],
    ['Chests opened', d.chests],
    ['Scrap earned', d.scrap.toLocaleString(), 'gold'],
    ['Total scrap banked', d.bank.toLocaleString(), 'gold'],
    ['Best wave ever', d.bestWave],
  ];
  el.summaryStats.textContent = '';
  for (const [label, value, cls] of rows) {
    if (value === undefined) continue;
    const a = document.createElement('span');
    a.textContent = label;
    const b = document.createElement('span');
    b.className = 'v' + (cls ? ' ' + cls : '');
    b.textContent = String(value);
    el.summaryStats.append(a, b);
  }
  el.again.onclick = (e) => onAgain(e);
  const canReturn = !!(d.canReturn && onReturn);
  if (el.ret) {
    el.ret.classList.toggle('hidden', !canReturn);
    el.ret.onclick = canReturn ? (e) => onReturn(e) : null;
  }
  el.summary.classList.remove('hidden');
}

export function hideSummary() {
  el.summary.classList.add('hidden');
}