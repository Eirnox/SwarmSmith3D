// audio.js — every sound is generated in code (no sound files needed).

let ctx = null;
let master = null;
let noiseBuf = null;
let muted = false;
let ambientTimer = null;
const VOLUME = 0.5;
const lastPlayed = {};

// Stops the same sound from stacking up too many times at once.
function ready(name, gapMs) {
  const t = performance.now();
  if (lastPlayed[name] && t - lastPlayed[name] < gapMs) return false;
  lastPlayed[name] = t;
  return true;
}

// Must be called from a click or tap (browsers block sound before that).
export function initAudio() {
  if (ctx) {
    if (ctx.state === 'suspended' && !muted) ctx.resume();
    return;
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (! AC) return;
  ctx = new AC();
  const comp = ctx.createDynamicsCompressor();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : VOLUME;
  master.connect(comp);
  comp.connect(ctx.destination);

  noiseBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.6), ctx.sampleRate);
  const data = noiseBuf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

  document.addEventListener('visibilitychange', () => {
    if (!ctx) return;
    if (document.hidden) ctx.suspend();
    else if (!muted) ctx.resume();
  });
}

export function setMuted(m) {
  muted = m;
  if (master) master.gain.value = m ? 0 : VOLUME;
}

function tone(freq, dur, type, vol, slideTo, delay) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + (delay || 0);
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type || 'square';
  o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(vol || 0.1, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g);
  g.connect(master);
  o.start(t);
  o.stop(t + dur + 0.02);
}

// A sound that fades in, then fades out
function swell(freq, dur, type, vol, slideTo) {
  if (!ctx || muted) return;
  const t = ctx.currentTime;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type || 'sine';
  o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + dur * 0.6);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g);
  g.connect(master);
  o.start(t);
  o.stop(t + dur + 0.02);
}

function noise(dur, vol, freq, q, filterType, delay) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + (delay || 0);
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  const f = ctx.createBiquadFilter();
  f.type = filterType || 'bandpass';
  f.frequency.value = freq || 2000;
  f.Q.value = q || 1;
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol || 0.2, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f);
  f.connect(g);
  g.connect(master);
  src.start(t);
  src.stop(t + dur + 0.02);
}

function chime(notes, dur, vol, gap) {
  notes.forEach((f, i) => tone(f, dur, 'triangle', vol, 0, i * gap));
}

function birdChirp() {
  const f = 2600 + Math.random() * 1200;
  tone(f, 0.06, 'sine', 0.025, f * 1.4);
  tone(f * 1.1, 0.05, 'sine', 0.02, f * 1.5, 0.09);
}

export const sfx = {
  // Kliks clicking together
  click() {
    if (!ready('click', 35)) return;
    const f = 2200 + Math.random() * 1800;
    tone(f, 0.03, 'square', 0.04, f * 0.5);
    noise(0.02, 0.05, 6000, 2, 'highpass');
  },
  // A rattle of clicks when the swarm changes shape
  shape() {
    if (!ready('shape', 80)) return;
    for (let i = 0; i < 7; i++) {
      const f = 1800 + Math.random() * 2400;
      tone(f, 0.025, 'square', 0.035, f * 0.6, i * 0.022);
    }
  },
  strike() {
    if (!ready('strike', 60)) return;
    noise(0.18, 0.22, 900, 0.8, 'bandpass');
    tone(320, 0.12, 'sawtooth', 0.07, 120);
  },
  hit(power) {
    if (!ready('hit', 45)) return;
    const p = Math.min(power || 1, 3);
    noise(0.06, 0.1 * p, 3000, 1.5, 'bandpass');
    tone(600 + Math.random() * 300, 0.05, 'square', 0.04 * p, 200);
  },
  smash(big) {
    if (!ready('smash', 50)) return;
    noise(big ? 0.5 : 0.25, big ? 0.5 : 0.3, big ? 400 : 900, 0.7, 'lowpass');
    tone(big ? 90 : 180, big ? 0.4 : 0.2, 'sine', big ? 0.5 : 0.3, big ? 35 : 60);
    const n = big ? 8 : 4;
    for (let i = 0; i < n; i++) {
      const f = 2500 + Math.random() * 2500;
      tone(f, 0.03, 'square', 0.03, f * 0.5, 0.04 + i * 0.03);
    }
  },
  // n = how many pickups in a row (pitch climbs)
  pickup(n) {
    if (!ready('pickup', 30)) return;
    const f = 880 * Math.pow(1.06, (n || 0) % 12);
    tone(f, 0.07, 'triangle', 0.07, f * 1.5);
  },
  golden() { chime([880, 1175, 1568, 2093], 0.16, 0.11, 0.06); },
  hurt() {
    if (!ready('hurt', 120)) return;
    tone(160, 0.18, 'sawtooth', 0.14, 70);
    noise(0.12, 0.12, 500, 1, 'bandpass');
  },
  zap() {
    if (!ready('zap', 80)) return;
    tone(1400, 0.15, 'sawtooth', 0.05, 300);
  },
  block() {
    if (!ready('block', 60)) return;
    tone(1200, 0.08, 'triangle', 0.09, 1800);
    noise(0.05, 0.07, 5000, 2, 'highpass');
  },
  jump() { tone(300, 0.15, 'triangle', 0.09, 600); },
  combo(level) {
    if (!ready('combo', 60)) return;
    const f = 440 * Math.pow(1.12, Math.min(level || 1, 16));
    tone(f, 0.09, 'square', 0.05, f * 1.25);
  },
  wave() { chime([523, 659, 784], 0.18, 0.11, 0.09); },
  boss() {
    tone(110, 0.9, 'sawtooth', 0.16, 55);
    tone(116, 0.9, 'sawtooth', 0.12, 58);
    noise(0.8, 0.2, 300, 0.7, 'lowpass');
  },
  nearMiss() {
    if (!ready('near', 300)) return;
    noise(0.25, 0.1, 1500, 0.5, 'bandpass');
    tone(900, 0.2, 'sine', 0.05, 1800);
  },
  milestone() { chime([523, 659, 784, 1047], 0.25, 0.12, 0.08); },
  chest() {
    noise(0.15, 0.15, 1200, 1, 'bandpass');
    chime([659, 880, 1319], 0.2, 0.1, 0.07);
  },
  win() { chime([523, 659, 784, 1047, 1319], 0.3, 0.13, 0.12); },
  lose() { chime([392, 330, 262, 196], 0.35, 0.11, 0.15); },
  uiClick() { tone(1500, 0.03, 'square', 0.04, 900); },

  // ----- Health sounds -----
  heartbeat() {
    if (!ready('heart', 300)) return;
    tone(62, 0.14, 'sine', 0.3, 40);
    tone(56, 0.14, 'sine', 0.22, 36, 0.17);
  },
  healStart() {
    swell(220, 1.5, 'sine', 0.08, 660);
    swell(330, 1.5, 'triangle', 0.04, 990);
  },
  healTick() {
    if (!ready('healTick', 25)) return;
    const f = 1300 + Math.random() * 600;
    tone(f, 0.04, 'triangle', 0.05, f * 1.4);
  },
  healDone() { chime([784, 988, 1319, 1568], 0.22, 0.1, 0.06); },

  // ----- Garden sounds -----
  // The city blooming into a garden
  bloom() {
    swell(262, 3, 'sine', 0.12, 523);
    swell(330, 3, 'triangle', 0.06, 659);
    chime([523, 659, 784, 1047, 1319, 1568], 0.6, 0.08, 0.2);
  },
  catchFly() {
    if (!ready('catch', 60)) return;
    chime([1319, 1760, 2093, 2637], 0.14, 0.08, 0.04);
  },
  // Soft purr and a happy chime
  pet() {
    for (let i = 0; i < 3; i++) tone(170, 0.18, 'sine', 0.09, 140, i * 0.16);
    chime([784, 988, 1175], 0.25, 0.07, 0.12);
  },
  save() { chime([659, 988, 1319], 0.35, 0.1, 0.12); },
  firework() {
    if (!ready('firework', 120)) return;
    tone(500, 0.35, 'sine', 0.04, 1500);
    noise(0.45, 0.3, 600, 0.6, 'lowpass', 0.35);
    for (let i = 0; i < 6; i++) noise(0.05, 0.08, 6000, 2, 'highpass', 0.45 + i * 0.06 + Math.random() * 0.04);
  },
  // Calm music loop with birdsong (call stopAmbient to end it)
  startAmbient() {
    if (ambientTimer) return;
    const notes = [523, 587, 659, 784, 880, 1047];
    ambientTimer = setInterval(() => {
      if (!ctx || muted || document.hidden) return;
      const f = notes[Math.floor(Math.random() * notes.length)];
      tone(f, 1.4, 'sine', 0.035);
      if (Math.random() < 0.35) tone(f * 1.5, 1.1, 'triangle', 0.018, 0, 0.3);
      if (Math.random() < 0.2) birdChirp();
    }, 650);
  },
  stopAmbient() {
    if (ambientTimer) { clearInterval(ambientTimer); ambientTimer = null; }
  },
};