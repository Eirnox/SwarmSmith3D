// shapes.js — each shape's stats, and where every Klik goes to form it (in 3D).

// dps = damage per second for each Klik touching an enemy
// K / D = how stiff / how damped the Kliks are when snapping into place
// special = handled by its own file (the tank is built by tank.js)
export const SHAPES = [
  { id: 'cloud',  name: 'Cloud',  key: '1', color: '#5ae6ff', unlockWave: 1, dps: 1.2, knock: 0.8, speedBonus: 0.05, moveSpeed: 1.1,  K: 60,  D: 9,  strikeTime: 0.5,  strikeMult: 2.5 },
  { id: 'blade',  name: 'Blade',  key: '2', color: '#ffd84a', unlockWave: 1, dps: 1.0, knock: 1.2, speedBonus: 0.12, moveSpeed: 1.0,  K: 260, D: 20, strikeTime: 0.55, strikeMult: 3 },
  { id: 'shield', name: 'Shield', key: '3', color: '#6bb8ff', unlockWave: 2, dps: 0.4, knock: 4,   speedBonus: 0,    moveSpeed: 0.75, K: 300, D: 24, strikeTime: 0.35, strikeMult: 3, blocks: true },
  { id: 'fist',   name: 'Fist',   key: '4', color: '#ff9a55', unlockWave: 3, dps: 1.4, knock: 3,   speedBonus: 0.06, moveSpeed: 0.9,  K: 220, D: 18, strikeTime: 0.45, strikeMult: 4 },
  { id: 'drill',  name: 'Drill',  key: '5', color: '#c78bff', unlockWave: 4, dps: 3.2, knock: 0.3, speedBonus: 0,    moveSpeed: 0.8,  K: 300, D: 22, strikeTime: 0.7,  strikeMult: 2 },
  { id: 'tank',   name: 'Tank',   key: '6', color: '#7fe0ff', unlockWave: 1, dps: 0.6, knock: 3,   speedBonus: 0,    moveSpeed: 0.8,  K: 400, D: 26, strikeTime: 0.3,  strikeMult: 1, special: true },
  // Meteor Hammer: hold STRIKE to charge, release to slam (handled by hammer.js). Very stiff so the ball stays solid while swinging.
  { id: 'hammer', name: 'Hammer', key: '7', color: '#ff6b3d', unlockWave: 1, dps: 0.5, knock: 2.5, speedBonus: 0.03, moveSpeed: 0.9,  K: 1600, D: 55, strikeTime: 0.5, strikeMult: 1 },
];

const GOLDEN = 2.399963; // golden angle: spreads points evenly

// 14 evenly spread directions for the hammer ball's spikes
const SPIKES = 14;
const SPIKE_DIR = [];
for (let i = 0; i < SPIKES; i++) {
  const y = 1 - (2 * (i + 0.5)) / SPIKES;
  const r = Math.sqrt(1 - y * y);
  const a = i * GOLDEN;
  SPIKE_DIR.push([Math.cos(a) * r, y, Math.sin(a) * r]);
}

// c = { ax,ay,az: hand point, bx,by,bz: body centre, f: forward, r: right, u: up, t: time, s: strike progress 0-1,
//       size: your real Klik count (shapes grow with it), tank: the tank builder, glow: tank glow mask,
//       hammer: the Meteor Hammer (ball position, size and spin) }
// Writes the target position of each of the n visible Kliks into tx / ty / tz.
export function computeTargets(shape, n, c, tx, ty, tz) {
  if (n <= 0) return;
  const root = Math.sqrt(Math.max(n, c.size || n));
  const p = c.s > 0 ? Math.sin(Math. PI * c.s) : 0; // 0 → 1 → 0 during a strike
  const fx = c.f[0], fy = c.f[1], fz = c.f[2];
  const rx = c.r[0], ry = c.r[1], rz = c.r[2];
  const ux = c.u[0], uy = c.u[1], uz = c.u[2];

  switch (shape.id) {
    case 'cloud': {
      // A swirling sphere around your body; strike = shockwave burst
      const R = (1.1 + 0.035 * root) * (1 + 1.3 * p);
      const rot = c.t * 0.8;
      for (let i = 0; i < n; i++) {
        const k = (i + 0.5) / n;
        const yy = 1 - 2 * k;
        const rr = Math.sqrt(1 - yy * yy);
        const a = i * GOLDEN + rot;
        const shell = R * (0.55 + 0.45 * ((i * 7919) % 13) / 13);
        tx[i] = c.bx + Math.cos(a) * rr * shell;
        ty[i] = Math.max(0.1, c.by + 0.2 + yy * shell * 0.7);
        tz[i] = c.bz + Math.sin(a) * rr * shell;
      }
      break;
    }
    case 'blade': {
      // A long sword from your hand; strike = double sweep left and right
      const L = 1.6 + 0.085 * root;
      const sweep = c.s > 0 ? Math.sin(c.s * Math.PI * 2) * 1.4 : 0;
      const cs = Math.cos(sweep), sn = Math.sin(sweep);
      const dx = fx * cs + rx * sn, dy = fy * cs + ry * sn, dz = fz * cs + rz * sn;
      const wx = rx * cs - fx * sn, wy = ry * cs - fy * sn, wz = rz * cs - fz * sn;
      const halfH = 0.08 + 0.002 * root;
      for (let i = 0; i < n; i++) {
        const f = (i + 0.5) / n;
        const d = 0.3 + f * L;
        const h = (((i * 7919) % 11) / 5 - 1) * halfH * (1 - 0.75 * f);
        const w = (((i * 104729) % 7) / 3 - 1) * 0.025;
        tx[i] = c.ax + dx * d + ux * h + wx * w;
        ty[i] = c.ay + dy * d + uy * h + wy * w;
        tz[i] = c.az + dz * d + uz * h + wz * w;
      }
      break;
    }
    case 'shield': {
      // A curved wall in front of you; strike = bash forward
      const D = 1.5 + 1.8 * p;
      const R = 0.8 + 0.022 * root;
      for (let i = 0; i < n; i++) {
        const k = (i + 0.5) / n;
        const r = R * Math.sqrt(k);
        const a = i * GOLDEN;
        const b = Math.cos(a) * r, h = Math.sin(a) * r;
        const fwd = D - 0.3 * (r / R) * (r / R);
        tx[i] = c.ax + fx * fwd + rx * b + ux * h;
        ty[i] = Math.max(0.05, c.ay + fy * fwd + ry * b + uy * h);
        tz[i] = c.az + fz * fwd + rz * b + uz * h;
      }
      break;
    }
    case 'fist': {
      // A dense ball in front of you; strike = long punch
      const dist = 1.6 + 0.012 * root + 5 * p;
      const R = 0.3 + 0.012 * root;
      const cx = c.ax + fx * dist, cy = c.ay + fy * dist, cz = c.az + fz * dist;
      const rot = c.t * 3;
      for (let i = 0; i < n; i++) {
        const k = (i + 0.5) / n;
        const yy = 1 - 2 * k;
        const rr = Math.sqrt(1 - yy * yy);
        const a = i * GOLDEN + rot;
        const s = R * (0.55 + 0.45 * ((i * 7919) % 10) / 10);
        tx[i] = cx + Math.cos(a) * rr * s;
        ty[i] = Math.max(0.05, cy + yy * s);
        tz[i] = cz + Math.sin(a) * rr * s;
      }
      break;
    }
    case 'drill': {
      // A spinning cone; strike = lunge forward
      const L = 1.2 + 0.05 * root + 2.5 * p;
      const B = 0.25 + 0.009 * root;
      const spin = c.t * 16;
      for (let i = 0; i < n; i++) {
        const u = (i + 0.5) / n;
        const f = 1 - Math.sqrt(1 - u); // more Kliks near the base
        const d = 0.4 + f * L;
        const rad = B * (1 - f);
        const a = i * GOLDEN + spin;
        const b = Math.cos(a) * rad, h = Math.sin(a) * rad;
        tx[i] = c.ax + fx * d + rx * b + ux * h;
        ty[i] = Math.max(0.05, c.ay + fy * d + ry * b + uy * h);
        tz[i] = c.az + fz * d + rz * b + uz * h;
      }
      break;
    }
    case 'tank': {
      // The tank builder decides where every Klik goes
      if (c.tank) {
        c.tank.writeTargets(n, c, tx, ty, tz, c.glow);
      } else {
        for (let i = 0; i < n; i++) { tx[i] = c.bx; ty[i] = c.by; tz[i] = c.bz; }
      }
      break;
    }
    case 'hammer': {
      // A spiked ball on a chain. hammer.js decides where the ball is (resting, swinging, flying, returning).
      const h = c.hammer;
      if (!h) {
        for (let i = 0; i < n; i++) { tx[i] = c.bx; ty[i] = c.by; tz[i] = c.bz; }
        break;
      }
      // Chain Kliks come first, so the build ripple runs from your hand down the chain, then fills the ball
      const nc = n >= 40 ? Math.floor(n * 0.15) : 0;
      const bx = h.ballX, by = h.ballY, bz = h.ballZ, R = h.ballR;

      // Chain: from your hand to the ball's surface, sagging a little when slack
      const dx = bx - c.ax, dy = by - c.ay, dz = bz - c.az;
      const len = Math.hypot(dx, dy, dz) || 0.001;
      const reach = Math.max(0, 1 - (R * 0.8) / len);
      const sag = h.sag * len;
      const twist = c.t * 6;
      for (let i = 0; i < nc; i++) {
        const g = ((i + 0.5) / nc) * reach;
        const a = i * GOLDEN + twist;
        const w = 0.05;
        tx[i] = c.ax + dx * g + Math.cos(a) * w;
        ty[i] = Math.max(0.05, c.ay + dy * g - sag * 4 * g * (1 - g) + Math.sin(a) * w);
        tz[i] = c.az + dz * g + Math.sin(a + 1.3) * w;
      }

      // Ball: a solid sphere with spikes, tumbling as it spins
      const nb = n - nc;
      const cs = Math.cos(h.spin), sn = Math.sin(h.spin);
      const c2 = Math.cos(h.spin * 0.6), s2 = Math.sin(h.spin * 0.6);
      for (let j = 0; j < nb; j++) {
        const i = nc + j;
        let ox, oy, oz, s;
        if (j % 9 === 4) {
          // Spikes: short rows of Kliks sticking out of the ball
          const q = ((j - 4) / 9) | 0;
          const sp = SPIKE_DIR[q % SPIKES];
          ox = sp[0]; oy = sp[1]; oz = sp[2];
          s = R * (1.0 + 0.5 * ((Math.floor(q / SPIKES) % 4) / 3));
        } else {
          const k = (j + 0.5) / nb;
          const yy = 1 - 2 * k;
          const rr = Math.sqrt(Math.max(0, 1 - yy * yy));
          const a = j * GOLDEN;
          ox = Math.cos(a) * rr; oy = yy; oz = Math.sin(a) * rr;
          s = R * (0.6 + 0.4 * ((j * 7919) % 10) / 10);
        }
        // Tumble: turn around the up axis, then tip over
        const x1 = ox * cs - oz * sn, z1 = ox * sn + oz * cs;
        const y2 = oy * c2 - z1 * s2, z2 = oy * s2 + z1 * c2;
        tx[i] = bx + x1 * s;
        ty[i] = Math.max(0.05, by + y2 * s);
        tz[i] = bz + z2 * s;
      }
      break;
    }
  }
}