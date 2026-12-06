// heal.js — the "hover and absorb" heal: Kliks circle you, then streak in one by one.

import * as THREE from 'three';
import { sfx } from './audio.js';

export const HEAL_KLIKS = 50;   // Kliks used by one heal
export const HEAL_HP = 25;      // HP from one full heal
const HP_PER_KLIK = HEAL_HP / HEAL_KLIKS;
const MAX = 64;
const LIFT_TIME = 0.3;          // seconds to fly up into orbit
const ABSORB_START = 1.0;       // when the first Klik streaks in
const ABSORB_SPREAD = 0.45;     // time between the first and last Klik starting to streak in
const FLY_SPEED = 16;           // metres per second when streaking in

export class Healer {
  constructor(scene, fx) {
    this.fx = fx;
    this.x = new Float32Array(MAX);
    this.y = new Float32Array(MAX);
    this.z = new Float32Array(MAX);
    this.ang = new Float32Array(MAX);
    this.ring = new Uint8Array(MAX);
    this.absorbAt = new Float32Array(MAX);
    this.state = new Uint8Array(MAX); // 0 = gone, 1 = hovering, 2 = streaking in
    this.n = 0;
    this.left = 0;
    this.t = 0;
    this.gained = 0;
    this.active = false;

    const geo = new THREE.ConeGeometry(0.075, 0.07, 3);
    const mat = new THREE.MeshBasicMaterial({ color: '#6dff9a' });
    this.mesh = new THREE.InstancedMesh(geo, mat, MAX);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    scene.add(this.mesh);

    this.light = new THREE.PointLight('#6dff9a', 0, 6, 2);
    scene.add(this.light);
  }

  // points = list of [x, y, z] where the detached Kliks were
  start(points) {
    const n = Math.min(MAX, points.length);
    for (let i = 0; i < n; i++) {
      this.x[i] = points[i][0];
      this.y[i] = points[i][1];
      this.z[i] = points[i][2];
      this.state[i] = 1;
      this.ring[i] = i % 2;
      this.ang[i] = (i / n) * Math.PI * 4;
      this.absorbAt[i] = ABSORB_START + ABSORB_SPREAD * (n > 1 ? i / (n - 1) : 0);
    }
    this.n = n;
    this.left = n;
    this.t = 0;
    this.gained = 0;
    this.active = n > 0;
    if (this.active) sfx.healStart();
  }

  // Returns the HP gained during this step
  update(dt, player) {
    if (!this.active) return 0;
    this.t += dt;
    const t = this.t;
    const px = player.pos.x, py = player.pos.y, pz = player.pos.z;
    const chestY = py + 1.2;
    const radius = Math.max(0.55, 1.25 - Math.max(0, t - LIFT_TIME) * 0.6); // spiral inward
    const spin = (3 + t * 9) * dt;                                        // spin faster and faster
    const follow = Math.min(1, dt * (t < LIFT_TIME ? 7 : 16));
    const arr = this.mesh.instanceMatrix.array;
    let gained = 0;
    let j = 0;

    for (let i = 0; i < this.n; i++) {
      if (this.state[i] === 0) continue;
      if (this.state[i] === 1 && t >= this.absorbAt[i]) this.state[i] = 2;

      if (this.state[i] === 1) {
        // Hover: two tilted rings spinning in opposite directions
        const dir = this.ring[i] ? -1 : 1;
        this.ang[i] += spin * dir;
        const a = this.ang[i];
        const baseY = py + (this.ring[i] ? 0.75 : 1.4);
        const tx = px + Math.cos(a) * radius;
        const ty = baseY + Math.sin(a) * 0.22 * dir;
        const tz = pz + Math.sin(a) * radius;
        this.x[i] += (tx - this.x[i]) * follow;
        this.y[i] += (ty - this.y[i]) * follow;
        this.z[i] += (tz - this.z[i]) * follow;
      } else {
        // Absorb: streak into your chest
        const dx = px - this.x[i], dy = chestY - this.y[i], dz = pz - this.z[i];
        const d = Math.hypot(dx, dy, dz) || 0.001;
        const step = FLY_SPEED * dt;
        if (d <= step + 0.12) {
          this.state[i] = 0;
          this.left--;
          gained += HP_PER_KLIK;
          sfx.healTick();
          this.fx.burst(px, chestY, pz, '#6dff9a', 2, 2);
          continue;
        }
        this.x[i] += (dx / d) * step;
        this.y[i] += (dy / d) * step;
        this.z[i] += (dz / d) * step;
      }

      // Draw this Klik (spinning, a bit bigger while streaking in)
      const s = this.state[i] === 2 ? 1.6 : 1.3;
      const r = t * 8 + i;
      const c = Math.cos(r) * s, sn = Math.sin(r) * s;
      const o = j * 16;
      arr[o] = c;  arr[o + 1] = 0; arr[o + 2] = -sn; arr[o + 3] = 0;
      arr[o + 4] = 0; arr[o + 5] = s; arr[o + 6] = 0; arr[o + 7] = 0;
      arr[o + 8] = sn; arr[o + 9] = 0; arr[o + 10] = c; arr[o + 11] = 0;
      arr[o + 12] = this.x[i]; arr[o + 13] = this.y[i]; arr[o + 14] = this.z[i]; arr[o + 15] = 1;
      j++;
    }

    this.mesh.count = j;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.light.position.set(px, py + 1.1, pz);
    this.light.intensity = 10;
    this.gained += gained;
    if (this.left <= 0) this.finish(player);
    return gained;
  }

  finish(player) {
    this.active = false;
    this.mesh.count = 0;
    this.light.intensity = 0;
    sfx.healDone();
    const p = player.pos;
    this.fx.ring(p.x, 0.08, p.z, '#6dff9a', 3, 0.6);
    this.fx.burst(p.x, p.y + 1.2, p.z, '#6dff9a', 24, 4);
    if (this.gained >= 0.5) this.fx.pop('+' + Math.round(this.gained) + ' HP', p.x, p.y + 2.2, p.z, 'heal big');
  }

  // HP is full: send the leftover Kliks back to the swarm. Returns how many went back.
  release(swarm, player) {
    if (!this.active) return 0;
    let back = 0;
    for (let i = 0; i < this.n; i++) {
      if (this.state[i] === 0) continue;
      back += swarm.add(1, this.x[i], this.y[i], this.z[i], 0);
      this.state[i] = 0;
    }
    this.left = 0;
    this.finish(player);
    return back;
  }

  clear() {
    this.active = false;
    this.n = 0;
    this.left = 0;
    this.mesh.count = 0;
    this.light.intensity = 0;
  }
}