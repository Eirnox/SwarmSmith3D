// main.js — starts everything, runs the game loop, and handles health, healing, the tank, the Meteor Hammer, the Bloom Garden, combos and the run.

import * as THREE from 'three';
import { input, initInput, updateInput, consumeLook, requestLock, releaseLock } from './input.js';
import { initAudio, sfx } from './audio.js';
import { createWorld } from './world.js';
import { Player } from './player.js';
import { SHAPES } from './shapes.js';
import { Swarm } from './swarm.js';
import { EnemyManager, TOTAL_WAVES, KLIK_CORE } from './enemies.js';
import { FX } from './fx.js';
import { Healer, HEAL_KLIKS } from './heal.js';
import { Garden } from './garden.js';
import { Creatures } from './creatures.js';
import { Tank, TANK_COST, TANK_END } from './tank.js';
import { Hammer, HAMMER_COST } from './hammer.js';
import * as ui from './ui.js';

const GAME_NAME = 'Swarm (working title)'; // change the name here later
const START_KLIKS = 300;
const MAX_KLIKS = 10000;
const STEP = 1 / 60; // fixed physics step: same speed on 60 Hz and 144 Hz screens

const HP_MAX = 100;
const REGEN_DELAY = 10;  // seconds without being hit before regen starts
const REGEN_RATE = 4;    // HP per second while regenerating
const LOW_HP = 30;

const SCRAP_MULT = 2;        // scrap and wave bonuses are doubled
const GARDEN_WAVE = 5;       // beating this wave's boss blooms the garden
const GARDEN_BONUS = 100;    // bonus Kliks when the garden blooms
const WARM_PER_PET = 20;     // Warm Heart shield per animal petted
const WARM_MAX = 60;
const BUTTERFLY_SCRAP = 10;
const SAVE_KEY = 'swarm3d_garden_save';

const TANK_INDEX = SHAPES.findIndex((s) => s.id === 'tank');
const HAMMER_INDEX = SHAPES.findIndex((s) => s.id === 'hammer');
const TANK_WAIT_WAVES = 3;   // the tank can be built again 3 waves after it ends
const TANK_HIT_KLIKS = 2;    // while in the tank, each 1 HP of damage costs 2 Kliks instead
const AIM_PITCH = -0.85;     // how steeply the camera looks down in the rocket aiming view
const AIM_CAM_EXTRA = 18;    // how much further back (and so higher) the camera goes while aiming
const DRONE_SLOW = 0.6;      // drones move at 60% speed while you aim
const TEST_KEY_ON = true;    // TEST ONLY: T gives +5000 Kliks. Set to false before release!

// Phones get a lighter version (until the CrazyGames SDK can tell us the device type)
function isMobileDevice() {
  const uad = navigator.userAgentData;
  if (uad && typeof uad.mobile === 'boolean') return uad.mobile;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
}
const QUALITY = isMobileDevice() ? 'low' : 'high';
const MAX_VISIBLE = QUALITY === 'low' ? 1500 : 3000; // most bots drawn on screen

let renderer, scene, camera, world, player, swarm, fx, enemies, healer, garden, creatures, tank, hammer;
let state = 'menu';       // 'menu' | 'play' | 'summary'
let phase = 'waves';      // during play: 'waves' | 'bloom' | 'garden' | 'final'
let paused = false;
let t = 0, menuT = 0;
let timeScale = 1, slowTimer = 0;
let finalTimer = 0, fireworkTimer = 0;
let hudTimer = 0;
let waveTotal = 1, waveKilled = 0;
let pickupStreak = 0, pickupTimer = 0;
let heartTimer = 0;
let pendingShape = -1;    // shape to switch to after the tank breaks apart
let camBase = 5.2;        // camera distance from swarm size
let droneSpeed = 1;       // smoothly drops to DRONE_SLOW while aiming
let wasHigh = false, savedPitch = 0, pitchReturn = 0; // camera tilt before / after the aiming view
const pendingLook = { dx: 0, dy: 0 };
const ZERO_LOOK = { dx: 0, dy: 0 };
const run = {};
const combo = { count: 0, timer: 0, mult: 1 };
const buffs = { overcharge: 0, magnet: 0 };
const hp = { value: HP_MAX, sinceHit: REGEN_DELAY, regen: false };

// ---------- Saving the garden checkpoint ----------
function loadSave() {
  try {
    const s = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
    return s && s.kliks > 0 ? s : null;
  } catch (e) { return null; }
}
function writeSave(kliks) {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify({ kliks: Math.floor(kliks), time: Date.now() })); } catch (e) { /* ignore */ }
}
function clearSave() {
  try { localStorage.removeItem(SAVE_KEY); } catch (e) { /* ignore */ }
}

// ---------- Events from the drones, drops and creatures ----------
const game = {
  magnet: 5,
  damageMult: 1,
  buffMult: 1,
  warm: 0, // Warm Heart shield (HP blocked before your health bar)

  onKill(name, x, y, z, big) {
    run.kills++;
    if (name !== 'golden') waveKilled++;
    combo.count++;
    combo.timer = 2.5;
    const m = Math.min(8, 1 + Math.floor(combo.count / 5));
    if (m > combo.mult) {
      sfx.combo(m);
      ui.pulseCombo();
      fx.pop('COMBO x' + m, x, y + 1.2, z, 'gold big');
    }
    combo.mult = m;
    run.bestCombo = Math.max(run.bestCombo, m);
    if (name === 'golden') fx.pop('GOLDEN!', x, y + 1, z, 'gold big');
    return combo.mult;
  },

  // lost = Kliks destroyed, hpDmg = HP damage before protection
  onPlayerHit(lost, hpDmg) {
    // Inside the tank: the tank takes the hit, not your HP
    if (tank.active) {
      const extra = swarm.removeRandom(Math.round((hpDmg || 0) * TANK_HIT_KLIKS));
      const total = (lost || 0) + extra;
      if (total > 0) {
        fx.shake(Math.min(0.4, 0.08 + total * 0.01));
        fx.pop('-' + total, player.pos.x, player.pos.y + 3.2, player.pos.z, 'bad');
      }
      return;
    }
    // A bigger swarm protects you more: up to half the HP damage blocked
    const protect = 1 - 0.5 * Math.min(1, swarm.count / 4000);
    let dmg = (hpDmg || 0) * protect;
    // Warm Heart soaks up damage first
    if (dmg > 0 && game.warm > 0) {
      const soak = Math.min(game.warm, dmg);
      game.warm -= soak;
      dmg -= soak;
      if (soak >= 1) fx.pop('♥-' + Math.round(soak), player.pos.x, player.pos.y + 2.3, player.pos.z, 'heal');
    }
    if (dmg > 0) {
      hp.value = Math.max(0, hp.value - dmg);
      hp.sinceHit = 0;
      player.hurtTimer = 0.2;
      ui.flashHealth();
      sfx.hurt();
    }
    if (lost > 0) {
      fx.shake(Math.min(0.5, 0.1 + lost * 0.02));
      fx.pop('-' + lost, player.pos.x, player.pos.y + 2.1, player.pos.z, 'bad');
      combo.count = Math.floor(combo.count * 0.5);
    } else if (dmg >= 1) {
      fx.shake(0.15);
    }
  },

  onBlock() {
    run.blocks++;
    if (run.blocks % 3 === 1) {
      const a = player.anchor, f = player.aimDir;
      fx.pop('BLOCK', a.x + f.x * 1.5, a.y + f.y * 1.5 + 0.4, a.z + f.z * 1.5, '');
    }
  },

  onNearMiss(x, y, z) {
    run.nearMisses++;
    swarm.add(5, x, y, z, 0.5);
    run.scrap += 5;
    fx.pop('NEAR MISS +5', x, y + 0.5, z, 'gold');
    sfx.nearMiss();
    timeScale = 0.35; // short slow-motion moment
    slowTimer = 0.35;
  },

  onPickup(value, golden, x, y, z) {
    // The drop already added `value`; add the extra so rewards are doubled
    const extra = value * (SCRAP_MULT - 1);
    if (extra > 0) swarm.add(extra, x, y, z, 0.3);
    const total = value * SCRAP_MULT;
    run.scrap += total;
    pickupStreak++;
    pickupTimer = 0.7;
    sfx.pickup(pickupStreak);
    if (golden) {
      run.golden++;
      sfx.golden();
      fx.pop('+' + total, x, y + 0.4, z, 'gold big');
      fx.burst(x, y, z, '#ffd84a', 14, 4);
    } else if (pickupStreak % 2 === 0) {
      fx.pop('+' + total, x, y + 0.3, z, '');
    }
  },

  onChest(x, y, z) {
    run.chests++;
    sfx.chest();
    fx.burst(x, y, z, '#ffd84a', 40, 7);
    fx.ring(x, 0.1, z, '#ffd84a', 4, 0.6);
    const r = Math.floor(Math.random() * 4);
    if (r === 0) {
      swarm.add(120, x, y, z, 1);
      run.scrap += 120;
      ui.banner('CHEST: +120 KLIKS!', false);
    } else if (r === 1) {
      buffs.overcharge = 10;
      ui.banner('CHEST: OVERCHARGE! Double damage', false);
    } else if (r === 2) {
      buffs.magnet = 15;
      ui.banner('CHEST: SUPER MAGNET!', false);
    } else {
      for (let i = 0; i < 6; i++) enemies.spawnDrop('gold', x, y + 0.5, z, 10, false);
      ui.banner('CHEST: GOLDEN JACKPOT!', false);
    }
  },

  onWaveStart(n, boss) {
    waveTotal = Math.max(1, enemies.queue.length);
    waveKilled = 0;
    if (boss) { ui.banner('WAVE ' + n + ': CRUSHER PRIME!', true, 2400); sfx.boss(); }
    else { ui.banner('WAVE ' + n, false); sfx.wave(); }
    const s = SHAPES.find((sh) => sh.unlockWave === n && n > 1 && !sh.special);
    if (s) {
      fx.pop('NEW SHAPE: ' + s.name + ' [' + s.key + ']', player.pos.x, player.pos.y + 2.6, player.pos.z, 'gold big');
      sfx.milestone();
    }
    if (run.tankReadyWave > 0 && n === run.tankReadyWave && !tank.active) {
      fx.pop('TANK READY AGAIN [6]', player.pos.x, player.pos.y + 3, player.pos.z, 'gold');
    }
  },

  onWaveClear(n, bonus) {
    const total = bonus * SCRAP_MULT;
    swarm.add(total, player.anchor.x, player.anchor.y, player.anchor.z, 1);
    run.wavesCleared = n;
    if (n > GARDEN_WAVE) game.warm = 0; // Warm Heart only lasts for the next wave
    if (n === GARDEN_WAVE && phase === 'waves') {
      beginBloom();
      return;
    }
    ui.banner('WAVE ' + n + ' CLEARED!  +' + total + ' KLIKS', false);
    sfx.milestone();
  },

  onRunWon() {
    run.won = true;
    beginFinalBloom();
  },

  banner(text, boss) {
    ui.banner(text, boss);
  },
};

// Hooks used by the garden creatures
const creatureHooks = {
  onCatch(x, y, z) {
    run.butterflies++;
    run.scrap += BUTTERFLY_SCRAP;
    swarm.add(BUTTERFLY_SCRAP, x, y, z, 0.4);
    fx.pop('+' + BUTTERFLY_SCRAP, x, y + 0.4, z, 'gold');
    if (creatures.caught >= creatures.total) {
      enemies.spawnDrop('chest', x, y + 0.5, z, 0, false);
      ui.banner('ALL BUTTERFLIES! GOLDEN CHEST!', false, 2200);
      sfx.milestone();
    }
  },
  onGift(x, y, z) {
    const r = Math.random();
    if (r < 0.05) enemies.spawnDrop('chest', x, y + 0.3, z, 0, false);
    else if (r < 0.2) enemies.spawnDrop('gold', x, y, z, 15, false);
    else enemies.spawnDrop('scrap', x, y, z, 8, false);
  },
};

// ---------- The Meteor Hammer ----------
// Pays 100 Kliks and builds the hammer. Returns true if it worked.
function tryStartHammer() {
  if (swarm.shapeIndex === HAMMER_INDEX && hammer.active) return true;
  const need = HAMMER_COST + KLIK_CORE; // your 20 core Kliks can't be spent
  if (swarm.count < need) {
    ui.banner('Hammer needs ' + need + ' Kliks (you have ' + swarm.count.toLocaleString() + ')', false, 1500);
    sfx.uiClick();
    return false;
  }
  swarm.removeRandom(HAMMER_COST, (x, y, z) => fx.burst(x, y, z, '#ff6b3d', 1, 2));
  swarm.setShape(HAMMER_INDEX);
  hammer.start(player, swarm);
  fx.pop('-' + HAMMER_COST, player.pos.x, player.pos.y + 2.4, player.pos.z, 'bad');
  ui.setShapes(HAMMER_INDEX, Math.max(1, enemies.wave));
  updateHUD();
  return true;
}

// Leaving the hammer: if you never slammed, the 100 Kliks fly back into your swarm
function leaveHammer() {
  if (!hammer.active) return;
  const bx = hammer.ballX, by = hammer.ballY, bz = hammer.ballZ;
  if (hammer.stop()) {
    swarm.add(HAMMER_COST, bx, by, bz, 0.8);
    fx.burst(bx, by, bz, '#5ae6ff', 20, 4);
    fx.pop('+' + HAMMER_COST + ' KLIKS BACK', player.pos.x, player.pos.y + 2.4, player.pos.z, 'gold');
    sfx.healDone();
  }
}

// ---------- The tank ----------
function tankStatus() {
  if (tank.active) return ['ACTIVE', true];
  const wait = run.tankReadyWave - enemies.wave;
  if (wait > 0) return ['IN ' + wait + (wait === 1 ? ' WAVE' : ' WAVES'), false];
  if (swarm.count < TANK_COST) return ['NEED ' + TANK_COST, false];
  return ['READY', true];
}

function tryBuildTank() {
  if (tank.active) return;
  const wait = run.tankReadyWave - enemies.wave;
  if (wait > 0) {
    ui.banner('Tank can be rebuilt in ' + wait + (wait === 1 ? ' wave' : ' waves'), false, 1500);
    sfx.uiClick();
    return;
  }
  // An unused hammer gives its 100 Kliks back, so count them too
  const refund = hammer.active && !hammer.used ? HAMMER_COST : 0;
  if (swarm.count + refund < TANK_COST) {
    ui.banner('Tank needs ' + TANK_COST.toLocaleString() + ' Kliks (you have ' + swarm.count.toLocaleString() + ')', false, 1500);
    sfx.uiClick();
    return;
  }
  leaveHammer();
  if (healer.active) run.kliksSpent -= healer.release(swarm, player);
  swarm.setShape(TANK_INDEX, true);
  tank.start(player);
  player.radius = 1.6; // the tank is wide
  run.tanks++;
  run.tankStartKliks = swarm.count;
  ui.setShapes(TANK_INDEX, Math.max(1, enemies.wave));
}

function onTankEnded() {
  player.radius = 0.45;
  const next = pendingShape >= 0 ? pendingShape : 0;
  pendingShape = -1;
  run.tankReadyWave = enemies.wave + TANK_WAIT_WAVES;
  if (next === HAMMER_INDEX) {
    if (!tryStartHammer()) swarm.setShape(0); // can't afford it: back to Cloud
  } else {
    swarm.setShape(next);
  }
  ui.setShapes(swarm.shapeIndex, Math.max(1, enemies.wave));
}

// ---------- The Bloom Garden ----------
function clearDrones() {
  for (const e of enemies.list) { e.alive = false; e.mesh.visible = false; if (e.bar) e.bar.g.visible = false; }
  for (const b of enemies.bolts) { b.alive = false; b.mesh.visible = false; }
  enemies.queue = [];
  enemies.goldenTimer = -1;
}

function beginBloom() {
  phase = 'bloom';
  clearDrones();
  timeScale = 0.4;
  slowTimer = 0.9;
  garden.startBloom(player.pos.x, player.pos.z, false);
  fx.ring(player.pos.x, 0.1, player.pos.z, '#6dff9a', 14, 1.2);
  fx.burst(player.pos.x, 1.5, player.pos.z, '#6dff9a', 80, 9);
  fx.shake(0.5);
  sfx.bloom();
  ui.banner('THE CITY BLOOMS', false, 3200);
}

function enterGarden(fromSave) {
  phase = 'garden';
  hp.value = HP_MAX;
  hp.sinceHit = REGEN_DELAY;
  game.warm = 0;
  run.gardenReached = true;
  if (!fromSave) {
    swarm.add(GARDEN_BONUS, player.anchor.x, player.anchor.y, player.anchor.z, 1.5);
    fx.pop('+' + GARDEN_BONUS + ' KLIKS', player.pos.x, player.pos.y + 2.4, player.pos.z, 'gold big');
    run.gardenKliks = swarm.count;
    writeSave(swarm.count);
    sfx.save();
  }
  creatures.spawn();
  sfx.startAmbient();
  ui.banner(fromSave ? 'BLOOM GARDEN' : 'BLOOM GARDEN · PROGRESS SAVED', false, 2800);
  updateHUD();
}

function leaveGarden() {
  phase = 'waves';
  garden.hide();
  creatures.hide();
  sfx.stopAmbient();
  ui.showPrompt(null);
  ui.showPetButton(false);
  enemies.waveActive = false;
  enemies.nextWaveTimer = 2.5;
  fx.ring(player.pos.x, 0.1, player.pos.z, '#5ae6ff', 8, 0.7);
  sfx.wave();
  ui.banner(game.warm > 0 ? 'BACK TO THE CITY · WARM HEART ♥' + Math.ceil(game.warm) : 'BACK TO THE CITY', false, 2200);
}

function beginFinalBloom() {
  phase = 'final';
  clearDrones();
  clearSave(); // the run is complete
  garden.startBloom(player.pos.x, player.pos.z, true);
  creatures.spawn();
  sfx.bloom();
  sfx.startAmbient();
  fx.ring(player.pos.x, 0.1, player.pos.z, '#6dff9a', 20, 1.4);
  fx.shake(0.6);
  ui.banner('PORT HALCYON BLOOMS!', false, 4000);
  finalTimer = 8;
  fireworkTimer = 1.5;
}

function updateGarden() {
  // Pet the nearest animal
  const c = creatures.nearestPettable(player.pos);
  ui.showPrompt(c ? (input.isTouch ? 'Tap PET' : 'Press E') + ' to pet the ' + c.label : null);
  ui.showPetButton(!!c && input.isTouch);
  if (input.interactQueued) {
    input.interactQueued = false;
    if (c) {
      creatures.pet(c, fx, player);
      game.warm = Math.min(WARM_MAX, game.warm + WARM_PER_PET);
      ui.banner('WARM HEART ♥' + Math.ceil(game.warm) + ' (shields your next wave)', false, 2000);
    }
  }

  // Save beacon
  if (garden.checkBeacon(player.pos)) {
    run.gardenKliks = swarm.count;
    writeSave(swarm.count);
    sfx.save();
    fx.ring(0, 0.1, -4, '#ff9ad6', 4, 0.7);
    ui.banner('PROGRESS SAVED · ' + swarm.count.toLocaleString() + ' KLIKS', false, 1800);
  }

  // Arches
  const arch = garden.checkArch(player.pos);
  if (arch === 'continue') leaveGarden();
  else if (arch === 'rest') endRun(false, 'rest');
}

function updateFireworks(dt) {
  fireworkTimer -= dt;
  if (fireworkTimer <= 0) {
    fireworkTimer = 0.35 + Math.random() * 0.4;
    const colors = ['#ff7eb6', '#ffd84a', '#5ae6ff', '#6dff9a', '#b48cff'];
    const x = player.pos.x + (Math.random() * 2 - 1) * 25;
    const z = player.pos.z + (Math.random() * 2 - 1) * 25;
    fx.burst(x, 14 + Math.random() * 8, z, colors[Math.floor(Math.random() * colors.length)], 45, 10);
    sfx.firework();
  }
}

// ---------- Healing ----------
function canHeal() {
  return state === 'play' && !tank.active && !healer.active && hp.value < HP_MAX - 0.5 && swarm.count - HEAL_KLIKS >= KLIK_CORE;
}

function startHeal() {
  const points = swarm.samplePoints(HEAL_KLIKS);
  swarm.removeRandom(HEAL_KLIKS);
  healer.start(points);
  run.kliksSpent += HEAL_KLIKS;
  swarm.ripple();
  updateHUD();
}

// ---------- Starting and ending a run ----------
function resetRun(e) {
  if (e && e.pointerType === 'touch') {
    input.isTouch = true;
    document.body.classList.add('touch');
  }
  initAudio();
  sfx.uiClick();
  sfx.stopAmbient();
  ui.showStart(false);
  ui.hideSummary();

  Object.assign(run, {
    time: 0, kills: 0, scrap: 0, bestCombo: 1, maxKliks: START_KLIKS, nearMisses: 0,
    golden: 0, chests: 0, blocks: 0, wavesCleared: 0, won: false, healed: 0, kliksSpent: 0,
    butterflies: 0, gardenReached: false, gardenKliks: 0, defeatKliks: 0,
    tanks: 0, tankReadyWave: 0, tankStartKliks: TANK_COST,
  });
  combo.count = 0; combo.timer = 0; combo.mult = 1;
  buffs.overcharge = 0; buffs.magnet = 0;
  game.magnet = 5; game.damageMult = 1; game.buffMult = 1; game.warm = 0;
  hp.value = HP_MAX; hp.sinceHit = REGEN_DELAY; hp.regen = false;
  timeScale = 1; slowTimer = 0; finalTimer = 0; t = 0; heartTimer = 0;
  waveTotal = 1; waveKilled = 0; pickupStreak = 0;
  pendingLook.dx = 0; pendingLook.dy = 0;
  pendingShape = -1;
  camBase = 5.2;
  droneSpeed = 1;
  wasHigh = false; pitchReturn = 0;
  phase = 'waves';

  player.reset();
  player.radius = 0.45;
  enemies.reset();
  fx.clear();
  healer.clear();
  tank.reset();
  hammer.reset();
  garden.hide();
  creatures.hide();

  state = 'play';
  input.enabled = true;
  input.strikeQueued = false;
  input.jumpQueued = false;
  input.healQueued = false;
  input.interactQueued = false;
  input.fireQueued = false;
  input.cancelQueued = false;
  input.shapeQueued = -1;
  ui.showHUD(true);
}

// A brand-new run from wave 1
function startRun(e) {
  resetRun(e);
  swarm.reset(START_KLIKS, player.pos.x, 1.25, player.pos.z);
  ui.setShapes(0, 1);
  updateHUD();
  requestLock();
}

// Start in the garden with a given number of Kliks
function startFromGarden(e, kliks, floorKliks) {
  resetRun(e);
  swarm.reset(kliks, player.pos.x, 1.25, player.pos.z);
  swarm.newTier = -1;
  camBase = 5.2 + swarm.tier * 1.1;
  run.maxKliks = swarm.count;
  run.gardenKliks = floorKliks;
  run.wavesCleared = GARDEN_WAVE;
  enemies.wave = GARDEN_WAVE;
  garden.showInstant();
  enterGarden(true);
  requestLock();
}

// Start screen: "Continue from Garden"
function continueFromSave(e) {
  const s = loadSave();
  if (!s) { startRun(e); return; }
  startFromGarden(e, s.kliks, s.kliks);
}

// Summary: "Return to the Garden" — keep 75% of your Kliks, but never less than you had at the garden
function returnToGarden(e) {
  const s = loadSave();
  if (!s) { startRun(e); return; }
  const kliks = Math.max(s.kliks, Math.floor(run.defeatKliks * 0.75));
  startFromGarden(e, kliks, s.kliks);
}

function endRun(won, mode) {
  if (state !== 'play') return;
  state = 'summary';
  input.enabled = false;
  input.strikeHeld = false;
  releaseLock();
  healer.clear();
  tank.reset();
  hammer.reset();
  sfx.stopAmbient();
  run.defeatKliks = swarm.count;
  const resting = mode === 'rest';
  if (resting) writeSave(swarm.count); // save & quit keeps your swarm
  if (won || resting) sfx.win(); else sfx.lose();

  let bank = run.scrap, best = enemies.wave;
  try {
    bank = Number(localStorage.getItem('swarm3d_bank') || 0) + run.scrap;
    localStorage.setItem('swarm3d_bank', String(bank));
    best = Math.max(Number(localStorage.getItem('swarm3d_best_wave') || 0), enemies.wave);
    localStorage.setItem('swarm3d_best_wave', String(best));
  } catch (err) { /* storage blocked: ignore */ }

  let title = won ? 'Port Halcyon has bloomed!' : 'Swarm scattered';
  if (resting) title = 'Rested in the Garden';

  ui.showHUD(false);
  ui.showLockHint(false);
  ui.showSummary({
    title,
    won,
    wavesCleared: won ? TOTAL_WAVES : Math.max(0, run.wavesCleared || enemies.wave - 1),
    totalWaves: TOTAL_WAVES,
    time: run.time, kills: run.kills, bestCombo: run.bestCombo, maxKliks: run.maxKliks,
    nearMisses: run.nearMisses, golden: run.golden, chests: run.chests,
    healed: run.healed, kliksSpent: run.kliksSpent, butterflies: run.butterflies, tanks: run.tanks,
    scrap: run.scrap, bank, bestWave: best,
    canReturn: !won && run.gardenReached && !!loadSave(),
  }, startRun, returnToGarden);
}

function trySelectShape(i) {
  const s = SHAPES[i];
  if (!s) return;
  if (i === TANK_INDEX) { tryBuildTank(); return; }
  const unlocked = Math.max(1, enemies.wave);
  if (s.unlockWave > unlocked) {
    ui.banner(s.name + ' unlocks on wave ' + s.unlockWave, false, 1200);
    sfx.uiClick();
    return;
  }
  // Switching shape while in the tank breaks it apart early
  if (tank.active) {
    if (tank.state !== 'break') { pendingShape = i; tank.breakApart('early'); }
    else pendingShape = i;
    return;
  }
  if (i === HAMMER_INDEX) { tryStartHammer(); return; }
  if (i === swarm.shapeIndex) return;
  leaveHammer(); // refunds the hammer's 100 Kliks if you never slammed
  if (swarm.setShape(i)) ui.setShapes(i, unlocked);
}

// ---------- On-screen info ----------
function updateHUD() {
  const unlocked = Math.max(1, enemies.wave);
  ui.setStats(swarm.count, enemies.wave, TOTAL_WAVES, run.scrap, run.time);
  ui.setShapes(swarm.shapeIndex, unlocked);
  ui.setCombo(combo.mult, combo.count > 0 ? combo.timer / 2.5 : 0);
  ui.setHealth(hp.value, HP_MAX, hp.regen || healer.active, game.warm);
  ui.setHeal(canHeal(), healer.active);

  // Tank bar, tank button and the rocket aiming panel
  const [status, ready] = tankStatus();
  ui.setTankButton(status, ready);
  const tankFrac = (swarm.count - TANK_END) / Math.max(1, run.tankStartKliks - TANK_END);
  ui.setTankBar(tank.active, swarm.count, tankFrac, tank.rocketLabel);
  ui.showAim(tank.aiming, tank.aimDist, input.isTouch);

  // Always show a close next goal
  if (phase === 'garden') {
    ui.setGoal('Butterflies ' + creatures.caught + '/' + creatures.total + ' · catch them all for a golden chest', creatures.caught / creatures.total);
    return;
  }
  if (phase === 'bloom' || phase === 'final') {
    ui.setGoal(phase === 'final' ? 'Port Halcyon has bloomed!' : 'The city is blooming…', garden.bloomR / 105);
    return;
  }
  const nextShape = SHAPES.find((s) => s.unlockWave > unlocked && !s.special);
  if (nextShape) {
    const frac = enemies.wave === 0 ? 0 : enemies.waveActive ? waveKilled / waveTotal : 1;
    ui.setGoal('Next shape: ' + nextShape.name + ' (clear wave ' + (nextShape.unlockWave - 1) + ')', frac);
  } else if (!tank.active && swarm.count < TANK_COST && run.tankReadyWave <= enemies.wave) {
    ui.setGoal('Tank unlocks at ' + TANK_COST.toLocaleString() + ' Kliks [6]', swarm.count / TANK_COST);
  } else if (enemies.wave < GARDEN_WAVE) {
    ui.setGoal('Beat Crusher Prime on wave ' + GARDEN_WAVE + ' to bloom the garden', enemies.wave / GARDEN_WAVE);
  } else {
    ui.setGoal('Clear all ' + TOTAL_WAVES + ' waves', enemies.wave / TOTAL_WAVES);
  }
}

// ---------- One fixed physics step ----------
function step(dt) {
  if (state !== 'play') return;
  t += dt;
  run.time += dt;

  if (input.shapeQueued >= 0) {
    const i = input.shapeQueued;
    input.shapeQueued = -1;
    trySelectShape(i);
  }

  if (tank.active) {
    // STRIKE builds a rocket, then opens / closes the aiming view. R (or FIRE) launches. Right-click cancels.
    if (input.strikeQueued) tank.onStrike(swarm);
    if (input.cancelQueued) tank.cancelAim();
    if (input.fireQueued) tank.launch();
    input.jumpQueued = false; // tanks can't jump
    input.healQueued = false;
  } else if (hammer.active) {
    // Meteor Hammer: hold STRIKE to swing and charge, release to slam
    hammer.control(input.strikeHeld, input.strikeQueued, player);
  } else {
    if (input.strikeQueued) swarm.tryStrike();
    else if (input.strikeHeld) swarm.tryStrike(); // hold to keep striking
  }
  input.strikeQueued = false;
  input.cancelQueued = false;
  input.fireQueued = false;

  if (input.healQueued) {
    input.healQueued = false;
    if (canHeal()) startHeal();
    else if (!healer.active) sfx.uiClick();
  }

  // Rocket aiming view: camera goes up and back, WASD moves the red ring, the tank stays still,
  // and the mouse only turns the view left / right.
  const high = tank.active && tank.highView;
  const mx = input.moveX, my = input.moveY;
  if (tank.aiming) tank.moveAim(mx, my, player.yaw, dt);
  if (high && !wasHigh) savedPitch = player.pitch;
  if (!high && wasHigh) pitchReturn = 0.5;
  wasHigh = high;
  if (high) { input.moveX = 0; input.moveY = 0; pendingLook.dy = 0; }

  player.speedMult = tank.active ? 0.8 : swarm.shape.moveSpeed * hammer.speedFactor;
  player.camDistTarget = camBase + (tank.active ? (high ? AIM_CAM_EXTRA : 4.5) : 0) + hammer.camExtra;
  player.update(dt, input, pendingLook);
  input.moveX = mx; input.moveY = my;
  pendingLook.dx = 0;
  pendingLook.dy = 0;

  // Tilt the camera down while aiming, then back to where it was
  if (high) {
    player.pitch += (AIM_PITCH - player.pitch) * Math.min(1, dt * 6);
  } else if (pitchReturn > 0) {
    pitchReturn -= dt;
    player.pitch += (savedPitch - player.pitch) * Math.min(1, dt * 8);
  }

  // Damage grows with your real Klik count (bots on screen are capped)
  game.buffMult = buffs.overcharge > 0 ? 2 : 1;
  game.damageMult = game.buffMult * swarm.weight;

  if (tank.update(dt, t, player, swarm, enemies, game)) onTankEnded();
  hammer.update(dt, t, player, swarm, enemies, game);
  swarm.update(dt, t, player);
  swarm.buildGrid();

  // Drones slow down a little while you aim a rocket
  droneSpeed += ((tank.aiming ? DRONE_SLOW : 1) - droneSpeed) * Math.min(1, dt * 5);

  // What happens depends on where you are
  if (phase === 'waves') {
    enemies.update(dt * droneSpeed, t, game, camera);
    input.interactQueued = false;
  } else {
    enemies.updateDrops(dt, game);
    garden.update(dt, t, player);
    creatures.update(dt, t, player, swarm, fx, creatureHooks);
    if (phase === 'bloom' && garden.done) enterGarden(false);
    else if (phase === 'garden') updateGarden();
    else if (phase === 'final') {
      updateFireworks(dt);
      finalTimer -= dt;
      if (finalTimer <= 0) { endRun(true); return; }
    }
  }

  // Heal: HP rises as each hovering Klik is absorbed
  const gained = healer.update(dt, player);
  if (gained > 0) {
    hp.value = Math.min(HP_MAX, hp.value + gained);
    run.healed += gained;
  }
  if (healer.active && hp.value >= HP_MAX) {
    run.kliksSpent -= healer.release(swarm, player); // leftovers go back to the swarm
  }

  // Slow regen after 10 seconds without being hit
  hp.sinceHit += dt;
  hp.regen = hp.sinceHit >= REGEN_DELAY && hp.value < HP_MAX && hp.value > 0;
  if (hp.regen) {
    const add = Math.min(REGEN_RATE * dt, HP_MAX - hp.value);
    hp.value += add;
    run.healed += add;
  }

  // Heartbeat when health is low (faster as it gets lower)
  if (hp.value > 0 && hp.value < LOW_HP) {
    heartTimer -= dt;
    if (heartTimer <= 0) { sfx.heartbeat(); heartTimer = 0.55 + (hp.value / LOW_HP) * 0.5; }
  } else {
    heartTimer = 0;
  }

  fx.update(dt);
  world.update(dt, t, player.pos);

  // Timers
  if (combo.timer > 0) { combo.timer -= dt; if (combo.timer <= 0) { combo.count = 0; combo.mult = 1; } }
  if (pickupTimer > 0) { pickupTimer -= dt; if (pickupTimer <= 0) pickupStreak = 0; }
  if (buffs.overcharge > 0) buffs.overcharge -= dt;
  if (buffs.magnet > 0) buffs.magnet -= dt;
  game.magnet = buffs.magnet > 0 ? 14 : 5;
  run.maxKliks = Math.max(run.maxKliks, swarm.count);

  // Milestones: the swarm surges bigger
  if (swarm.newTier > 0) {
    const tier = swarm.newTier;
    swarm.newTier = -1;
    ui.banner(['', 'SWARM SURGE!', 'MEGA SWARM!', 'MAXIMUM SWARM!'][tier], false, 2000);
    sfx.milestone();
    fx.ring(player.pos.x, 0.1, player.pos.z, '#5ae6ff', 10, 0.8);
    fx.burst(player.anchor.x, player.anchor.y, player.anchor.z, '#5ae6ff', 60, 8);
    fx.shake(0.4);
    camBase = 5.2 + tier * 1.1; // camera pulls back to show the bigger swarm
  }

  hudTimer -= dt;
  if (hudTimer <= 0) { hudTimer = 0.1; updateHUD(); }

  if (state === 'play' && hp.value <= 0) {
    fx.burst(player.pos.x, player.pos.y + 1, player.pos.z, '#ff4d5e', 60, 8);
    endRun(false);
  }
}

// Start screen: the camera slowly circles the idle swarm
function menuUpdate(dt) {
  menuT += dt;
  player.yaw = menuT * 0.15;
  player.pitch = -0.25;
  player.update(dt, input, ZERO_LOOK);
  swarm.update(dt, menuT, player);
  world.update(dt, menuT, player.pos);
  fx.update(dt);
}

// ---------- Main loop ----------
let last = performance.now();
let acc = 0;

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;

  if (state === 'play') {
    paused = !input.locked && !input.isTouch;
    ui.showLockHint(paused, 'Paused · Click to control the swarm');
    if (!paused) {
      updateInput();
      const look = consumeLook();
      pendingLook.dx += look.dx;
      pendingLook.dy += look.dy;
      if (!fx.frozen(dt)) {
        if (slowTimer > 0) { slowTimer -= dt; if (slowTimer <= 0) timeScale = 1; }
        acc += dt * timeScale;
        let steps = 0;
        while (acc >= STEP && steps < 5) { step(STEP); acc -= STEP; steps++; }
        if (steps >= 5) acc = 0;
      }
    } else {
      consumeLook();
    }
  } else if (state === 'menu') {
    menuUpdate(dt);
  } else {
    fx.update(dt);
    world.update(dt, t, player.pos);
  }

  player.updateCamera(camera, dt, fx.getShake());
  if (tank.hidesPlayer) player.group.visible = false; // you ride inside the tank
  renderer.render(scene, camera);
}

function onResize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}

// ---------- Start up ----------
function init() {
  const canvas = document.getElementById('game');
  renderer = new THREE.WebGLRenderer({ canvas, antialias: QUALITY === 'high', powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, QUALITY === 'high' ? 2 : 1.5));
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.1, 400);

  world = createWorld(scene, QUALITY);
  player = new Player(scene, world);
  swarm = new Swarm(scene, MAX_VISIBLE, MAX_KLIKS);
  fx = new FX(scene, camera, QUALITY);
  enemies = new EnemyManager(scene, world, fx, swarm, player);
  healer = new Healer(scene, fx);
  garden = new Garden(scene, world, QUALITY);
  creatures = new Creatures(scene, QUALITY);
  tank = new Tank(scene, fx, QUALITY, MAX_VISIBLE, (text) => ui.banner(text, false, 1800));
  swarm.tank = tank;
  hammer = new Hammer(scene, fx);
  swarm.ctx.hammer = hammer; // shapes.js reads the ball's position from here

  ui.initUI((i) => { if (state === 'play') input.shapeQueued = i; });
  ui.setTitle(GAME_NAME);
  initInput(canvas, () => {});

  // TEST ONLY: press T during a run for +5000 Kliks (turn off with TEST_KEY_ON = false)
  window.addEventListener('keydown', (e) => {
    if (!TEST_KEY_ON || e.code !== 'KeyT' || e.repeat || state !== 'play') return;
    const added = swarm.add(5000, player.anchor.x, player.anchor.y, player.anchor.z, 2);
    ui.banner('TEST: +' + added.toLocaleString() + ' KLIKS', false, 1200);
  });

  Object.assign(run, { time: 0, scrap: 0, healed: 0, kliksSpent: 0, butterflies: 0, tanks: 0, tankReadyWave: 0, tankStartKliks: TANK_COST });
  player.camDistTarget = 7;
  swarm.reset(START_KLIKS, player.pos.x, 1.25, player.pos.z);

  window.addEventListener('resize', onResize);
  onResize();
  document.addEventListener('visibilitychange', () => { last = performance.now(); acc = 0; });

  ui.setPlayReady(startRun);
  ui.setContinue(!!loadSave(), continueFromSave);
  requestAnimationFrame(frame);
}

try {
  init();
} catch (err) {
  console.error(err);
  ui.setPlayError('ERROR: press F12');
}