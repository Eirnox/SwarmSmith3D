// tank.js — the Klik hover tank: model, layer-by-layer build, rocket launcher aimed from a high view, auto turrets and break-apart.

import * as THREE from 'three';
import { sfx } from './audio.js';
import { BOUNDS } from './world.js';

export const TANK_COST = 5000;   // Kliks needed to build
export const TANK_END = 2500;    // the tank breaks apart at this many Kliks
export const ROCKET_COST = 100;
export const ROCKET_CD = 15;     // seconds between rockets (starts at launch)

const ROCKET_DMG = 400;
const ROCKET_R = 4;              // blast radius in metres
const ROCKET_RANGE = 45;         // furthest landing point
const ROCKET_MIN = 6;            // closest landing point
const ROCKET_BUILD = 1.0;        // seconds to build a rocket
const ROCKET_PTS = 40;           // bots that make up the rocket
const GRAVITY = 20;
const AIM_SPEED = 18;            // how fast WASD moves the target ring (metres per second)
const AIM_START = 15;            // the ring starts this far in front of the tank
const ARC_DOTS = 28;             // dots in the red flight-path preview
const VIEW_HOLD = 1.0;           // the high view stays this long after the explosion
const TURRET_RANGE = 18;
const TURRET_RATE = 1.0;         // 1 shot per second (1 Klik per second)
const TURRET_DMG = 12;
const LIFT_T = 0.6;              // Kliks swirl around you first
const BUILD_T = 3.0;             // then the tank builds from the bottom up
const BREAK_T = 1.0;
const HULL_R = 2.8;              // drones closer than this touch the hull
const GOLDEN = 2.399963;
const CONTACT = { sweeper: 6, zapper: 3, crusher: 20, prime: 40, golden: 0 }; // Kliks per second drained by touching drones

const BODY = 0, TURRET = 1, LEFT = 2, RIGHT = 3;
const PIVOT_X = [0, 0, -1.1, 1.1];
const PIVOT_Z = [0, 0.1, -0.3, -0.3];
const BARREL_TIP = [0, 1.95, -3.1];
const SIDE_TIP = [null, null, [-1.1, 1.9, -1.45], [1.1, 1.9, -1.45]];
const SILVER = [0.8, 0.85, 0.92];
const RED = [1.0, 0.08, 0.06];

function rng(seed) {
  return function () {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function lerpAngle(a, b, k) {
  let d = b - a;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  return a + d * k;
}

// ---------- The tank model as a list of points (one point = one bot) ----------
function buildTemplate(T) {
  const rand = rng(77);
  const pts = [];
  const add = (x, y, z, part, glow) => pts.push([x, y, z, part, glow ? 1 : 0]);
  const N = (frac) => Math.max(4, Math.round(frac * T));

  function box(cx, cy, cz, w, h, d, frac, part, glow) {
    const n = N(frac);
    const a = [w * h, w * h, w * d, w * d, h * d, h * d];
    const sum = a[0] + a[1] + a[2] + a[3] + a[4] + a[5];
    for (let i = 0; i < n; i++) {
      let r = rand() * sum, f = 0;
      while (f < 5 && r > a[f]) { r -= a[f]; f++; }
      const u = rand() - 0.5, v = rand() - 0.5;
      let x = cx, y = cy, z = cz;
      if (f === 0) { x += u * w; y += v * h; z -= d / 2; }
      else if (f === 1) { x += u * w; y += v * h; z += d / 2; }
      else if (f === 2) { x += u * w; z += v * d; y += h / 2; }
      else if (f === 3) { x += u * w; z += v * d; y -= h / 2; }
      else if (f === 4) { y += u * h; z += v * d; x -= w / 2; }
      else { y += u * h; z += v * d; x += w / 2; }
      add(x, y, z, part, glow);
    }
  }

  function tube(ax, ay, az, bx, by, bz, r, frac, part, glow) {
    const n = N(frac);
    let dx = bx - ax, dy = by - ay, dz = bz - az;
    const L = Math.hypot(dx, dy, dz) || 1;
    dx /= L; dy /= L; dz /= L;
    let ux, uy, uz;
    if (Math.abs(dy) < 0.9) { ux = dz; uy = 0; uz = -dx; } else { ux = 1; uy = 0; uz = 0; }
    const ul = Math.hypot(ux, uy, uz) || 1;
    ux /= ul; uy /= ul; uz /= ul;
    const vx = dy * uz - dz * uy, vy = dz * ux - dx * uz, vz = dx * uy - dy * ux;
    for (let i = 0; i < n; i++) {
      const f = rand() * L;
      const a = i * GOLDEN;
      const c = Math.cos(a) * r, s = Math.sin(a) * r;
      add(ax + dx * f + ux * c + vx * s, ay + dy * f + uy * c + vy * s, az + dz * f + uz * c + vz * s, part, glow);
    }
  }

  // A glowing ring facing sideways (thrusters)
  function ringX(cx, cy, cz, r, frac, part) {
    const n = N(frac);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      add(cx, cy + Math.cos(a) * r, cz + Math.sin(a) * r, part, true);
    }
  }

  // Hull (lower armour, upper deck, front wedge)
  box(0, 0.95, 0, 2.6, 0.6, 4.4, 0.30, BODY);
  box(0, 1.4, 0.1, 2.0, 0.35, 3.6, 0.14, BODY);
  box(0, 1.05, -2.45, 2.2, 0.35, 0.5, 0.04, BODY);
  // Four hover pods with two thruster rings each
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      box(sx * 1.55, 0.5, sz * 1.5, 0.9, 0.6, 1.3, 0.045, BODY);
      for (const oz of [-0.3, 0.3]) ringX(sx * 2.01, 0.5, sz * 1.5 + oz, 0.17, 0.005, BODY);
    }
  }
  // Glowing strips along the deck edges
  for (const sx of [-1, 1]) tube(sx * 1.0, 1.59, -1.6, sx * 1.0, 1.59, 1.6, 0.01, 0.015, BODY, true);
  // Top turret, rocket launcher barrel, muzzle ring and antennas
  box(0, 1.85, 0.2, 1.5, 0.5, 1.7, 0.11, TURRET);
  tube(0, 1.9, -0.6, 0, 1.95, -3.0, 0.17, 0.06, TURRET);
  tube(0, 1.95, -3.0, 0, 1.95, -3.08, 0.22, 0.01, TURRET, true);
  tube(0.5, 2.1, 0.8, 0.5, 2.9, 0.9, 0.01, 0.003, TURRET);
  tube(0.3, 2.1, 0.9, 0.3, 2.6, 0.95, 0.01, 0.003, TURRET);
  // Two side turrets: round base + twin slim barrels
  for (const side of [LEFT, RIGHT]) {
    const sx = PIVOT_X[side];
    tube(sx, 1.58, -0.3, sx, 1.8, -0.3, 0.33, 0.02, side);
    for (const ox of [-0.09, 0.09]) tube(sx + ox, 1.9, -0.3, sx + ox, 1.9, -1.45, 0.05, 0.0125, side);
  }

  // Exactly T points, sorted bottom to top (so it builds from the ground up)
  while (pts.length > T) pts.splice(Math.floor(rand() * pts.length), 1);
  while (pts.length < T) pts.push(pts[Math.floor(rand() * pts.length)].slice());
  pts.sort((a, b) => a[1] - b[1]);

  const out = { x: new Float32Array(T), y: new Float32Array(T), z: new Float32Array(T), part: new Uint8Array(T), glow: new Uint8Array(T) };
  for (let i = 0; i < T; i++) {
    out.x[i] = pts[i][0]; out.y[i] = pts[i][1]; out.z[i] = pts[i][2];
    out.part[i] = pts[i][3]; out.glow[i] = pts[i][4];
  }
  return out;
}

export class Tank {
  constructor(scene, fx, quality, maxVisible, notify) {
    this.fx = fx;
    this.notify = notify || (() => {});
    this.T = maxVisible;
    const tpl = buildTemplate(maxVisible);
    this.lx = tpl.x; this.ly = tpl.y; this.lz = tpl.z; this.part = tpl.part; this.glowTpl = tpl.glow;

    this.state = 'off'; // 'off' | 'build' | 'on' | 'break'
    this.stT = 0;
    this.placed = 0;
    this.breakFrac = 0;
    this.lastLayer = -1;
    this.t = 0;
    this.cx = 0; this.cy = 0; this.cz = 0; this.baseY = 0;
    this.hullYaw = 0;
    this.turretYaw = 0;
    this.sideYaw = [0, 0, 0, 0];
    this.pc = new Float32Array([1, 1, 1, 1]);
    this.ps = new Float32Array(4);
    this.rocketCd = 0;
    this.recoil = 0;
    this.aiming = false;
    this.viewHold = 0;
    this.fireT = 0;
    this.nextSide = LEFT;
    this.drainAcc = 0;
    this.thrustT = 0;
    this.aimDist = AIM_START;

    // Rocket (its own little batch of bots, coloured silver → bright red)
    const geo = new THREE.ConeGeometry(0.075, 0.07, 3);
    this.rocketMesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: '#ffffff' }), ROCKET_PTS);
    this.rocketMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.rocketMesh.setColorAt(0, new THREE.Color(1, 1, 1));
    this.rocketMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.rocketMesh.frustumCulled = false;
    this.rocketMesh.count = 0;
    scene.add(this.rocketMesh);
    this.rk = {
      state: 'off', t: 0, life: 0, // 'off' | 'build' | 'ready' | 'fly'
      pos: new THREE.Vector3(), vel: new THREE.Vector3(), dir: new THREE.Vector3(0, 0, -1),
      sx: new Float32Array(ROCKET_PTS), sy: new Float32Array(ROCKET_PTS), sz: new Float32Array(ROCKET_PTS),
      red: new Float32Array(ROCKET_PTS),
    };

    // Red target ring on the ground
    this.target = new THREE.Vector3();
    const markMat = new THREE.MeshBasicMaterial({ color: '#ff2a2a', transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide });
    this.marker = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.RingGeometry(ROCKET_R * 0.85, ROCKET_R, 48), markMat);
    ring.rotation.x = -Math.PI / 2;
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.35, 16), markMat);
    dot.rotation.x = -Math.PI / 2;
    this.marker.add(ring, dot);
    this.marker.visible = false;
    this.markMat = markMat;
    scene.add(this.marker);

    // Dotted red flight path from the barrel to the ring
    this.arcMat = new THREE.MeshBasicMaterial({ color: '#ff3a2a', transparent: true, opacity: 0.9, depthWrite: false });
    this.arc = new THREE.InstancedMesh(new THREE.SphereGeometry(0.11, 6, 4), this.arcMat, ARC_DOTS);
    this.arc.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.arc.frustumCulled = false;
    this.arc.visible = false;
    scene.add(this.arc);

    // Turret tracer lines
    this.tracers = [];
    const trGeo = new THREE.BoxGeometry(0.05, 0.05, 1);
    for (let i = 0; i < 6; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: '#9ff3ff', transparent: true, opacity: 1, depthWrite: false });
      const mesh = new THREE.Mesh(trGeo, mat);
      mesh.visible = false;
      scene.add(mesh);
      this.tracers.push({ mesh, mat, life: 0 });
    }

    this._v = new THREE.Vector3();
    this._tip = new THREE.Vector3();
    this._nose = new THREE.Vector3();
    this._u = new THREE.Vector3();
    this._w = new THREE.Vector3();
    this._lv = new THREE.Vector3();
  }

  get active() { return this.state !== 'off'; }
  get online() { return this.state === 'on'; }
  get hidesPlayer() { return this.state === 'on' || (this.state === 'build' && this.placed > 0.45); }
  // True while the camera should be up high: aiming, rocket flying, and a moment after the blast
  get highView() { return this.aiming || this.rk.state === 'fly' || this.viewHold > 0; }

  // Text for the tank bar
  get rocketLabel() {
    const r = this.rk.state;
    if (r === 'build') return 'BUILDING ROCKET…';
    if (r === 'ready') return this.aiming ? 'AIMING · R TO FIRE' : 'ROCKET READY · STRIKE TO AIM';
    if (r === 'fly') return 'ROCKET AWAY!';
    if (this.rocketCd > 0) return 'ROCKET ' + Math.ceil(this.rocketCd) + 's';
    return 'STRIKE TO BUILD ROCKET';
  }

  reset() {
    this.state = 'off';
    this.rocketCd = 0;
    this.aiming = false;
    this.viewHold = 0;
    this.recoil = 0;
    this.rk.state = 'off';
    this.rocketMesh.count = 0;
    this.hideAim();
    for (const tr of this.tracers) { tr.life = 0; tr.mesh.visible = false; }
  }

  start(player) {
    this.state = 'build';
    this.stT = 0;
    this.placed = 0;
    this.lastLayer = -1;
    this.breakFrac = 0;
    this.drainAcc = 0;
    this.rocketCd = 0;
    this.aiming = false;
    this.hullYaw = player.yaw;
    this.turretYaw = player.yaw;
    for (let i = 0; i < 4; i++) this.sideYaw[i] = player.yaw;
    sfx.healStart();
    this.notify('BUILDING TANK…');
  }

  breakApart(reason) {
    if (this.state === 'off' || this.state === 'break') return;
    this.state = 'break';
    this.stT = 0;
    this.breakFrac = 0;
    this.aiming = false;
    this.hideAim();
    if (this.rk.state === 'build' || this.rk.state === 'ready') { this.rk.state = 'off'; this.rocketMesh.count = 0; }
    this.fx.burst(this.cx, this.cy + 1.5, this.cz, '#7fe0ff', 50, 7);
    this.fx.shake(0.35);
    sfx.smash(false);
    sfx.shape();
    this.notify(reason === 'down' ? 'TANK DOWN! Kliks return to you' : 'TANK DISMANTLED');
  }

  hideAim() {
    this.marker.visible = false;
    this.arc.visible = false;
  }

  // ---------- Rocket controls (called by main.js) ----------
  // STRIKE: build a rocket, or open / close the aiming view when one is ready
  onStrike(swarm) {
    if (this.state !== 'on') return;
    const r = this.rk;
    if (r.state === 'ready') {
      this.aiming = !this.aiming;
      if (this.aiming) {
        // The ring starts in front of the tank, where the turret points
        this.target.set(this.cx - Math.sin(this.turretYaw) * AIM_START, 0.05, this.cz - Math.cos(this.turretYaw) * AIM_START);
        this.clampTarget();
      } else {
        this.hideAim();
      }
      sfx.uiClick();
      return;
    }
    if (r.state !== 'off') return;
    if (this.rocketCd > 0) {
      this.notify('Rocket reloading: ' + Math.ceil(this.rocketCd) + 's');
      return;
    }
    if (swarm.count - ROCKET_COST <= TANK_END) {
      this.notify('Not enough Kliks for a rocket');
      return;
    }
    swarm.removeRandom(ROCKET_COST);
    r.state = 'build';
    r.t = 0;
    for (let k = 0; k < ROCKET_PTS; k++) {
      const v = this.toWorld((Math.random() - 0.5) * 2.2, 1.0 + Math.random() * 0.6, (Math.random() - 0.5) * 3.6, BODY, this._v);
      r.sx[k] = v.x; r.sy[k] = v.y; r.sz[k] = v.z;
      r.red[k] = 0;
    }
    sfx.healStart();
    this.fx.pop('-' + ROCKET_COST, this.cx, this.cy + 3, this.cz, 'bad');
  }

  cancelAim() {
    if (this.aiming) { this.aiming = false; this.hideAim(); sfx.uiClick(); }
  }

  // WASD / joystick move the ring. mx = right, my = forward, relative to the camera's yaw.
  moveAim(mx, my, yaw, dt) {
    if (!this.aiming) return;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    this.target.x += (rx * mx + fx * my) * AIM_SPEED * dt;
    this.target.z += (rz * mx + fz * my) * AIM_SPEED * dt;
    this.clampTarget();
  }

  // Keep the ring between 6 and 45 m from the tank, and inside the city
  clampTarget() {
    let dx = this.target.x - this.cx, dz = this.target.z - this.cz;
    const d = Math.hypot(dx, dz) || 0.001;
    const c = Math.max(ROCKET_MIN, Math.min(ROCKET_RANGE, d));
    dx = (dx / d) * c;
    dz = (dz / d) * c;
    const x = Math.max(-BOUNDS, Math.min(BOUNDS, this.cx + dx));
    const z = Math.max(-BOUNDS, Math.min(BOUNDS, this.cz + dz));
    this.target.set(x, 0.05, z);
    this.aimDist = Math.hypot(x - this.cx, z - this.cz);
  }

  // Start speed that makes the rocket land on the ring. Returns the flight time.
  calcLaunch(tip, outVel) {
    const dx = this.target.x - tip.x, dy = this.target.y - tip.y, dz = this.target.z - tip.z;
    const T = 0.55 + Math.hypot(dx, dz) / 32;
    outVel.set(dx / T, dy / T + 0.5 * GRAVITY * T, dz / T);
    return T;
  }

  // R (or the FIRE button): launch while aiming
  launch() {
    const r = this.rk;
    if (!this.aiming || r.state !== 'ready') return false;
    this.aiming = false;
    this.arc.visible = false; // the ring stays to show where it lands
    const tip = this.toWorld(BARREL_TIP[0], BARREL_TIP[1], BARREL_TIP[2], TURRET, this._tip);
    const T = this.calcLaunch(tip, r.vel);
    r.pos.copy(tip);
    r.dir.copy(r.vel).normalize();
    r.state = 'fly';
    r.life = T + 1;
    this.rocketCd = ROCKET_CD;
    this.recoil = 1;
    // Launch blast: muzzle flash, smoke and kick
    this.fx.burst(tip.x, tip.y, tip.z, '#ffd84a', 26, 7);
    this.fx.burst(tip.x, tip.y, tip.z, '#ff5a1f', 16, 5);
    this.fx.burst(tip.x, tip.y, tip.z, '#9aa0aa', 22, 2.5);
    this.fx.ring(this.cx, 0.1, this.cz, '#ff8a3c', 5, 0.4);
    this.fx.shake(0.45);
    this.fx.hitStop(0.04);
    sfx.strike();
    sfx.smash(false);
    return true;
  }

  // ---------- Position and turning ----------
  updatePose(dt, t, player) {
    this.cx = player.pos.x;
    this.cz = player.pos.z;
    this.baseY = player.pos.y;
    this.cy = player.pos.y + 0.25 + Math.sin(t * 2) * 0.05; // gentle hover bob

    // Hull faces the way you drive (driving backwards doesn't spin it around)
    const sp = Math.hypot(player.vel.x, player.vel.z);
    if (sp > 0.5) {
      let want = Math.atan2(-player.vel.x, -player.vel.z);
      const diff = Math.atan2(Math.sin(want - this.hullYaw), Math.cos(want - this.hullYaw));
      if (Math.abs(diff) > Math.PI / 2) want += Math.PI;
      this.hullYaw = lerpAngle(this.hullYaw, want, Math.min(1, dt * 3));
    }
    // Top turret follows your view, or swings to the ring while aiming
    let want = player.yaw;
    if (this.aiming || this.rk.state === 'fly') {
      want = Math.atan2(-(this.target.x - this.cx), -(this.target.z - this.cz));
    }
    this.turretYaw = lerpAngle(this.turretYaw, want, Math.min(1, dt * 10));

    for (let p = 1; p < 4; p++) {
      const yaw = p === TURRET ? this.turretYaw : this.sideYaw[p];
      const rel = yaw - this.hullYaw;
      this.pc[p] = Math.cos(rel);
      this.ps[p] = Math.sin(rel);
    }
  }

  // Turns a point on the tank model into a world position
  toWorld(x, y, z, p, out) {
    if (p === TURRET) z += this.recoil * 0.45; // barrel kicks back after a launch
    if (p) {
      const px = PIVOT_X[p], pz = PIVOT_Z[p];
      const dx = x - px, dz = z - pz;
      x = px + this.pc[p] * dx + this.ps[p] * dz;
      z = pz - this.ps[p] * dx + this.pc[p] * dz;
    }
    const ch = Math.cos(this.hullYaw), sh = Math.sin(this.hullYaw);
    return out.set(this.cx + ch * x + sh * z, this.cy + y, this.cz - sh * x + ch * z);
  }

  // Called by the swarm: where every bot should go
  writeTargets(n, c, tx, ty, tz, glowOut) {
    const T = this.T;
    const st = this.state;
    const placed = st === 'build' ? this.placed : 1;
    const brk = st === 'break' ? this.breakFrac : 0;
    const back = st === 'break' || st === 'off';
    const ch = Math.cos(this.hullYaw), sh = Math.sin(this.hullYaw);
    const t = this.t;
    const kick = this.recoil * 0.45;
    for (let i = 0; i < n; i++) {
      const j = Math.min(T - 1, Math.floor((i * T) / n));
      const f = j / T;
      if (st === 'off' || f >= placed || f > 1 - brk) {
        // Not part of the tank (yet / any more): swirl around you
        const a = i * GOLDEN + t * (back ? 4 : 2.2);
        const r = back ? 0.6 + (i % 5) * 0.18 : 3.6 + (i % 9) * 0.25;
        tx[i] = this.cx + Math.cos(a) * r;
        ty[i] = Math.max(0.1, c.by + 0.2 + Math.sin(i * 1.7 + t * 1.5) * (back ? 0.5 : 1.1));
        tz[i] = this.cz + Math.sin(a) * r;
        glowOut[i] = 0;
        continue;
      }
      let x = this.lx[j], z = this.lz[j];
      const y = this.ly[j];
      const p = this.part[j];
      if (p === TURRET) z += kick;
      if (p) {
        const px = PIVOT_X[p], pz = PIVOT_Z[p];
        const dx = x - px, dz = z - pz;
        x = px + this.pc[p] * dx + this.ps[p] * dz;
        z = pz - this.ps[p] * dx + this.pc[p] * dz;
      }
      tx[i] = this.cx + ch * x + sh * z;
      ty[i] = this.cy + y;
      tz[i] = this.cz - sh * x + ch * z;
      // Glow strips, thrusters, and the freshly snapped layer light up
      glowOut[i] = this.glowTpl[j] || (st === 'build' && placed - f < 0.025) ? 1 : 0;
    }
  }

  // Returns true once the tank has fully broken apart
  update(dt, t, player, swarm, enemies, game) {
    this.t = t;
    if (this.recoil > 0) this.recoil = Math.max(0, this.recoil - dt * 3);
    if (this.viewHold > 0) this.viewHold -= dt;
    this.updateRocket(dt, player, enemies, game);
    this.updateTracers(dt);
    if (this.state === 'off') return false;
    if (this.rocketCd > 0 && this.rk.state === 'off') this.rocketCd -= dt;
    this.updatePose(dt, t, player);
    this.stT += dt;

    if (this.state === 'build') {
      this.placed = this.stT < LIFT_T ? 0 : Math.min(1, (this.stT - LIFT_T) / BUILD_T);
      sfx.click();
      const layer = Math.floor(this.placed * 10);
      if (this.placed > 0 && layer > this.lastLayer) {
        this.lastLayer = layer;
        sfx.shape();
        this.fx.ring(this.cx, this.baseY + 0.1 + this.placed * 2, this.cz, '#7fe0ff', 3.4, 0.35);
      }
      if (this.placed >= 1) this.finishBuild(enemies);
    } else if (this.state === 'on') {
      this.updateTurrets(dt, swarm, enemies, game);
      this.thrustT -= dt;
      if (this.thrustT <= 0) {
        this.thrustT = 0.12;
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
          const v = this.toWorld(sx * 2.0, 0.3, sz * 1.5, BODY, this._v);
          this.fx.burst(v.x, v.y, v.z, '#7fe0ff', 1, 1.2);
        }
      }
    } else if (this.state === 'break') {
      this.breakFrac = Math.min(1, this.stT / BREAK_T);
      sfx.click();
      if (this.stT >= BREAK_T + 0.3) {
        this.state = 'off';
        return true;
      }
      return false;
    }

    this.updateContact(dt, swarm, enemies);
    if (swarm.count <= TANK_END) this.breakApart('down');
    return false;
  }

  finishBuild(enemies) {
    this.state = 'on';
    this.stT = 0;
    // Shockwave pushes nearby drones away
    for (const e of enemies.list) {
      if (!e.alive) continue;
      const dx = e.pos.x - this.cx, dz = e.pos.z - this.cz;
      const d = Math.hypot(dx, dz) || 0.001;
      if (d < 8) { e.vel.x += (dx / d) * 14; e.vel.z += (dz / d) * 14; }
    }
    this.fx.ring(this.cx, 0.1, this.cz, '#7fe0ff', 12, 0.8);
    this.fx.burst(this.cx, this.cy + 1.5, this.cz, '#7fe0ff', 60, 8);
    this.fx.shake(0.5);
    this.fx.hitStop(0.06);
    sfx.smash(true);
    sfx.milestone();
    this.notify('TANK ONLINE');
  }

  // ---------- Auto turrets ----------
  updateTurrets(dt, swarm, enemies, game) {
    let best = null, bestD = TURRET_RANGE;
    for (const e of enemies.list) {
      if (!e.alive) continue;
      const d = Math.hypot(e.pos.x - this.cx, e.pos.z - this.cz);
      if (d < bestD) { bestD = d; best = e; }
    }
    // Side turrets turn toward the target (or back to forward)
    for (const side of [LEFT, RIGHT]) {
      let want = this.hullYaw;
      if (best) {
        const base = this.toWorld(PIVOT_X[side], 1.7, PIVOT_Z[side], BODY, this._v);
        want = Math.atan2(-(best.pos.x - base.x), -(best.pos.z - base.z));
      }
      this.sideYaw[side] = lerpAngle(this.sideYaw[side], want, Math.min(1, dt * 10));
    }

    this.fireT -= dt;
    if (best && this.fireT <= 0 && swarm.count > TANK_END + 1) {
      this.fireT = TURRET_RATE;
      const side = this.nextSide;
      this.nextSide = side === LEFT ? RIGHT : LEFT;
      const tp = SIDE_TIP[side];
      const tip = this.toWorld(tp[0], tp[1], tp[2], side, this._tip);
      swarm.removeRandom(1); // each shot uses 1 Klik
      const dmg = TURRET_DMG * (game.buffMult || 1);
      best.hp -= dmg;
      best.flash = 0.06;
      this.tracer(tip, best.pos);
      this.fx.burst(best.pos.x, best.pos.y, best.pos.z, '#9ff3ff', 4, 3);
      this.fx.burst(tip.x, tip.y, tip.z, '#ffffff', 2, 2);
      sfx.hit(1);
      this.fx.pop(String(dmg), best.pos.x, best.pos.y + best.type.r + 0.4, best.pos.z, '');
      if (best.hp <= 0) enemies.kill(best, game);
    }
  }

  tracer(a, b) {
    const tr = this.tracers.find((o) => o.life <= 0) || this.tracers[0];
    const len = a.distanceTo(b);
    tr.mesh.position.copy(a).add(b).multiplyScalar(0.5);
    tr.mesh.scale.set(1, 1, Math.max(0.01, len));
    tr.mesh.lookAt(b);
    tr.mesh.visible = true;
    tr.life = 0.08;
    tr.mat.opacity = 1;
  }

  updateTracers(dt) {
    for (const tr of this.tracers) {
      if (tr.life <= 0) continue;
      tr.life -= dt;
      tr.mat.opacity = Math.max(0, tr.life / 0.08);
      if (tr.life <= 0) tr.mesh.visible = false;
    }
  }

  // ---------- Drones touching the hull drain the tank ----------
  updateContact(dt, swarm, enemies) {
    for (const e of enemies.list) {
      if (!e.alive) continue;
      const dx = e.pos.x - this.cx, dz = e.pos.z - this.cz;
      const d = Math.hypot(dx, dz) || 0.001;
      if (d < HULL_R + e.type.r && e.pos.y < this.baseY + 3.5) {
        this.drainAcc += (CONTACT[e.type.name] || 0) * dt;
        e.vel.x += (dx / d) * 25 * dt;
        e.vel.z += (dz / d) * 25 * dt;
        if (Math.random() < 0.05) this.fx.burst(e.pos.x, e.pos.y, e.pos.z, '#ff4d5e', 3, 3);
      }
    }
    const k = Math.floor(this.drainAcc);
    if (k > 0) {
      this.drainAcc -= k;
      swarm.removeRandom(k);
    }
  }

  // ---------- Rocket ----------
  // Where bot k of the rocket sits (nose at "nose", body pointing back along -dir)
  rocketPoint(k, nose, dir, out) {
    const rows = ROCKET_PTS / 8;
    const row = Math.floor(k / 8);
    const along = (row / (rows - 1)) * 1.2;
    const rad = 0.13 * (row === 0 ? 0.35 : 1);
    const a = k * GOLDEN;
    return out.copy(nose)
      .addScaledVector(dir, -along)
      .addScaledVector(this._u, Math.cos(a) * rad)
      .addScaledVector(this._w, Math.sin(a) * rad);
  }

  setRocketAxes(dir) {
    this._u.set(-dir.z, 0, dir.x);
    if (this._u.lengthSq() < 0.000001) this._u.set(1, 0, 0);
    this._u.normalize();
    this._w.crossVectors(this._u, dir);
  }

  // Pulsing red ring on the ground
  drawMarker(t) {
    this.marker.position.copy(this.target);
    this.marker.rotation.y = t * 1.5;
    this.marker.scale.setScalar(0.9 + 0.1 * Math.sin(t * 8));
    this.markMat.opacity = 0.6 + 0.3 * Math.sin(t * 8);
    this.marker.visible = true;
  }

  // Dotted red arc that flows from the barrel to the ring
  drawArc(t) {
    const tip = this.toWorld(BARREL_TIP[0], BARREL_TIP[1], BARREL_TIP[2], TURRET, this._tip);
    const lv = this._lv;
    const T = this.calcLaunch(tip, lv);
    const arr = this.arc.instanceMatrix.array;
    const phase = (t * 1.2) % 1;
    for (let i = 0; i < ARC_DOTS; i++) {
      const f = (i + phase) / ARC_DOTS;
      const tau = T * f;
      const s = 1.2 - f * 0.5;
      const o = i * 16;
      arr[o] = s; arr[o + 1] = 0; arr[o + 2] = 0; arr[o + 3] = 0;
      arr[o + 4] = 0; arr[o + 5] = s; arr[o + 6] = 0; arr[o + 7] = 0;
      arr[o + 8] = 0; arr[o + 9] = 0; arr[o + 10] = s; arr[o + 11] = 0;
      arr[o + 12] = tip.x + lv.x * tau;
      arr[o + 13] = tip.y + lv.y * tau - 0.5 * GRAVITY * tau * tau;
      arr[o + 14] = tip.z + lv.z * tau;
      arr[o + 15] = 1;
    }
    this.arc.instanceMatrix.needsUpdate = true;
    this.arcMat.opacity = 0.65 + 0.25 * Math.sin(t * 6);
    this.arc.visible = true;
  }

  updateRocket(dt, player, enemies, game) {
    const r = this.rk;
    if (r.state === 'off') { this.hideAim(); return; }
    const v = this._v;

    if (r.state === 'build' || r.state === 'ready') {
      r.t += dt;
      // While aiming, the rocket points along its launch path; otherwise along your view
      if (this.aiming) {
        const tip0 = this.toWorld(BARREL_TIP[0], BARREL_TIP[1], BARREL_TIP[2], TURRET, this._tip);
        this.calcLaunch(tip0, this._lv);
        r.dir.copy(this._lv).normalize();
      } else {
        r.dir.copy(player.aimDir);
      }
      this.setRocketAxes(r.dir);
      const tip = this.toWorld(BARREL_TIP[0], BARREL_TIP[1], BARREL_TIP[2], TURRET, this._tip);
      const nose = this._nose.copy(tip).addScaledVector(r.dir, 1.2);
      for (let k = 0; k < ROCKET_PTS; k++) {
        if (r.state === 'build' && r.t < (k / ROCKET_PTS) * 0.6) continue; // bots arrive one after another
        this.rocketPoint(k, nose, r.dir, v);
        const f = Math.min(1, dt * (r.state === 'ready' ? 30 : 10));
        r.sx[k] += (v.x - r.sx[k]) * f;
        r.sy[k] += (v.y - r.sy[k]) * f;
        r.sz[k] += (v.z - r.sz[k]) * f;
        // Turns bright red as it locks into place
        const dist = Math.hypot(v.x - r.sx[k], v.y - r.sy[k], v.z - r.sz[k]);
        r.red[k] = Math.max(r.red[k], 1 - Math.min(1, dist / 1.5));
      }
      if (r.state === 'build') {
        if (Math.random() < 0.35) sfx.healTick();
        if (r.t >= ROCKET_BUILD) {
          r.state = 'ready';
          r.red.fill(1);
          this.fx.burst(nose.x, nose.y, nose.z, '#ff2a2a', 18, 3);
          sfx.healDone();
          this.notify('ROCKET READY · Press STRIKE to aim');
        }
      } else if (this.aiming) {
        this.clampTarget(); // the tank may have drifted a little
        this.drawMarker(this.t);
        this.drawArc(this.t);
      } else {
        this.hideAim();
      }
    } else {
      // Flying in an arc under gravity, trailing fire and smoke
      this.arc.visible = false;
      this.drawMarker(this.t);
      r.vel.y -= GRAVITY * dt;
      r.pos.addScaledVector(r.vel, dt);
      r.dir.copy(r.vel).normalize();
      this.setRocketAxes(r.dir);
      r.life -= dt;
      v.copy(r.pos).addScaledVector(r.dir, -1.3);
      this.fx.burst(v.x, v.y, v.z, '#ff5a1f', 2, 1.5);
      if (Math.random() < 0.6) this.fx.burst(v.x, v.y, v.z, '#6b6f78', 1, 0.8);

      let hit = r.life <= 0 || r.pos.y < 0.2 || Math.abs(r.pos.x) > BOUNDS + 3 || Math.abs(r.pos.z) > BOUNDS + 3;
      if (!hit) {
        for (const e of enemies.list) {
          if (e.alive && e.pos.distanceTo(r.pos) < e.type.r + 0.8) { hit = true; break; }
        }
      }
      if (hit) { this.explode(enemies, game); return; }
      for (let k = 0; k < ROCKET_PTS; k++) {
        this.rocketPoint(k, r.pos, r.dir, v);
        r.sx[k] = v.x; r.sy[k] = v.y; r.sz[k] = v.z;
      }
    }

    // Draw the rocket's bots (silver → bright red, pulsing when ready)
    const arr = this.rocketMesh.instanceMatrix.array;
    const col = this.rocketMesh.instanceColor.array;
    const pulse = r.state === 'ready' ? 0.85 + 0.15 * Math.sin(this.t * 10) : 1;
    const s = 1.5;
    for (let k = 0; k < ROCKET_PTS; k++) {
      const o = k * 16;
      arr[o] = s; arr[o + 1] = 0; arr[o + 2] = 0; arr[o + 3] = 0;
      arr[o + 4] = 0; arr[o + 5] = s; arr[o + 6] = 0; arr[o + 7] = 0;
      arr[o + 8] = 0; arr[o + 9] = 0; arr[o + 10] = s; arr[o + 11] = 0;
      arr[o + 12] = r.sx[k]; arr[o + 13] = r.sy[k]; arr[o + 14] = r.sz[k]; arr[o + 15] = 1;
      const m = r.red[k];
      const ci = k * 3;
      col[ci] = (SILVER[0] + (RED[0] - SILVER[0]) * m) * pulse;
      col[ci + 1] = (SILVER[1] + (RED[1] - SILVER[1]) * m) * pulse;
      col[ci + 2] = (SILVER[2] + (RED[2] - SILVER[2]) * m) * pulse;
    }
    this.rocketMesh.count = ROCKET_PTS;
    this.rocketMesh.instanceMatrix.needsUpdate = true;
    this.rocketMesh.instanceColor.needsUpdate = true;
  }

  explode(enemies, game) {
    const r = this.rk;
    const p = r.pos;
    p.y = Math.max(0.2, p.y);
    for (const e of enemies.list) {
      if (!e.alive) continue;
      const d = e.pos.distanceTo(p);
      if (d < ROCKET_R + e.type.r) {
        const dmg = Math.round(ROCKET_DMG * (1 - 0.5 * Math.min(1, d / ROCKET_R)) * (game.buffMult || 1));
        e.hp -= dmg;
        e.flash = 0.1;
        const dx = e.pos.x - p.x, dz = e.pos.z - p.z;
        const dd = Math.hypot(dx, dz) || 0.001;
        e.vel.x += (dx / dd) * 14 / e.type.mass;
        e.vel.z += (dz / dd) * 14 / e.type.mass;
        this.fx.pop(String(dmg), e.pos.x, e.pos.y + e.type.r + 0.6, e.pos.z, 'big');
        if (e.hp <= 0) enemies.kill(e, game);
      }
    }
    this.fx.burst(p.x, p.y, p.z, '#ff2a2a', 50, 11);
    this.fx.burst(p.x, p.y, p.z, '#ff8a3c', 50, 9);
    this.fx.burst(p.x, p.y, p.z, '#ffd84a', 30, 6);
    this.fx.burst(p.x, p.y, p.z, '#6b6f78', 30, 3);
    this.fx.ring(p.x, 0.1, p.z, '#ff4d2a', ROCKET_R * 2, 0.55);
    this.fx.shake(0.7);
    this.fx.hitStop(0.08);
    sfx.smash(true);
    r.state = 'off';
    this.rocketMesh.count = 0;
    this.hideAim();
    this.viewHold = VIEW_HOLD; // keep the high view a moment so you see the blast
  }
}