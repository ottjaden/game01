// SKI ABFAHRT – Hauptspiel: Physik, Kamera, Steuerung, HUD, Ton, Geisterfahrer
import * as THREE from 'three';
import { Sky } from '../vendor/Sky.js';
import { loadTrack, buildWorld } from './world.js';
import { Skier } from './skier.js';
import { particleTexture } from './textures.js';

const G = 9.81;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const wrapA = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
const AUTO = params.has('auto');
const TIMESCALE = +(params.get('speed') || 1);
const isTouch = matchMedia('(pointer:coarse)').matches || 'ontouchstart' in window;

const TRACK_INFO = {
  wengen: { name: 'Lauberhorn', place: 'Wengen', country: 'SUI', length: 4480, top: 2315, bottom: 1287, keys: 'Russisprung · Hundschopf · Canadian Corner · Alpweg · Kernen-S · Wasserstation · Hanneggschuss · Silberhornsprung · Ziel-S' },
  kitz: { name: 'Streif', place: 'Kitzbühel', country: 'AUT', length: 3312, top: 1665, bottom: 805, keys: 'Mausefalle · Karussell · Steilhang · Brückenschuss · Alte Schneise · Seidlalm · Lärchenschuss · Hausbergkante · Querfahrt · Zielschuss' },
};

/* ------------------------------------------------------------------ Qualität */
const Q = isTouch || params.get('q') === 'low'
  ? { terrainStride: 2, trees: 14000, treeShadows: false, crowd: 900, shadow: 1024, pixelRatio: Math.min(1.5, devicePixelRatio || 1), antialias: false }
  : { terrainStride: 1, trees: 45000, treeShadows: true, crowd: 2200, shadow: 2048, pixelRatio: Math.min(2, devicePixelRatio || 1), antialias: true };

/* ------------------------------------------------------------------ Renderer & Szene */
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: Q.antialias, powerPreference: 'high-performance' });
renderer.setPixelRatio(Q.pixelRatio);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.92;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(65, 1, 0.3, 90000);
scene.fog = new THREE.FogExp2(0xc4daf2, 0.000038);

const sky = new Sky(); sky.scale.setScalar(70000); scene.add(sky);
const su = sky.material.uniforms;
su.turbidity.value = 1.6; su.rayleigh.value = 1.6; su.mieCoefficient.value = 0.003; su.mieDirectionalG.value = 0.85;
const sunDir = new THREE.Vector3();
const hemi = new THREE.HemisphereLight(0xb9d4ff, 0xeef2f8, 1.0); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff1de, 3.6);
sun.castShadow = true; sun.shadow.mapSize.set(Q.shadow, Q.shadow);
const sc = sun.shadow.camera; sc.left = -45; sc.right = 45; sc.top = 45; sc.bottom = -45; sc.near = 1; sc.far = 400;
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04;
scene.add(sun); scene.add(sun.target);

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();

/* ------------------------------------------------------------------ Partikel */
const ptex = particleTexture();
const SPRAY = 700;
const spray = { pos: new Float32Array(SPRAY * 3), vel: new Float32Array(SPRAY * 3), life: new Float32Array(SPRAY), next: 0 };
const sprayGeo = new THREE.BufferGeometry(); sprayGeo.setAttribute('position', new THREE.BufferAttribute(spray.pos, 3));
const sprayPts = new THREE.Points(sprayGeo, new THREE.PointsMaterial({ size: 0.22, map: ptex, transparent: true, depthWrite: false, color: 0xffffff, opacity: 0.9 }));
sprayPts.frustumCulled = false; scene.add(sprayPts);
const FLAKES = 900;
const flakePos = new Float32Array(FLAKES * 3);
const flakeGeo = new THREE.BufferGeometry(); flakeGeo.setAttribute('position', new THREE.BufferAttribute(flakePos, 3));
const flakes = new THREE.Points(flakeGeo, new THREE.PointsMaterial({ size: 0.07, map: ptex, transparent: true, depthWrite: false, color: 0xffffff, opacity: 0.85 }));
flakes.frustumCulled = false; scene.add(flakes);
for (let i = 0; i < FLAKES; i++) { flakePos[i * 3] = (Math.random() - 0.5) * 60; flakePos[i * 3 + 1] = Math.random() * 30; flakePos[i * 3 + 2] = (Math.random() - 0.5) * 60; }

function emitSpray(p, dir, n, speed) {
  for (let k = 0; k < n; k++) {
    const i = spray.next; spray.next = (spray.next + 1) % SPRAY;
    spray.pos[i * 3] = p.x + (Math.random() - 0.5) * 0.4; spray.pos[i * 3 + 1] = p.y + 0.05; spray.pos[i * 3 + 2] = p.z + (Math.random() - 0.5) * 0.4;
    spray.vel[i * 3] = dir.x * speed * (0.4 + Math.random() * 0.6) + (Math.random() - 0.5) * 2;
    spray.vel[i * 3 + 1] = 1 + Math.random() * 2.5;
    spray.vel[i * 3 + 2] = dir.z * speed * (0.4 + Math.random() * 0.6) + (Math.random() - 0.5) * 2;
    spray.life[i] = 0.6 + Math.random() * 0.6;
  }
}
function updateParticles(dt) {
  for (let i = 0; i < SPRAY; i++) {
    if (spray.life[i] <= 0) { spray.pos[i * 3 + 1] = -1e5; continue; }
    spray.life[i] -= dt;
    spray.vel[i * 3 + 1] -= 6 * dt;
    for (let a = 0; a < 3; a++) { spray.vel[i * 3 + a] *= (1 - 1.8 * dt); spray.pos[i * 3 + a] += spray.vel[i * 3 + a] * dt; }
  }
  sprayGeo.attributes.position.needsUpdate = true;
  // Schneeflocken in der Luft: Box um die Kamera
  const c = camera.position;
  for (let i = 0; i < FLAKES; i++) {
    let x = flakePos[i * 3], y = flakePos[i * 3 + 1], z = flakePos[i * 3 + 2];
    y -= dt * 0.8; x += Math.sin(i + perfNow * 0.0005) * dt * 0.3;
    if (x - c.x > 30) x -= 60; else if (x - c.x < -30) x += 60;
    if (z - c.z > 30) z -= 60; else if (z - c.z < -30) z += 60;
    if (y - c.y > 15) y -= 30; else if (y - c.y < -15) y += 30;
    flakePos[i * 3] = x; flakePos[i * 3 + 1] = y; flakePos[i * 3 + 2] = z;
  }
  flakeGeo.attributes.position.needsUpdate = true;
}

/* ------------------------------------------------------------------ Eingabe */
const keys = {};
const input = { tilt: null, tiltSeen: false, touchBrake: false, touchSteer: 0, mouseBrake: false };
addEventListener('keydown', e => {
  keys[e.code] = true;
  if (['ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp', 'Space'].includes(e.code)) e.preventDefault();
  if (e.code === 'KeyC') camMode = (camMode + 1) % 3;
  if ((e.code === 'Escape' || e.code === 'KeyP') && ['race', 'countdown', 'pause'].includes(state.mode)) togglePause();
  if (e.code === 'KeyR' && state.trackId && state.mode !== 'menu' && state.mode !== 'loading') startRace(state.trackId);
  if ((e.code === 'Enter' || e.code === 'Space') && state.mode === 'result') startRace(state.trackId);
  if (state.mode === 'menu' && (e.code === 'Digit1' || e.code === 'Digit2')) startRace(e.code === 'Digit1' ? 'wengen' : 'kitz');
});
addEventListener('keyup', e => { keys[e.code] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; if (state.mode === 'race') togglePause(); });

function onOrientation(e) {
  if (e.gamma == null && e.beta == null) return;
  const a = (screen.orientation && typeof screen.orientation.angle === 'number') ? screen.orientation.angle : (window.orientation || 0);
  let v;
  if (a === 90) v = e.beta; else if (a === -90 || a === 270) v = -e.beta; else v = e.gamma;
  if (v == null) return;
  input.tilt = v; input.tiltSeen = true;
}
addEventListener('deviceorientation', onOrientation);
async function enableTilt() {
  try {
    if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') await DeviceOrientationEvent.requestPermission();
  } catch (e) { /* Touch-Steuerung als Ersatz */ }
}
const touches = new Map();
function updateTouch() {
  let brake = false, steer = 0;
  for (const t of touches.values()) {
    if (input.tiltSeen) { brake = true; continue; }
    const fx = t.x / innerWidth;
    if (fx < 0.33) steer -= 1; else if (fx > 0.67) steer += 1; else brake = true;
  }
  input.touchBrake = brake; input.touchSteer = clamp(steer, -1, 1);
}
canvas.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse') { if (e.button === 0) input.mouseBrake = true; return; } touches.set(e.pointerId, { x: e.clientX }); updateTouch(); e.preventDefault(); });
canvas.addEventListener('pointermove', e => { if (touches.has(e.pointerId)) { touches.set(e.pointerId, { x: e.clientX }); updateTouch(); } });
for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) canvas.addEventListener(ev, e => { if (e.pointerType === 'mouse') { input.mouseBrake = false; return; } touches.delete(e.pointerId); updateTouch(); });
document.addEventListener('gesturestart', e => e.preventDefault());

/* ------------------------------------------------------------------ Ton */
let actx = null, windGain, windFilter, carveGain, carveFilter, crowdGain;
function initAudio() {
  if (actx) { if (actx.state === 'suspended') actx.resume(); return; }
  try {
    actx = new (window.AudioContext || window.webkitAudioContext)();
    const noise = (brown) => {
      const len = actx.sampleRate * 2, buf = actx.createBuffer(1, len, actx.sampleRate), d = buf.getChannelData(0);
      let last = 0; for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = brown ? (last * 0.97 + w * 0.03) : w; d[i] = brown ? last * 6 : w; }
      const src = actx.createBufferSource(); src.buffer = buf; src.loop = true; src.start(); return src;
    };
    windFilter = actx.createBiquadFilter(); windFilter.type = 'lowpass'; windFilter.frequency.value = 400; windFilter.Q.value = 0.7;
    windGain = actx.createGain(); windGain.gain.value = 0;
    noise(true).connect(windFilter).connect(windGain).connect(actx.destination);
    carveFilter = actx.createBiquadFilter(); carveFilter.type = 'bandpass'; carveFilter.frequency.value = 2400; carveFilter.Q.value = 0.8;
    carveGain = actx.createGain(); carveGain.gain.value = 0;
    noise(false).connect(carveFilter).connect(carveGain).connect(actx.destination);
    const cf = actx.createBiquadFilter(); cf.type = 'bandpass'; cf.frequency.value = 900; cf.Q.value = 0.5;
    crowdGain = actx.createGain(); crowdGain.gain.value = 0;
    noise(false).connect(cf).connect(crowdGain).connect(actx.destination);
  } catch (e) { actx = null; }
}
function beep(freq, dur, vol = 0.16, type = 'square') {
  if (!actx) return;
  const o = actx.createOscillator(), g = actx.createGain();
  o.type = type; o.frequency.value = freq; g.gain.value = vol; g.gain.exponentialRampToValueAtTime(0.001, actx.currentTime + dur);
  o.connect(g).connect(actx.destination); o.start(); o.stop(actx.currentTime + dur);
}
function thud(strength) {
  if (!actx) return;
  const o = actx.createOscillator(), g = actx.createGain();
  o.type = 'sine'; o.frequency.setValueAtTime(120, actx.currentTime); o.frequency.exponentialRampToValueAtTime(38, actx.currentTime + 0.3);
  g.gain.value = clamp(strength, 0.05, 0.6); g.gain.exponentialRampToValueAtTime(0.001, actx.currentTime + 0.35);
  o.connect(g).connect(actx.destination); o.start(); o.stop(actx.currentTime + 0.35);
}

/* ------------------------------------------------------------------ Zustand */
const state = { mode: 'menu', trackId: null };
let world = null, loadedId = null, data = null;
const player = new Skier();
const ghost = new Skier({ ghost: true });
scene.add(player.root); scene.add(ghost.root); ghost.setVisible(false);
let camMode = 0;
let perfNow = 0;

function bestKey(id) { return 'skiabfahrt3d.best.' + id; }
function loadBest(id) { try { return JSON.parse(localStorage.getItem(bestKey(id))); } catch (e) { return null; } }
function saveBest(id, v) { try { localStorage.setItem(bestKey(id), JSON.stringify(v)); } catch (e) { try { delete v.ghost; localStorage.setItem(bestKey(id), JSON.stringify(v)); } catch (e2) {} } }
const settings = (() => { try { return JSON.parse(localStorage.getItem('skiabfahrt3d.settings')) || {}; } catch (e) { return {}; } })();
if (settings.assist == null) settings.assist = true;
if (settings.ghost == null) settings.ghost = true;
function saveSettings() { try { localStorage.setItem('skiabfahrt3d.settings', JSON.stringify(settings)); } catch (e) {} }

async function ensureTrack(id) {
  if (loadedId === id) return;
  state.mode = 'loading';
  $('loading').classList.remove('hidden');
  const bar = $('loadbar');
  data = await loadTrack(id, p => bar.style.width = (p * 90) + '%');
  if (world) world.dispose();
  world = buildWorld(scene, data, Q);
  loadedId = id;
  // Sonne
  const sd = data.meta.sun || [0.5, 0.6, 0.6];
  sunDir.set(sd[0], sd[1], sd[2]).normalize();
  su.sunPosition.value.copy(sunDir);
  bar.style.width = '100%';
  buildMinimap();
  $('loading').classList.add('hidden');
}

/* ------------------------------------------------------------------ Rennen */
function startRace(id) {
  initAudio();
  ensureTrack(id).then(() => {
    const c = world.course, meta = data.meta;
    const s0 = meta.start - 3;
    const p = c.point(s0, 0);
    Object.assign(state, {
      mode: 'countdown', trackId: id, cd: 3.4, lastBeep: 4,
      x: p.x, y: p.y, z: p.z, psi: c.heading(s0), v: 0, vy: 0, vh: 0, air: false, airT: 0, hint: Math.floor(s0 / c.step), s: s0, d: 0,
      steer: 0, brake: false, t: 0, started: false, finished: false, crash: false, crashT: 0, finishT: 0, resultShown: false,
      splitTimes: [], nextSplit: 0, secIdx: -1, maxSpeed: 0, longestJump: 0, jumpStart: 0, netCD: 0, shake: 0, lean: 0, u: 0,
      best: loadBest(id), rec: [], recT: 0, w: 0, camPsi: c.heading(s0), camPos: null, omega: 0,
    });
    hideOverlays(); $('hud').classList.remove('hidden');
    const total = meta.finish - meta.start;
    const prog = $('progress'); prog.innerHTML = '<i></i>';
    for (const sp of meta.splits) { const b = document.createElement('b'); b.style.left = ((sp - meta.start) / total * 100) + '%'; prog.appendChild(b); }
    ghost.setVisible(false);
    showSection(meta.sections[0].name);
  });
}
function hideOverlays() { for (const id of ['menu', 'result', 'pause']) $(id).classList.add('hidden'); }
function togglePause() {
  if (state.mode === 'pause') { state.mode = state.prevMode; $('pause').classList.add('hidden'); if (actx) actx.resume(); }
  else { state.prevMode = state.mode; state.mode = 'pause'; $('pause').classList.remove('hidden'); if (actx) actx.suspend(); }
}
function toMenu() {
  state.mode = 'menu'; hideOverlays(); $('hud').classList.add('hidden'); buildMenu(); $('menu').classList.remove('hidden');
  if (actx && actx.state === 'suspended') actx.resume();
  if (windGain) { windGain.gain.value = 0; carveGain.gain.value = 0; crowdGain.gain.value = 0; }
}

function readControls(dt) {
  let target = 0, brake = false;
  if (keys.ArrowLeft || keys.KeyA) target -= 1;
  if (keys.ArrowRight || keys.KeyD) target += 1;
  if (keys.ArrowDown || keys.KeyS || input.touchBrake || input.mouseBrake) brake = true;
  if (input.tiltSeen && input.tilt != null) {
    const t = input.tilt, dz = 2;
    target += clamp(Math.abs(t) < dz ? 0 : (t - Math.sign(t) * dz) / 22, -1, 1);
  }
  target = clamp(target + input.touchSteer, -1, 1);
  if (AUTO) { const a = autopilot(); target = a.steer; brake = a.brake; }
  const rate = input.tiltSeen && !AUTO ? 12 : 5;
  state.steer += clamp(target - state.steer, -rate * dt, rate * dt);
  state.brake = brake;
}

// Testfahrer: fährt die Ideallinie nahe der Mitte
function autopilot() {
  const c = world.course;
  const look = clamp(state.v * 1.4, 14, 60);
  const tp = c.point(state.s + look, 0);
  const want = Math.atan2(tp.z - state.z, tp.x - state.x);
  const err = wrapA(want - state.psi);
  const wMax = Math.min(state.v / 12, 24 / Math.max(state.v, 1)) || 1;
  let maxC = 0; for (let d = 0; d < Math.max(50, state.v * 2.5); d += 4) maxC = Math.max(maxC, Math.abs(c.at(c.curv, state.s + d)));
  const vmax = maxC > 0 ? Math.sqrt(24 / maxC) : 99;
  return { steer: clamp(err * 2.4 * Math.max(state.v, 5) / (wMax * look), -1, 1), brake: state.v > vmax && !state.air };
}

function step(dt) {
  const c = world.course, meta = data.meta;
  if (state.mode === 'countdown') {
    state.cd -= dt;
    const n = Math.ceil(state.cd - 0.4);
    if (n < state.lastBeep && n >= 1) { state.lastBeep = n; showBig(String(n), 700); beep(660, 0.15); }
    if (state.cd <= 0.4) { state.mode = 'race'; state.v = 5; showBig('LOS!', 700); beep(1320, 0.4); }
    return;
  }
  readControls(dt);
  const gnd = (x, z) => world.groundAt(x, z, state.hint).h;
  const g0 = world.groundAt(state.x, state.z, state.hint); state.hint = g0.p.i;
  const e = 0.6;
  const gx = (gnd(state.x + e, state.z) - gnd(state.x - e, state.z)) / (2 * e);
  const gz = (gnd(state.x, state.z + e) - gnd(state.x, state.z - e)) / (2 * e);
  const dx = Math.cos(state.psi), dz = Math.sin(state.psi);
  const gH = gx * dx + gz * dz;              // Steigung in Fahrtrichtung
  const gL = gx * -dz + gz * dx;             // Steigung nach rechts
  const cosA = 1 / Math.sqrt(1 + gH * gH), sinA = -gH * cosA;
  state.gH = gH;
  const braking = state.brake || state.finished || state.crash;

  // Kurven: Kantengriff begrenzt die Querbeschleunigung
  const wMax = Math.min(state.v / 11, 26 / Math.max(state.v, 1)) * (braking ? 1.25 : 1);
  let w = 0;
  if (!state.air && !state.crash) {
    w = state.steer * wMax;
    if (settings.assist && !AUTO) {   // Lenkhilfe: richtet die Ski sanft zur Strecke aus
      const look = clamp(state.v * 1.2, 12, 50);
      const tp = c.point(state.s + look, clamp(state.d, -c.at(c.w, state.s) * 0.35, c.at(c.w, state.s) * 0.35));
      const err = wrapA(Math.atan2(tp.z - state.z, tp.x - state.x) - state.psi);
      w += clamp(err * 1.6, -wMax * 0.75, wMax * 0.75) * (1 - Math.abs(state.steer) * 0.6);
    }
    w += clamp(-gL, -0.6, 0.6) * G * 0.3 / Math.max(state.v, 6);   // Hangabtrieb quer
  } else if (state.air) {
    w = state.steer * 0.15;
  }
  state.omega = w;
  state.psi += w * dt;

  if (!state.air) {
    let a = G * sinA - 0.028 * G * cosA;               // Hangabtrieb − Gleitreibung
    const k = state.crash ? 0.006 : braking ? 0.0036 : 0.00138;  // Luftwiderstand Hocke / aufrecht
    a -= k * state.v * state.v;
    if (braking) a -= (state.crash ? 0.6 : 0.42) * G * (state.v > 1 ? 1 : 0);
    a -= Math.abs(w * state.v) * 0.045;               // Carving kostet Tempo
    state.v = Math.max(0, state.v + a * dt);
    state.vh = state.v * cosA;
  } else {
    state.vh = Math.max(0, state.vh - 0.0011 * state.vh * state.vh * dt);
    state.v = Math.hypot(state.vh, state.vy);
  }

  const nx = state.x + Math.cos(state.psi) * state.vh * dt, nz = state.z + Math.sin(state.psi) * state.vh * dt;
  state.x = nx; state.z = nz;
  const g1 = world.groundAt(state.x, state.z, state.hint); state.hint = g1.p.i;
  const ground = g1.h;
  if (!state.air) {
    const vyGround = state.vh * gH;
    const ballistic = state.y + vyGround * dt - 0.5 * G * dt * dt;
    if (ballistic > ground + 0.006 && state.vh > 12 && !state.crash) {
      state.air = true; state.airT = 0; state.y = ballistic; state.vy = vyGround - G * dt; state.jumpStart = g1.p.s;
    } else { state.y = ground; state.vy = vyGround; }
  } else {
    state.airT += dt; state.vy -= G * dt; state.y += state.vy * dt;
    if (state.y <= ground) {
      // Landung: Aufprall senkrecht zum Hang
      const gx2 = (gnd(state.x + e, state.z) - gnd(state.x - e, state.z)) / (2 * e);
      const gz2 = (gnd(state.x, state.z + e) - gnd(state.x, state.z - e)) / (2 * e);
      const gH2 = gx2 * Math.cos(state.psi) + gz2 * Math.sin(state.psi);
      const vn = (state.vy - state.vh * gH2) / Math.sqrt(1 + gH2 * gH2);
      const dist = g1.p.s - state.jumpStart;
      state.air = false; state.y = ground;
      const cosL = 1 / Math.sqrt(1 + gH2 * gH2);
      state.v = (state.vh + state.vy * gH2) * cosL * (Math.abs(vn) > 7 ? 0.93 : 0.99);
      state.vy = state.vh * gH2;
      thud(Math.abs(vn) / 18); state.shake = Math.min(0.6, Math.abs(vn) / 20);
      emitSpray(player.root.position, { x: Math.cos(state.psi), z: Math.sin(state.psi) }, 40, state.v * 0.3);
      if (dist > 10 && !state.finished) { state.longestJump = Math.max(state.longestJump, dist); showBig(Math.round(dist) + ' m', 900); }
      if (Math.abs(vn) > 17 && !state.crash) crash('Harte Landung');
      else if (Math.abs(state.steer) > 0.9 && Math.abs(vn) > 12 && !state.crash) crash('Verkantet bei der Landung');
    }
  }
  state.s = g1.p.s; state.d = g1.p.d;

  // Fangnetze
  const half = g1.w / 2 + 0.9;
  state.netCD -= dt;
  if (Math.abs(state.d) > half && state.s < meta.finish + 35) {
    const hdg = c.heading(state.s);
    const ang = Math.abs(wrapA(state.psi - hdg));
    // zurück auf die Piste
    const back = c.point(state.s, Math.sign(state.d) * (half - 0.05));
    state.x = back.x; state.z = back.z;
    if (state.netCD <= 0) {
      state.netCD = 0.5;
      if (!state.crash && !state.finished && state.v > 22 && ang > 0.3) crash('Ins Netz gefahren');
      else { state.v *= state.finished ? 0.9 : 0.72; state.psi = hdg - Math.sign(state.d) * 0.08; state.shake = 0.35; thud(0.3); if (!state.crash && !state.finished) showBig('NETZ!', 600); }
    }
  }

  // Zeitmessung
  if (!state.started && state.s >= meta.start) { state.started = true; state.t = 0; }
  if (state.started && !state.finished && !state.crash) {
    state.t += dt;
    let cur = 0; for (let i = 0; i < meta.sections.length; i++) if (state.s >= meta.sections[i].s) cur = i;
    if (cur !== state.secIdx) { state.secIdx = cur; showSection(meta.sections[cur].name); }
    if (state.nextSplit < meta.splits.length && state.s >= meta.splits[state.nextSplit]) {
      const i = state.nextSplit, t = state.t; state.splitTimes.push(t); state.nextSplit++;
      const b = state.best && state.best.splits && state.best.splits[i];
      let html = 'Zwischenzeit ' + (i + 1) + '<span class="d">' + fmt(t);
      if (b != null) html += ' <span class="' + (t <= b ? 'good' : 'bad') + '">' + fmtDiff(t - b) + '</span>';
      showSplit(html + '</span>'); beep(990, 0.08, 0.1, 'sine');
    }
    if (state.s >= meta.finish) finish();
    // Geisterfahrer aufzeichnen (15 Hz)
    state.recT += dt;
    if (state.recT >= 1 / 15) { state.recT -= 1 / 15; state.rec.push(+state.x.toFixed(2), +state.y.toFixed(2), +state.z.toFixed(2), +state.psi.toFixed(3), +state.u.toFixed(2), +state.lean.toFixed(2)); }
  } else if (state.crash) {
    state.crashT += dt;
    if (state.crashT > 2.8 && !state.resultShown) showResult();
  } else if (state.finished) {
    state.finishT += dt;
    if ((state.finishT > 3.5 || state.v < 1.5) && !state.resultShown) showResult();
  }
  if (!state.air) state.maxSpeed = Math.max(state.maxSpeed, state.v);
  state.shake = Math.max(0, state.shake - dt);

  // Pose
  const upright = state.crash ? 0.5 : (braking ? 1 : 0);
  state.u = lerp(state.u, upright, 1 - Math.exp(-dt * 6));
  const leanT = state.air ? 0 : clamp(Math.atan(state.v * w / G), -1.0, 1.0);
  state.lean = lerp(state.lean, leanT, 1 - Math.exp(-dt * 8));

  // Schneespray beim Carven / Bremsen
  if (!state.air && state.v > 5) {
    const intensity = Math.abs(w * state.v) / 12 + (braking ? 1.2 : 0);
    if (Math.random() < intensity * dt * 30) {
      const side = state.lean > 0 ? -1 : 1;
      emitSpray(new THREE.Vector3(state.x - Math.cos(state.psi) * 0.8 + Math.sin(state.psi) * side * 0.3, state.y, state.z - Math.sin(state.psi) * 0.8 - Math.cos(state.psi) * side * 0.3),
        { x: -Math.sin(state.psi) * side * 0.6 + Math.cos(state.psi) * 0.3, z: Math.cos(state.psi) * side * 0.6 + Math.sin(state.psi) * 0.3 }, Math.ceil(intensity * 2), 3 + state.v * 0.15);
    }
  }
}

function crash(reason) {
  state.crash = true; state.crashReason = reason; state.crashT = 0; state.shake = 0.8;
  showBig('STURZ!', 1500); thud(0.6);
}
function finish() {
  state.finished = true; state.finishTime = state.t;
  const id = state.trackId, best = loadBest(id);
  state.prevBest = best;
  state.isRecord = !best || state.t < best.time;
  if (state.isRecord) saveBest(id, { time: state.t, splits: state.splitTimes.slice(), date: Date.now(), ghost: state.rec });
  showBig(fmt(state.t), 2600);
  beep(880, 0.2, 0.15, 'sine'); setTimeout(() => beep(1175, 0.4, 0.15, 'sine'), 180);
}

/* ------------------------------------------------------------------ Kamera */
const camTmp = new THREE.Vector3(), lookTmp = new THREE.Vector3();
function updateCamera(dt) {
  const st = state;
  const fwd = new THREE.Vector3(Math.cos(st.camPsi), 0, Math.sin(st.camPsi));
  st.camPsi += wrapA(st.psi - st.camPsi) * (1 - Math.exp(-dt * (st.crash ? 1.5 : 5)));
  const fwd2 = new THREE.Vector3(Math.cos(st.camPsi), 0, Math.sin(st.camPsi));
  fwd.copy(fwd2);
  const cfg = [[4.0, 1.8, 7], [8, 3.2, 10], [2.4, 1.3, 6]][camMode];
  const slope = clamp(-(st.gH || 0), -0.3, 1.2);
  camTmp.set(st.x, st.y, st.z).addScaledVector(fwd, -cfg[0]);
  camTmp.y += cfg[1] + slope * cfg[0] * 0.55;
  const gC = world.groundAt(camTmp.x, camTmp.z, st.hint).h;
  camTmp.y = Math.max(camTmp.y, gC + 0.9);
  if (!st.camPos) st.camPos = camTmp.clone();
  // horizontal fest am Fahrer, vertikal leicht gedämpft (Sprünge, Wellen)
  st.camPos.x = camTmp.x; st.camPos.z = camTmp.z;
  st.camPos.y += (camTmp.y - st.camPos.y) * (1 - Math.exp(-dt * (st.air ? 4 : 14)));
  st.camPos.y = Math.max(st.camPos.y, gC + 0.8);
  camera.position.copy(st.camPos);
  lookTmp.set(st.x, st.y + 0.55, st.z).addScaledVector(fwd, cfg[2]);
  lookTmp.y -= slope * cfg[2] * 0.8;
  if (st.shake > 0 || st.v > 25) {
    const a = st.shake * 0.25 + Math.max(0, st.v - 25) * 0.0012;
    camera.position.x += (Math.random() - 0.5) * a; camera.position.y += (Math.random() - 0.5) * a;
  }
  camera.lookAt(lookTmp);
  camera.rotateZ(-st.lean * 0.08);
  const kmh = st.v * 3.6;
  camera.fov = lerp(camera.fov, 58 + clamp((kmh - 30) / 110, 0, 1) * 20, 1 - Math.exp(-dt * 2));
  camera.updateProjectionMatrix();
}

let orbitA = 0;
function menuCamera(dt) {
  if (!world) return;
  orbitA += dt * 0.05;
  const c = world.course, meta = data.meta;
  const s = meta.start + 120 + (Math.sin(orbitA * 0.7) * 0.5 + 0.5) * Math.min(900, meta.finish - meta.start - 200);
  const p = c.point(s, 0);
  const h = c.heading(s);
  camera.position.set(p.x - Math.cos(h) * 60 + Math.sin(h) * 35, 0, p.z - Math.sin(h) * 60 - Math.cos(h) * 35);
  camera.position.y = Math.max(p.y + 30, world.near.height(camera.position.x, camera.position.z) + 18);
  const la = c.point(s + 160, 0); la.y += 10;
  camera.lookAt(la);
  camera.fov = 60; camera.updateProjectionMatrix();
}

/* ------------------------------------------------------------------ Darstellung des Fahrers */
function placeSkier(sk, x, y, z, psi, u, lean, slope, air, crash, crashT) {
  sk.root.position.set(x, y, z);
  sk.root.rotation.set(0, Math.PI / 2 - psi, 0);
  sk.body.rotation.set(Math.atan(slope) * (air ? 0.4 : 1), 0, lean, 'YXZ');
  if (crash) { sk.body.rotation.x += crashT * 5.5; sk.body.rotation.z += Math.sin(crashT * 4) * 1.2; sk.body.position.y = Math.abs(Math.sin(crashT * 5)) * 0.6 * Math.max(0, 1 - crashT / 2.5); }
  else sk.body.position.y = 0;
  sk.update({ u, air: air ? 1 : 0, crash: crash ? 1 : 0, lean });
}

function updateGhost() {
  const b = state.best;
  if (!settings.ghost || !b || !b.ghost || !state.started || state.mode === 'menu') { ghost.setVisible(false); return; }
  const g = b.ghost, n = g.length / 6;
  const f = state.t * 15; const i = Math.floor(f);
  if (i >= n - 1) { ghost.setVisible(false); return; }
  const t = f - i, A = i * 6, B = A + 6;
  const L = k => g[A + k] + (g[B + k] - g[A + k]) * t;
  ghost.setVisible(true);
  placeSkier(ghost, L(0), L(1), L(2), g[A + 3] + wrapA(g[B + 3] - g[A + 3]) * t, L(4), L(5), 0, false, false, 0);
}

/* ------------------------------------------------------------------ HUD */
function fmt(t) { if (t == null || !isFinite(t)) return '–'; const m = Math.floor(t / 60), s = t - m * 60; return m + ':' + (s < 10 ? '0' : '') + s.toFixed(2); }
function fmtDiff(d) { return (d < 0 ? '−' : '+') + Math.abs(d).toFixed(2); }
function showSection(n) { $('section').textContent = n; }
let splitTimer, bigTimer;
function showSplit(html) { const el = $('split'); el.innerHTML = html; el.style.opacity = 1; clearTimeout(splitTimer); splitTimer = setTimeout(() => el.style.opacity = 0, 2800); }
function showBig(t, ms = 800) { const el = $('big'); el.textContent = t; el.style.opacity = 1; clearTimeout(bigTimer); bigTimer = setTimeout(() => el.style.opacity = 0, ms); }

const mm = $('minimap'), mmx = mm.getContext('2d');
let mmT = null;
function buildMinimap() {
  const c = world.course; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (let i = 0; i < c.n; i++) { x0 = Math.min(x0, c.x[i]); x1 = Math.max(x1, c.x[i]); z0 = Math.min(z0, c.z[i]); z1 = Math.max(z1, c.z[i]); }
  const W = mm.width, H = mm.height, pad = 10, k = Math.min((W - 2 * pad) / (x1 - x0), (H - 2 * pad) / (z1 - z0));
  mmT = (x, z) => [pad + (x - x0) * k + (W - 2 * pad - (x1 - x0) * k) / 2, pad + (z - z0) * k + (H - 2 * pad - (z1 - z0) * k) / 2];
}
function drawMinimap() {
  if (!mmT) return;
  const c = world.course, meta = data.meta;
  mmx.clearRect(0, 0, mm.width, mm.height);
  mmx.lineCap = 'round'; mmx.lineJoin = 'round';
  mmx.strokeStyle = 'rgba(255,255,255,0.9)'; mmx.lineWidth = 5; mmx.beginPath();
  for (let i = 0; i < c.n; i += 3) { const [x, y] = mmT(c.x[i], c.z[i]); i ? mmx.lineTo(x, y) : mmx.moveTo(x, y); }
  mmx.stroke();
  mmx.strokeStyle = '#e8322b'; mmx.lineWidth = 5; mmx.beginPath();
  const iEnd = Math.min(c.n - 1, Math.floor(state.s / c.step));
  for (let i = Math.floor(meta.start / c.step); i <= iEnd; i += 3) { const [x, y] = mmT(c.x[i], c.z[i]); mmx.lineTo(x, y); }
  mmx.stroke();
  if (ghost.root.visible) { const [gx, gy] = mmT(ghost.root.position.x, ghost.root.position.z); mmx.fillStyle = '#66aaff'; mmx.beginPath(); mmx.arc(gx, gy, 5, 0, 7); mmx.fill(); }
  const [px, py] = mmT(state.x, state.z); mmx.fillStyle = '#ffd24a'; mmx.strokeStyle = '#000'; mmx.lineWidth = 2; mmx.beginPath(); mmx.arc(px, py, 6, 0, 7); mmx.fill(); mmx.stroke();
}

function updateHud() {
  if (!world || !['race', 'countdown', 'pause'].includes(state.mode)) return;
  const meta = data.meta;
  $('time').textContent = fmt(state.finished ? state.finishTime : (state.started ? state.t : 0));
  $('speed').innerHTML = Math.round(state.v * 3.6) + '<small>km/h</small>';
  $('progress').firstChild.style.width = clamp((state.s - meta.start) / (meta.finish - meta.start) * 100, 0, 100) + '%';
  drawMinimap();
  if (actx && windGain) {
    const v = state.mode === 'race' ? state.v : 0;
    windGain.gain.setTargetAtTime(clamp(v / 45, 0, 1.2) * 0.55, actx.currentTime, 0.1);
    windFilter.frequency.setTargetAtTime(180 + v * 32 + (state.air ? 500 : 0), actx.currentTime, 0.1);
    const carve = state.air || state.mode !== 'race' ? 0 : clamp(Math.abs(state.omega * state.v) / 20 + (state.brake ? 0.6 : 0.08), 0, 1) * clamp(v / 15, 0, 1);
    carveGain.gain.setTargetAtTime(carve * 0.12, actx.currentTime, 0.05);
    const dFin = Math.abs(meta.finish - state.s);
    crowdGain.gain.setTargetAtTime(state.mode === 'race' ? clamp(1 - dFin / 500, 0, 1) * 0.12 : 0, actx.currentTime, 0.3);
  }
}

function showResult() {
  state.resultShown = true;
  const info = TRACK_INFO[state.trackId];
  $('resTrack').textContent = info.name + ' · ' + info.place + ' (' + info.country + ')';
  const tbl = $('resSplits'); tbl.innerHTML = '';
  if (state.crash) {
    $('resTitle').textContent = 'Ausgeschieden'; $('resTime').textContent = 'DNF';
    $('resInfo').textContent = state.crashReason + ' – ' + data.meta.sections[Math.max(0, state.secIdx)].name;
  } else {
    const pb = state.prevBest;
    $('resTitle').innerHTML = state.isRecord ? '<span class="gold">Neue Bestzeit!</span>' : 'Im Ziel';
    $('resTime').textContent = fmt(state.finishTime);
    let s = 'Höchsttempo ' + Math.round(state.maxSpeed * 3.6) + ' km/h · Ø ' + Math.round(info.length / state.finishTime * 3.6) + ' km/h';
    if (state.longestJump > 0) s += ' · weitester Sprung ' + Math.round(state.longestJump) + ' m';
    if (pb) s += '<br>' + (state.isRecord ? 'Vorher ' : 'Bestzeit ') + fmt(pb.time) + ' (<span class="' + (state.isRecord ? 'good' : 'bad') + '">' + fmtDiff(state.finishTime - pb.time) + '</span>)';
    $('resInfo').innerHTML = s;
    state.splitTimes.forEach((t, i) => {
      const b = pb && pb.splits && pb.splits[i];
      const tr = document.createElement('tr');
      tr.innerHTML = '<td>Zwischenzeit ' + (i + 1) + '</td><td>' + fmt(t) + '</td><td>' + (b != null ? '<span class="' + (t <= b ? 'good' : 'bad') + '">' + fmtDiff(t - b) + '</span>' : '') + '</td>';
      tbl.appendChild(tr);
    });
  }
  $('result').classList.remove('hidden');
}

/* ------------------------------------------------------------------ Menü */
function buildMenu() {
  const cards = $('cards'); cards.innerHTML = '';
  for (const id of ['wengen', 'kitz']) {
    const d = TRACK_INFO[id], b = loadBest(id);
    const el = document.createElement('button'); el.className = 'card';
    el.innerHTML = '<div class="flag">' + d.country + ' · ' + d.place.toUpperCase() + '</div><h2>' + d.name + '</h2>' +
      '<div class="facts">' + d.length.toLocaleString('de-CH') + ' m · ' + d.top + ' → ' + d.bottom + ' m ü. M. · ' + (d.top - d.bottom) + ' Hm</div>' +
      '<div class="keys">' + d.keys + '</div>' +
      '<div class="best">' + (b ? 'Bestzeit ' + fmt(b.time) : 'Noch keine Zeit') + '</div>';
    el.onclick = async () => { if (isTouch) { await enableTilt(); goFullscreen(); } startRace(id); };
    cards.appendChild(el);
  }
  $('optAssist').checked = settings.assist; $('optGhost').checked = settings.ghost;
  $('controlsInfo').innerHTML = isTouch
    ? '<b>Handy quer halten</b> und wie ein Lenkrad neigen = links/rechts · Finger auf den Bildschirm = bremsen'
    : '<kbd>←</kbd> <kbd>→</kbd> lenken · <kbd>↓</kbd>/<kbd>S</kbd> bremsen · <kbd>C</kbd> Kamera · <kbd>P</kbd> Pause · <kbd>R</kbd> Neustart';
}
$('optAssist').onchange = e => { settings.assist = e.target.checked; saveSettings(); };
$('optGhost').onchange = e => { settings.ghost = e.target.checked; saveSettings(); };
$('pauseBtn').onclick = togglePause; $('resumeBtn').onclick = togglePause;
$('restartBtn').onclick = () => startRace(state.trackId); $('menuBtn').onclick = toMenu; $('menuBtn2').onclick = toMenu;
$('againBtn').onclick = () => startRace(state.trackId);
$('camBtn').onclick = () => { camMode = (camMode + 1) % 3; };
function goFullscreen() {
  const el = document.documentElement;
  try { const p = (el.requestFullscreen || el.webkitRequestFullscreen || (() => {})).call(el); if (p && p.then) p.then(() => screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape').catch(() => {})).catch(() => {}); } catch (e) {}
}

/* ------------------------------------------------------------------ Hauptschleife */
let last = performance.now(), acc = 0;
const DT = 1 / 120;
function frame(now) {
  perfNow = now;
  const el = Math.min(0.1, (now - last) / 1000); last = now;
  const sim = el * (AUTO ? TIMESCALE : 1);
  if (world && (state.mode === 'race' || state.mode === 'countdown')) {
    acc += sim; let n = 0;
    while (acc >= DT && n < 3000) { step(DT); acc -= DT; n++; }
    placeSkier(player, state.x, state.y, state.z, state.psi, state.u, state.lean, -(state.gH || 0), state.air, state.crash, state.crashT);
    player.setVisible(true);
    updateGhost();
    updateCamera(el);
  } else if (state.mode === 'menu' || state.mode === 'loading') {
    menuCamera(el);
    if (world) { const c = world.course, s0 = data.meta.start - 3, p = c.point(s0, 0); placeSkier(player, p.x, p.y, p.z, c.heading(s0), 0.4, 0, 0, false, false, 0); }
  }
  // Sonne/Schatten folgt dem Fahrer
  const focus = player.root.position;
  sun.position.copy(focus).addScaledVector(sunDir, 150); sun.target.position.copy(focus);
  updateParticles(el);
  renderer.render(scene, camera);
  updateHud();
  requestAnimationFrame(frame);
}

/* ------------------------------------------------------------------ Start */
buildMenu();
const startId = params.get('track') || 'wengen';
ensureTrack(startId).then(() => {
  if (state.mode === 'loading') state.mode = 'menu';
  if (AUTO || params.has('play')) startRace(startId);
}).catch(err => { $('loading').innerHTML = '<div class="panel"><h2>Fehler beim Laden</h2><p>' + String(err) + '</p></div>'; });
requestAnimationFrame(frame);
if ('serviceWorker' in navigator && location.protocol.startsWith('http') && !AUTO) addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
window.__game = { state, settings, get world() { return world; } };
