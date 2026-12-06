// hammer.js — the Meteor Hammer: a spiked Klik ball on a Klik chain. Hold STRIKE to swing and charge, release to slam.

import * as THREE from 'three';
import { sfx } from './audio.js';
import { BOUNDS } from './world.js';

export const HAMMER_COST = 100;   // Kliks spent each time you switch to the hammer (refunded if you never slam)
const CHARGE_T = 1.5;             // seconds to reach full charge
const PERFECT_WIN = 0.15;         // release this soon after full charge for a PERFECT slam
const PERFECT_MULT = 1.5;
const DMG_MIN = 30;               // quick tap
const DMG_MAX = 150;              // full charge (both get multiplied by swarm weight and buffs)
const BLAST_MIN = 2.5;            // blast radius in metres (tap)
const BLAST_MAX = 7;              // blast radius in metres (full charge)
const DIST_MIN = 5;               // how far in front of you the slam lands (tap)
const DIST_MAX = 10;              // ... and at full charge
const CHARGE_SLOW = 0.7;          // you move at 70% speed while charging
const STUN_T = 0.5;               // drones hit by the slam can't attack for this long
const LAND_HOLD = 0.12;           // the ball rests on the ground this long after the slam
const RETURN_T = 0.6;             // then it flies back to you
const SWING_MIN = 3;              // swing speed (radians per second) when the charge starts
const SWING_MAX = 9;              // swing speed at full charge

const CYAN = new THREE.Color('#5ae6ff');
const WHITE = new THREE.Color('#ffffff');
const ORANGE = new THREE.Color('#ff9a3c');
const GOLD = new THREE.Color('#ffd84a');
const STAGE_HEX = ['#5ae6ff', '#ffffff', '#ff9a3c'];

function stageOf(c) {
  return c >= 1 ? 2 : c >= 0.5 ? 1 : 0;
}

export class Hammer {
  constructor(scene, fx) {
    this.fx = fx;
    this.state = 'off'; // 'off' | 'idle' | 'charge' | 'fly' | 'land' | 'return'
    this.used = false;  // true once you've slammed (then the 100 Kliks are not refunded)
    this.stT = 0;
    this.chargeT = 0;
    this.charge = 0;    // 0 → 1
    this.stage = 0;     // 0 cyan, 1 white, 2 orange (full)
    this.swingA = 0;
    this.slamCharge = 0;
    this.slamPerfect = false;
    this.flyT = 0.3;
    this.arcH = 2;
    this.flash = 0;
    this.camExtra = 0;  // main.js pulls the camera back by this much

    // Read by shapes.js to place every Klik
    this.ballX = 0; this.ballY = 1; this.ballZ = 0;
    this.ballR = 0.5;
    this.spin = 0;
    this.sag = 0.2;

    this.ix = 0; this.iy = 0; this.iz = 0;       // resting spot
    this.fromX = 0; this.fromY = 0; this.fromZ = 0;
    this.target = new THREE.Vector3();

    // Landing ring on the ground
    this.markMat = new THREE.MeshBasicMaterial({ color: '#5ae6ff', transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide });
    this.marker = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 48), this.markMat);
    ring.rotation.x = -Math.PI / 2;
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.05, 16), this.markMat);
    dot.rotation.x = -Math.PI / 2;
    this.marker.add(ring, dot);
    this.marker.visible = false;
    scene.add(this.marker);

    // Glowing core inside the ball (cyan → white → orange while charging)
    this.coreMat = new THREE.MeshBasicMaterial({ color: '#5ae6ff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
    this.core = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), this.coreMat);
    this.core.visible = false;
    scene.add(this.core);

    this.light = new THREE.PointLight('#5ae6ff', 0, 9, 2);
    scene.add(this.light);

    this._col = new THREE.Color();
  }

  get active() { return this.state !== 'off'; }
  get charging() { return this.state === 'charge'; }
  get speedFactor() { return this.state === 'charge' ? CHARGE_SLOW : 1; }

  // Ball size grows with your real Klik count
  baseRadius(swarm) {
    const root = Math.sqrt(Math.max(swarm.n, swarm.count));
    return 0.3 + 0.011 * root;
  }

  // Where the ball rests: beside your right hand, a little in front
  idleSpot(player, t, R) {
    const f = player.forward, r = player.right;
    this.ix = player.pos.x + r.x * 1.1 + f.x * 0.8;
    this.iy = player.pos.y + 0.9 + R * 0.5 + Math.sin(t * 2) * 0.08;
    this.iz = player.pos.z + r.z * 1.1 + f.z * 0.8;
  }

  // Called by main.js after paying the 100 Kliks
  start(player, swarm) {
    this.state = 'idle';
    this.used = false;
    this.stT = 0; this.chargeT = 0; this.charge = 0; this.stage = 0;
    this.flash = 0; this.camExtra = 0;
    this.ballR = this.baseRadius(swarm);
    this.idleSpot(player, 0, this.ballR);
    this.ballX = this.ix; this.ballY = this.iy; this.ballZ = this.iz;
  }

  // Leaving the hammer. Returns true if the 100 Kliks should be refunded (you never slammed).
  stop() {
    const refund = this.state !== 'off' && !this.used;
    this.reset();
    return refund;
  }

  reset() {
    this.state = 'off';
    this.used = false;
    this.camExtra = 0;
    this.flash = 0;
    this.marker.visible = false;
    this.core.visible = false;
    this.light.intensity = 0;
  }

  // held = STRIKE is held down, queued = STRIKE was pressed this step
  control(held, queued, player) {
    if (this.state === 'idle' && (held || queued)) this.beginCharge(player);
    if (this.state === 'charge' && !held) this.release(player);
  }

  beginCharge(player) {
    this.state = 'charge';
    this.chargeT = 0;
    this.charge = 0;
    this.stage = 0;
    this.swingA = Math.atan2(this.ballZ - player.pos.z, this.ballX - player.pos.x);
    this.aimTarget(player, 0);
    sfx.healStart(); // rising hum while you charge
  }

  release(player) {
    this.aimTarget(player, this.charge);
    this.slamCharge = this.charge;
    this.slamPerfect = this.chargeT >= CHARGE_T && this.chargeT <= CHARGE_T + PERFECT_WIN;
    this.fromX = this.ballX; this.fromY = this.ballY; this.fromZ = this.ballZ;
    this.state = 'fly';
    this.stT = 0;
    this.flyT = 0.28 + 0.14 * this.charge;
    this.arcH = 2 + 3 * this.charge;
    sfx.strike();
  }

  // The slam lands in front of you, in the direction the camera faces
  aimTarget(player, c) {
    const d = DIST_MIN + (DIST_MAX - DIST_MIN) * c;
    const lim = BOUNDS - 1;
    const x = Math.max(-lim, Math.min(lim, player.pos.x + player.forward.x * d));
    const z = Math.max(-lim, Math.min(lim, player.pos.z + player.forward.z * d));
    this.target.set(x, 0.06, z);
  }

  // Colour for a charge level: cyan → white → orange
  stageColor(c) {
    if (c < 0.5) return this._col.lerpColors(CYAN, WHITE, c / 0.5);
    return this._col.lerpColors(WHITE, ORANGE, Math.min(1, (c - 0.5) / 0.5));
  }

  onStage(stage) {
    const x = this.ballX, y = this.ballY, z = this.ballZ;
    if (stage === 1) {
      sfx.combo(4);
      this.fx.burst(x, y, z, '#ffffff', 14, 4);
    } else {
      sfx.combo(9);
      this.fx.burst(x, y, z, '#ff9a3c', 24, 5);
      this.fx.shake(0.12);
      this.fx.pop('RELEASE!', x, y + this.ballR + 0.6, z, 'gold big');
    }
  }

  update(dt, t, player, swarm, enemies, game) {
    if (this.state === 'off') return;
    const baseR = this.baseRadius(swarm);
    this.idleSpot(player, t, baseR);
    if (this.flash > 0) this.flash = Math.max(0, this.flash - dt * 3);

    if (this.state === 'idle') {
      const k = Math.min(1, dt * 12);
      this.ballX += (this.ix - this.ballX) * k;
      this.ballY += (this.iy - this.ballY) * k;
      this.ballZ += (this.iz - this.ballZ) * k;
      this.ballR = baseR;
      this.spin += dt * 1.5;
      this.sag = 0.25;
      this.camExtra = 0;
    } else if (this.state === 'charge') {
      this.chargeT += dt;
      this.charge = Math.min(1, this.chargeT / CHARGE_T);
      const stage = stageOf(this.charge);
      if (stage > this.stage) { this.stage = stage; this.onStage(stage); }
      // Swing around you at waist height, faster and faster
      this.swingA += (SWING_MIN + (SWING_MAX - SWING_MIN) * this.charge) * dt;
      this.ballR = baseR * (1 + 0.2 * this.charge);
      const rad = 1.6 + baseR;
      this.ballX = player.pos.x + Math.cos(this.swingA) * rad;
      this.ballY = Math.max(this.ballR * 0.8, player.pos.y + 0.9 + Math.sin(this.swingA) * 0.45);
      this.ballZ = player.pos.z + Math.sin(this.swingA) * rad;
      this.spin += dt * (4 + 8 * this.charge);
      this.sag = 0.03;
      this.aimTarget(player, this.charge);
      this.camExtra = this.charge * 1.2;
      if (stage === 2 && Math.random() < 0.5) this.fx.burst(this.ballX, this.ballY, this.ballZ, '#ff9a3c', 1, 2);
    } else if (this.state === 'fly') {
      this.stT += dt;
      const k = Math.min(1, this.stT / this.flyT);
      const endY = this.ballR * 0.6;
      this.ballX = this.fromX + (this.target.x - this.fromX) * k;
      this.ballY = this.fromY + (endY - this.fromY) * k + this.arcH * 4 * k * (1 - k);
      this.ballZ = this.fromZ + (this.target.z - this.fromZ) * k;
      this.spin += dt * 14;
      this.sag = 0.02;
      this.camExtra = this.slamCharge * 1.2;
      this.fx.burst(this.ballX, this.ballY, this.ballZ, STAGE_HEX[stageOf(this.slamCharge)], 1, 1.5);
      if (k >= 1) {
        this.impact(enemies, game);
        this.state = 'land';
        this.stT = 0;
      }
    } else if (this.state === 'land') {
      this.stT += dt;
      this.sag = 0.02;
      if (this.stT >= LAND_HOLD) {
        this.state = 'return';
        this.stT = 0;
        this.fromX = this.ballX; this.fromY = this.ballY; this.fromZ = this.ballZ;
      }
    } else if (this.state === 'return') {
      this.stT += dt;
      const k = Math.min(1, this.stT / RETURN_T);
      const e = k * k * (3 - 2 * k);
      this.ballX = this.fromX + (this.ix - this.fromX) * e;
      this.ballY = this.fromY + (this.iy - this.fromY) * e + Math.sin(Math.PI * k) * 1.5;
      this.ballZ = this.fromZ + (this.iz - this.fromZ) * e;
      this.ballR += (baseR - this.ballR) * Math.min(1, dt * 6);
      this.spin += dt * 6;
      this.sag = 0.12;
      this.camExtra = this.slamCharge * 1.2 * (1 - k);
      if (k >= 1) { this.state = 'idle'; this.camExtra = 0; }
    }

    this.drawMarker(t);
    this.drawCore(t);
  }

  // ---------- The slam ----------
  impact(enemies, game) {
    const c = this.slamCharge;
    const perfect = this.slamPerfect;
    const R = BLAST_MIN + (BLAST_MAX - BLAST_MIN) * c;
    const base = (DMG_MIN + (DMG_MAX - DMG_MIN) * c) * (perfect ? PERFECT_MULT : 1);
    const mult = game.damageMult || 1;
    const x = this.target.x, z = this.target.z;

    for (const e of enemies.list) {
      if (!e.alive) continue;
      const dx = e.pos.x - x, dz = e.pos.z - z;
      const d = Math.hypot(dx, dz) || 0.001;
      if (d > R + e.type.r || e.pos.y > 5) continue;
      const dmg = Math.round(base * (1 - 0.4 * Math.min(1, d / R)) * mult);
      e.hp -= dmg;
      e.flash = 0.12;
      // Knocked outward
      const push = (8 + 10 * c) / e.type.mass;
      e.vel.x += (dx / d) * push;
      e.vel.z += (dz / d) * push;
      // Stunned: can't bite, shoot or start a slam for a moment
      e.windup = -1;
      e.biteCd = Math.max(e.biteCd || 0, STUN_T);
      if (e.type.shoots) e.fireTimer = Math.max(e.fireTimer, STUN_T);
      if (e.type.boss && e.slamPhase === 0) e.slamTimer = Math.max(e.slamTimer, STUN_T);
      this.fx.pop(String(dmg), e.pos.x, e.pos.y + e.type.r + 0.6, e.pos.z, 'big');
      if (e.hp <= 0) enemies.kill(e, game);
    }

    const col = perfect ? '#ffd84a' : STAGE_HEX[stageOf(c)];
    this.fx.ring(x, 0.1, z, col, R * 1.6, 0.5);
    this.fx.ring(x, 0.1, z, '#ffffff', R * 0.9, 0.3);
    this.fx.burst(x, 0.4, z, '#9aa0aa', Math.round(30 + 30 * c), 4 + 3 * c); // dust
    this.fx.burst(x, 0.5, z, col, Math.round(30 + 30 * c), 6 + 5 * c);      // sparks
    this.fx.burst(x, 0.5, z, '#ffffff', 16, 7);
    this.fx.shake(0.25 + 0.4 * c + (perfect ? 0.15 : 0));
    this.fx.hitStop(0.04 + 0.05 * c + (perfect ? 0.04 : 0));
    sfx.smash(true);
    if (perfect) {
      this.fx.pop('PERFECT!', x, 2.6, z, 'gold big');
      sfx.golden();
    }
    this.flash = 1;
    this.used = true;
  }

  // ---------- Visuals ----------
  drawMarker(t) {
    const show = this.state === 'charge' || this.state === 'fly';
    this.marker.visible = show;
    if (!show) return;
    const c = this.state === 'charge' ? this.charge : this.slamCharge;
    const R = BLAST_MIN + (BLAST_MAX - BLAST_MIN) * c;
    this.marker.position.copy(this.target);
    this.marker.scale.setScalar(R * (0.96 + 0.04 * Math.sin(t * 10)));
    // Gold during the PERFECT window, so you know when to let go
    const inPerfect = this.state === 'charge' && this.chargeT >= CHARGE_T && this.chargeT <= CHARGE_T + PERFECT_WIN;
    if (inPerfect) {
      this.markMat.color.copy(GOLD);
      this.markMat.opacity = 1;
    } else {
      this.markMat.color.copy(this.stageColor(c));
      this.markMat.opacity = 0.55 + 0.25 * Math.sin(t * 8);
    }
  }

  drawCore(t) {
    const c = this.state === 'charge' ? this.charge
      : (this.state === 'fly' || this.state === 'land') ? this.slamCharge : 0;
    const col = this.stageColor(c);
    this.core.visible = true;
    this.core.position.set(this.ballX, this.ballY, this.ballZ);
    this.core.scale.setScalar(this.ballR * (0.7 + 0.05 * Math.sin(t * 12)));
    this.coreMat.color.copy(col);
    this.coreMat.opacity = Math.min(1, 0.15 + 0.5 * c + this.flash * 0.5);
    this.light.color.copy(col);
    this.light.position.set(this.ballX, this.ballY, this.ballZ);
    this.light.intensity = 3 + 14 * c + 30 * this.flash;
  }
}