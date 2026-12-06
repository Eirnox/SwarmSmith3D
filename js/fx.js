// fx.js — game feel: sparks, shockwave rings, screen shake, hit-stop, and pop-up numbers.

import * as THREE from 'three';

export class FX {
  constructor(scene, camera, quality) {
    this.camera = camera;
    const M = (this.maxSparks = quality === 'low' ? 250 : 500);

    // ----- Sparks (one batch for all of them) -----
    this.sx = new Float32Array(M); this.sy = new Float32Array(M); this.sz = new Float32Array(M);
    this.svx = new Float32Array(M); this.svy = new Float32Array(M); this.svz = new Float32Array(M);
    this.life = new Float32Array(M); this.maxLife = new Float32Array(M);
    this.cr = new Float32Array(M); this.cg = new Float32Array(M); this.cb = new Float32Array(M);
    this.sparkCount = 0;
    this.sparkMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.07, 0.07, 0.07),
      new THREE.MeshBasicMaterial({ color: '#ffffff' }),
      M
    );
    this.sparkMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.sparkMesh.setColorAt(0, new THREE.Color(1, 1, 1));
    this.sparkMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.sparkMesh.frustumCulled = false;
    this.sparkMesh.count = 0;
    scene.add(this.sparkMesh);

    // ----- Shockwave rings -----
    this.rings = [];
    const ringGeo = new THREE.RingGeometry(0.85, 1, 40);
    ringGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 12; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: '#ffffff', transparent: true, opacity: 0, side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending, depthWrite: false,
      });
      const mesh = new THREE.Mesh(ringGeo, mat);
      mesh.visible = false;
      scene.add(mesh);
      this.rings.push({ mesh, mat, t: 0, dur: 1, size: 1, active: false });
    }

    // ----- Shake and hit-stop -----
    this.trauma = 0;
    this.shakeVec = new THREE.Vector3();
    this.stopTime = 0;

    // ----- Pop-up numbers (reused text boxes) -----
    this.popEls = [];
    this.popIndex = 0;
    const box = document.getElementById('popups');
    for (let i = 0; i < 28; i++) {
      const el = document.createElement('div');
      el.className = 'pop';
      el.style.display = 'none';
      box.appendChild(el);
      this.popEls.push(el);
    }

    this._v = new THREE.Vector3();
    this._c = new THREE.Color();
  }

  burst(x, y, z, color, count, speed) {
    const c = this._c.set(color);
    const M = this.maxSparks;
    for (let k = 0; k < count; k++) {
      let i;
      if (this.sparkCount < M) i = this.sparkCount++;
      else i = Math.floor(Math.random() * M); // full: replace a random old spark
      const u = Math.random() * 2 - 1;
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(1 - u * u);
      const v = speed * (0.3 + Math.random() * 0.7);
      this.sx[i] = x; this.sy[i] = y; this.sz[i] = z;
      this.svx[i] = Math.cos(a) * r * v;
      this.svy[i] = u * v + speed * 0.4;
      this.svz[i] = Math.sin(a) * r * v;
      const life = 0.35 + Math.random() * 0.45;
      this.life[i] = life;
      this.maxLife[i] = life;
      this.cr[i] = c.r; this.cg[i] = c.g; this.cb[i] = c.b;
    }
  }

  ring(x, y, z, color, size, dur) {
    let r = this.rings.find((o) => !o.active);
    if (!r) r = this.rings[0];
    r.active = true;
    r.t = 0;
    r.dur = dur || 0.5;
    r.size = size || 2;
    r.mat.color.set(color);
    r.mesh.position.set(x, y, z);
    r.mesh.visible = true;
  }

  shake(amount) { this.trauma = Math.min(1, this.trauma + amount); }

  hitStop(sec) { this.stopTime = Math.max(this.stopTime, sec); }

  // Returns true while the game should freeze for a hit-stop
  frozen(dt) {
    if (this.stopTime > 0) { this.stopTime -= dt; return true; }
    return false;
  }

  getShake() {
    if (this.trauma <= 0.001) return null;
    const s = this.trauma * this.trauma * 0.5;
    return this.shakeVec.set((Math.random() * 2 - 1) * s, (Math.random() * 2 - 1) * s, (Math.random() * 2 - 1) * s);
  }

  pop(text, x, y, z, cls) {
    const v = this._v.set(x, y, z).project(this.camera);
    if (v.z > 1 || v.x < -1.1 || v.x > 1.1 || v.y < -1.1 || v.y > 1.1) return;
    const el = this.popEls[this.popIndex];
    this.popIndex = (this.popIndex + 1) % this.popEls.length;
    el.className = 'pop' + (cls ? ' ' + cls : '');
    el.textContent = text;
    el.style.left = ((v.x * 0.5 + 0.5) * window.innerWidth) + 'px';
    el.style.top = ((-v.y * 0.5 + 0.5) * window.innerHeight) + 'px';
    el.style.display = 'block';
    el.style.animation = 'none';
    void el.offsetWidth; // restarts the animation
    el.style.animation = '';
  }

  update(dt) {
    this.trauma = Math.max(0, this.trauma - dt * 1.6);

    // Sparks: fall, bounce, fade
    const arr = this.sparkMesh.instanceMatrix.array;
    const col = this.sparkMesh.instanceColor.array;
    let i = 0;
    while (i < this.sparkCount) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        const l = --this.sparkCount;
        this.sx[i] = this.sx[l]; this.sy[i] = this.sy[l]; this.sz[i] = this.sz[l];
        this.svx[i] = this.svx[l]; this.svy[i] = this.svy[l]; this.svz[i] = this.svz[l];
        this.life[i] = this.life[l]; this.maxLife[i] = this.maxLife[l];
        this.cr[i] = this.cr[l]; this.cg[i] = this.cg[l]; this.cb[i] = this.cb[l];
        continue;
      }
      this.svy[i] -= 12 * dt;
      this.sx[i] += this.svx[i] * dt;
      this.sy[i] += this.svy[i] * dt;
      this.sz[i] += this.svz[i] * dt;
      if (this.sy[i] < 0.03) { this.sy[i] = 0.03; this.svy[i] *= -0.4; this.svx[i] *= 0.7; this.svz[i] *= 0.7; }

      const s = 0.4 + (this.life[i] / this.maxLife[i]);
      const o = i * 16;
      arr[o] = s; arr[o + 1] = 0; arr[o + 2] = 0; arr[o + 3] = 0;
      arr[o + 4] = 0; arr[o + 5] = s; arr[o + 6] = 0; arr[o + 7] = 0;
      arr[o + 8] = 0; arr[o + 9] = 0; arr[o + 10] = s; arr[o + 11] = 0;
      arr[o + 12] = this.sx[i]; arr[o + 13] = this.sy[i]; arr[o + 14] = this.sz[i]; arr[o + 15] = 1;
      const ci = i * 3;
      col[ci] = this.cr[i]; col[ci + 1] = this.cg[i]; col[ci + 2] = this.cb[i];
      i++;
    }
    this.sparkMesh.count = this.sparkCount;
    this.sparkMesh.instanceMatrix.needsUpdate = true;
    this.sparkMesh.instanceColor.needsUpdate = true;

    // Rings: grow and fade
    for (const r of this.rings) {
      if (!r.active) continue;
      r.t += dt;
      const k = r.t / r.dur;
      if (k >= 1) { r.active = false; r.mesh.visible = false; continue; }
      const sc = r.size * (0.25 + 0.75 * k);
      r.mesh.scale.set(sc, 1, sc);
      r.mat.opacity = (1 - k) * 0.85;
    }
  }

  clear() {
    this.sparkCount = 0;
    this.sparkMesh.count = 0;
    this.trauma = 0;
    this.stopTime = 0;
    for (const r of this.rings) { r.active = false; r.mesh.visible = false; }
    for (const el of this.popEls) el.style.display = 'none';
  }
}