// swarm.js — your Kliks: a real count (up to 10,000) shown by a capped number of bots, with spring physics and a lookup grid.

import * as THREE from 'three';
import { SHAPES, computeTargets } from './shapes.js';
import { BOUNDS } from './world.js';
import { sfx } from './audio.js';

const CELL = 1;                 // grid cell size in metres
const GRID_HALF = BOUNDS + 4;   // grid covers the whole block

export class Swarm {
  // maxVisible = most bots drawn on screen; maxKliks = highest Klik count
  constructor(scene, maxVisible, maxKliks) {
    const M = maxVisible;
    this.maxVis = M;
    this.max = maxKliks || 10000;
    this.px = new Float32Array(M); this.py = new Float32Array(M); this.pz = new Float32Array(M);
    this.vx = new Float32Array(M); this.vy = new Float32Array(M); this.vz = new Float32Array(M);
    this.tx = new Float32Array(M); this.ty = new Float32Array(M); this.tz = new Float32Array(M);
    this.glow = new Float32Array(M);
    this.spin = new Float32Array(M);
    this.tankGlow = new Uint8Array(M);
    for (let i = 0; i < M; i++) this.spin[i] = Math.random() * Math.PI * 2;

    this.n = 0;        // bots on screen
    this.kliks = 0;    // your real Klik count
    this.tank = null;  // set by main.js
    this.shapeIndex = 0;
    this.shape = SHAPES[0];
    this.shapeColors = SHAPES.map((s) => new THREE.Color(s.color));
    this.strikeTime = -1;
    this.cooldown = 0;
    this.rippleFront = 2;
    this.tier = 0;
    this.newTier = -1;     // main.js reads this to celebrate milestones
    this.tierAt = [1000, 3000, 6000];
    this.ctx = { ax: 0, ay: 0, az: 0, bx: 0, by: 0, bz: 0, f: [0, 0, -1], r: [1, 0, 0], u: [0, 1, 0], t: 0, s: 0, size: 0, tank: null, glow: this.tankGlow };

    // Lookup grid (flat, over the ground)
    this.gridN = Math.ceil((GRID_HALF * 2) / CELL);
    this.cellStart = new Int32Array(this.gridN * this.gridN + 1);
    this.cellFill = new Int32Array(this.gridN * this.gridN);
    this.cellOf = new Int32Array(M);
    this.sorted = new Int32Array(M);
    this._tmp = [];

    // One mesh for every bot: a tiny three-sided silver pyramid
    const geo = new THREE.ConeGeometry(0.075, 0.07, 3);
    const mat = new THREE.MeshLambertMaterial({ color: '#ffffff' });
    this.mesh = new THREE.InstancedMesh(geo, mat, M);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, new THREE.Color(1, 1, 1));
    this.mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    scene.add(this.mesh);

    // A soft light that travels with the swarm
    this.light = new THREE.PointLight('#5ae6ff', 12, 9, 2);
    scene.add(this.light);
  }

  // Your real Klik count (what the game shows and spends)
  get count() { return this.kliks; }

  // How many Kliks each visible bot stands for
  get weight() { return this.n > 0 ? this.kliks / this.n : 1; }

  visTarget() { return Math.min(this.kliks, this.maxVis); }

  reset(n, x, y, z) {
    this.n = 0;
    this.kliks = 0;
    this.tier = 0;
    this.newTier = -1;
    this.strikeTime = -1;
    this.cooldown = 0;
    this.shapeIndex = -1;
    this.setShape(0, true);
    this.add(n, x, y, z, 1.5);
  }

  spawnBot(i, x, y, z, sp) {
    this.px[i] = x + (Math.random() - 0.5) * sp;
    this.py[i] = Math.max(0.05, y + (Math.random() - 0.5) * sp);
    this.pz[i] = z + (Math.random() - 0.5) * sp;
    this.vx[i] = (Math.random() - 0.5) * 4;
    this.vy[i] = Math.random() * 3;
    this.vz[i] = (Math.random() - 0.5) * 4;
    this.glow[i] = 1;
  }

  add(n, x, y, z, spread) {
    const sp = spread || 0.4;
    const added = Math.max(0, Math.min(Math.floor(n), this.max - this.kliks));
    this.kliks += added;
    const target = this.visTarget();
    while (this.n < target) { this.spawnBot(this.n, x, y, z, sp); this.n++; }
    while (this.tier < 3 && this.kliks >= this.tierAt[this.tier]) {
      this.tier++;
      this.newTier = this.tier;
    }
    return added;
  }

  removeAt(i) {
    const l = --this.n;
    if (i !== l) {
      this.px[i] = this.px[l]; this.py[i] = this.py[l]; this.pz[i] = this.pz[l];
      this.vx[i] = this.vx[l]; this.vy[i] = this.vy[l]; this.vz[i] = this.vz[l];
      this.glow[i] = this.glow[l];
    }
  }

  // Removes bots from the screen until they match the Klik count
  trimVisible(onRemoved) {
    while (this.n > this.visTarget()) {
      const i = Math.floor(Math.random() * this.n);
      if (onRemoved) onRemoved(this.px[i], this.py[i], this.pz[i]);
      this.removeAt(i);
    }
  }

  // Removes up to max Kliks near a point. onRemoved(x, y, z) is called for each bot that disappears.
  removeNear(x, y, z, r, max, onRemoved) {
    const list = this._tmp;
    list.length = 0;
    this.forEachNear(x, y, z, r, (i) => { list.push(i); return list.length >= max; });
    const removed = Math.min(list.length, this.kliks);
    if (removed <= 0) return 0;
    this.kliks -= removed;
    let excess = this.n - this.visTarget();
    if (excess > 0) {
      list.sort((a, b) => b - a);
      for (const i of list) {
        if (excess <= 0) break;
        if (i < this.n) {
          if (onRemoved) onRemoved(this.px[i], this.py[i], this.pz[i]);
          this.removeAt(i);
          excess--;
        }
      }
    }
    this.trimVisible(onRemoved);
    return removed;
  }

  // Removes k Kliks (used when a drone hits you, or you spend Kliks)
  removeRandom(k, onRemoved) {
    const removed = Math.max(0, Math.min(Math.floor(k), this.kliks));
    this.kliks -= removed;
    this.trimVisible(onRemoved);
    return removed;
  }

  // Positions of k random bots (used by the heal effect)
  samplePoints(k) {
    const out = [];
    for (let j = 0; j < k && this.n > 0; j++) {
      const i = Math.floor(Math.random() * this.n);
      out.push([this.px[i], this.py[i], this.pz[i]]);
    }
    return out;
  }

  // Returns true if the shape actually changed
  setShape(i, silent) {
    if (i < 0 || i >= SHAPES.length || i === this.shapeIndex) return false;
    this.shapeIndex = i;
    this.shape = SHAPES[i];
    this.light.color.copy(this.shapeColors[i]);
    this.ripple();
    if (!silent) sfx.shape();
    return true;
  }

  tryStrike() {
    if (this.cooldown > 0 || this.kliks === 0) return false;
    this.strikeTime = 0;
    this.cooldown = this.shape.strikeTime + 0.15;
    this.ripple();
    sfx.strike();
    return true;
  }

  ripple() { this.rippleFront = 0; }

  get striking() { return this.strikeTime >= 0; }
  get strikePhase() { return this.strikeTime >= 0 ? this.strikeTime / this.shape.strikeTime : 0; }

  speedOf(i) { return Math.hypot(this.vx[i], this.vy[i], this.vz[i]); }

  update(dt, t, player) {
    if (this.cooldown > 0) this.cooldown -= dt;
    if (this.strikeTime >= 0) {
      this.strikeTime += dt;
      if (this.strikeTime >= this.shape.strikeTime) this.strikeTime = -1;
    }

    // Where the shape is anchored and which way it faces
    const c = this.ctx;
    c.ax = player.anchor.x; c.ay = player.anchor.y; c.az = player.anchor.z;
    c.bx = player.pos.x; c.by = player.pos.y + 1.0; c.bz = player.pos.z;
    const f = player.aimDir, r = player.right;
    c.f[0] = f.x; c.f[1] = f.y; c.f[2] = f.z;
    c.r[0] = r.x; c.r[1] = r.y; c.r[2] = r.z;
    const ux = r.y * f.z - r.z * f.y, uy = r.z * f.x - r.x * f.z, uz = r.x * f.y - r.y * f.x;
    const ul = Math.hypot(ux, uy, uz) || 1;
    c.u[0] = ux / ul; c.u[1] = uy / ul; c.u[2] = uz / ul;
    c.t = t;
    c.s = this.strikePhase;
    c.size = this.kliks;
    c.tank = this.tank;

    const n = this.n;
    const isTank = this.shape.id === 'tank';
    if (!isTank) this.tankGlow.fill(0, 0, n);
    computeTargets(this.shape, n, c, this.tx, this.ty, this.tz);

    // Spring physics: each bot is pulled toward its spot
    const K = this.shape.K * (this.striking ? 1.6 : 1);
    const D = this.shape.D;
    const px = this.px, py = this.py, pz = this.pz, vx = this.vx, vy = this.vy, vz = this.vz;
    const tx = this.tx, ty = this.ty, tz = this.tz;
    for (let i = 0; i < n; i++) {
      vx[i] += ((tx[i] - px[i]) * K - vx[i] * D) * dt;
      vy[i] += ((ty[i] - py[i]) * K - vy[i] * D) * dt;
      vz[i] += ((tz[i] - pz[i]) * K - vz[i] * D) * dt;
      px[i] += vx[i] * dt;
      py[i] += vy[i] * dt;
      pz[i] += vz[i] * dt;
      if (py[i] < 0.04) { py[i] = 0.04; if (vy[i] < 0) vy[i] *= -0.3; }
    }

    // Glow ripple travels through the swarm
    if (this.rippleFront < 1.1) {
      this.rippleFront += dt * 2.4;
      sfx.click();
    }
    const front = this.rippleFront;
    const decay = Math.exp(-dt * 3.5);

    // Write every bot's position, spin, size and colour into the batch
    const arr = this.mesh.instanceMatrix.array;
    const col = this.mesh.instanceColor.array;
    const mask = this.tankGlow;
    const tierScale = isTank ? 1.25 : 1 + this.tier * 0.15;
    const tint = 0.1 + this.tier * 0.12;
    for (let i = 0; i < n; i++) {
      let g = this.glow[i] * decay;
      if (front < 1.1) {
        const dd = front - i / n;
        if (dd >= 0 && dd < 0.08) g = 1;
      }
      this.glow[i] = g;
      if (isTank && mask[i]) g = Math.max(g, 0.9);

      const s = tierScale * (1 + g * 0.5);
      const a = isTank ? this.spin[i] : this.spin[i] + t * (1.5 + (i % 5) * 0.4);
      const cs = Math.cos(a) * s, sn = Math.sin(a) * s;
      const o = i * 16;
      arr[o] = cs;  arr[o + 1] = 0; arr[o + 2] = -sn; arr[o + 3] = 0;
      arr[o + 4] = 0; arr[o + 5] = s; arr[o + 6] = 0;  arr[o + 7] = 0;
      arr[o + 8] = sn; arr[o + 9] = 0; arr[o + 10] = cs; arr[o + 11] = 0;
      arr[o + 12] = px[i]; arr[o + 13] = py[i]; arr[o + 14] = pz[i]; arr[o + 15] = 1;

      const m = Math.min(1, tint + g);
      const ci = i * 3;
      col[ci] = 0.72 + (0.3 - 0.72) * m;      // silver → cyan
      col[ci + 1] = 0.78 + (1.4 - 0.78) * m;
      col[ci + 2] = 0.86 + (1.8 - 0.86) * m;
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;

    this.light.position.set(c.ax, c.ay + 0.3, c.az);
    this.light.intensity = 8 + Math.min(20, this.kliks / 300) + (this.striking ? 15 : 0);
  }

  // ----- Lookup grid -----
  cellIndex(x, z) {
    const N = this.gridN;
    let cx = Math.floor((x + GRID_HALF) / CELL);
    let cz = Math.floor((z + GRID_HALF) / CELL);
    if (cx < 0) cx = 0; else if (cx >= N) cx = N - 1;
    if (cz < 0) cz = 0; else if (cz >= N) cz = N - 1;
    return cz * N + cx;
  }

  buildGrid() {
    const n = this.n;
    const fill = this.cellFill, start = this.cellStart, sorted = this.sorted, cellOf = this.cellOf;
    const cells = this.gridN * this.gridN;
    fill.fill(0);
    for (let i = 0; i < n; i++) {
      const c = this.cellIndex(this.px[i], this.pz[i]);
      cellOf[i] = c;
      fill[c]++;
    }
    start[0] = 0;
    for (let c = 0; c < cells; c++) {
      start[c + 1] = start[c] + fill[c];
      fill[c] = 0;
    }
    for (let i = 0; i < n; i++) {
      const c = cellOf[i];
      sorted[start[c] + fill[c]] = i;
      fill[c]++;
    }
  }

  // Calls fn(i) for each bot within r of (x, y, z). If fn returns true, it stops early.
  forEachNear(x, y, z, r, fn) {
    const N = this.gridN;
    const r2 = r * r;
    const x0 = Math.max(0, Math.floor((x - r + GRID_HALF) / CELL));
    const x1 = Math.min(N - 1, Math.floor((x + r + GRID_HALF) / CELL));
    const z0 = Math.max(0, Math.floor((z - r + GRID_HALF) / CELL));
    const z1 = Math.min(N - 1, Math.floor((z + r + GRID_HALF) / CELL));
    const start = this.cellStart, sorted = this.sorted;
    for (let cz = z0; cz <= z1; cz++) {
      for (let cx = x0; cx <= x1; cx++) {
        const c = cz * N + cx;
        for (let k = start[c]; k < start[c + 1]; k++) {
          const i = sorted[k];
          if (i >= this.n) continue;
          const dx = this.px[i] - x, dy = this.py[i] - y, dz = this.pz[i] - z;
          if (dx * dx + dy * dy + dz * dz <= r2 && fn(i) === true) return;
        }
      }
    }
  }
}