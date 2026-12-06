// world.js — the Port Halcyon city block: streets, towers, billboards, maglev, rain, and the bloom.

import * as THREE from 'three';

export const BOUNDS = 68; // the playable square goes from -68 to +68 metres

// Night and dawn colours for the bloom
const NIGHT = {
  bg: new THREE.Color('#070b18'), fog: new THREE.Color('#0b1224'),
  sky: new THREE.Color('#6d8bc0'), gnd: new THREE.Color('#0b0f18'), moon: new THREE.Color('#9ab8ff'),
};
const DAWN = {
  bg: new THREE.Color('#f0a986'), fog: new THREE.Color('#e9b9a2'),
  sky: new THREE.Color('#ffe0c0'), gnd: new THREE.Color('#3d6a34'), moon: new THREE.Color('#ffd1a0'),
};
const TOWER = new THREE.Color('#1b2438');
const TOWER_GREEN = new THREE.Color('#3c6a46');

// Repeatable random numbers, so the city looks the same every time
function rng(seed) {
  return function () {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function finishTexture(canvas, repeatX, repeatY) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeatX || 1, repeatY || 1);
  return t;
}

function windowCanvas(rand) {
  const c = makeCanvas(64, 128);
  const g = c.getContext('2d');
  g.fillStyle = '#0c1220';
  g.fillRect(0, 0, 64, 128);
  const colors = ['#9fe8ff', '#ffd28a', '#ffffff', '#ff8ad8'];
  for (let y = 4; y < 128; y += 8) {
    for (let x = 4; x < 64; x += 8) {
      if (rand() < 0.45) {
        g.globalAlpha = 0.45 + rand() * 0.55;
        g.fillStyle = colors[Math.floor(rand() * colors.length)];
        g.fillRect(x, y, 4, 5);
      }
    }
  }
  g.globalAlpha = 1;
  return c;
}

function groundCanvas(rand) {
  const c = makeCanvas(256, 256);
  const g = c.getContext('2d');
  g.fillStyle = '#1a1e29';
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1400; i++) {
    g.fillStyle = rand() < 0.5 ? '#20252f' : '#151922';
    g.fillRect(rand() * 256, rand() * 256, 2, 2);
  }
  // Puddles (slightly blue = wet)
  for (let i = 0; i < 3; i++) {
    g.fillStyle = 'rgba(40, 70, 110, 0.35)';
    g.beginPath();
    g.ellipse(rand() * 256, rand() * 256, 20 + rand() * 30, 8 + rand() * 14, rand() * 3, 0, Math.PI * 2);
    g.fill();
  }
  // Paving slab edges
  g.strokeStyle = '#2a3142';
  g.lineWidth = 2;
  g.strokeRect(1, 1, 254, 254);
  return c;
}

function billboardCanvas(text, color) {
  const c = makeCanvas(512, 192);
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(5, 10, 25, 0.55)';
  g.fillRect(0, 0, 512, 192);
  g.strokeStyle = color;
  g.lineWidth = 6;
  g.strokeRect(8, 8, 496, 176);
  g.font = 'bold 64px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.shadowColor = color;
  g.shadowBlur = 24;
  g.fillStyle = color;
  g.fillText(text, 256, 96);
  return c;
}

export function createWorld(scene, quality) {
  const high = quality !== 'low';
  const rand = rng(1234);
  const colliders = [];
  const flickers = [];
  const boardLights = [];
  const towerMats = [];
  let boardScale = 1;

  // ----- Sky, fog and light -----
  scene.background = NIGHT.bg.clone();
  scene.fog = new THREE.FogExp2(NIGHT.fog.clone(), 0.011);
  const hemi = new THREE.HemisphereLight(NIGHT.sky.clone(), NIGHT.gnd.clone(), 1.4);
  scene.add(hemi);
  const moon = new THREE.DirectionalLight(NIGHT.moon.clone(), 1.1);
  moon.position.set(30, 60, 20);
  scene.add(moon);

  // ----- Wet street -----
  const groundTex = finishTexture(groundCanvas(rand), 40, 40);
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(400, 400),
    new THREE.MeshStandardMaterial({ map: groundTex, roughness: 0.35, metalness: 0.3 })
  );
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);

  // Glowing edge of the play area
  const edgeMat = new THREE.MeshBasicMaterial({ color: '#2fd8ff', transparent: true, opacity: 0.55 });
  const edgeLen = BOUNDS * 2 + 1.2;
  const e = BOUNDS + 0.6;
  [[0, -e, edgeLen, 0.25], [0, e, edgeLen, 0.25], [-e, 0, 0.25, edgeLen], [e, 0, 0.25, edgeLen]].forEach(([x, z, w, d]) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.12, d), edgeMat);
    m.position.set(x, 0.06, z);
    scene.add(m);
  });

  // ----- Towers around the block -----
  const winCanvases = [windowCanvas(rand), windowCanvas(rand), windowCanvas(rand)];
  const box = new THREE.BoxGeometry(1, 1, 1);

  function addTower(x, z, w, h, d) {
    const tex = finishTexture(winCanvases[Math.floor(rand() * 3)], Math.max(1, Math.round(w / 6)), Math.max(1, Math.round(h / 10)));
    const mat = new THREE.MeshLambertMaterial({ color: TOWER.clone(), map: tex, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0.85 });
    towerMats.push(mat);
    const m = new THREE.Mesh(box, mat);
    m.scale.set(w, h, d);
    m.position.set(x, h / 2, z);
    scene.add(m);
  }

  // Four sides: u runs along the side, v points outwards
  const START = BOUNDS + 6;
  for (let side = 0; side < 4; side++) {
    let u = -START - 20;
    while (u < START + 20) {
      const w = 10 + rand() * 10;
      const d = 12 + rand() * 10;
      const h = 18 + rand() * 40;
      const cu = u + w / 2;
      const cv = START + d / 2;
      if (side === 0) addTower(cu, -cv, w, h, d);
      else if (side === 1) addTower(cv, cu, d, h, w);
      else if (side === 2) addTower(-cu, cv, w, h, d);
      else addTower(-cv, -cu, d, h, w);
      u += w + 1;
    }
  }

  // Distant skyline (faded by fog)
  const farCount = high ? 22 : 12;
  for (let i = 0; i < farCount; i++) {
    const a = rand() * Math.PI * 2;
    const r = 130 + rand() * 90;
    addTower(Math.cos(a) * r, Math.sin(a) * r, 14 + rand() * 16, 50 + rand() * 80, 14 + rand() * 16);
  }

  // ----- Holographic billboards -----
  const boards = [
    ['PORT HALCYON', '#5ae6ff', 0, -(START - 0.3), 0],
    ['SWEEP: WE KEEP IT CLEAN', '#ff5dd8', START - 0.3, 10, -Math.PI / 2],
    ['NOODLES 24H', '#ffc24a', 15, START - 0.3, Math.PI],
    ['MAGLEV LINE 7', '#7dff9a', -(START - 0.3), -12, Math.PI / 2],
  ];
  boards.forEach(([text, color, x, z, rot]) => {
    const mat = new THREE.MeshBasicMaterial({
      map: finishTexture(billboardCanvas(text, color)),
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(18, 6.75), mat);
    m.position.set(x, 15, z);
    m.rotation.y = rot;
    scene.add(m);
    flickers.push({ mat, seed: rand() * 100 });
    if (high) {
      const light = new THREE.PointLight(color, 300, 45, 2);
      light.position.set(x * 0.85, 10, z * 0.85);
      scene.add(light);
      boardLights.push(light);
    }
  });

  // ----- Maglev line (crosses the block) -----
  const MAG_Z = -30;
  const beam = new THREE.Mesh(new THREE.BoxGeometry(220, 0.8, 2.2), new THREE.MeshLambertMaterial({ color: '#39445c' }));
  beam.position.set(0, 9, MAG_Z);
  scene.add(beam);
  const strip = new THREE.Mesh(new THREE.BoxGeometry(220, 0.1, 0.3), new THREE.MeshBasicMaterial({ color: '#5ae6ff' }));
  strip.position.set(0, 8.55, MAG_Z);
  scene.add(strip);
  const pillarMat = new THREE.MeshLambertMaterial({ color: '#2c3446' });
  for (let x = -60; x <= 60; x += 20) {
    const p = new THREE.Mesh(box, pillarMat);
    p.scale.set(1.2, 9, 1.2);
    p.position.set(x, 4.5, MAG_Z);
    scene.add(p);
    colliders.push({ minX: x - 0.6, maxX: x + 0.6, minZ: MAG_Z - 0.6, maxZ: MAG_Z + 0.6, h: 9 });
  }
  const train = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(28, 2.4, 3), new THREE.MeshLambertMaterial({ color: '#c9d6e6' }));
  const windows = new THREE.Mesh(new THREE.BoxGeometry(26, 0.6, 3.06), new THREE.MeshBasicMaterial({ color: '#9fe8ff' }));
  windows.position.y = 0.3;
  train.add(body, windows);
  train.position.set(-150, 10.6, MAG_Z);
  scene.add(train);
  let trainWait = 3;

  // ----- Props: planters (jump on them) and kiosks -----
  const concrete = new THREE.MeshLambertMaterial({ color: '#3a4152' });
  const leaves = new THREE.MeshLambertMaterial({ color: '#2f6b4a' });
  const kioskMat = new THREE.MeshLambertMaterial({ color: '#24304a' });
  const signMat = new THREE.MeshBasicMaterial({ color: '#ff5dd8' });
  const placed = [];

  function freeSpot(minGap) {
    for (let tries = 0; tries < 40; tries++) {
      const x = (rand() * 2 - 1) * 56;
      const z = (rand() * 2 - 1) * 56;
      if (Math.hypot(x, z - 10) < 13) continue;     // keep the start area clear
      if (Math.hypot(x, z + 10) < 12) continue;     // keep the garden beacon and arches clear
      if (Math.abs(z - MAG_Z) < 4) continue;         // keep away from pillars
      if (placed.some((q) => Math.hypot(q.x - x, q.z - z) < minGap)) continue;
      placed.push({ x, z });
      return { x, z };
    }
    return null;
  }

  for (let i = 0; i < 10; i++) {
    const s = freeSpot(8);
    if (!s) continue;
    const base = new THREE.Mesh(box, concrete);
    base.scale.set(4, 1, 4);
    base.position.set(s.x, 0.5, s.z);
    const top = new THREE.Mesh(box, leaves);
    top.scale.set(3.6, 0.35, 3.6);
    top.position.set(s.x, 1.1, s.z);
    scene.add(base, top);
    colliders.push({ minX: s.x - 2, maxX: s.x + 2, minZ: s.z - 2, maxZ: s.z + 2, h: 1.2 });
  }
  for (let i = 0; i < 6; i++) {
    const s = freeSpot(8);
    if (!s) continue;
    const k = new THREE.Mesh(box, kioskMat);
    k.scale.set(2.4, 2.6, 2.4);
    k.position.set(s.x, 1.3, s.z);
    const sign = new THREE.Mesh(box, signMat);
    sign.scale.set(2.5, 0.25, 2.5);
    sign.position.set(s.x, 2.75, s.z);
    scene.add(k, sign);
    colliders.push({ minX: s.x - 1.2, maxX: s.x + 1.2, minZ: s.z - 1.2, maxZ: s.z + 1.2, h: 2.9 });
  }

  // Street lamps (decoration only)
  const poleMat = new THREE.MeshLambertMaterial({ color: '#2a3142' });
  const lampMat = new THREE.MeshBasicMaterial({ color: '#ffd9a0' });
  const pole = new THREE.CylinderGeometry(0.08, 0.1, 5, 6);
  const bulb = new THREE.SphereGeometry(0.25, 8, 6);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.3;
    const x = Math.cos(a) * 45, z = Math.sin(a) * 45;
    const p = new THREE.Mesh(pole, poleMat);
    p.position.set(x, 2.5, z);
    const b = new THREE.Mesh(bulb, lampMat);
    b.position.set(x, 5.1, z);
    scene.add(p, b);
  }

  // ----- Rain (follows the player) -----
  const RAIN = high ? 1400 : 500;
  const rainPos = new Float32Array(RAIN * 3);
  for (let i = 0; i < RAIN; i++) {
    rainPos[i * 3] = (rand() * 2 - 1) * 25;
    rainPos[i * 3 + 1] = rand() * 22;
    rainPos[i * 3 + 2] = (rand() * 2 - 1) * 25;
  }
  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
  const rainMat = new THREE.PointsMaterial({ color: '#9fdcff', size: 0.07, transparent: true, opacity: 0.55, depthWrite: false });
  const rain = new THREE.Points(rainGeo, rainMat);
  rain.frustumCulled = false;
  scene.add(rain);

  // ----- World functions used by the player, Kliks and drones -----
  function groundAt(x, z, y) {
    let top = 0;
    for (const c of colliders) {
      if (x >= c.minX && x <= c.maxX && z >= c.minZ && z <= c.maxZ && c.h <= y + 0.35 && c.h > top) top = c.h;
    }
    return top;
  }

  function resolveCircle(p, r) {
    let hit = false;
    for (const c of colliders) {
      if (p.y >= c.h - 0.05) continue; // standing on top of it
      const cx = Math.max(c.minX, Math.min(p.x, c.maxX));
      const cz = Math.max(c.minZ, Math.min(p.z, c.maxZ));
      const dx = p.x - cx, dz = p.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= r * r) continue;
      if (d2 > 0.000001) {
        const d = Math.sqrt(d2);
        const push = (r - d) / d;
        p.x += dx * push;
        p.z += dz * push;
      } else {
        const l = p.x - c.minX, rr = c.maxX - p.x, u = p.z - c.minZ, dd = c.maxZ - p.z;
        const m = Math.min(l, rr, u, dd);
        if (m === l) p.x = c.minX - r;
        else if (m === rr) p.x = c.maxX + r;
        else if (m === u) p.z = c.minZ - r;
        else p.z = c.maxZ + r;
      }
      hit = true;
    }
    if (p.x < -BOUNDS) { p.x = -BOUNDS; hit = true; }
    if (p.x > BOUNDS) { p.x = BOUNDS; hit = true; }
    if (p.z < -BOUNDS) { p.z = -BOUNDS; hit = true; }
    if (p.z > BOUNDS) { p.z = BOUNDS; hit = true; }
    return hit;
  }

  // k = 0 (neon night) to 1 (garden dawn). full = the final bloom (towers turn green too)
  function setBloom(k, full) {
    scene.background.copy(NIGHT.bg).lerp(DAWN.bg, k);
    scene.fog.color.copy(NIGHT.fog).lerp(DAWN.fog, k);
    scene.fog.density = 0.011 - 0.004 * k;
    hemi.color.copy(NIGHT.sky).lerp(DAWN.sky, k);
    hemi.groundColor.copy(NIGHT.gnd).lerp(DAWN.gnd, k);
    hemi.intensity = 1.4 + 0.8 * k;
    moon.color.copy(NIGHT.moon).lerp(DAWN.moon, k);
    moon.intensity = 1.1 + 0.9 * k;
    rainMat.opacity = 0.55 * (1 - k);
    rain.visible = k < 0.98;
    boardScale = full ? 1 - k : 1 - 0.7 * k;
    for (const l of boardLights) l.intensity = 300 * boardScale;
    const tk = full ? k : 0;
    for (const m of towerMats) {
      m.color.copy(TOWER).lerp(TOWER_GREEN, tk);
      m.emissiveIntensity = 0.85 - 0.5 * tk;
    }
  }

  function update(dt, t, focus) {
    // Rain falls and wraps around the player
    if (rain.visible) {
      rain.position.set(focus.x, 0, focus.z);
      const fall = 26 * dt;
      for (let i = 1; i < rainPos.length; i += 3) {
        rainPos[i] -= fall;
        if (rainPos[i] < 0) rainPos[i] += 22;
      }
      rainGeo.attributes.position.needsUpdate = true;
    }

    // Billboards flicker now and then
    for (const f of flickers) {
      const s = Math.sin(t * 2.3 + f.seed) + Math.sin(t * 17 + f.seed * 3);
      f.mat.opacity = (s > 1.75 ? 0.35 : 0.95) * boardScale;
    }

    // Maglev train passes every few seconds
    if (trainWait > 0) {
      trainWait -= dt;
    } else {
      train.position.x += 38 * dt;
      if (train.position.x > 150) { train.position.x = -150; trainWait = 6 + rand() * 6; }
    }
  }

  return { bounds: BOUNDS, colliders, groundAt, resolveCircle, update, setBloom };
}