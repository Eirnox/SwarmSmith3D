// enemies.js — Sweep drones, the Crusher Prime mini-boss, bolts, scrap drops, chests and waves.

import * as THREE from 'three';
import { sfx } from './audio.js';
import { BOUNDS } from './world.js';

export const TOTAL_WAVES = 10;
export const KLIK_CORE = 20; // this many Kliks can never be destroyed
const MAX_ALIVE = 24;
const SLAM_R = 4.5;
const WINDUP = 0.25;         // red warning flash before a bite

// Bite attack: hpBite = HP per bite, biteKliks = Kliks per bite, biteCd = seconds between bites
// Zapper keeps the old gentle touch damage (touchHp per second, touchKliks per second)
const TYPES = {
  sweeper: { name: 'sweeper', r: 0.5,  hp: 25,   speed: 5.2, hpBite: 8,  biteKliks: 8,  biteCd: 0.8, reward: 6,   mass: 1,  y: 0.35, color: '#ff4d5e' },
  zapper:  { name: 'zapper',  r: 0.5,  hp: 35,   speed: 3.6, touchHp: 3, touchKliks: 6,              reward: 9,   mass: 1,  y: 2.2,  color: '#ff5dd8', shoots: true },
  crusher: { name: 'crusher', r: 0.95, hp: 220,  speed: 2.2, hpBite: 20, biteKliks: 20, biteCd: 1.4, reward: 30,  mass: 4,  y: 1.1,  color: '#ff8a3c', eats: true, bar: true, chest: 0.35 },
  prime:   { name: 'prime',   r: 2.0,  hp: 1400, speed: 1.8, hpBite: 30, biteKliks: 35, biteCd: 1.8, reward: 120, mass: 14, y: 2.3,  color: '#ff3b3b', eats: true, bar: true, boss: true, chest: 1 },
  golden:  { name: 'golden',  r: 0.5,  hp: 60,   speed: 6.5,                                         reward: 50,  mass: 1,  y: 0.35, color: '#ffd84a', flees: true, allGold: true },
};
const BOLT_HP = 6;
const SLAM_HP = 40;

// Shared shapes (made once, reused by every drone)
const GEO = {
  disc: new THREE.CylinderGeometry(0.5, 0.5, 0.28, 14),
  discRing: new THREE.TorusGeometry(0.5, 0.05, 6, 18),
  zapBody: new THREE.OctahedronGeometry(0.45),
  zapCore: new THREE.SphereGeometry(0.18, 10, 8),
  zapFin: new THREE.BoxGeometry(1.2, 0.05, 0.2),
  crushBody: new THREE.BoxGeometry(1.5, 1.6, 1.4),
  crushVisor: new THREE.BoxGeometry(1.2, 0.18, 0.05),
  crushLeg: new THREE.BoxGeometry(0.35, 0.6, 0.5),
  bolt: new THREE.SphereGeometry(0.16, 8, 6),
  scrap: new THREE.OctahedronGeometry(0.13),
  chest: new THREE.BoxGeometry(0.7, 0.5, 0.5),
  chestBand: new THREE.BoxGeometry(0.72, 0.1, 0.52),
  bar: new THREE.PlaneGeometry(1.6, 0.16),
};
const BAR_BG = new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, opacity: 0.6, depthTest: false });
const BAR_FILL = new THREE.MeshBasicMaterial({ color: '#ff4d5e', depthTest: false });
const BOLT_MAT = new THREE.MeshBasicMaterial({ color: '#ff5dd8' });
const EMISSIVE = ['#000000', '#ffffff', '#ff2030']; // normal, hit flash, bite warning

function buildMesh(T) {
  const g = new THREE.Group();
  const mat = new THREE.MeshLambertMaterial({ color: T.name === 'golden' ? '#b8902a' : '#2a2f3a', emissive: '#000000' });
  const glow = new THREE.MeshBasicMaterial({ color: T.color });
  if (T.name === 'sweeper' || T.name === 'golden') {
    const ring = new THREE.Mesh(GEO.discRing, glow);
    ring.rotation.x = Math.PI / 2;
    g.add(new THREE.Mesh(GEO.disc, mat), ring);
  } else if (T.name === 'zapper') {
    g.add(new THREE.Mesh(GEO.zapBody, mat), new THREE.Mesh(GEO.zapCore, glow), new THREE.Mesh(GEO.zapFin, mat));
  } else {
    const visor = new THREE.Mesh(GEO.crushVisor, glow);
    visor.position.set(0, 0.35, -0.71);
    const legL = new THREE. Mesh(GEO.crushLeg, mat);
    legL.position.set(-0.45, -1.0, 0);
    const legR = new THREE.Mesh(GEO.crushLeg, mat);
    legR.position.set(0.45, -1.0, 0);
    g.add(new THREE.Mesh(GEO.crushBody, mat), visor, legL, legR);
    g.userData.legs = [legL, legR];
    if (T.boss) g.scale.setScalar(2.1);
  }
  g.userData.mat = mat;
  return g;
}

function buildBar(scene) {
  const g = new THREE.Group();
  const bg = new THREE.Mesh(GEO.bar, BAR_BG);
  const fill = new THREE. Mesh(GEO.bar, BAR_FILL);
  bg.renderOrder = 10;
  fill.renderOrder = 11;
  g.add(bg, fill);
  g.visible = false;
  scene.add(g);
  return { g, fill };
}

export class EnemyManager {
  constructor(scene, world, fx, swarm, player) {
    this.scene = scene;
    this.world = world;
    this.fx = fx;
    this.swarm = swarm;
    this.player = player;
    this.pools = { sweeper: [], zapper: [], crusher: [], prime: [], golden: [] };
    this.list = [];
    this.bolts = [];
    this.drops = [];
    this.chestMeshes = [];

    const scrapMat = new THREE.MeshLambertMaterial({ color: '#9fb4c8', emissive: '#1b6f88' });
    const goldMat = new THREE.MeshLambertMaterial({ color: '#ffd84a', emissive: '#a07000' });
    this.scrapMesh = new THREE.InstancedMesh(GEO.scrap, scrapMat, 300);
    this.goldMesh = new THREE.InstancedMesh(GEO.scrap, goldMat, 120);
    for (const m of [this.scrapMesh, this.goldMesh]) {
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      m.count = 0;
      scene.add(m);
    }
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._s = new THREE.Vector3();
    this._e = new THREE.Euler();
    this.reset();
  }

  reset() {
    for (const e of this.list) { e.alive = false; e.mesh.visible = false; if (e.bar) e.bar.g.visible = false; }
    for (const b of this.bolts) { b.alive = false; b.mesh.visible = false; }
    for (const d of this.drops) d.alive = false;
    for (const c of this.chestMeshes) c.visible = false;
    this.wave = 0;
    this.queue = [];
    this.waveActive = false;
    this.runWon = false;
    this.nextWaveTimer = 1.2;
    this.spawnTimer = 0;
    this.goldenTimer = -1;
  }

  // How many of k Kliks can be destroyed without touching the protected core
  canLose(k) {
    return Math.max(0, Math.min(k, this.swarm.count - KLIK_CORE));
  }

  aliveCount(excludeGolden) {
    let n = 0;
    for (const e of this.list) if (e.alive && !(excludeGolden && e.type.flees)) n++;
    return n;
  }

  get bossAlive() {
    return this.list.some((e) => e.alive && e.type.boss);
  }

  // ---------- Waves ----------
  startWave(game) {
    this.wave++;
    const w = this.wave;
    const boss = w === 5 || w === 10;
    const q = [];
    for (let i = 0; i < 4 + w * 2; i++) q.push('sweeper');
    for (let i = 0; i < Math.max(0, w - 1); i++) q.push('zapper');
    for (let i = 0; i < (w >= 3 ? Math.floor((w - 1) / 2) : 0); i++) q.push('crusher');
    for (let i = q.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [q[i], q[j]] = [q[j], q[i]];
    }
    if (boss) q.push('prime'); // pop() takes from the end, so the boss arrives first
    this.queue = q;
    this.waveActive = true;
    this.spawnTimer = 0;
    game.onWaveStart(w, boss);

    // Surprise events
    if (w >= 2 && Math.random() < 0.3) this.goldenTimer = 4 + Math.random() * 4;
    if (w >= 2 && Math.random() < 0.2) {
      game.banner('SCRAP SHOWER!', false);
      const P = this.player.pos;
      for (let i = 0; i < 18; i++) {
        const a = Math.random() * Math.PI * 2, r = 2 + Math.random() * 8;
        const gold = Math.random() < 0.15;
        this.spawnDrop(gold ? 'gold' : 'scrap', P.x + Math.cos(a) * r, 10 + Math.random() * 6, P.z + Math.sin(a) * r, gold ? 15 : 3, true);
      }
    }
  }

  getEnemy(name) {
    const pool = this.pools[name];
    for (const e of pool) if (!e.alive) return e;
    const T = TYPES[name];
    const e = { type: T, alive: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(), mesh: buildMesh(T), bar: T.bar ? buildBar(this.scene) : null };
    this.scene.add(e.mesh);
    pool.push(e);
    this.list.push(e);
    return e;
  }

  spawn(name) {
    const T = TYPES[name];
    const P = this.player.pos;
    let x = 0, z = 0;
    for (let tries = 0; tries < 12; tries++) {
      const a = Math.random() * Math.PI * 2;
      const r = 28 + Math.random() * 20;
      x = Math.max(-BOUNDS + 3, Math.min(BOUNDS - 3, P.x + Math.cos(a) * r));
      z = Math.max(-BOUNDS + 3, Math.min(BOUNDS - 3, P.z + Math.sin(a) * r));
      if (Math.hypot(x - P.x, z - P.z) > 22) break;
    }
    const e = this.getEnemy(name);
    const scale = 1 + 0.1 * (this.wave - 1) + (T.boss && this.wave === 10 ? 0.6 : 0);
    Object.assign(e, {
      alive: true, hp: T.hp * scale, maxHp: T.hp * scale, flash: 0, emis: 0, touchAcc: 0, eatAcc: 0,
      biteCd: 0.5, windup: -1,
      fireTimer: 1.5 + Math.random() * 1.5, strafe: Math.random() < 0.5 ? -1 : 1, dmgAcc: 0, dmgTimer: 0,
      life: 14, slamTimer: 2.5, slamPhase: 0, slamX: 0, slamZ: 0, struck: false, seed: Math.random() * 10, walk: 0,
    });
    e.mesh.userData.mat.emissive.set(EMISSIVE[0]);
    e.pos.set(x, T.y, z);
    e.vel.set(0, 0, 0);
    e.mesh.position.copy(e.pos);
    e.mesh.visible = true;
    this.fx.ring(x, 0.1, z, T.color, T.boss ? 5 : 1.5, 0.6);
  }

  // ---------- Drops (scrap, gold, chests) ----------
  spawnDrop(kind, x, y, z, value, fromSky) {
    let d = null;
    for (const o of this.drops) if (!o.alive) { d = o; break; }
    if (!d) { d = { pos: new THREE.Vector3(), vel: new THREE.Vector3(), mesh: null }; this.drops.push(d); }
    d.alive = true;
    d.kind = kind;
    d.value = value;
    d.life = kind === 'chest' ? 30 : 20;
    d.age = 0;
    d.spin = Math.random() * 6;
    d.pos.set(x, y, z);
    if (fromSky) d.vel.set(0, -2, 0);
    else {
      const a = Math.random() * Math.PI * 2, s = 2 + Math.random() * 3;
      d.vel.set(Math.cos(a) * s, 4 + Math.random() * 3, Math.sin(a) * s);
    }
    if (kind === 'chest') {
      if (!d.mesh) {
        d.mesh = new THREE.Group();
        d.mesh.add(
          new THREE.Mesh(GEO.chest, new THREE.MeshLambertMaterial({ color: '#5a3a1c' })),
          new THREE.Mesh(GEO.chestBand, new THREE.MeshBasicMaterial({ color: '#ffd84a' }))
        );
        this.scene.add(d.mesh);
        this.chestMeshes.push(d.mesh);
      }
      d.mesh.visible = true;
      d.mesh.position.copy(d.pos);
    } else if (d.mesh) {
      d.mesh.visible = false;
    }
  }

  // ---------- Main update ----------
  update(dt, t, game, camera) {
    const P = this.player.pos;
    const swarm = this.swarm;
    const shape = swarm.shape;
    const fx = this.fx;
    const spark = (x, y, z) => fx.burst(x, y, z, '#cfe8ff', 2, 3);

    // Waves
    if (!this.waveActive) {
      if (!this.runWon) {
        this.nextWaveTimer -= dt;
        if (this.nextWaveTimer <= 0) this.startWave(game);
      }
    } else if (this.queue.length > 0) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0 && this.aliveCount(true) < MAX_ALIVE) {
        this.spawn(this.queue.pop());
        this.spawnTimer = 0.55;
      }
    } else if (this.aliveCount(true) === 0) {
      this.waveActive = false;
      game.onWaveClear(this.wave, 15 + 5 * this.wave);
      if (this.wave >= TOTAL_WAVES) { this.runWon = true; game.onRunWon(); }
      else this.nextWaveTimer = 2.5;
    }
    if (this.goldenTimer > 0) {
      this.goldenTimer -= dt;
      if (this.goldenTimer <= 0) { this.spawn('golden'); game.banner('GOLDEN SWEEPER! Catch it!', false); }
    }

    const speedMul = 1 + 0.03 * (this.wave - 1);
    const strikeMul = swarm.striking ? shape.strikeMult : 1;

    // Keep drones from stacking on top of each other
    const L = this.list;
    for (let a = 0; a < L.length; a++) {
      const e = L[a];
      if (!e.alive) continue;
      for (let b = a + 1; b < L.length; b++) {
        const f = L[b];
        if (!f.alive) continue;
        const dx = f.pos.x - e.pos.x, dz = f.pos.z - e.pos.z;
        const min = e.type.r + f.type.r;
        const d2 = dx * dx + dz * dz;
        if (d2 < min * min && d2 > 0.0001) {
          const d = Math.sqrt(d2), push = ((min - d) * 0.5) / d;
          e.pos.x -= dx * push; e.pos.z -= dz * push;
          f.pos.x += dx * push; f.pos.z += dz * push;
        }
      }
    }

    for (const e of L) {
      if (!e.alive) continue;
      const T = e.type;
      const dx = P.x - e.pos.x, dz = P.z - e.pos.z;
      const dist = Math.hypot(dx, dz) || 0.001;
      const nx = dx / dist, nz = dz / dist;
      let wx = nx, wz = nz;
      let sp = T.speed * speedMul;

      if (T.flees) {
        wx = -nx; wz = -nz;
        e.life -= dt;
        if (e.life <= 0) {
          e.alive = false; e.mesh.visible = false;
          fx.ring(e.pos.x, 0.1, e.pos.z, T.color, 2, 0.5);
          continue;
        }
      }

      if (T.shoots) {
        if (dist < 9) { wx = -nx; wz = -nz; }
        else if (dist < 14) { wx = -nz * e.strafe; wz = nx * e.strafe; sp *= 0.7; }
        e.fireTimer -= dt;
        if (e.fireTimer <= 0 && dist < 22) {
          e.fireTimer = 2.4 + Math.random();
          this.fireBolt(e.pos, P);
        }
        e.pos.y = T.y + Math.sin(t * 2 + e.seed) * 0.3;
      }

      // Mini-boss ground slam (red ring warns you first)
      if (T.boss) {
        e.slamTimer -= dt;
        if (e.slamPhase === 0 && e.slamTimer <= 0 && dist < 16) {
          e.slamPhase = 1;
          e.slamTimer = 1.1;
          e.slamX = P.x;
          e.slamZ = P.z;
          fx.ring(P.x, 0.08, P.z, '#ff3b3b', SLAM_R, 1.1);
          sfx.zap();
        } else if (e.slamPhase === 1) {
          sp *= 0.2;
          if (e.slamTimer <= 0) {
            const d = Math.hypot(P.x - e.slamX, P.z - e.slamZ);
            const airborne = P.y > 0.6 || !this.player.onGround;
            if (d < SLAM_R && !airborne) {
              const lost = swarm.removeRandom(this.canLose(25), spark);
              game.onPlayerHit(lost, SLAM_HP);
              fx.shake(0.7);
            } else if (d < SLAM_R + 3) {
              game.onNearMiss(P.x, P.y + 1.2, P.z);
            }
            if (!shape.blocks) {
              const k = this.canLose(40);
              if (k > 0) swarm.removeNear(e.slamX, 0.5, e.slamZ, SLAM_R * 0.6, k, spark);
            }
            fx.ring(e.slamX, 0.1, e.slamZ, '#ffb36b', SLAM_R * 1.6, 0.45);
            fx.burst(e.slamX, 0.3, e.slamZ, '#ff8a3c', 50, 9);
            fx.shake(0.45);
            sfx.smash(true);
            e.slamPhase = 0;
            e.slamTimer = 3.5;
          }
        }
      }

      e.vel.x += (wx * sp - e.vel.x) * Math.min(1, dt * 3);
      e.vel.z += (wz * sp - e.vel.z) * Math.min(1, dt * 3);

      // ----- Damage from Kliks touching this drone -----
      let hits = 0, power = 0;
      const bonus = shape.speedBonus;
      swarm.forEachNear(e.pos.x, e.pos.y, e.pos.z, T.r + 0.15, (i) => {
        hits++;
        power += bonus > 0 ? 1 + swarm.speedOf(i) * bonus : 1;
      });
      if (hits > 0) {
        const dmg = power * shape.dps * strikeMul * game.damageMult * dt;
        e.hp -= dmg;
        e.dmgAcc += dmg;
        e.flash = 0.06;
        const kn = (shape.knock * Math.min(hits, 60) * (swarm.striking ? 3 : 1) * dt) / T.mass;
        e.vel.x -= nx * kn;
        e.vel.z -= nz * kn;

        // First contact of a strike: hit-stop and shake
        if (swarm.striking && !e.struck) {
          e.struck = true;
          fx.hitStop(0.045);
          fx.shake(0.15);
          sfx.hit(3);
          fx.burst(e.pos.x, e.pos.y, e.pos.z, shape.color, 12, 6);
        } else if (Math.random() < 0.12) {
          sfx.hit(1);
        }

        // Crushers and the mini-boss chew up Kliks (Shield resists)
        if (T.eats) {
          e.eatAcc += dt * (T.boss ? 20 : 8) * (shape.blocks ? 0.2 : 1);
          while (e.eatAcc >= 1) {
            e.eatAcc -= 1;
            if (this.canLose(1) > 0) swarm.removeNear(e.pos.x, e.pos.y, e.pos.z, T.r + 0.2, 1, spark);
          }
        }
      }
      if (!swarm.striking) e.struck = false;

      // Pop-up damage numbers
      e.dmgTimer -= dt;
      if (e.dmgTimer <= 0 && e.dmgAcc >= 1) {
        fx.pop(String(Math.round(e.dmgAcc)), e.pos.x, e.pos.y + T.r + 0.4, e.pos.z, e.dmgAcc > 40 ? 'big' : '');
        fx.burst(e.pos.x, e.pos.y, e.pos.z, '#ffffff', 3, 4);
        e.dmgAcc = 0;
        e.dmgTimer = 0.25;
      }

      // ----- Attacking you -----
      const closeY = Math.abs(e.pos.y - (P.y + 0.9)) < T.r + 1;
      if (T.hpBite) {
        // Bite: red warning flash, lunge, one solid hit, then a short recovery
        if (e.biteCd > 0) e.biteCd -= dt;
        if (e.windup >= 0) {
          e.windup -= dt;
          e.vel.x += nx * 30 * dt;
          e.vel.z += nz * 30 * dt;
          if (e.windup < 0) {
            if (dist < T.r + 1.0 && closeY) {
              const lost = swarm.removeRandom(this.canLose(T.biteKliks), spark);
              game.onPlayerHit(lost, T.hpBite);
              fx.burst(P.x, P.y + 1.1, P.z, '#ff4d5e', T.boss ? 30 : 16, 5);
              fx.shake(T.boss ? 0.5 : T.name === 'crusher' ? 0.35 : 0.2);
              sfx.hit(T.boss ? 3 : 2);
              e.vel.x -= nx * 8;
              e.vel.z -= nz * 8;
            }
            e.biteCd = T.biteCd;
          }
        } else if (e.biteCd <= 0 && dist < T.r + 0.7 && closeY) {
          e.windup = WINDUP;
        }
      } else if (T.touchHp && dist < T.r + 0.5 && closeY) {
        // Zapper: gentle touch damage (unchanged)
        e.touchAcc += T.touchKliks * dt;
        let lost = 0;
        if (e.touchAcc >= 1) {
          const k = Math.floor(e.touchAcc);
          e.touchAcc -= k;
          lost = swarm.removeRandom(this.canLose(k), spark);
        }
        game.onPlayerHit(lost, T.touchHp * dt);
        e.vel.x -= nx * 60 * dt;
        e.vel.z -= nz * 60 * dt;
      }

      // Move and stay inside the block
      const vs = Math.hypot(e.vel.x, e.vel.z);
      if (vs > 25) { e.vel.x *= 25 / vs; e.vel.z *= 25 / vs; }
      e.pos.x += e.vel.x * dt;
      e.pos.z += e.vel.z * dt;
      this.world.resolveCircle(e.pos, T.r);

      // Visuals
      const m = e.mesh;
      m.position.copy(e.pos);
      if (T.name === 'sweeper' || T.name === 'golden') m.rotation.y += dt * (e.windup >= 0 ? 30 : 12);
      else if (T.shoots) m.rotation.y += dt * 3;
      else {
        m.rotation.y = Math.atan2(-nx, -nz);
        e.walk += dt * 6;
        const legs = m.userData.legs;
        if (legs) { legs[0].rotation.x = Math.sin(e.walk) * 0.5; legs[1].rotation.x = -Math.sin(e.walk) * 0.5; }
      }
      if (e.flash > 0) e.flash -= dt;
      const want = e.flash > 0 ? 1 : e.windup >= 0 ? 2 : 0;
      if (want !== e.emis) { e.emis = want; m.userData.mat.emissive.set(EMISSIVE[want]); }

      if (e.bar) {
        const frac = Math.max(0, e.hp / e.maxHp);
        e.bar.g.visible = frac < 1 || T.boss;
        if (e.bar.g.visible) {
          e.bar.g.position.set(e.pos.x, e.pos.y + T.r * (T.boss ? 1.7 : 1.3) + 0.4, e.pos.z);
          e.bar.g.quaternion.copy(camera.quaternion);
          e.bar.g.scale.setScalar(T.boss ? 2.5 : 1);
          e.bar.fill.scale.x = Math.max(0.001, frac);
          e.bar.fill.position.x = -0.8 * (1 - frac);
        }
      }

      if (e.hp <= 0) this.kill(e, game);
    }

    this.updateBolts(dt, game, spark);
    this.updateDrops(dt, game);
  }

  kill(e, game) {
    const T = e.type;
    const fx = this.fx;
    e.alive = false;
    e.mesh.visible = false;
    if (e.bar) e.bar.g.visible = false;
    const big = T.name === 'crusher' || T.boss;
    const mult = game.onKill(T.name, e.pos.x, e.pos.y, e.pos.z, big);

    const total = Math.round(T.reward * mult);
    const pieces = Math.min(T.boss ? 16 : 8, Math.max(2, Math.ceil(total / 4)));
    const per = Math.max(1, Math.ceil(total / pieces));
    for (let i = 0; i < pieces; i++) {
      const gold = T.allGold || Math.random() < 0.06;
      this.spawnDrop(gold ? 'gold' : 'scrap', e.pos.x, e.pos.y, e.pos.z, gold ? per * 5 : per, false);
    }
    if (T.chest && Math.random() < T.chest) this.spawnDrop('chest', e.pos.x, e.pos.y + 0.5, e.pos.z, 0, false);

    fx.burst(e.pos.x, e.pos.y, e.pos.z, T.color, big ? 60 : 22, big ? 9 : 6);
    fx.burst(e.pos.x, e.pos.y, e.pos.z, '#cfd8e6', big ? 30 : 10, 5);
    fx.ring(e.pos.x, 0.1, e.pos.z, T.color, big ? 6 : 2.5, 0.5);
    fx.shake(T.boss ? 0.8 : big ? 0.4 : 0.12);
    if (big) fx.hitStop(T.boss ? 0.18 : 0.08);
    sfx.smash(big);
  }

  // ---------- Zapper bolts ----------
  fireBolt(from, P) {
    let b = null;
    for (const o of this.bolts) if (!o.alive) { b = o; break; }
    if (!b) {
      b = { pos: new THREE.Vector3(), vel: new THREE.Vector3(), mesh: new THREE.Mesh(GEO.bolt, BOLT_MAT) };
      this.scene.add(b.mesh);
      this.bolts.push(b);
    }
    b.alive = true;
    b.life = 3;
    b.minD = 99;
    b.nearDone = false;
    b.pos.copy(from);
    b.vel.set(P.x - from.x, P.y + 1.1 - from.y, P.z - from.z).normalize().multiplyScalar(13);
    b.mesh.visible = true;
    sfx.zap();
  }

  updateBolts(dt, game, spark) {
    const P = this.player.pos;
    const swarm = this.swarm;
    for (const b of this.bolts) {
      if (!b.alive) continue;
      b.pos.addScaledVector(b.vel, dt);
      b.life -= dt;
      b.mesh.position.copy(b.pos);
      const out = Math.abs(b.pos.x) > BOUNDS + 5 || Math.abs(b.pos.z) > BOUNDS + 5 || b.pos.y < 0;
      if (b.life <= 0 || out) { b.alive = false; b.mesh.visible = false; continue; }

      // Hits you: Kliks AND HP
      const d = Math.hypot(b.pos.x - P.x, b.pos.y - (P.y + 1.1), b.pos.z - P.z);
      if (d < 0.55) {
        b.alive = false; b.mesh.visible = false;
        const lost = swarm.removeRandom(this.canLose(6), spark);
        game.onPlayerHit(lost, BOLT_HP);
        this.fx.burst(b.pos.x, b.pos.y, b.pos.z, '#ff5dd8', 14, 5);
        this.fx.shake(0.25);
        continue;
      }
      // Near miss: it came close and is now flying away
      if (d < b.minD) b.minD = d;
      else if (b.minD < 1.3 && !b.nearDone) { b.nearDone = true; game.onNearMiss(P.x, P.y + 1.4, P.z); }

      // Hits the swarm
      let hit = false;
      swarm.forEachNear(b.pos.x, b.pos.y, b.pos.z, 0.25, () => { hit = true; return true; });
      if (hit) {
        b.alive = false; b.mesh.visible = false;
        if (swarm.shape.blocks) {
          sfx.block();
          game.onBlock();
          this.fx.burst(b.pos.x, b.pos.y, b.pos.z, '#6bb8ff', 12, 5);
        } else {
          const k = this.canLose(3);
          if (k > 0) swarm.removeNear(b.pos.x, b.pos.y, b.pos.z, 0.6, k, spark);
          this.fx.burst(b.pos.x, b.pos.y, b.pos.z, '#ff5dd8', 8, 4);
        }
      }
    }
  }

  // ---------- Scrap, gold and chests ----------
  updateDrops(dt, game) {
    const P = this.player.pos;
    const m = this._m, q = this._q, s = this._s, eul = this._e;
    let ns = 0, ng = 0;
    for (const d of this.drops) {
      if (!d.alive) continue;
      d.age += dt;
      d.life -= dt;
      if (d.life <= 0) { d.alive = false; if (d.mesh) d.mesh.visible = false; continue; }

      d.vel.y -= 18 * dt;
      d.pos.addScaledVector(d.vel, dt);
      if (d.pos.y < 0.18) {
        d.pos.y = 0.18;
        d.vel.y *= -0.35;
        d.vel.x *= 0.8;
        d.vel.z *= 0.8;
      }

      const dx = P.x - d.pos.x, dy = P.y + 1 - d.pos.y, dz = P.z - d.pos.z;
      const dist = Math.hypot(dx, dy, dz) || 0.001;
      if (d.kind !== 'chest' && d.age > 0.35 && dist < game.magnet) {
        const sp = 14;
        d.vel.set((dx / dist) * sp, (dy / dist) * sp, (dz / dist) * sp);
      }
      const reach = d.kind === 'chest' ? 1.4 : 0.9;
      if (dist < reach && d.age > 0.3) {
        d.alive = false;
        if (d.kind === 'chest') {
          d.mesh.visible = false;
          game.onChest(d.pos.x, d.pos.y, d.pos.z);
        } else {
          this.swarm.add(d.value, d.pos.x, d.pos.y, d.pos.z, 0.3);
          game.onPickup(d.value, d.kind === 'gold', d.pos.x, d.pos.y, d.pos.z);
        }
        continue;
      }

      if (d.kind === 'chest') {
        d.mesh.position.copy(d.pos);
        d.mesh.rotation.y += dt * 1.5;
        d.mesh.visible = !(d.life < 4 && Math.floor(d.life * 8) % 2 === 0);
        continue;
      }

      // Blink when about to vanish
      const blink = d.life < 4 && Math.floor(d.life * 8) % 2 === 0;
      d.spin += dt * 4;
      eul.set(d.spin, d.spin * 0.7, 0);
      q.setFromEuler(eul);
      s.setScalar(blink ? 0.001 : d.kind === 'gold' ? 1.5 : 1);
      m.compose(d.pos, q, s);
      if (d.kind === 'gold') { if (ng < 120) this.goldMesh.setMatrixAt(ng++, m); }
      else if (ns < 300) this.scrapMesh.setMatrixAt(ns++, m);
    }
    this.scrapMesh.count = ns;
    this.goldMesh.count = ng;
    this.scrapMesh.instanceMatrix.needsUpdate = true;
    this.goldMesh.instanceMatrix.needsUpdate = true;
  }
}