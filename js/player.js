// player.js — your character, movement, jumping, and the zoomable over-the-shoulder camera.

import * as THREE from 'three';
import { sfx } from './audio.js';
import { BOUNDS } from './world.js';

const GRAVITY = 22;
const JUMP_SPEED = 8;
const RUN_SPEED = 7.5;
const ZOOM_MIN = 1.2;   // nearly first-person
const ZOOM_MAX = 16;    // far out, see the whole swarm
const ZOOM_STEP = 0.9;  // metres per mouse-wheel notch

export class Player {
  constructor(scene, world) {
    this.world = world;
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = -0.12;
    this.radius = 0.45;
    this.onGround = true;
    this.speedMult = 1;
    this.hurtTimer = 0;
    this.camDist = 5.2;
    this.camDistTarget = 5.2; // set by the game (grows with swarm size)
    this.zoomOffset = 0;      // set by you (mouse wheel, I/O keys, pinch)
    this.walkT = 0;

    try {
      const saved = Number(localStorage.getItem('swarm3d_zoom'));
      if (Number.isFinite(saved)) this.zoomOffset = saved;
    } catch (e) { /* storage blocked: ignore */ }
    this._zoomSaveTimer = 0;

    this.forward = new THREE.Vector3(0, 0, -1);
    this.right = new THREE.Vector3(1, 0, 0);
    this.aimDir = new THREE.Vector3(0, 0, -1);
    this.anchor = new THREE.Vector3();
    this._pivot = new THREE.Vector3();
    this._look = new THREE.Vector3();

    // ----- Character model (built from simple shapes) -----
    this.jacketMat = new THREE.MeshLambertMaterial({ color: '#2b3a5c', emissive: '#000000' });
    const skinMat = new THREE.MeshLambertMaterial({ color: '#d9a982' });
    const darkMat = new THREE.MeshLambertMaterial({ color: '#141a26' });
    const bandMat = new THREE.MeshBasicMaterial({ color: '#5ae6ff' });

    const g = new THREE.Group();
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.55, 4, 8), this.jacketMat);
    torso.position.y = 1.1;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 10), skinMat);
    head.position.y = 1.72;
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.235, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), darkMat);
    hair.position.y = 1.75;
    g.add(torso, head, hair);

    const legGeo = new THREE.CapsuleGeometry(0.12, 0.55, 3, 6);
    legGeo.translate(0, -0.35, 0); // swing from the hip
    this.legL = new THREE.Mesh(legGeo, darkMat);
    this.legR = new THREE.Mesh(legGeo, darkMat);
    this.legL.position.set(-0.14, 0.8, 0);
    this.legR.position.set(0.14, 0.8, 0);

    const armGeo = new THREE.CapsuleGeometry(0.09, 0.5, 3, 6);
    armGeo.translate(0, -0.3, 0); // swing from the shoulder
    this.armL = new THREE.Mesh(armGeo, this.jacketMat);
    this.armR = new THREE.Mesh(armGeo, this.jacketMat);
    this.armL.position.set(-0.42, 1.45, 0);
    this.armR.position.set(0.42, 1.45, 0);

    const band = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.035, 6, 12), bandMat);
    band.rotation.x = Math.PI / 2;
    band.position.y = -0.52;
    this.armR.add(band);

    g.add(this.legL, this.legR, this.armL, this.armR);
    this.group = g;
    scene.add(g);

    this.reset();
  }

  reset() {
    this.pos.set(0, 0, 10);
    this.vel.set(0, 0, 0);
    this.yaw = 0;
    this.pitch = -0.12;
    this.onGround = true;
    this.speedMult = 1;
    this.hurtTimer = 0;
    this.camDistTarget = 5.2;
    this.camDist = this.targetDistance();
    this.updateDirections();
  }

  // Final camera distance = game's distance + your zoom, kept within limits
  targetDistance() {
    return Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, this.camDistTarget + this.zoomOffset));
  }

  applyZoom(delta) {
    const base = this.camDistTarget;
    this.zoomOffset = Math.max(ZOOM_MIN - base, Math.min(ZOOM_MAX - base, this.zoomOffset + delta * ZOOM_STEP));
    this._zoomSaveTimer = 0.5; // save shortly after you stop zooming
  }

  updateDirections() {
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    this.forward.set(-sy, 0, -cy);
    this.right.set(cy, 0, -sy);
    this.aimDir.set(-sy * cp, sp, -cy * cp);
  }

  update(dt, input, look) {
    // Zoom
    if (input.zoomDelta) {
      this.applyZoom(input.zoomDelta);
      input.zoomDelta = 0;
    }
    if (this._zoomSaveTimer > 0) {
      this._zoomSaveTimer -= dt;
      if (this._zoomSaveTimer <= 0) {
        try { localStorage.setItem('swarm3d_zoom', String(this.zoomOffset)); } catch (e) { /* ignore */ }
      }
    }

    // Look around
    this.yaw -= look.dx;
    this.pitch = Math.max(-1.0, Math.min(0.6, this.pitch - look.dy));
    this.updateDirections();

    // Run
    const speed = RUN_SPEED * this.speedMult;
    const tvx = (this.right.x * input.moveX + this.forward.x * input.moveY) * speed;
    const tvz = (this.right.z * input.moveX + this.forward.z * input.moveY) * speed;
    const accel = Math.min(1, dt * (this.onGround ? 12 : 4));
    this.vel.x += (tvx - this.vel.x) * accel;
    this.vel.z += (tvz - this.vel.z) * accel;

    // Jump and fall
    if (input.jumpQueued) {
      input.jumpQueued = false;
      if (this.onGround) {
        this.vel.y = JUMP_SPEED;
        this.onGround = false;
        sfx.jump();
      }
    }
    this.vel.y -= GRAVITY * dt;
    this.pos.addScaledVector(this.vel, dt);

    const ground = this.world.groundAt(this.pos.x, this.pos.z, this.pos.y);
    if (this.pos.y <= ground) {
      this.pos.y = ground;
      this.vel.y = 0;
      this.onGround = true;
    } else {
      this.onGround = this.pos.y - ground < 0.02;
    }
    this.world.resolveCircle(this.pos, this.radius);

    // Swarm origin: just in front of the right hand
    this.anchor.copy(this.pos);
    this.anchor.y += 1.25;
    this.anchor.addScaledVector(this.right, 0.35);

    // Animate the model
    this.group.position.copy(this.pos);
    this.group.rotation.y = this.yaw;
    const moving = Math.min(1, Math.hypot(this.vel.x, this.vel.z) / RUN_SPEED);
    this.walkT += dt * 11 * moving;
    const swing = Math.sin(this.walkT) * 0.7 * moving;
    this.legL.rotation.x = swing;
    this.legR.rotation.x = -swing;
    this.armL.rotation.x = -swing * 0.8;
    this.armR.rotation.x = -0.9; // right arm held out, commanding the swarm

    if (this.hurtTimer > 0) {
      this.hurtTimer -= dt;
      this.jacketMat.emissive.set(this.hurtTimer > 0 ? '#aa1020' : '#000000');
    }
  }

  updateCamera(camera, dt, shake) {
    this.camDist += (this.targetDistance() - this.camDist) * Math.min(1, dt * 8);

    // Close up, the camera slides from the shoulder to the head (almost first-person)
    const k = Math.max(0, Math.min(1, (this.camDist - ZOOM_MIN) / 3));
    const pivot = this._pivot.copy(this.pos);
    pivot.y += 1.55 + (1 - k) * 0.12;
    pivot.addScaledVector(this.right, 0.75 * k);

    camera.position.copy(pivot).addScaledVector(this.aimDir, -this.camDist);
    if (camera.position.y < 0.35) camera.position.y = 0.35;
    const lim = BOUNDS + 3;
    camera.position.x = Math.max(-lim, Math.min(lim, camera.position.x));
    camera.position.z = Math.max(-lim, Math.min(lim, camera.position.z));
    if (shake) camera.position.add(shake);

    this._look.copy(pivot).addScaledVector(this.aimDir, 20);
    camera.lookAt(this._look);

    // Hide your body when the camera is inside your head
    this.group.visible = this.camDist > 1.7;
  }
}