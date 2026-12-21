(function () {
'use strict';

const loadingEl = document.getElementById('loading');
if (typeof THREE === 'undefined') {
  loadingEl.textContent = 'Could not load Three.js. Please check your internet connection and reload.';
  return;
}

/* =====================================================================
   Helpers
   ===================================================================== */
const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rnd = (a, b) => a + Math.random() * (b - a);
const ri = (a, b) => Math.floor(rnd(a, b + 1));
const pick = a => a[Math.floor(Math.random() * a.length)];
const hex = n => '#' + n.toString(16).padStart(6, '0');

/* =====================================================================
   Save data (localStorage)
   ===================================================================== */
const SAVE_KEY = 'zynexRunnerSave_v1';
const DEFAULT_SAVE = { coins: 0, high: 0, outfits: ['street'], outfit: 'street', char: 'zyn', muted: false, pad: false };
function loadSave() {
  let s = null;
  try { s = JSON.parse(localStorage.getItem(SAVE_KEY)); } catch (e) { s = null; }
  const out = Object.assign({}, DEFAULT_SAVE, (s && typeof s === 'object') ? s : {});
  if (!Array.isArray(out.outfits)) out.outfits = ['street'];
  if (out.outfits.indexOf('street') < 0) out.outfits.push('street');
  out.coins = Math.max(0, Math.floor(+out.coins || 0));
  out.high = Math.max(0, Math.floor(+out.high || 0));
  return out;
}
function persist() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) { /* storage unavailable */ } }
const save = loadSave();

/* =====================================================================
   Game data
   ===================================================================== */
const CHARACTERS = [
  { id: 'zyn',  name: 'Zyn',  skin: 0xf2c9a0, hair: 0x1d1d2b, style: 'spiky' },
  { id: 'nova', name: 'Nova', skin: 0x8d5524, hair: 0x8a3cff, style: 'bun' },
  { id: 'bolt', name: 'Bolt', skin: 0xffdcb8, hair: 0xff6a00, style: 'round' },
  { id: 'kai',  name: 'Kai',  skin: 0xe0ac69, hair: 0x19c37d, style: 'spiky' }
];
const OUTFITS = [
  { id: 'street', name: 'Street Blue', price: 0,    shirt: 0x2d7dff, pants: 0x263859, hat: 'cap',    hatColor: 0xff3b3b, accent: 0xffc928 },
  { id: 'neon',   name: 'Neon Green',  price: 150,  shirt: 0x2fe27a, pants: 0x1d3b2c, hat: 'none',   hatColor: 0x000000, accent: 0xff3d81 },
  { id: 'sunset', name: 'Sunset',      price: 300,  shirt: 0xff7a3c, pants: 0x5b2a86, hat: 'beanie', hatColor: 0xffd23c, accent: 0x2ee6ff },
  { id: 'ninja',  name: 'Ninja',       price: 500,  shirt: 0x24243a, pants: 0x14141f, hat: 'band',   hatColor: 0xff2d55, accent: 0xff2d55 },
  { id: 'royal',  name: 'Royal',       price: 900,  shirt: 0x7b3cff, pants: 0xf5c518, hat: 'crown',  hatColor: 0xffd23c, accent: 0xff3d81 },
  { id: 'cyber',  name: 'Cyber',       price: 1500, shirt: 0x00e5ff, pants: 0x0b1b3a, hat: 'cap',    hatColor: 0xff00c8, accent: 0xff00c8 }
];

const LANE_W = 2.4, SEG_LEN = 40, SEG_COUNT = 8, RECYCLE_BEHIND = 100;
const START_SPEED = 14, MAX_SPEED = 38, ACCEL = 0.2, MENU_SPEED = 10;
const GRAVITY = 40, JUMP_V = 15, SLIDE_T = 0.85;
const MAG_DUR = 10, SHIELD_DUR = 20, MULT_DUR = 12;
const SPAWN_DIST = 170;
const laneX = l => (l - 1) * LANE_W;

const DEFS = {
  train: { len: 11,  hw: 0.95, y0: 0,   y1: 3.6 },
  low:   { len: 0.9, hw: 1.0,  y0: 0,   y1: 0.95 },
  crate: { len: 1.3, hw: 0.8,  y0: 0,   y1: 1.25 },
  high:  { len: 0.7, hw: 1.0,  y0: 1.4, y1: 2.4 }
};

/* =====================================================================
   State
   ===================================================================== */
const S = {
  state: 'menu', panel: 'menu', t: 0, time: 0, speed: MENU_SPEED, startZ: 0,
  score: 0, dist: 0, coins: 0, magnet: 0, shield: 0, multT: 0, invuln: 0,
  crashT: 0, shake: 0, nextSpawn: 0, nextPickup: 0
};
const P = { lane: 1, x: 0, y: 0, z: 0, vy: 0, sliding: 0, slideQueued: false, runT: 0 };
const obstacles = [], coinList = [], pickups = [];

/* =====================================================================
   Three.js setup
   ===================================================================== */
const canvas = $('c');
const isMobile = /Android|iPhone|iPad|iPod|Mobi/i.test(navigator.userAgent) || Math.min(window.innerWidth, window.innerHeight) < 600;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !isMobile, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isMobile ? 1.75 : 2));
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 400);

function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 4;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// Sky + fog
const FOG_COLOR = 0xa8defa;
scene.background = canvasTex(2, 256, (g, w, h) => {
  const gr = g.createLinearGradient(0, 0, 0, h);
  gr.addColorStop(0, '#3f7dff'); gr.addColorStop(0.4, '#a8defa'); gr.addColorStop(1, '#ffe9b8');
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
});
scene.fog = new THREE.Fog(FOG_COLOR, 50, 190);
scene.add(new THREE.HemisphereLight(0xffffff, 0x8e9ac8, 0.95));
const sun = new THREE.DirectionalLight(0xfff2d0, 0.75);
sun.position.set(-6, 14, 8);
scene.add(sun);

/* =====================================================================
   World: tracks, sidewalks, buildings, bridges
   ===================================================================== */
const trackTex = canvasTex(512, 256, (g, w, h) => {
  g.fillStyle = '#6d6a7c'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 1400; i++) {
    g.fillStyle = Math.random() < 0.5 ? '#7f7c90' : '#58556a';
    g.fillRect(Math.random() * w, Math.random() * h, 3, 3);
  }
  const lw = w / 3;
  for (let l = 0; l < 3; l++) {
    const cx = l * lw + lw / 2, rail = lw * 0.29, sl = lw * 0.39;
    for (let s = 0; s < 5; s++) {
      const y = s * (h / 5) + 8;
      g.fillStyle = '#7a4e2d'; g.fillRect(cx - sl, y, sl * 2, 15);
      g.fillStyle = '#5a3720'; g.fillRect(cx - sl, y + 12, sl * 2, 3);
    }
    g.fillStyle = '#cfd6e4'; g.fillRect(cx - rail - 3, 0, 6, h); g.fillRect(cx + rail - 3, 0, 6, h);
    g.fillStyle = '#8791a8'; g.fillRect(cx - rail + 3, 0, 2, h); g.fillRect(cx + rail + 3, 0, 2, h);
  }
}, true);
trackTex.repeat.set(1, 5);

const trackGeo = new THREE.PlaneGeometry(7.2, SEG_LEN);
const trackMat = new THREE.MeshLambertMaterial({ map: trackTex });
const sideGeo = new THREE.BoxGeometry(4.8, 0.24, SEG_LEN);
const sideMat = new THREE.MeshLambertMaterial({ color: 0xd9d3ea });
const curbGeo = new THREE.BoxGeometry(0.25, 0.3, SEG_LEN);
const curbMat = new THREE.MeshLambertMaterial({ color: 0xffd23c });
const poleGeo = new THREE.CylinderGeometry(0.08, 0.1, 4.4, 8);
const poleMat = new THREE.MeshLambertMaterial({ color: 0x40456a });
const lampGeo = new THREE.SphereGeometry(0.3, 10, 8);
const lampMat = new THREE.MeshBasicMaterial({ color: 0xfff0a0 });

const BUILD_COLORS = [0xff6b6b, 0xffb347, 0x4ecdc4, 0x5d9cff, 0xc77dff, 0xffd93d, 0x7bed9f, 0xff8fc7];
const bMats = BUILD_COLORS.map(col => new THREE.MeshLambertMaterial({
  map: canvasTex(128, 256, (g, w, h) => {
    g.fillStyle = hex(col); g.fillRect(0, 0, w, h);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 4; x++) {
      g.fillStyle = Math.random() < 0.35 ? '#ffe9a0' : '#2b3a67';
      g.fillRect(10 + x * 28, 12 + y * 30, 18, 20);
    }
    g.fillStyle = 'rgba(0,0,0,.14)'; g.fillRect(0, h - 22, w, 22);
  }, true)
}));
const bHeights = [12, 18, 26, 34];
const bGeos = bHeights.map(h => {
  const g = new THREE.BoxGeometry(8, h, 10);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * h / 16);
  return g;
});

function makeBridge() {
  const g = new THREE.Group();
  const concrete = new THREE.MeshLambertMaterial({ color: 0x7a7fa6 });
  const yellow = new THREE.MeshLambertMaterial({ color: 0xffc928 });
  const road = new THREE.MeshLambertMaterial({ color: 0x3a3d58 });
  const deck = new THREE.Mesh(new THREE.BoxGeometry(30, 0.9, 7), concrete); deck.position.y = 8.4; g.add(deck);
  const lane = new THREE.Mesh(new THREE.BoxGeometry(30, 0.05, 5.6), road); lane.position.y = 8.88; g.add(lane);
  [-1, 1].forEach(s => {
    const p = new THREE.Mesh(new THREE.BoxGeometry(1.2, 8, 1.6), concrete); p.position.set(s * 5.4, 4, 0); g.add(p);
    const r = new THREE.Mesh(new THREE.BoxGeometry(30, 0.35, 0.25), yellow); r.position.set(0, 9.4, s * 3.3); g.add(r);
  });
  return g;
}

const segments = [];
function makeSegment(i) {
  const group = new THREE.Group();
  const track = new THREE.Mesh(trackGeo, trackMat);
  track.rotation.x = -Math.PI / 2; track.position.y = 0.01; group.add(track);
  [-1, 1].forEach(s => {
    const sw = new THREE.Mesh(sideGeo, sideMat); sw.position.set(s * 6.0, 0, 0); group.add(sw);
    const cb = new THREE.Mesh(curbGeo, curbMat); cb.position.set(s * 3.72, 0.02, 0); group.add(cb);
    const pole = new THREE.Mesh(poleGeo, poleMat); pole.position.set(s * 7.4, 2.2, 8); group.add(pole);
    const lamp = new THREE.Mesh(lampGeo, lampMat); lamp.position.set(s * 7.4, 4.5, 8); group.add(lamp);
  });
  const buildings = [];
  [-1, 1].forEach(s => {
    for (let k = 0; k < 3; k++) {
      const m = new THREE.Mesh(bGeos[0], bMats[0]);
      group.add(m);
      buildings.push({ mesh: m, side: s, slot: k });
    }
  });
  const bridge = makeBridge(); group.add(bridge);
  const seg = { group, index: i, buildings, bridge };
  group.position.z = SEG_LEN - i * SEG_LEN;
  scene.add(group);
  setupSegment(seg);
  return seg;
}
function setupSegment(seg) {
  const hasBridge = (seg.index % 5 === 2);
  seg.bridge.visible = hasBridge;
  seg.buildings.forEach(b => {
    const k = ri(0, bGeos.length - 1);
    b.mesh.geometry = bGeos[k];
    b.mesh.material = pick(bMats);
    b.mesh.position.set(b.side * (12.6 + rnd(0, 1.5)), bHeights[k] / 2, (b.slot - 1) * 13.3 + rnd(-1, 1));
    b.mesh.visible = !(hasBridge && b.slot === 1);
  });
}
for (let i = 0; i < SEG_COUNT; i++) segments.push(makeSegment(i));

const ground = new THREE.Mesh(new THREE.PlaneGeometry(800, 800), new THREE.MeshLambertMaterial({ color: 0x9a94b8 }));
ground.rotation.x = -Math.PI / 2; ground.position.y = -0.05; scene.add(ground);

function updateWorld() {
  for (const s of segments) {
    if (s.group.position.z > P.z + RECYCLE_BEHIND) {
      s.group.position.z -= SEG_COUNT * SEG_LEN;
      s.index += SEG_COUNT;
      setupSegment(s);
    }
  }
  ground.position.z = P.z;
}

/* =====================================================================
   Player character
   ===================================================================== */
const player = { group: null, rig: null, armL: null, armR: null, legL: null, legR: null, shield: null };
const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.6, 18),
  new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3, depthWrite: false }));
shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.04; scene.add(shadow);

function disposeGroup(g) {
  g.traverse(o => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) o.material.dispose();
  });
}

function buildPlayer() {
  if (player.group) { scene.remove(player.group); disposeGroup(player.group); }
  const ch = CHARACTERS.find(c => c.id === save.char) || CHARACTERS[0];
  const of = OUTFITS.find(o => o.id === save.outfit) || OUTFITS[0];
  const M = c => new THREE.MeshLambertMaterial({ color: c });
  const skin = M(ch.skin), shirt = M(of.shirt), pants = M(of.pants), shoe = M(0xf4f4ff);
  const dark = M(0x16162a), white = M(0xffffff), accent = M(of.accent), hairM = M(ch.hair), hatM = M(of.hatColor);

  const group = new THREE.Group();
  const rig = new THREE.Group(); rig.position.y = 0.8; group.add(rig);
  const add = (geo, mat, x, y, z, parent) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); (parent || rig).add(m); return m; };
  const dome = r => new THREE.SphereGeometry(r, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2);

  // Torso, belt, backpack
  add(new THREE.CylinderGeometry(0.3, 0.26, 0.62, 14), shirt, 0, 0.33, 0).scale.z = 0.72;
  add(new THREE.CylinderGeometry(0.27, 0.27, 0.12, 14), pants, 0, 0.02, 0).scale.z = 0.72;
  add(new THREE.BoxGeometry(0.42, 0.5, 0.2), accent, 0, 0.36, 0.27);

  // Head + face (front is -Z)
  add(new THREE.SphereGeometry(0.28, 18, 14), skin, 0, 0.9, 0).scale.y = 1.05;
  [-1, 1].forEach(s => {
    add(new THREE.SphereGeometry(0.075, 10, 8), white, s * 0.11, 0.9, -0.235).scale.z = 0.6;
    add(new THREE.SphereGeometry(0.04, 8, 6), dark, s * 0.11, 0.9, -0.27);
  });
  const mouth = add(new THREE.TorusGeometry(0.07, 0.014, 6, 10, Math.PI), dark, 0, 0.8, -0.265);
  mouth.rotation.z = Math.PI;

  // Hair / hats
  const showHair = (of.hat === 'none' || of.hat === 'band');
  if (showHair) {
    add(dome(0.3), hairM, 0, 0.95, 0);
    if (ch.style === 'spiky') {
      for (let i = 0; i < 5; i++) {
        const a = i / 5 * Math.PI * 2, x = Math.cos(a) * 0.15, z = Math.sin(a) * 0.15;
        const c = add(new THREE.ConeGeometry(0.07, 0.22, 6), hairM, x, 1.2, z);
        c.rotation.z = -x * 3; c.rotation.x = z * 3;
      }
    } else if (ch.style === 'bun') {
      add(new THREE.SphereGeometry(0.13, 10, 8), hairM, 0, 1.27, 0.05);
    }
  }
  if (of.hat === 'cap') {
    add(dome(0.3), hatM, 0, 0.99, 0);
    add(new THREE.BoxGeometry(0.34, 0.03, 0.22), hatM, 0, 0.99, -0.3);
    add(new THREE.SphereGeometry(0.04, 8, 6), accent, 0, 1.29, 0);
  } else if (of.hat === 'beanie') {
    add(dome(0.31), hatM, 0, 0.96, 0);
    add(new THREE.TorusGeometry(0.29, 0.05, 6, 16), accent, 0, 0.97, 0).rotation.x = Math.PI / 2;
    add(new THREE.SphereGeometry(0.08, 10, 8), accent, 0, 1.3, 0);
  } else if (of.hat === 'crown') {
    add(new THREE.CylinderGeometry(0.24, 0.19, 0.2, 5), hatM, 0, 1.22, 0);
    add(new THREE.SphereGeometry(0.05, 8, 6), accent, 0, 1.34, -0.2);
  } else if (of.hat === 'band') {
    add(new THREE.TorusGeometry(0.28, 0.035, 6, 20), hatM, 0, 0.99, 0).rotation.x = Math.PI / 2;
    add(new THREE.BoxGeometry(0.06, 0.04, 0.34), hatM, 0.1, 0.99, 0.4);
  }

  // Arms
  const mkArm = sx => {
    const pv = new THREE.Group(); pv.position.set(sx * 0.37, 0.58, 0); rig.add(pv);
    add(new THREE.CylinderGeometry(0.075, 0.07, 0.55, 8), shirt, 0, -0.27, 0, pv);
    add(new THREE.SphereGeometry(0.09, 8, 6), skin, 0, -0.58, 0, pv);
    return pv;
  };
  // Legs
  const mkLeg = sx => {
    const pv = new THREE.Group(); pv.position.set(sx * 0.14, -0.02, 0); rig.add(pv);
    add(new THREE.CylinderGeometry(0.1, 0.09, 0.7, 8), pants, 0, -0.35, 0, pv);
    add(new THREE.BoxGeometry(0.2, 0.12, 0.32), shoe, 0, -0.74, -0.05, pv);
    return pv;
  };
  player.armL = mkArm(-1); player.armR = mkArm(1);
  player.legL = mkLeg(-1); player.legR = mkLeg(1);

  // Shield bubble
  const sh = new THREE.Mesh(new THREE.SphereGeometry(1.25, 20, 14),
    new THREE.MeshBasicMaterial({ color: 0x55b6ff, transparent: true, opacity: 0.28, depthWrite: false }));
  sh.position.y = 1; sh.visible = false; group.add(sh);

  player.group = group; player.rig = rig; player.shield = sh;
  scene.add(group);
}

function animatePlayer(dt) {
  const k = 1 - Math.exp(-dt * 22);
  let rigY = 0.8, rigRx = -0.12, lL = 0, lR = 0, aL = 0, aR = 0;
  if (S.state === 'crashing' || S.state === 'over') {
    rigY = 0.42; rigRx = 1.35; lL = 0.9; lR = -0.3; aL = 2.6; aR = 2.2;
  } else if (P.sliding > 0 && P.y < 0.05) {
    rigY = 0.42; rigRx = 1.15; lL = 0.1; lR = 0.1; aL = 1.4; aR = 1.4;
  } else if (P.y > 0.05) {
    rigRx = -0.05; lL = 0.8; lR = -0.5; aL = 2.4; aR = 2.1;
  } else {
    P.runT += dt * (8 + S.speed * 0.28);
    const s = Math.sin(P.runT);
    lL = s * 0.95; lR = -s * 0.95; aL = -s * 0.85; aR = s * 0.85;
    rigY = 0.8 + Math.abs(Math.cos(P.runT)) * 0.07;
  }
  const r = player.rig;
  r.position.y += (rigY - r.position.y) * k;
  r.rotation.x += (rigRx - r.rotation.x) * k;
  player.legL.rotation.x += (lL - player.legL.rotation.x) * k;
  player.legR.rotation.x += (lR - player.legR.rotation.x) * k;
  player.armL.rotation.x += (aL - player.armL.rotation.x) * k;
  player.armR.rotation.x += (aR - player.armR.rotation.x) * k;

  // lean + turn toward the new lane
  const dx = P.x - laneX(P.lane);
  player.group.rotation.z += (clamp(dx * 0.12, -0.3, 0.3) - player.group.rotation.z) * k;
  player.group.rotation.y += (clamp(dx * 0.18, -0.45, 0.45) - player.group.rotation.y) * k;
}

function syncPlayerObject() {
  player.group.position.set(P.x, P.y, P.z);
  const sc = 1 - clamp(P.y * 0.15, 0, 0.4);
  shadow.position.set(P.x, 0.04, P.z);
  shadow.scale.set(sc, sc, sc);
  player.group.visible = S.invuln > 0 ? (Math.floor(S.invuln * 18) % 2 === 0) : true;
  const sOn = S.shield > 0 && S.state !== 'over';
  player.shield.visible = sOn && (S.shield > 3 || Math.floor(S.t * 8) % 2 === 0);
  if (sOn) { const p = 1 + Math.sin(S.t * 6) * 0.04; player.shield.scale.set(p, p, p); }
}

/* =====================================================================
   Obstacles, coins, pickups (pooled)
   ===================================================================== */
const pools = {};
function acquire(key, factory) {
  const p = pools[key] || (pools[key] = []);
  const m = p.pop() || factory();
  m.visible = true; scene.add(m);
  return m;
}
function release(key, m) {
  scene.remove(m); m.visible = false;
  (pools[key] || (pools[key] = [])).push(m);
}

const TRAIN_COLORS = [0xff4d6d, 0x2ec4b6, 0xffb703, 0x4361ee, 0x9b5de5, 0xf15bb5];
const trainCache = {};
function trainMats(k) {
  if (trainCache[k]) return trainCache[k];
  const col = hex(TRAIN_COLORS[k]);
  const side = canvasTex(512, 256, (g, w, h) => {
    g.fillStyle = col; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(255,255,255,.28)'; g.fillRect(0, h * 0.12, w, h * 0.07);
    g.fillStyle = '#1c2340'; g.fillRect(0, h * 0.82, w, h * 0.18);
    for (let i = 0; i < 5; i++) {
      const x = 28 + i * 96;
      g.fillStyle = '#1c2340'; g.fillRect(x - 5, h * 0.24, 76, h * 0.46);
      g.fillStyle = '#bfe9ff'; g.fillRect(x, h * 0.26, 66, h * 0.42);
      g.fillStyle = 'rgba(255,255,255,.55)'; g.fillRect(x + 6, h * 0.28, 12, h * 0.38);
    }
  });
  const front = canvasTex(128, 256, (g, w, h) => {
    g.fillStyle = col; g.fillRect(0, 0, w, h);
    g.fillStyle = '#1c2340'; g.fillRect(12, h * 0.14, w - 24, h * 0.42);
    g.fillStyle = '#bfe9ff'; g.fillRect(18, h * 0.17, w - 36, h * 0.36);
    g.fillStyle = 'rgba(255,255,255,.5)'; g.fillRect(24, h * 0.19, 20, h * 0.3);
    g.fillStyle = '#1c2340'; g.fillRect(0, h * 0.82, w, h * 0.18);
    g.fillStyle = '#fff6a8';
    [30, w - 30].forEach(x => { g.beginPath(); g.arc(x, h * 0.7, 11, 0, Math.PI * 2); g.fill(); });
  });
  const roof = new THREE.MeshLambertMaterial({ color: 0x39405e });
  const sideM = new THREE.MeshLambertMaterial({ map: side });
  const frontM = new THREE.MeshLambertMaterial({ map: front });
  return (trainCache[k] = [sideM, sideM, roof, roof, frontM, frontM]);
}
const stripeMat = new THREE.MeshLambertMaterial({
  map: canvasTex(128, 32, (g, w, h) => {
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#ff3d4d';
    for (let x = -h; x < w + h; x += 32) {
      g.beginPath(); g.moveTo(x, h); g.lineTo(x + 16, h); g.lineTo(x + 16 + h, 0); g.lineTo(x + h, 0); g.closePath(); g.fill();
    }
  })
});
const crateMat = new THREE.MeshLambertMaterial({
  map: canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#e8913a'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#8a4b12'; g.lineWidth = 10; g.strokeRect(5, 5, w - 10, h - 10);
    g.lineWidth = 8; g.beginPath(); g.moveTo(8, 8); g.lineTo(w - 8, h - 8); g.moveTo(w - 8, 8); g.lineTo(8, h - 8); g.stroke();
  })
});
const metalMat = new THREE.MeshLambertMaterial({ color: 0x3b3f58 });
const darkMat = new THREE.MeshLambertMaterial({ color: 0x1c2036 });
const grayMat = new THREE.MeshLambertMaterial({ color: 0x9aa0b8 });

function buildObstacle(key) {
  const g = new THREE.Group();
  const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); g.add(m); return m; };
  if (key.indexOf('train') === 0) {
    add(new THREE.BoxGeometry(1.9, 3.0, 11), trainMats(parseInt(key.slice(5), 10)), 0, 2.1, 0);
    add(new THREE.BoxGeometry(1.6, 0.6, 10.4), darkMat, 0, 0.3, 0);
    add(new THREE.BoxGeometry(0.9, 0.25, 1.4), grayMat, 0, 3.7, -2.5);
    add(new THREE.BoxGeometry(0.9, 0.25, 1.4), grayMat, 0, 3.7, 2.5);
  } else if (key === 'low') {
    add(new THREE.BoxGeometry(2.0, 0.4, 0.3), stripeMat, 0, 0.75, 0);
    add(new THREE.BoxGeometry(0.18, 0.75, 0.5), metalMat, -0.8, 0.375, 0);
    add(new THREE.BoxGeometry(0.18, 0.75, 0.5), metalMat, 0.8, 0.375, 0);
  } else if (key === 'crate') {
    add(new THREE.BoxGeometry(1.5, 1.25, 1.2), crateMat, 0, 0.625, 0);
  } else if (key === 'high') {
    add(new THREE.BoxGeometry(0.22, 2.6, 0.4), metalMat, -0.95, 1.3, 0);
    add(new THREE.BoxGeometry(0.22, 2.6, 0.4), metalMat, 0.95, 1.3, 0);
    add(new THREE.BoxGeometry(2.2, 0.9, 0.35), stripeMat, 0, 1.85, 0);
  }
  return g;
}

function addObstacle(kind, lane, z) {
  const key = kind === 'train' ? 'train' + ri(0, TRAIN_COLORS.length - 1) : kind;
  const mesh = acquire(key, () => buildObstacle(key));
  const x = laneX(lane);
  mesh.position.set(x, 0, z);
  obstacles.push({ key, mesh, x, z, def: DEFS[kind] });
}

// Coins
const coinGeo = new THREE.CylinderGeometry(0.38, 0.38, 0.1, 18); coinGeo.rotateX(Math.PI / 2);
const coinInGeo = new THREE.CylinderGeometry(0.27, 0.27, 0.13, 14); coinInGeo.rotateX(Math.PI / 2);
const coinMat = new THREE.MeshLambertMaterial({ color: 0xffc928, emissive: 0x7a4a00 });
const coinInMat = new THREE.MeshLambertMaterial({ color: 0xffe785, emissive: 0x7a5a10 });
function makeCoin() {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(coinGeo, coinMat));
  g.add(new THREE.Mesh(coinInGeo, coinInMat));
  return g;
}
function addCoin(x, y, z) {
  const mesh = acquire('coin', makeCoin);
  mesh.position.set(x, y, z);
  coinList.push({ mesh, x, y, z, pull: false });
}
// arc: true = jump arc, false = flat at ground height
function addCoinLine(lane, z, count, spacing, arc) {
  for (let i = 0; i < count; i++) {
    const y = arc ? 0.9 + Math.sin(i / (count - 1) * Math.PI) * 1.5 : 0.9;
    addCoin(laneX(lane), y, z - i * spacing);
  }
}

// Power-up pickups
const ICON_COL = { magnet: 0xff4d4d, shield: 0x3aa0ff, mult: 0xffc928 };
const iconCanvas = {};
['magnet', 'shield', 'mult'].forEach(type => {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const col = hex(ICON_COL[type]);
  g.beginPath(); g.arc(64, 64, 58, 0, Math.PI * 2); g.fillStyle = 'rgba(20,24,60,.88)'; g.fill();
  g.lineWidth = 8; g.strokeStyle = col; g.stroke();
  if (type === 'magnet') {
    g.lineWidth = 18; g.strokeStyle = '#ff4d4d'; g.lineCap = 'butt';
    g.beginPath(); g.moveTo(38, 92); g.lineTo(38, 62); g.arc(64, 62, 26, Math.PI, Math.PI * 2); g.lineTo(90, 92); g.stroke();
    g.fillStyle = '#ffffff'; g.fillRect(29, 80, 18, 14); g.fillRect(81, 80, 18, 14);
  } else if (type === 'shield') {
    g.beginPath(); g.moveTo(64, 24); g.lineTo(98, 36); g.lineTo(98, 64);
    g.quadraticCurveTo(98, 92, 64, 106); g.quadraticCurveTo(30, 92, 30, 64); g.lineTo(30, 36); g.closePath();
    g.fillStyle = '#3aa0ff'; g.fill(); g.lineWidth = 5; g.strokeStyle = '#ffffff'; g.stroke();
  } else {
    g.fillStyle = '#ffc928'; g.font = '900 56px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('x2', 64, 68);
  }
  iconCanvas[type] = c;
});
const iconTex = {};
Object.keys(iconCanvas).forEach(k => { iconTex[k] = new THREE.CanvasTexture(iconCanvas[k]); });

function makePickup(type) {
  const g = new THREE.Group();
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: iconTex[type], transparent: true, fog: false }));
  sp.scale.set(1.5, 1.5, 1); g.add(sp);
  const pivot = new THREE.Group(); g.add(pivot);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.88, 0.06, 8, 26), new THREE.MeshBasicMaterial({ color: ICON_COL[type] }));
  ring.rotation.x = 1.1; pivot.add(ring);
  g.userData.pivot = pivot;
  return g;
}
function addPickup(type, lane, z) {
  const key = 'pu_' + type;
  const mesh = acquire(key, () => makePickup(type));
  const x = laneX(lane);
  mesh.position.set(x, 1.4, z);
  pickups.push({ key, type, mesh, x, z });
}

function clearEntities() {
  obstacles.forEach(o => release(o.key, o.mesh));
  coinList.forEach(c => release('coin', c.mesh));
  pickups.forEach(p => release(p.key, p.mesh));
  obstacles.length = coinList.length = pickups.length = 0;
}

/* =====================================================================
   Spawner
   ===================================================================== */
function spawnPattern(z) {
  const gap = 12 + S.speed * 0.6;
  const free = ri(0, 2);
  const others = [0, 1, 2].filter(l => l !== free);
  let r = Math.random();
  if (S.dist < 80) r = 0;            // gentle start
  let used;

  if (r < 0.22) {                    // coin run
    const l = ri(0, 2), n = ri(6, 12);
    addCoinLine(l, z, n, 1.7, false);
    used = n * 1.7;
  } else if (r < 0.44) {             // barriers
    const lanes = Math.random() < 0.5 ? [pick(others)] : others;
    const kinds = ['low', 'crate', 'high'];
    const k0 = pick(kinds);
    lanes.forEach(l => {
      const k = Math.random() < 0.6 ? k0 : pick(kinds);
      addObstacle(k, l, z);
      if (k === 'high') addCoinLine(l, z + 2.5, 5, 1.2, false);
      else addCoinLine(l, z + 3.5, 6, 1.4, true);
    });
    addCoinLine(free, z + 4, 8, 1.7, false);
    used = 10;
  } else if (r < 0.70) {             // trains
    const lanes = Math.random() < 0.55 ? [pick(others)] : others;
    lanes.forEach(l => addObstacle('train', l, z));
    addCoinLine(free, z + 3, 10, 1.7, false);
    used = 12;
  } else if (r < 0.88) {             // train + barrier
    const tl = pick(others), bl = others.find(l => l !== tl);
    addObstacle('train', tl, z);
    addObstacle(pick(['low', 'crate', 'high']), bl, z + rnd(-3, 3));
    addCoinLine(free, z + 3, 10, 1.7, false);
    used = 12;
  } else {                           // zig-zag coins
    let lane = ri(0, 2);
    for (let i = 0; i < 10; i++) {
      addCoin(laneX(lane), 0.9, z - i * 1.8);
      if (i % 3 === 2) lane = clamp(lane + pick([-1, 1]), 0, 2);
    }
    used = 18;
  }

  if (z < S.nextPickup) {
    addPickup(pick(['magnet', 'shield', 'mult']), free, z - used - 3);
    S.nextPickup -= rnd(300, 520);
  }
  return used + gap;
}
function spawnAhead() {
  while (S.nextSpawn > P.z - SPAWN_DIST) S.nextSpawn -= spawnPattern(S.nextSpawn);
}

/* =====================================================================
   Audio (WebAudio synthesised, no external files)
   ===================================================================== */
let AC = null, master = null, noiseBuf = null, lastCoinSfx = 0;
function initAudio() {
  if (AC) { if (AC.state === 'suspended') AC.resume(); return; }
  try {
    AC = new (window.AudioContext || window.webkitAudioContext)();
    master = AC.createGain(); master.gain.value = save.muted ? 0 : 0.5; master.connect(AC.destination);
    noiseBuf = AC.createBuffer(1, AC.sampleRate, AC.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  } catch (e) { AC = null; }
}
function tone(freq, dur, type, vol, slideTo, delay) {
  if (!AC || save.muted) return;
  const t = AC.currentTime + (delay || 0);
  const o = AC.createOscillator(), g = AC.createGain();
  o.type = type || 'square';
  o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(vol || 0.2, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g); g.connect(master);
  o.start(t); o.stop(t + dur + 0.03);
}
function noise(dur, vol, freq) {
  if (!AC || save.muted) return;
  const t = AC.currentTime;
  const src = AC.createBufferSource(); src.buffer = noiseBuf;
  const f = AC.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq || 1000;
  const g = AC.createGain();
  g.gain.setValueAtTime(vol || 0.2, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(f); f.connect(g); g.connect(master);
  src.start(t); src.stop(t + dur);
}
const SFX = {
  coin()  { tone(988, 0.08, 'square', 0.1); tone(1319, 0.14, 'square', 0.1, null, 0.07); },
  jump()  { tone(280, 0.22, 'sine', 0.25, 640); },
  slide() { noise(0.25, 0.2, 1200); },
  swish() { noise(0.1, 0.12, 2600); },
  crash() { noise(0.6, 0.45, 400); tone(160, 0.5, 'sawtooth', 0.25, 40); },
  power() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.12, 'triangle', 0.2, null, i * 0.07)); },
  shieldBreak() { tone(600, 0.3, 'sawtooth', 0.2, 150); noise(0.2, 0.25, 2000); },
  click() { tone(660, 0.06, 'square', 0.1); },
  buy()   { tone(784, 0.1, 'triangle', 0.2); tone(1175, 0.2, 'triangle', 0.2, null, 0.1); },
  over()  { [392, 330, 262].forEach((f, i) => tone(f, 0.25, 'triangle', 0.22, null, i * 0.2)); }
};
function sfx(n) { if (SFX[n]) SFX[n](); }

/* =====================================================================
   Controls
   ===================================================================== */
function moveLane(d) {
  if (S.state !== 'playing') return;
  const n = P.lane + d;
  if (n < 0 || n > 2) return;
  P.lane = n; sfx('swish');
}
function jump() {
  if (S.state !== 'playing') return;
  if (P.y <= 0.01 && P.vy <= 0) { P.vy = JUMP_V; P.sliding = 0; P.slideQueued = false; sfx('jump'); }
}
function slide() {
  if (S.state !== 'playing') return;
  if (P.y > 0.05) { P.vy = -28; P.slideQueued = true; }
  else { P.sliding = SLIDE_T; sfx('slide'); }
}

window.addEventListener('keydown', e => {
  initAudio();
  const k = e.key;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].indexOf(k) >= 0) e.preventDefault();
  if (e.repeat && k !== 'Enter') return;
  if (k === 'ArrowLeft' || k === 'a' || k === 'A') moveLane(-1);
  else if (k === 'ArrowRight' || k === 'd' || k === 'D') moveLane(1);
  else if (k === 'ArrowUp' || k === 'w' || k === 'W' || k === ' ') {
    if (S.state === 'playing') jump();
    else if (S.state === 'menu' && S.panel === 'menu') startGame();
  }
  else if (k === 'ArrowDown' || k === 's' || k === 'S') slide();
  else if (k === 'p' || k === 'P' || k === 'Escape') {
    if (S.state === 'playing') pauseGame(); else if (S.state === 'paused') resumeGame();
  }
  else if (k === 'Enter') {
    if (S.state === 'menu' && S.panel === 'menu') startGame();
    else if (S.state === 'over') startGame();
    else if (S.state === 'paused') resumeGame();
  }
});

// Swipe (touch / mouse / pen)
let sw = null;
window.addEventListener('pointerdown', e => {
  initAudio();
  if (e.target.closest && e.target.closest('button')) return;
  sw = { x: e.clientX, y: e.clientY, done: false };
});
window.addEventListener('pointermove', e => {
  if (!sw || sw.done) return;
  const dx = e.clientX - sw.x, dy = e.clientY - sw.y;
  if (Math.hypot(dx, dy) > 26) {
    sw.done = true;
    if (Math.abs(dx) > Math.abs(dy)) moveLane(dx > 0 ? 1 : -1);
    else if (dy < 0) jump(); else slide();
  }
});
['pointerup', 'pointercancel'].forEach(ev => window.addEventListener(ev, () => { sw = null; }));

// On-screen buttons
const bindPad = (id, fn) => $(id).addEventListener('pointerdown', e => { e.preventDefault(); initAudio(); fn(); });
bindPad('tLeft', () => moveLane(-1)); bindPad('tRight', () => moveLane(1));
bindPad('tUp', jump); bindPad('tDown', slide);

/* =====================================================================
   Gameplay
   ===================================================================== */
function physicsY(dt) {
  if (P.y > 0 || P.vy > 0) {
    P.vy -= GRAVITY * dt;
    P.y += P.vy * dt;
    if (P.y <= 0) {
      P.y = 0; P.vy = 0;
      if (P.slideQueued) { P.slideQueued = false; P.sliding = SLIDE_T; sfx('slide'); }
    }
  }
}

function collectCoin() {
  S.coins++; save.coins++;
  S.score += 5 * (S.multT > 0 ? 2 : 1);
  if (S.t - lastCoinSfx > 0.045) { lastCoinSfx = S.t; sfx('coin'); }
}
function applyPickup(type) {
  if (type === 'magnet') S.magnet = MAG_DUR;
  else if (type === 'shield') S.shield = SHIELD_DUR;
  else S.multT = MULT_DUR;
  sfx('power');
}
function hitObstacle() {
  if (S.invuln > 0) return;
  if (S.shield > 0) {
    S.shield = 0; S.invuln = 1.3; S.shake = 0.35; sfx('shieldBreak');
    return;
  }
  S.state = 'crashing'; S.crashT = 0; S.speed = 0; S.shake = 0.6;
  P.z += 0.5; P.sliding = 0;
  sfx('crash');
  syncUI();
}

function updateEntities(dt, step) {
  const h = P.sliding > 0 ? 0.8 : 1.9;

  for (let i = coinList.length - 1; i >= 0; i--) {
    const c = coinList[i];
    if (S.magnet > 0 && !c.pull) {
      const dz = c.z - P.z;
      if (dz < 2 && dz > -14 && Math.abs(c.x - P.x) < 7) c.pull = true;
    }
    let collected = false;
    if (c.pull) {
      const vx = P.x - c.x, vy = P.y + 1 - c.y, vz = P.z - c.z;
      const d = Math.hypot(vx, vy, vz) || 1, sp = (S.speed + 24) * dt;
      if (d < sp + 0.4) collected = true;
      else { c.x += vx / d * sp; c.y += vy / d * sp; c.z += vz / d * sp; }
    }
    if (!collected && Math.abs(c.z - P.z) < 0.55 + step && Math.abs(c.x - P.x) < 0.85 &&
        c.y + 0.4 > P.y && c.y - 0.4 < P.y + h) collected = true;
    if (collected) {
      collectCoin(); release('coin', c.mesh); coinList.splice(i, 1);
    } else if (c.z > P.z + 14) {
      release('coin', c.mesh); coinList.splice(i, 1);
    } else {
      c.mesh.position.set(c.x, c.y, c.z);
      c.mesh.rotation.y = S.t * 4;
    }
  }

  for (let i = pickups.length - 1; i >= 0; i--) {
    const p = pickups[i];
    p.mesh.position.y = 1.4 + Math.sin(S.t * 3 + p.z) * 0.15;
    p.mesh.userData.pivot.rotation.y = S.t * 3;
    if (Math.abs(p.z - P.z) < 0.9 + step && Math.abs(p.x - P.x) < 1.0 && P.y < 2.2 && P.y + h > 0.6) {
      applyPickup(p.type); release(p.key, p.mesh); pickups.splice(i, 1);
    } else if (p.z > P.z + 14) {
      release(p.key, p.mesh); pickups.splice(i, 1);
    }
  }

  const pMin = P.z - 0.35, pMax = P.z + 0.35 + step;
  for (let i = obstacles.length - 1; i >= 0; i--) {
    const o = obstacles[i], d = o.def;
    const oMin = o.z - d.len / 2, oMax = o.z + d.len / 2;
    if (oMin > P.z + 16) { release(o.key, o.mesh); obstacles.splice(i, 1); continue; }
    if (S.invuln > 0) continue;
    if (oMax > pMin && oMin < pMax &&
        Math.abs(o.x - P.x) < d.hw + 0.3 &&
        P.y < d.y1 - 0.12 && P.y + h > d.y0 + 0.05) {
      hitObstacle();
      if (S.state === 'crashing') return;
    }
  }
}

function updatePlaying(dt) {
  S.time += dt;
  S.speed = Math.min(MAX_SPEED, START_SPEED + S.time * ACCEL);
  const step = S.speed * dt;
  P.z -= step;
  S.dist = S.startZ - P.z;
  S.score += step * (S.multT > 0 ? 2 : 1);
  S.magnet = Math.max(0, S.magnet - dt);
  S.shield = Math.max(0, S.shield - dt);
  S.multT = Math.max(0, S.multT - dt);
  S.invuln = Math.max(0, S.invuln - dt);
  P.x += (laneX(P.lane) - P.x) * Math.min(1, dt * 13);
  physicsY(dt);
  if (P.sliding > 0) P.sliding -= dt;
  spawnAhead();
  updateEntities(dt, step);
}

/* =====================================================================
   Camera
   ===================================================================== */
const gPos = new THREE.Vector3(), gLook = new THREE.Vector3(), mPos = new THREE.Vector3(), mLook = new THREE.Vector3();
let blend = 0, menuLookY = -0.1;
function updateCamera(dt) {
  blend += ((S.state === 'menu' ? 0 : 1) - blend) * Math.min(1, dt * 3);
  const tanH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect;
  const dist = Math.max(7.2, 4.6 / tanH);
  const h = Math.min(7.2, 3.0 + dist * 0.26);
  gPos.set(P.x * 0.5, h + P.y * 0.25, P.z + dist);
  gLook.set(P.x * 0.4, 1.0 + P.y * 0.3, P.z - 10);
  const targetY = (S.panel === 'characters' || S.panel === 'shop') ? -1.35 : -0.1;
  menuLookY += (targetY - menuLookY) * Math.min(1, dt * 6);
  mPos.set(2.6, 1.9, P.z - 5.0);
  mLook.set(0, menuLookY, P.z);
  camera.position.lerpVectors(mPos, gPos, blend);
  const look = new THREE.Vector3().lerpVectors(mLook, gLook, blend);
  if (S.shake > 0) {
    camera.position.x += (Math.random() - 0.5) * S.shake * 0.5;
    camera.position.y += (Math.random() - 0.5) * S.shake * 0.5;
    S.shake = Math.max(0, S.shake - dt * 2);
  }
  camera.lookAt(look);
}

/* =====================================================================
   UI
   ===================================================================== */
const hudCache = { score: -1, dist: -1, coins: -1, best: -1 };
function hudReset() { hudCache.score = hudCache.dist = hudCache.coins = hudCache.best = -1; }
function updateHUD() {
  const sc = Math.floor(S.score);
  if (sc !== hudCache.score) { hudCache.score = sc; $('scoreVal').textContent = sc.toLocaleString(); }
  const d = Math.floor(S.dist);
  if (d !== hudCache.dist) { hudCache.dist = d; $('distVal').textContent = d.toLocaleString() + ' m'; }
  if (S.coins !== hudCache.coins) { hudCache.coins = S.coins; $('coinVal').textContent = S.coins; }
  const best = Math.max(save.high, sc);
  if (best !== hudCache.best) { hudCache.best = best; $('bestVal').textContent = best.toLocaleString(); }
  [['magnet', S.magnet, MAG_DUR], ['shield', S.shield, SHIELD_DUR], ['mult', S.multT, MULT_DUR]].forEach(a => {
    const el = $('pu-' + a[0]);
    el.classList.toggle('hidden', a[1] <= 0);
    if (a[1] > 0) el.querySelector('.bar i').style.width = (a[1] / a[2] * 100).toFixed(0) + '%';
  });
}

function syncUI() {
  ['menu', 'characters', 'shop', 'pause', 'gameover'].forEach(n => $(n).classList.toggle('hidden', S.panel !== n));
  const inRun = S.state === 'playing' || S.state === 'paused' || S.state === 'crashing';
  $('hud').classList.toggle('hidden', !inRun);
  $('pauseBtn').classList.toggle('hidden', S.state !== 'playing');
  $('touchPad').classList.toggle('hidden', !(save.pad && S.state === 'playing'));
  $('menuCoins').textContent = save.coins.toLocaleString();
  $('menuBest').textContent = save.high.toLocaleString();
  $('shopCoins').textContent = save.coins.toLocaleString();
  $('padBtn').textContent = 'On-screen buttons: ' + (save.pad ? 'ON' : 'OFF');
  $('muteBtn').classList.toggle('muted', !!save.muted);
}

function resetPose() {
  P.lane = 1; P.x = 0; P.y = 0; P.vy = 0; P.sliding = 0; P.slideQueued = false;
  S.magnet = S.shield = S.multT = S.invuln = 0;
}
function toMenu() {
  clearEntities(); resetPose();
  S.state = 'menu'; S.panel = 'menu'; S.speed = MENU_SPEED;
  persist(); syncUI();
}
function startGame() {
  initAudio(); sfx('click');
  clearEntities(); resetPose();
  S.startZ = P.z; S.time = 0; S.speed = START_SPEED;
  S.score = 0; S.dist = 0; S.coins = 0; S.shake = 0;
  S.nextSpawn = P.z - 45; S.nextPickup = P.z - 260;
  S.state = 'playing'; S.panel = null;
  hudReset(); updateHUD(); syncUI();
}
function pauseGame() {
  if (S.state !== 'playing') return;
  S.state = 'paused'; S.panel = 'pause'; persist(); syncUI();
}
function resumeGame() {
  if (S.state !== 'paused') return;
  S.state = 'playing'; S.panel = null; syncUI();
}
function gameOver() {
  S.state = 'over'; S.panel = 'gameover';
  const sc = Math.floor(S.score);
  const isNew = sc > save.high;
  if (isNew) save.high = sc;
  persist();
  $('goScore').textContent = sc.toLocaleString();
  $('goDist').textContent = Math.floor(S.dist).toLocaleString() + ' m';
  $('goCoins').textContent = S.coins;
  $('goBest').textContent = save.high.toLocaleString();
  $('goNew').classList.toggle('hidden', !isNew);
  sfx('over'); syncUI();
}

// Characters & shop screens
function renderCharacters() {
  const el = $('charList'); el.innerHTML = '';
  CHARACTERS.forEach(c => {
    const d = document.createElement('div');
    d.className = 'card' + (save.char === c.id ? ' sel' : '');
    d.innerHTML = '<div class="swatch"><em style="background:' + hex(c.hair) + '"></em><i style="background:' + hex(c.skin) + '"></i></div>' +
                  '<div class="cname">' + c.name + '</div>';
    const b = document.createElement('button');
    b.className = 'btn small';
    b.textContent = save.char === c.id ? 'Selected' : 'Select';
    b.disabled = save.char === c.id;
    b.addEventListener('click', () => { save.char = c.id; persist(); buildPlayer(); renderCharacters(); sfx('click'); });
    d.appendChild(b); el.appendChild(d);
  });
}
function renderShop() {
  const el = $('shopList'); el.innerHTML = '';
  $('shopCoins').textContent = save.coins.toLocaleString();
  OUTFITS.forEach(o => {
    const owned = save.outfits.indexOf(o.id) >= 0, equipped = save.outfit === o.id;
    const d = document.createElement('div');
    d.className = 'card' + (equipped ? ' sel' : '');
    d.innerHTML = '<div class="swatch"><em style="background:' + (o.hat === 'none' ? '#444' : hex(o.hatColor)) + '"></em>' +
                  '<i style="background:' + hex(o.shirt) + '"></i><b style="background:' + hex(o.pants) + '"></b></div>' +
                  '<div class="cname">' + o.name + '</div>' +
                  (owned ? '' : '<div class="cprice"><i class="coin-ico"></i> ' + o.price + '</div>');
    const b = document.createElement('button');
    b.className = 'btn small';
    if (equipped) { b.textContent = 'Equipped'; b.disabled = true; }
    else if (owned) { b.textContent = 'Equip'; }
    else { b.textContent = 'Buy'; }
    b.addEventListener('click', () => {
      if (!owned) {
        if (save.coins < o.price) { d.classList.remove('shake'); void d.offsetWidth; d.classList.add('shake'); return; }
        save.coins -= o.price; save.outfits.push(o.id); sfx('buy');
      } else sfx('click');
      save.outfit = o.id; persist(); buildPlayer(); renderShop(); syncUI();
    });
    d.appendChild(b); el.appendChild(d);
  });
}

$('playBtn').addEventListener('click', startGame);
$('charBtn').addEventListener('click', () => { initAudio(); sfx('click'); renderCharacters(); S.panel = 'characters'; syncUI(); });
$('shopBtn').addEventListener('click', () => { initAudio(); sfx('click'); renderShop(); S.panel = 'shop'; syncUI(); });
document.querySelectorAll('[data-back]').forEach(b => b.addEventListener('click', () => { sfx('click'); S.panel = 'menu'; syncUI(); }));
$('padBtn').addEventListener('click', () => { initAudio(); sfx('click'); save.pad = !save.pad; persist(); syncUI(); });
$('pauseBtn').addEventListener('click', () => { sfx('click'); pauseGame(); });
$('resumeBtn').addEventListener('click', () => { sfx('click'); resumeGame(); });
$('pRestartBtn').addEventListener('click', startGame);
$('pMenuBtn').addEventListener('click', () => { sfx('click'); toMenu(); });
$('restartBtn').addEventListener('click', startGame);
$('goMenuBtn').addEventListener('click', () => { sfx('click'); toMenu(); });
$('muteBtn').addEventListener('click', () => {
  initAudio();
  save.muted = !save.muted;
  if (master) master.gain.value = save.muted ? 0 : 0.5;
  persist(); syncUI(); sfx('click');
});

document.addEventListener('visibilitychange', () => { if (document.hidden) pauseGame(); });
window.addEventListener('pagehide', persist);
window.addEventListener('blur', () => { pauseGame(); });

/* =====================================================================
   Main loop
   ===================================================================== */
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.fov = camera.aspect < 0.75 ? 70 : 60;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => setTimeout(resize, 150));

function update(dt) {
  if (S.state !== 'paused') S.t += dt;
  if (S.state === 'menu') {
    S.speed = MENU_SPEED; P.z -= S.speed * dt;
  } else if (S.state === 'playing') {
    updatePlaying(dt);
  } else if (S.state === 'crashing') {
    S.crashT += dt;
    physicsY(dt);
    if (S.crashT > 0.95) gameOver();
  }
  if (S.state !== 'paused') animatePlayer(dt);
  updateWorld();
  syncPlayerObject();
  updateCamera(dt);
  if (S.state === 'playing') updateHUD();
}

let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  let dt = (now - last) / 1000;
  last = now;
  if (dt > 0.05) dt = 0.05;
  if (dt <= 0) return;
  update(dt);
  renderer.render(scene, camera);
}

// HUD icons for power-ups
$('pu-magnet').querySelector('img').src = iconCanvas.magnet.toDataURL();
$('pu-shield').querySelector('img').src = iconCanvas.shield.toDataURL();
$('pu-mult').querySelector('img').src = iconCanvas.mult.toDataURL();

buildPlayer();
resize();
renderCharacters();
renderShop();
toMenu();
loadingEl.classList.add('hidden');
requestAnimationFrame(frame);

})();
