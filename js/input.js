// input.js — mouse lock, keyboard, mouse-wheel zoom, heal, pet, rocket aim/fire, and phone touch controls.

export const input = {
  moveX: 0,             // -1 (left) to 1 (right)
  moveY: 0,             // -1 (back) to 1 (forward)
  strikeHeld: false,
  strikeQueued: false,
  jumpQueued: false,
  healQueued: false,    // H key or HEAL button
  interactQueued: false, // E key or PET button
  fireQueued: false,    // R key or FIRE button (launch rocket while aiming)
  cancelQueued: false,  // right-click (close the rocket scope)
  shapeQueued: -1,
  zoomDelta: 0,         // + = zoom out, - = zoom in (player.js uses it up)
  locked: false,        // true when the mouse is captured by the game
  isTouch: false,       // becomes true after the first finger touch
  enabled: false,       // main.js turns this on during play
};

const MOUSE_SENS = 0.0022;
const TOUCH_SENS = 0.006;
const JOY_RADIUS = 50;
const PINCH_SENS = 0.03;
const KEY_ZOOM_SPEED = 0.15;

const keys = new Set();
let canvasEl = null;
let lockCallback = () => {};
let lookDX = 0, lookDY = 0;
let lookScale = 1; // main.js lowers this while aiming through the scope

let joyId = null, joyCX = 0, joyCY = 0, joyX = 0, joyY = 0;
let lookId = null, lastLookX = 0, lastLookY = 0;
let pinchId = null, pinchX = 0, pinchY = 0, pinchDist = 0;
let knobEl = null, joyEl = null;

const SHAPE_KEYS = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9'];
const NUMPAD_KEYS = ['Numpad1', 'Numpad2', 'Numpad3', 'Numpad4', 'Numpad5', 'Numpad6', 'Numpad7', 'Numpad8', 'Numpad9'];
const BLOCKED_KEYS = ['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];

function canControl() {
  return input.enabled && (input.locked || input.isTouch);
}

// Slower, finer aiming while the scope is open
export function setLookScale(s) {
  lookScale = s;
}

export function requestLock() {
  if (!canvasEl || input.locked || input.isTouch) return;
  try {
    const result = canvasEl.requestPointerLock();
    if (result && result.catch) result.catch(() => {});
  } catch (e) { /* some browsers refuse: ignore */ }
}

export function releaseLock() {
  if (document.pointerLockElement) document.exitPointerLock();
}

export function consumeLook() {
  const out = { dx: lookDX, dy: lookDY };
  lookDX = 0;
  lookDY = 0;
  return out;
}

function setKnob(x, y) {
  if (knobEl) knobEl.style.transform = 'translate(' + x + 'px,' + y + 'px)';
}

function becomeTouch() {
  if (!input.isTouch) {
    input.isTouch = true;
    document.body.classList.add('touch');
  }
}

function updatePinch() {
  const d = Math.hypot(lastLookX - pinchX, lastLookY - pinchY);
  if (canControl()) input.zoomDelta -= (d - pinchDist) * PINCH_SENS; // fingers apart = zoom in
  pinchDist = d;
}

// Tapping an on-screen button (strike, jump, heal, pet, fire)
function bindButton(id, onDown, onUp) {
  const btn = document.getElementById(id);
  if (!btn) return;
  btn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.pointerType !== 'mouse') becomeTouch();
    onDown();
  });
  if (onUp) {
    btn.addEventListener('pointerup', onUp);
    btn.addEventListener('pointercancel', onUp);
    btn.addEventListener('pointerleave', onUp);
  }
}

export function initInput(canvas, onLockChange) {
  canvasEl = canvas;
  if (onLockChange) lockCallback = onLockChange;
  knobEl = document.getElementById('joystick-knob');
  joyEl = document.getElementById('joystick');
  if (joyEl) joyEl.style.pointerEvents = 'none';

  // ----- Mouse lock -----
  document.addEventListener('pointerlockchange', () => {
    input.locked = document.pointerLockElement === canvasEl;
    if (!input.locked) input.strikeHeld = false;
    lockCallback(input.locked);
  });

  document.addEventListener('mousemove', (e) => {
    if (!input.locked || !input.enabled) return;
    // Ignore huge jumps some browsers send right after locking
    if (Math.abs(e.movementX) > 300 || Math.abs(e.movementY) > 300) return;
    lookDX += e.movementX * MOUSE_SENS * lookScale;
    lookDY += e.movementY * MOUSE_SENS * lookScale;
  });

  // ----- Mouse wheel zoom (scroll down = zoom out, like Roblox) -----
  window.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (!canControl()) return;
    if (e.deltaY !== 0) input.zoomDelta += Math.sign(e.deltaY);
  }, { passive: false });

  // ----- Pointer (mouse click + touch) on the game screen -----
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') {
      if (!input.enabled) return;
      if (!input.locked) { requestLock(); return; }
      if (e.button === 0) { input.strikeQueued = true; input.strikeHeld = true; }
      if (e.button === 2) input.cancelQueued = true;
      return;
    }
    // Touch or pen
    becomeTouch();
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    if (e.clientX < window.innerWidth * 0.45 && joyId === null) {
      joyId = e.pointerId;
      const r = joyEl ? joyEl.getBoundingClientRect() : null;
      joyCX = r ? r.left + r.width / 2 : e.clientX;
      joyCY = r ? r.top + r.height / 2 : e.clientY;
      updateJoy(e.clientX, e.clientY);
    } else if (lookId === null) {
      lookId = e.pointerId;
      lastLookX = e.clientX;
      lastLookY = e.clientY;
    } else if (pinchId === null) {
      // A second finger on the right side starts a pinch zoom
      pinchId = e.pointerId;
      pinchX = e.clientX;
      pinchY = e.clientY;
      pinchDist = Math.hypot(lastLookX - pinchX, lastLookY - pinchY);
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerId === joyId) {
      updateJoy(e.clientX, e.clientY);
    } else if (e.pointerId === lookId) {
      if (pinchId !== null) {
        lastLookX = e.clientX;
        lastLookY = e.clientY;
        updatePinch();
        return;
      }
      if (input.enabled) {
        lookDX += (e.clientX - lastLookX) * TOUCH_SENS * lookScale;
        lookDY += (e.clientY - lastLookY) * TOUCH_SENS * lookScale;
      }
      lastLookX = e.clientX;
      lastLookY = e.clientY;
    } else if (e.pointerId === pinchId) {
      pinchX = e.clientX;
      pinchY = e.clientY;
      updatePinch();
    }
  });

  const endPointer = (e) => {
    if (e.pointerType === 'mouse') { if (e.button === 0) input.strikeHeld = false; return; }
    if (e.pointerId === joyId) { joyId = null; joyX = 0; joyY = 0; setKnob(0, 0); }
    if (e.pointerId === pinchId) pinchId = null;
    if (e.pointerId === lookId) {
      if (pinchId !== null) {
        // The pinch finger becomes the look finger
        lookId = pinchId;
        lastLookX = pinchX;
        lastLookY = pinchY;
        pinchId = null;
      } else {
        lookId = null;
      }
    }
  };
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  // ----- On-screen buttons -----
  const releaseStrike = () => { input.strikeHeld = false; };
  bindButton('strike-btn', () => { input.strikeQueued = true; input.strikeHeld = true; }, releaseStrike);
  bindButton('jump-btn', () => { input.jumpQueued = true; });
  bindButton('heal-btn', () => { if (input.enabled) input.healQueued = true; });
  bindButton('pet-btn', () => { if (input.enabled) input.interactQueued = true; });
  bindButton('fire-btn', () => { if (input.enabled) input.fireQueued = true; });

  // ----- Keyboard -----
  window.addEventListener('keydown', (e) => {
    if (BLOCKED_KEYS.includes(e.code)) e.preventDefault();
    if (e.code === 'Tab') { releaseLock(); return; }
    if (e.repeat) return;
    keys.add(e.code);
    let idx = SHAPE_KEYS.indexOf(e.code);
    if (idx < 0) idx = NUMPAD_KEYS.indexOf(e.code);
    if (idx >= 0) input.shapeQueued = idx;
    if (e.code === 'Space') input.jumpQueued = true;
    if (e.code === 'KeyH' && canControl()) input.healQueued = true;
    if (e.code === 'KeyE' && canControl()) input.interactQueued = true;
    if (e.code === 'KeyR' && canControl()) input.fireQueued = true;
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));
  window.addEventListener('blur', () => {
    keys.clear();
    input.strikeHeld = false;
    joyId = null; lookId = null; pinchId = null; joyX = 0; joyY = 0; setKnob(0, 0);
  });
}

function updateJoy(x, y) {
  let dx = x - joyCX, dy = y - joyCY;
  const d = Math.hypot(dx, dy);
  if (d > JOY_RADIUS) { dx = dx / d * JOY_RADIUS; dy = dy / d * JOY_RADIUS; }
  joyX = dx / JOY_RADIUS;
  joyY = dy / JOY_RADIUS;
  setKnob(dx, dy);
}

// Call once per frame: combines keyboard and joystick into moveX / moveY.
export function updateInput() {
  let x = 0, y = 0;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) x -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) x += 1;
  if (keys.has('KeyW') || keys.has('ArrowUp')) y += 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) y -= 1;
  if (joyId !== null) { x = joyX; y = -joyY; }
  const len = Math.hypot(x, y);
  if (len > 1) { x /= len; y /= len; }
  input.moveX = x;
  input.moveY = y;

  // I = zoom in, O = zoom out (same keys as Roblox)
  if (canControl()) {
    if (keys.has('KeyI')) input.zoomDelta -= KEY_ZOOM_SPEED;
    if (keys.has('KeyO')) input.zoomDelta += KEY_ZOOM_SPEED;
  }
}