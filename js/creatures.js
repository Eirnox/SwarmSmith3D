// creatures.js — garden animals made of glowing Kliks: butterflies, birds, rabbits, foxes and deer.

import * as THREE from 'three';
import { sfx } from './audio.js';
import { BOUNDS } from './world.js';

const GOLDEN = 2.399963;
const LIM = BOUNDS - 4;
const TAU = Math.PI * 2;

// Body parts (used for animation and colours)
const BODY = 0, WING = 1, HEAD = 2, NECK = 3, TAIL = 4, EARS = 5;

// ---------- Helpers that build a creature out of points (one point = one Klik) ----------
function ellipsoid(out, cx, cy, cz, rx, ry, rz, n, part) {
  for (let i = 0; i < n; i++) {
    const k = (i + 0.5) / n;
    const yy = 1 - 2 * k;
    const rr = Math.sqrt(1 - yy * yy);
    const a = i * GOLDEN;
    out.push({ x: cx + Math.cos(a) * rr * rx, y: cy + yy * ry, z: cz + Math.sin(a) * rr * rz, part, side: 0, w: 0 });
  }
}

function line(out, ax, ay, az, bx, by, bz, n, part) {
  for (let i = 0; i < n; i++) {
    const f = n === 1 ? 0.5 : i / (n - 1);
    out.push({ x: ax + (bx - ax) * f, y: ay + (by - ay) * f, z: az + (bz - az) * f, part, side: 0, w: f });
  }
}

// A flat oval wing on one side (side = -1 left, 1 right)
function wing(out, side, span, len, n) {
  for (let i = 0; i < n; i++) {
    const r = Math.sqrt((i + 0.5) / n);
    const a = i * GOLDEN;
    const w = 0.03 + span * (0.5 + 0.5 * r * Math.cos(a));
    const z = len * r * Math.sin(a);
    out.push({ x: side * w, y: 0, z, part: WING, side, w });
  }
}

// ---------- Creature designs (they face -Z, like the player) ----------
function makeButterfly() {
  const p = [];
  line(p, 0, 0, -0.07, 0, 0, 0.07, 4, BODY);
  wing(p, -1, 0.26, 0.16, 12);
  wing(p, 1, 0.26, 0.16, 12);
  return p;
}
function makeBird() {
  const p = [];
  ellipsoid(p, 0, 0, 0, 0.07, 0.06, 0.18, 10, BODY);
  wing(p, -1, 0.55, 0.12, 12);
  wing(p, 1, 0.55, 0.12, 12);
  line(p, 0, 0, 0.18, 0, 0, 0.3, 2, TAIL);
  return p;
}
function makeRabbit() {
  const p = [];
  ellipsoid(p, 0, 0.24, 0.02, 0.17, 0.15, 0.22, 22, BODY);
  ellipsoid(p, 0, 0.4, -0.2, 0.1, 0.09, 0.1, 10, HEAD);
  line(p, -0.04, 0.47, -0.2, -0.06, 0.7, -0.16, 4, EARS);
  line(p, 0.04, 0.47, -0.2, 0.06, 0.7, -0.16, 4, EARS);
  ellipsoid(p, 0, 0.3, 0.24, 0.05, 0.05, 0.05, 3, TAIL);
  return p;
}
function makeFox() {
  const p = [];
  ellipsoid(p, 0, 0.38, 0, 0.14, 0.14, 0.38, 26, BODY);
  ellipsoid(p, 0, 0.5, -0.42, 0.12, 0.1, 0.13, 12, HEAD);
  line(p, 0, 0.46, -0.5, 0, 0.44, -0.64, 3, HEAD);
  line(p, -0.06, 0.58, -0.42, -0.07, 0.7, -0.4, 2, HEAD);
  line(p, 0.06, 0.58, -0.42, 0.07, 0.7, -0.4, 2, HEAD);
  ellipsoid(p, 0, 0.42, 0.56, 0.08, 0.08, 0.28, 12, TAIL);
  for (const sx of [-0.08, 0.08]) for (const sz of [-0.24, 0.24]) line(p, sx, 0.3, sz, sx, 0.02, sz, 3, BODY);
  return p;
}
function makeDeer() {
  const p = [];
  ellipsoid(p, 0, 0.95, 0, 0.2, 0.24, 0.52, 34, BODY);
  line(p, 0, 1.05, -0.42, 0, 1.45, -0.6, 6, NECK);
  ellipsoid(p, 0, 1.5, -0.72, 0.09, 0.09, 0.16, 10, HEAD);
  line(p, -0.05, 1.6, -0.68, -0.2, 1.9, -0.6, 4, HEAD);
  line(p, 0.05, 1.6, -0.68, 0.2, 1.9, -0.6, 4, HEAD);
  for (const sx of [-0.12, 0.12]) for (const sz of [-0.38, 0.38]) line(p, sx, 0.75, sz, sx, 0.02, sz, 5, BODY);
  ellipsoid(p, 0, 1.05, 0.55, 0.04, 0.04, 0.04, 2, TAIL);
  return p;
}

const DESIGNS = {
  butterfly: makeButterfly(),
  bird: makeBird(),
  rabbit: makeRabbit(),
  fox: makeFox(),
  deer: makeDeer(),
};
const WING_COLORS = ['#ff7eb6', '#7fd8ff', '#ffd84a', '#b48cff', '#ff9a55', '#6dff9a'];
const PETTABLE = { rabbit: true, fox: true, deer: true };

function colorFor(type, p, c) {
  switch (type) {
    case 'butterfly': return p.part === WING ? c.wingColor : '#2b2b3a';
    case 'bird': return p.part === WING ? '#cfe9ff' : '#7fbfff';
    case 'rabbit': return p.part === EARS ? '#ffc6d9' : '#f4f4f8';
    case 'fox':
      if (p.part === TAIL && p.z > 0.7) return '#ffffff';
      if (p.part === HEAD && p.z < -0.55) return '#2a2a2a';
      return '#ff8a3c';
    case 'deer': return p.part === HEAD && p.y > 1.58 ? '#efe6d8' : '#c99a6a';
  }
  return '#ffffff';
}

export class Creatures {
  constructor(scene, quality) {
    const low = quality === 'low';
    this.counts = low
      ? { butterfly: 12, bird: 2, rabbit: 3, fox: 1, deer: 1 }
      : { butterfly: 12, bird: 4, rabbit: 4, fox: 2, deer: 2 };
    this.list = [];
    let total = 0;
    for (const type in this.counts) {
      for (let i = 0; i < this.counts[type]; i++) {
        const c = { type, pts: DESIGNS[type], offset: total, x: 0, y: 0, z: 0, yaw: 0, vx: 0, vz: 0 };
        this.list.push(c);
        total += c.pts.length;
      }
    }
    this.totalPoints = total;
    this.total = this.counts.butterfly;
    this.caught = 0;
    this.active = false;

    const geo = new THREE.ConeGeometry(0.075, 0.07, 3);
    const mat = new THREE.MeshLambertMaterial({ color: '#ffffff', emissive: '#202428' });
    this.mesh = new THREE.InstancedMesh(geo, mat, total);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, new THREE.Color(1, 1, 1));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
    this._c = new THREE.Color();
  }

  // Places every creature for a new garden visit
  spawn() {
    this.caught = 0;
    const col = this.mesh.instanceColor.array;
    for (const c of this.list) {
      let x = 0, z = 0;
      for (let tries = 0; tries < 30; tries++) {
        x = (Math.random() * 2 - 1) * 45;
        z = (Math.random() * 2 - 1) * 45;
        if (Math.hypot(x, z + 10) > 10 && Math.hypot(x, z - 10) > 7) break;
      }
      Object.assign(c, {
        x, z, y: 0, yaw: Math.random() * TAU, vx: 0, vz: 0,
        phase: Math.random() * TAU, timer: Math.random() * 2, mode: 'wander',
        petted: false, happy: 0, caught: false, graze: 0, hop: 0,
        giftTimer: 10 + Math.random() * 12,
        flyY: 0.9 + Math.random() * 0.9,
        wingColor: WING_COLORS[Math.floor(Math.random() * WING_COLORS.length)],
        ang: Math.random() * TAU, radius: 16 + Math.random() * 10, speed: 5 + Math.random() * 3,
        label: c.type,
      });
      if (c.type === 'butterfly') c.y = c.flyY;
      for (let i = 0; i < c.pts.length; i++) {
        this._c.set(colorFor(c.type, c.pts[i], c));
        const k = (c.offset + i) * 3;
        col[k] = this._c.r; col[k + 1] = this._c.g; col[k + 2] = this._c.b;
      }
    }
    this.mesh.instanceColor.needsUpdate = true;
    this.mesh.visible = true;
    this.active = true;
  }

  hide() {
    this.mesh.visible = false;
    this.active = false;
  }

  // Closest animal you can pet (within reach), or null
  nearestPettable(pos) {
    let best = null, bestD = 2.4;
    for (const c of this.list) {
      if (!PETTABLE[c.type] || c.petted) continue;
      const d = Math.hypot(c.x - pos.x, c.z - pos.z);
      if (d < bestD) { bestD = d; best = c; }
    }
    return best;
  }

  pet(c, fx, player) {
    c.petted = true;
    c.happy = 1.6;
    c.vx = 0;
    c.vz = 0;
    c.yaw = Math.atan2(-(player.pos.x - c.x), -(player.pos.z - c.z)); // look at you
    fx.burst(c.x, 1, c.z, '#ff7eb6', 18, 3);
    fx.pop('♥', c.x, 1.6, c.z, 'heal big');
    sfx.pet();
  }

  update(dt, t, player, swarm, fx, hooks) {
    if (!this.active) return;
    const P = player.pos;
    const pSpeed = Math.hypot(player.vel.x, player.vel.z);

    for (const c of this.list) {
      if (c.caught) continue;
      const dx = c.x - P.x, dz = c.z - P.z;
      const d = Math.hypot(dx, dz) || 0.001;
      let tvx = 0, tvz = 0;

      if (c.type === 'bird') {
        // Circle overhead
        c.ang += (dt * c.speed) / c.radius;
        const nx = Math.cos(c.ang) * c.radius, nz = Math.sin(c.ang) * c.radius;
        c.vx = (nx - c.x) / Math.max(dt, 0.001);
        c.vz = (nz - c.z) / Math.max(dt, 0.001);
        c.x = nx;
        c.z = nz;
        c.y = 11 + Math.sin(t * 0.7 + c.phase) * 1.5;
        c.yaw = Math.atan2(-c.vx, -c.vz);
        c.phase += dt * 7;
        continue;
      }

      c.timer -= dt;
      if (c.happy > 0) {
        c.happy -= dt;
      } else if (c.type === 'butterfly') {
        if (d < 5) {
          // Dart away with a wobble
          const wob = Math.sin(t * 5 + c.phase) * 0.8;
          const ax = dx / d, az = dz / d;
          tvx = (ax * Math.cos(wob) - az * Math.sin(wob)) * 4.6;
          tvz = (az * Math.cos(wob) + ax * Math.sin(wob)) * 4.6;
        } else {
          if (c.timer <= 0) { c.timer = 2 + Math.random() * 2; c.heading = Math.random() * TAU; }
          tvx = Math.cos(c.heading || 0) * 1.2;
          tvz = Math.sin(c.heading || 0) * 1.2;
        }
        c.y += (c.flyY + Math.sin(t * 3 + c.phase) * 0.3 - c.y) * Math.min(1, dt * 2);
        c.phase += dt * 16;
      } else if (c.type === 'rabbit') {
        if (d < 5 && pSpeed > 3) {
          tvx = (dx / d) * 6; tvz = (dz / d) * 6;              // scatter
        } else if (d < 12 && pSpeed < 0.5 && d > 1.8) {
          tvx = (-dx / d) * 1.6; tvz = (-dz / d) * 1.6;         // curious: come closer
        } else {
          if (c.timer <= 0) { c.timer = 1.5 + Math.random() * 2.5; c.heading = Math.random() * TAU; c.walk = Math.random() < 0.6 ? 1.4 : 0; }
          tvx = Math.cos(c.heading || 0) * (c.walk || 0);
          tvz = Math.sin(c.heading || 0) * (c.walk || 0);
        }
      } else if (c.type === 'fox') {
        if (d < 4 && pSpeed > 5) {
          tvx = (dx / d) * 4; tvz = (dz / d) * 4;
        } else {
          if (c.timer <= 0) { c.timer = 2 + Math.random() * 3; c.heading = Math.random() * TAU; c.walk = Math.random() < 0.65 ? 1.8 : 0; }
          tvx = Math.cos(c.heading || 0) * (c.walk || 0);
          tvz = Math.sin(c.heading || 0) * (c.walk || 0);
        }
      } else if (c.type === 'deer') {
        if (c.timer <= 0) {
          c.mode = c.mode === 'graze' ? 'walk' : 'graze';
          c.timer = c.mode === 'graze' ? 3 + Math.random() * 3 : 3 + Math.random() * 2;
          c.heading = Math.random() * TAU;
        }
        if (c.mode === 'walk') { tvx = Math.cos(c.heading) * 1.0; tvz = Math.sin(c.heading) * 1.0; }
        c.graze += ((c.mode === 'graze' ? 1 : 0) - c.graze) * Math.min(1, dt * 2);
      }

      // Move smoothly and stay inside the block
      c.vx += (tvx - c.vx) * Math.min(1, dt * 4);
      c.vz += (tvz - c.vz) * Math.min(1, dt * 4);
      c.x += c.vx * dt;
      c.z += c.vz * dt;
      if (c.x < -LIM || c.x > LIM) { c.x = Math.max(-LIM, Math.min(LIM, c.x)); c.vx = -c.vx; c.heading = (c.heading || 0) + Math.PI; }
      if (c.z < -LIM || c.z > LIM) { c.z = Math.max(-LIM, Math.min(LIM, c.z)); c.vz = -c.vz; c.heading = (c.heading || 0) + Math.PI; }
      const sp = Math.hypot(c.vx, c.vz);
      if (sp > 0.2 && c.happy <= 0) c.yaw = Math.atan2(-c.vx, -c.vz);
      if (c.type !== 'butterfly') {
        c.phase += dt * (c.type === 'rabbit' ? 10 : 8) * Math.min(1, sp);
        c.hop = Math.abs(Math.sin(c.phase)) * (c.type === 'rabbit' ? 0.25 : 0.05) * Math.min(1, sp);
      }

      // Catch a butterfly by touching it with the swarm
      if (c.type === 'butterfly') {
        let hit = false;
        swarm.forEachNear(c.x, c.y, c.z, 0.55, () => { hit = true; return true; });
        if (hit) {
          c.caught = true;
          this.caught++;
          fx.burst(c.x, c.y, c.z, c.wingColor, 20, 3);
          sfx.catchFly();
          if (hooks.onCatch) hooks.onCatch(c.x, c.y, c.z);
          continue;
        }
      }

      // Gifts left on the grass
      if (PETTABLE[c.type]) {
        c.giftTimer -= dt;
        if (c.giftTimer <= 0) {
          c.giftTimer = 14 + Math.random() * 10;
          fx.burst(c.x, 0.4, c.z, '#ffd84a', 8, 2);
          if (hooks.onGift) hooks.onGift(c.x, 0.4, c.z);
        }
      }
    }

    this.render(t);
  }

  render(t) {
    const arr = this.mesh.instanceMatrix.array;
    for (const c of this.list) {
      const cy = Math.cos(c.yaw), sy = Math.sin(c.yaw);
      const happyHop = c.happy > 0 ? Math.abs(Math.sin(c.happy * 12)) * 0.25 : 0;
      const s = c.caught ? 0 : c.type === 'bird' ? 1.0 : 1.25;
      for (let i = 0; i < c.pts.length; i++) {
        const p = c.pts[i];
        let lx = p.x, ly = p.y, lz = p.z;

        if (p.part === WING) {
          // Flap: wings rotate up and down around the body
          const a = Math.sin(c.phase) * (c.type === 'bird' ? 0.5 : 0.9);
          lx = p.side * p.w * Math.cos(a);
          ly = p.y + p.w * Math.sin(a);
        } else if (c.type === 'fox' && p.part === TAIL) {
          lx += Math.sin(t * 6 + c.phase) * 0.12 * Math.max(0, p.z - 0.3);
        } else if (c.type === 'deer' && (p.part === HEAD || p.part === NECK)) {
          const g = c.graze * (p.part === NECK ? p.w : 1);
          ly -= g * 0.75;
          lz -= g * 0.2;
        }
        ly += c.hop + happyHop;

        const wx = c.x + cy * lx + sy * lz;
        const wy = c.y + ly;
        const wz = c.z - sy * lx + cy * lz;

        const r = t * 2 + i;
        const cs = Math.cos(r) * s, sn = Math.sin(r) * s;
        const o = (c.offset + i) * 16;
        arr[o] = cs;  arr[o + 1] = 0; arr[o + 2] = -sn; arr[o + 3] = 0;
        arr[o + 4] = 0; arr[o + 5] = s; arr[o + 6] = 0;  arr[o + 7] = 0;
        arr[o + 8] = sn; arr[o + 9] = 0; arr[o + 10] = cs; arr[o + 11] = 0;
        arr[o + 12] = wx; arr[o + 13] = wy; arr[o + 14] = wz; arr[o + 15] = 1;
      }
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}