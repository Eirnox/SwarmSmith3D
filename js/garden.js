// garden.js — the Bloom Garden: grass wave, flowers, blossom trees, pond, fireflies, beacon and arches.

import * as THREE from 'three';
import { BOUNDS } from './world.js';

const MAX_R = 105;         // the bloom wave covers the whole block at this radius
const BLOOM_SPEED = 26;    // metres per second (about 4 seconds in total)
const BEACON = { x: 0, z: -4 };
const ARCHES = [
  { id: 'continue', x: -7, z: -16, color: '#5ae6ff', label: 'CONTINUE ▸ WAVES 6–10' },
  { id: 'rest', x: 7, z: -16, color: '#ff9ad6', label: 'REST ▸ SAVE & QUIT' },
];
const FLOWER_COLORS = ['#ff7eb6', '#ffd84a', '#ffffff', '#b48cff', '#ff9a55', '#7fd8ff'];
const TREE_SPOTS = [[-30, 20], [34, -22], [-40, -34], [28, 40], [-12, 44], [46, 8], [-50, 4]];
const POND = { x: 22, z: 18, r: 5.5 };

function labelSprite(text, color) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 96;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(10, 20, 30, 0.55)';
  g.fillRect(0, 0, 512, 96);
  g.font = 'bold 44px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.shadowColor = color;
  g.shadowBlur = 16;
  g.fillStyle = color;
  g.fillText(text, 256, 50);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  s.scale.set(4.6, 0.86, 1);
  return s;
}

// Smooth pop-in with a little overshoot (0 → 1)
function popIn(k) {
  if (k <= 0) return 0;
  if (k >= 1) return 1;
  const c = 1.7;
  const x = k - 1;
  return 1 + (c + 1) * x * x * x + c * x * x;
}

export class Garden {
  constructor(scene, world, quality) {
    this.world = world;
    const high = quality !== 'low';
    this.high = high;
    this.root = new THREE.Group();
    this.root.visible = false;
    scene.add(this.root);
    this.active = false;
    this.full = false;
    this.bloomR = 0;
    this.lastK = -1;
    this.ox = 0;
    this.oz = 0;
    this.archCd = 0;
    this.inBeacon = false;
    this.frame = 0;
    this.growers = []; // trees, pond, beacon, arches: things that pop in as the wave passes

    // ----- Grass wave -----
    const grassMat = new THREE.MeshLambertMaterial({ color: '#6aa84f', polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    this.grass = new THREE.Mesh(new THREE.CircleGeometry(1, 64), grassMat);
    this.grass.rotation.x = -Math.PI / 2;
    this.grass.position.y = 0.015;
    this.root.add(this.grass);

    // ----- Flowers (one batch for stems, one for flower heads) -----
    const N = (this.nFlowers = high ? 700 : 280);
    this.fx = new Float32Array(N); this.fz = new Float32Array(N);
    this.fs = new Float32Array(N); this.fd = new Float32Array(N);
    this.fp = new Float32Array(N); this.fa = new Float32Array(N);
    const lim = BOUNDS - 2;
    for (let i = 0; i < N; i++) {
      let x = 0, z = 0;
      for (let tries = 0; tries < 20; tries++) {
        x = (Math.random() * 2 - 1) * lim;
        z = (Math.random() * 2 - 1) * lim;
        if (Math.hypot(x - POND.x, z - POND.z) < POND.r + 0.8) continue;
        if (Math.hypot(x - BEACON.x, z - BEACON.z) < 3) continue;
        if (ARCHES.some((a) => Math.hypot(x - a.x, z - a.z) < 2.5)) continue;
        break;
      }
      this.fx[i] = x; this.fz[i] = z;
      this.fs[i] = 0.8 + Math.random() * 0.6;
      this.fp[i] = Math.random() * Math.PI * 2;
    }
    const stemGeo = new THREE.CylinderGeometry(0.02, 0.025, 0.4, 4);
    stemGeo.translate(0, 0.2, 0);
    this.stems = new THREE.InstancedMesh(stemGeo, new THREE.MeshLambertMaterial({ color: '#3f8a3a' }), N);
    this.heads = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.11, 0), new THREE.MeshLambertMaterial({ color: '#ffffff', emissive: '#222222' }), N);
    const col = new THREE.Color();
    for (let i = 0; i < N; i++) {
      col.set(FLOWER_COLORS[Math.floor(Math.random() * FLOWER_COLORS.length)]);
      this.heads.setColorAt(i, col);
    }
    for (const m of [this.stems, this.heads]) {
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      this.root.add(m);
    }

    // ----- Blossom trees -----
    const trunkGeo = new THREE.CylinderGeometry(0.25, 0.35, 3, 6);
    const crownGeo = new THREE.IcosahedronGeometry(1.6, 1);
    const trunkMat = new THREE.MeshLambertMaterial({ color: '#6b4a32' });
    const crownMat = new THREE.MeshLambertMaterial({ color: '#ffb3d1', emissive: '#3a1a28' });
    const treeCount = high ? TREE_SPOTS.length : 4;
    for (let i = 0; i < treeCount; i++) {
      const [x, z] = TREE_SPOTS[i];
      const tree = new THREE.Group();
      const trunk = new THREE.Mesh(trunkGeo, trunkMat);
      trunk.position.y = 1.5;
      tree.add(trunk);
      [[0, 3.8, 0, 1], [-1, 3.3, 0.5, 0.8], [0.9, 3.4, -0.4, 0.85]].forEach(([cx, cy, cz, s]) => {
        const crown = new THREE.Mesh(crownGeo, crownMat);
        crown.position.set(cx, cy, cz);
        crown.scale.setScalar(s);
        tree.add(crown);
      });
      tree.position.set(x, 0, z);
      this.addGrower(tree, 1);
    }

    // ----- Pond -----
    const pond = new THREE.Group();
    const water = new THREE.Mesh(
      new THREE.CircleGeometry(POND.r, 32),
      new THREE.MeshStandardMaterial({ color: '#4aa3d8', roughness: 0.15, metalness: 0.2 })
    );
    water.rotation.x = -Math.PI / 2;
    water.position.y = 0.03;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(POND.r, 0.25, 6, 32), new THREE.MeshLambertMaterial({ color: '#9aa3a8' }));
    rim.rotation.x = -Math.PI / 2;
    rim.position.y = 0.06;
    pond.add(water, rim);
    pond.position.set(POND.x, 0, POND.z);
    this.addGrower(pond, 1);

    // ----- Save beacon (a big glowing flower) -----
    const beacon = new THREE.Group();
    const bStem = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 1.6, 6), new THREE.MeshLambertMaterial({ color: '#3f8a3a' }));
    bStem.position.y = 0.8;
    beacon.add(bStem);
    this.beaconHead = new THREE.Group();
    const petalMat = new THREE.MeshBasicMaterial({ color: '#ff9ad6' });
    const petalGeo = new THREE.BoxGeometry(0.22, 0.06, 0.6);
    petalGeo.translate(0, 0, 0.38);
    for (let i = 0; i < 6; i++) {
      const petal = new THREE.Mesh(petalGeo, petalMat);
      petal.rotation.y = (i / 6) * Math.PI * 2;
      petal.rotation.x = -0.35;
      this.beaconHead.add(petal);
    }
    this.beaconHead.add(new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 8), new THREE.MeshBasicMaterial({ color: '#fff3a0' })));
    this.beaconHead.position.y = 1.65;
    beacon.add(this.beaconHead);
    this.beaconRingMat = new THREE.MeshBasicMaterial({ color: '#ff9ad6', transparent: true, opacity: 0.4, blending: THREE. AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const ring = new THREE.Mesh(new THREE.RingGeometry(1.2, 1.5, 40), this.beaconRingMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.05;
    beacon.add(ring);
    beacon.position.set(BEACON.x, 0, BEACON.z);
    this.beacon = beacon;
    this.addGrower(beacon, 1);

    // ----- Arches -----
    this.archGroups = [];
    for (const a of ARCHES) {
      const g = new THREE.Group();
      const arc = new THREE.Mesh(new THREE.TorusGeometry(1.7, 0.14, 8, 28, Math.PI), new THREE.MeshBasicMaterial({ color: a.color }));
      const shimmer = new THREE.Mesh(
        new THREE.CircleGeometry(1.6, 24, 0, Math.PI),
        new THREE.MeshBasicMaterial({ color: a.color, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })
      );
      const label = labelSprite(a.label, a.color);
      label.position.y = 2.5;
      g.add(arc, shimmer, label);
      g.position.set(a.x, 0, a.z);
      g.userData.shimmer = shimmer.material;
      this.archGroups.push(g);
      this.addGrower(g, 1);
    }

    // ----- Fireflies -----
    const FF = (this.nFlies = high ? 120 : 50);
    this.flyBase = new Float32Array(FF * 3);
    const flyPos = new Float32Array(FF * 3);
    for (let i = 0; i < FF; i++) {
      this.flyBase[i * 3] = (Math.random() * 2 - 1) * 15;
      this.flyBase[i * 3 + 1] = 0.3 + Math.random() * 2.7;
      this.flyBase[i * 3 + 2] = (Math.random() * 2 - 1) * 15;
    }
    this.flyGeo = new THREE.BufferGeometry();
    this.flyGeo.setAttribute('position', new THREE.BufferAttribute(flyPos, 3));
    this.flies = new THREE.Points(this.flyGeo, new THREE.PointsMaterial({
      color: '#eaff8a', size: 0.12, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    this.flies.frustumCulled = false;
    this.root.add(this.flies);

    this.writeFlowers(0); // start with everything hidden
  }

  addGrower(obj, size) {
    obj.userData.base = size;
    obj.userData.d = 0;
    obj.scale.setScalar(0.001);
    this.root.add(obj);
    this.growers.push(obj);
  }

  get done() {
    return this.active && this.bloomR >= MAX_R;
  }

  // Starts the green wave from (x, z). full = final bloom after wave 10 (no beacon or arches)
  startBloom(x, z, full) {
    this.active = true;
    this.full = !!full;
    this.ox = x;
    this.oz = z;
    this.bloomR = 0;
    this.lastK = -1;
    this.archCd = 1.5;
    this.inBeacon = false;
    this.root.visible = true;
    for (let i = 0; i < this.nFlowers; i++) {
      this.fd[i] = Math.hypot(this.fx[i] - x, this.fz[i] - z);
      this.fa[i] = 0;
    }
    for (const g of this.growers) {
      g.userData.d = Math.hypot(g.position.x - x, g.position.z - z);
      g.scale.setScalar(0.001);
    }
    this.beacon.visible = !this.full;
    for (const g of this.archGroups) g.visible = !this.full;
  }

  // The garden appears fully grown at once (used when returning to a save)
  showInstant() {
    this.startBloom(0, 0, false);
    this.bloomR = MAX_R;
    this.fa.fill(1);
    for (const g of this.growers) g.scale.setScalar(g.userData.base);
    this.grass.scale.setScalar(MAX_R);
    this.world.setBloom(1, false);
    this.lastK = 1;
    this.writeFlowers(0);
  }

  hide() {
    this.active = false;
    this.root.visible = false;
    this.world.setBloom(0, false);
    this.lastK = -1;
  }

  update(dt, t, player) {
    if (!this.active) return;
    this.frame++;
    if (this.archCd > 0) this.archCd -= dt;

    // Grow the wave
    if (this.bloomR < MAX_R) this.bloomR = Math.min(MAX_R, this.bloomR + BLOOM_SPEED * dt);
    const k = this.bloomR / MAX_R;
    if (k !== this.lastK) {
      this.lastK = k;
      this.world.setBloom(k, this.full);
      this.grass.scale.setScalar(Math.max(0.001, this.bloomR));
      this.grass.position.set(this.ox, 0.015, this.oz);
    }

    // Trees, pond, beacon and arches pop up as the wave passes them
    for (const g of this.growers) {
      const p = popIn((this.bloomR - g.userData.d) / 8);
      const target = Math.max(0.001, p * g.userData.base);
      if (Math.abs(g.scale.x - target) > 0.0005) g.scale.setScalar(target);
    }

    // Flowers: pop in, then sway (phones update every other frame)
    for (let i = 0; i < this.nFlowers; i++) {
      if (this.fa[i] < 1 && this.bloomR >= this.fd[i]) this.fa[i] = Math.min(1, this.fa[i] + dt * 2.5);
    }
    if (this.high || this.frame % 2 === 0) this.writeFlowers(t);

    // Beacon spins and pulses
    this.beaconHead.rotation.y += dt * 0.8;
    this.beaconRingMat.opacity = 0.25 + 0.2 * Math.sin(t * 3);
    for (const g of this.archGroups) g.userData.shimmer.opacity = 0.16 + 0.1 * Math.sin(t * 4 + g.position.x);

    // Fireflies drift around you
    this.flies.visible = k > 0.6;
    if (this.flies.visible) {
      const pos = this.flyGeo.attributes.position.array;
      const b = this.flyBase;
      for (let i = 0; i < this.nFlies; i++) {
        const o = i * 3;
        pos[o] = player.pos.x + b[o] + Math.sin(t * 0.7 + i) * 1.2;
        pos[o + 1] = b[o + 1] + Math.sin(t * 1.3 + i * 2) * 0.4;
        pos[o + 2] = player.pos.z + b[o + 2] + Math.cos(t * 0.6 + i * 3) * 1.2;
      }
      this.flyGeo.attributes.position.needsUpdate = true;
    }
  }

  writeFlowers(t) {
    const sa = this.stems.instanceMatrix.array;
    const ha = this.heads.instanceMatrix.array;
    for (let i = 0; i < this.nFlowers; i++) {
      const g = popIn(this.fa[i]) * this.fs[i];
      const s = Math.max(0.0001, g);
      const x = this.fx[i], z = this.fz[i];
      const sway = Math.sin(t * 2 + this.fp[i]) * 0.04 * g;
      const o = i * 16;
      sa[o] = s; sa[o + 1] = 0; sa[o + 2] = 0; sa[o + 3] = 0;
      sa[o + 4] = 0; sa[o + 5] = s; sa[o + 6] = 0; sa[o + 7] = 0;
      sa[o + 8] = 0; sa[o + 9] = 0; sa[o + 10] = s; sa[o + 11] = 0;
      sa[o + 12] = x; sa[o + 13] = 0; sa[o + 14] = z; sa[o + 15] = 1;
      ha[o] = s; ha[o + 1] = 0; ha[o + 2] = 0; ha[o + 3] = 0;
      ha[o + 4] = 0; ha[o + 5] = s; ha[o + 6] = 0; ha[o + 7] = 0;
      ha[o + 8] = 0; ha[o + 9] = 0; ha[o + 10] = s; ha[o + 11] = 0;
      ha[o + 12] = x + sway; ha[o + 13] = 0.42 * s; ha[o + 14] = z; ha[o + 15] = 1;
    }
    this.stems.instanceMatrix.needsUpdate = true;
    this.heads.instanceMatrix.needsUpdate = true;
  }

  // Returns 'continue' or 'rest' when you walk through an arch
  checkArch(pos) {
    if (!this.done || this.full || this.archCd > 0) return null;
    for (const a of ARCHES) {
      if (Math.abs(pos.x - a.x) < 1.4 && Math.abs(pos.z - a.z) < 0.5) {
        this.archCd = 2;
        return a.id;
      }
    }
    return null;
  }

  // Returns true once each time you step onto the beacon
  checkBeacon(pos) {
    if (!this.done || this.full) return false;
    const d = Math.hypot(pos.x - BEACON.x, pos.z - BEACON.z);
    if (!this.inBeacon && d < 1.6) { this.inBeacon = true; return true; }
    if (this.inBeacon && d > 2.4) this.inBeacon = false;
    return false;
  }
}