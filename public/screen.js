// Leinwand für den Beamer: ein ruhiger 3D-Saal. Auf jedem Tisch steht eine
// Kerze, die mit den Überweisungen des Tisches wächst. Der führende Tisch
// bekommt eine goldene Kerze. Nach „Live beenden“ folgt die Siegerehrung mit
// Treppchen und Abschluss-Übersicht.

import * as THREE from 'three';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const $ = (id) => document.getElementById(id);
const fmt = (n) => n.toLocaleString('de-DE', { maximumFractionDigits: n % 1 ? 2 : 0, minimumFractionDigits: n % 1 ? 2 : 0 });
const mult = (n) => n.toLocaleString('de-DE');

const THEME = new URLSearchParams(location.search).get('theme') === 'light' ? 'light' : 'dark';
document.documentElement.dataset.theme = THEME;

const PALETTE = {
  light: {
    bg: 0xf3f0ea, cloth: 0xffffff, chair: 0xe2dbcf, wax: 0xe8d9bf, gold: 0xc9a45c,
    flame: 0xff9a3c, flameCore: 0xffc25e, sky: 0xffffff, ground: 0xe6dfd3, hemi: 1.4, sun: 1.5, shadow: 0.13,
  },
  dark: {
    bg: 0x121113, cloth: 0xe9e5df, chair: 0x2e2a27, wax: 0xf1eadd, gold: 0xd7b46e,
    flame: 0xffa646, flameCore: 0xfff1c2, sky: 0x8f88a0, ground: 0x151416, hemi: 0.45, sun: 0.6, shadow: 0.45,
  },
}[THEME];

const TABLE_TOP = 0.76;
const CANDLE_MIN = 0.14;
const CANDLE_MAX = 1.7;
const ELEVATION = THREE.MathUtils.degToRad(33);
const FINALE_ELEVATION = THREE.MathUtils.degToRad(14);
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

let state = null;
let clockOffset = 0;
let revealing = false;
const shown = { total: 0 };

// ---------- Szene ----------

let renderer = null;
try {
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
} catch (err) {
  console.warn('WebGL nicht verfügbar, zeige nur die Liste:', err);
  document.body.classList.add('no-webgl');
}

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, innerWidth / innerHeight, 0.1, 300);
const labelRenderer = new CSS2DRenderer();
const clock = new THREE.Clock();

const hemi = new THREE.HemisphereLight(PALETTE.sky, PALETTE.ground, PALETTE.hemi);
const sun = new THREE.DirectionalLight(0xffffff, PALETTE.sun);
sun.position.set(-7, 16, 9);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.02;
scene.add(hemi, sun, sun.target);

// Boden zeigt nur Schatten, der Rest ist die Hintergrundfarbe → kein Horizont
const floor = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.ShadowMaterial({ opacity: PALETTE.shadow }));
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);

if (renderer) {
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(innerWidth, innerHeight);
  renderer.setClearColor(0x000000, 0); // Hintergrund kommt aus dem CSS (Vignette)
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  $('stage').appendChild(renderer.domElement);
  labelRenderer.setSize(innerWidth, innerHeight);
  Object.assign(labelRenderer.domElement.style, { position: 'absolute', inset: '0', pointerEvents: 'none' });
  $('stage').appendChild(labelRenderer.domElement);
}

const geo = {
  cloth: new THREE.CylinderGeometry(1.02, 1.12, TABLE_TOP, 72).translate(0, TABLE_TOP / 2, 0),
  chair: chairGeometry(),
  candle: new THREE.CylinderGeometry(0.15, 0.15, 1, 48).translate(0, 0.5, 0),
  flame: new THREE.SphereGeometry(0.07, 20, 16),
  ripple: new THREE.RingGeometry(1.0, 1.03, 96).rotateX(-Math.PI / 2),
  leadRing: new THREE.TorusGeometry(1.15, 0.014, 8, 128).rotateX(Math.PI / 2),
  podium: new RoundedBoxGeometry(2.4, 1, 2.4, 5, 0.06).translate(0, 0.5, 0),
};

const mat = {
  cloth: new THREE.MeshStandardMaterial({ color: PALETTE.cloth, roughness: 0.95 }),
  chair: new THREE.MeshStandardMaterial({ color: PALETTE.chair, roughness: 0.8 }),
  flame: new THREE.MeshBasicMaterial({ color: PALETTE.flameCore }),
  podium: new THREE.MeshStandardMaterial({ color: PALETTE.cloth, roughness: 0.7 }),
};

const WAX = new THREE.Color(PALETTE.wax);
const GOLD = new THREE.Color(PALETTE.gold);
const FLAME = new THREE.Color(PALETTE.flame);
const haloTexture = makeHaloTexture();

function chairGeometry() {
  const parts = [
    new THREE.BoxGeometry(0.44, 0.05, 0.42).translate(0, 0.46, 0),
    new THREE.BoxGeometry(0.44, 0.46, 0.04).translate(0, 0.71, 0.2),
  ];
  for (const [x, z] of [[-0.19, -0.18], [0.19, -0.18], [-0.19, 0.18], [0.19, 0.18]]) {
    parts.push(new THREE.BoxGeometry(0.035, 0.46, 0.035).translate(x, 0.23, z));
  }
  return mergeGeometries(parts);
}

function makeHaloTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255, 200, 120, 1)');
  grad.addColorStop(0.25, 'rgba(255, 170, 80, .45)');
  grad.addColorStop(1, 'rgba(255, 160, 70, 0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

// ---------- Flamme (Tische und Treppchen) ----------

function createFlame() {
  const flame = new THREE.Mesh(geo.flame, mat.flame);
  const haloMat = new THREE.SpriteMaterial({
    map: haloTexture, transparent: true, depthWrite: false, opacity: 0,
    blending: THEME === 'dark' ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
  const halo = new THREE.Sprite(haloMat);
  const light = new THREE.PointLight(PALETTE.flame, 0, 4, 2);
  return { flame, halo, haloMat, light, seed: Math.random() * 100 };
}

function updateFlame(f, { lit, top, time, halo = 0.7 }) {
  const flicker = reducedMotion ? 1 : 1 + 0.07 * Math.sin(time * 11 + f.seed) + 0.05 * Math.sin(time * 17.3 + f.seed * 2);
  f.flame.position.set(0, top + 0.1, 0);
  f.flame.scale.set(lit, lit * 1.9 * flicker, lit);
  f.flame.visible = lit > 0.02;
  f.halo.position.set(0, top + 0.1, 0);
  f.halo.scale.setScalar(halo * flicker);
  f.haloMat.opacity = lit * (THEME === 'dark' ? 0.8 : 0.6);
  f.light.position.set(0, top + 0.15, 0);
  f.light.intensity = lit * (THEME === 'dark' ? 6 : 2) * flicker;
}

// ---------- Tische ----------

const tables = new Map();
let tableKey = '';
const view = { center: new THREE.Vector3(), dist: 20 };

function createTable(t, position) {
  const group = new THREE.Group();
  group.position.copy(position);

  const cloth = new THREE.Mesh(geo.cloth, mat.cloth);
  cloth.castShadow = true;
  cloth.receiveShadow = true;
  group.add(cloth);

  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    const chair = new THREE.Mesh(geo.chair, mat.chair);
    chair.position.set(Math.cos(a) * 1.45, 0, Math.sin(a) * 1.45);
    chair.rotation.y = Math.atan2(Math.cos(a), Math.sin(a)); // Lehne nach außen
    chair.castShadow = true;
    chair.receiveShadow = true;
    group.add(chair);
  }

  const candleMat = new THREE.MeshStandardMaterial({ color: WAX.clone(), roughness: 0.55, emissive: PALETTE.flame, emissiveIntensity: 0 });
  const candle = new THREE.Mesh(geo.candle, candleMat);
  candle.position.y = TABLE_TOP;
  candle.castShadow = true;
  candle.scale.y = CANDLE_MIN;

  const fire = createFlame();

  const leadRing = new THREE.Mesh(geo.leadRing, new THREE.MeshBasicMaterial({ color: PALETTE.gold, transparent: true, opacity: 0 }));
  leadRing.position.y = TABLE_TOP + 0.01;

  const el = document.createElement('div');
  el.className = 'tag empty';
  el.innerHTML = '<div class="tag-name"></div><div class="tag-points"></div><div class="tag-extra"></div>';
  const label = new CSS2DObject(el);

  group.add(candle, fire.flame, fire.halo, fire.light, leadRing, label);
  scene.add(group);

  return {
    id: t.id, group, candle, candleMat, fire, leadRing, label, el,
    nameEl: el.querySelector('.tag-name'), pointsEl: el.querySelector('.tag-points'), extraEl: el.querySelector('.tag-extra'),
    h: CANDLE_MIN, v: 0, target: CANDLE_MIN, lit: 0, litTarget: 0, lead: 0, leadTarget: 0,
    shownPoints: 0, exitAt: null,
  };
}

function disposeTable(t) {
  scene.remove(t.group);
  t.candleMat.dispose();
  t.fire.haloMat.dispose();
  t.leadRing.material.dispose();
  t.el.remove();
}

// Banketttische leicht versetzt, Raster eher breit als tief
function layoutPositions(n) {
  const cols = n <= 4 ? n : n <= 8 ? Math.ceil(n / 2) : n <= 15 ? Math.ceil(n / 3) : Math.ceil(n / 4);
  const rows = Math.ceil(n / cols);
  const sx = 3.8;
  const sz = 3.6;
  return Array.from({ length: n }, (_, i) => {
    const r = Math.floor(i / cols);
    const inRow = r === rows - 1 ? n - r * cols : cols;
    const c = i % cols;
    const stagger = rows > 1 ? (r % 2 ? 0.25 : -0.25) * sx : 0;
    return new THREE.Vector3((c - (inRow - 1) / 2) * sx + stagger, 0, (r - (rows - 1) / 2) * sz);
  });
}

function syncTables(list) {
  const key = list.map((t) => t.id).join(',');
  if (key !== tableKey) {
    tables.forEach(disposeTable);
    tables.clear();
    const positions = layoutPositions(list.length);
    list.forEach((t, i) => tables.set(t.id, createTable(t, positions[i])));
    tableKey = key;
    frameCamera();
    cam.ready = false; // neue Aufstellung: Kamera direkt richtig setzen statt hinzufahren
  }
  for (const t of list) tables.get(t.id).nameEl.textContent = t.name;
}

function frameCamera() {
  if (!tables.size) return;
  const box = new THREE.Box3();
  tables.forEach((t) => box.expandByPoint(t.group.position));
  const halfW = (box.max.x - box.min.x) / 2 + 2.6;
  const halfD = (box.max.z - box.min.z) / 2 + 2.6;
  const vFov = THREE.MathUtils.degToRad(camera.fov);
  const hFov = 2 * Math.atan(Math.tan(vFov / 2) * camera.aspect);
  const distW = halfW / Math.tan(hFov / 2);
  const distD = (halfD * Math.sin(ELEVATION) + (CANDLE_MAX + 1.4) * Math.cos(ELEVATION)) / Math.tan(vFov / 2);
  view.dist = Math.max(distW, distD) * 1.22; // Luft für Kopf- und Fußzeile
  box.getCenter(view.center);
  view.center.y = 1.1;

  const s = Math.max(halfW, halfD) + 3;
  Object.assign(sun.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 1, far: 60 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.position.set(view.center.x - 7, 16, view.center.z + 9);
  sun.target.position.copy(view.center);
}

// ---------- Effekte ----------

const ripples = [];
function ripple(table, color = PALETTE.gold) {
  const mesh = new THREE.Mesh(geo.ripple, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.7, depthWrite: false }));
  mesh.position.copy(table.group.position);
  mesh.position.y = TABLE_TOP + 0.02;
  scene.add(mesh);
  ripples.push({ mesh, age: 0 });
}

const MAX_PARTICLES = 700;
const particles = {
  pos: new Float32Array(MAX_PARTICLES * 3),
  vel: new Float32Array(MAX_PARTICLES * 3),
  alpha: new Float32Array(MAX_PARTICLES),
  size: new Float32Array(MAX_PARTICLES),
  life: new Float32Array(MAX_PARTICLES),
  maxLife: new Float32Array(MAX_PARTICLES),
  next: 0,
};
const particleGeo = new THREE.BufferGeometry();
particleGeo.setAttribute('position', new THREE.BufferAttribute(particles.pos, 3));
particleGeo.setAttribute('aAlpha', new THREE.BufferAttribute(particles.alpha, 1));
particleGeo.setAttribute('aSize', new THREE.BufferAttribute(particles.size, 1));
const particlePoints = new THREE.Points(particleGeo, new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  blending: THEME === 'dark' ? THREE.AdditiveBlending : THREE.NormalBlending,
  uniforms: { uColor: { value: new THREE.Color(PALETTE.gold) }, uScale: { value: innerHeight * Math.min(devicePixelRatio, 2) } },
  vertexShader: `
    attribute float aAlpha; attribute float aSize; uniform float uScale; varying float vAlpha;
    void main() {
      vAlpha = aAlpha;
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      gl_PointSize = aSize * uScale / -mv.z;
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: `
    uniform vec3 uColor; varying float vAlpha;
    void main() {
      float d = length(gl_PointCoord - 0.5);
      if (d > 0.5) discard;
      gl_FragColor = vec4(uColor, smoothstep(0.5, 0.1, d) * vAlpha);
    }`,
}));
particlePoints.frustumCulled = false;
scene.add(particlePoints);

function sparkle(origin, count, { spread = 0.6, up = 1.2, life = 2.2, size = 0.05 } = {}) {
  if (reducedMotion) return;
  for (let n = 0; n < count; n++) {
    const i = particles.next;
    particles.next = (i + 1) % MAX_PARTICLES;
    const a = Math.random() * Math.PI * 2;
    const r = Math.random() * spread;
    particles.pos.set([origin.x, origin.y, origin.z], i * 3);
    particles.vel.set([Math.cos(a) * r, up * (0.5 + Math.random()), Math.sin(a) * r], i * 3);
    particles.life[i] = 0;
    particles.maxLife[i] = life * (0.6 + Math.random() * 0.6);
    particles.size[i] = size * (0.6 + Math.random() * 0.8);
  }
}

function flameTop(t) {
  return t.group.position.clone().setY(TABLE_TOP + t.h + 0.12);
}

// ---------- Kamera ----------

const cam = { target: new THREE.Vector3(), dist: 20, elev: ELEVATION, focusId: null, focusUntil: 0, ready: false };

function focusOn(id, ms = 4200) {
  cam.focusId = id;
  cam.focusUntil = performance.now() + ms;
}

// ---------- Animationsschleife ----------

function frame() {
  const dt = Math.min(clock.getDelta(), 1 / 20);
  const time = clock.elapsedTime;
  const ease = (rate) => 1 - Math.exp(-dt * rate);

  // Kamera: langsames Schwenken, bei Ereignissen kurz zum Tisch fahren
  let desiredTarget = view.center;
  let desiredDist = view.dist;
  let desiredElev = ELEVATION;
  const focus = !finale.active && cam.focusId != null && performance.now() < cam.focusUntil ? tables.get(cam.focusId) : null;
  if (finale.active) {
    desiredTarget = finale.target;
    desiredDist = finale.dist;
    desiredElev = FINALE_ELEVATION;
  } else if (focus) {
    desiredTarget = focus.group.position.clone().setY(1.2 + focus.h * 0.5);
    desiredDist = view.dist * 0.55;
  }
  if (!cam.ready) { cam.target.copy(desiredTarget); cam.dist = desiredDist; cam.elev = desiredElev; cam.ready = true; }
  cam.target.lerp(desiredTarget, ease(1.2));
  cam.dist += (desiredDist - cam.dist) * ease(1.2);
  cam.elev += (desiredElev - cam.elev) * ease(1.2);
  const yaw = reducedMotion ? 0 : Math.sin(time * 0.05) * (finale.active ? 0.22 : 0.14);
  camera.position.set(
    cam.target.x + Math.sin(yaw) * Math.cos(cam.elev) * cam.dist,
    cam.target.y + Math.sin(cam.elev) * cam.dist,
    cam.target.z + Math.cos(yaw) * Math.cos(cam.elev) * cam.dist,
  );
  camera.lookAt(cam.target);

  // Kerzen: federnd wachsen, Flamme flackert
  tables.forEach((t) => {
    if (t.exitAt != null) { // Siegerehrung: Tische verschwinden nacheinander
      const k = THREE.MathUtils.clamp((time - t.exitAt) / 0.9, 0, 1);
      const s = 1 - k * k * k;
      t.group.scale.setScalar(Math.max(s, 0.001));
      t.group.visible = s > 0.002;
      t.el.style.opacity = '0';
      return;
    }
    t.v += (30 * (t.target - t.h) - 8 * t.v) * dt;
    t.h = Math.max(0.05, t.h + t.v * dt);
    t.lit += (t.litTarget - t.lit) * ease(2.5);
    t.lead += (t.leadTarget - t.lead) * ease(2.2);

    t.candle.scale.y = t.h;
    t.candleMat.color.lerpColors(WAX, GOLD, t.lead);
    t.candleMat.emissive.lerpColors(FLAME, GOLD, t.lead);
    t.candleMat.emissiveIntensity = 0.08 * t.lit + 0.25 * t.lead;

    const top = TABLE_TOP + t.h;
    updateFlame(t.fire, { lit: t.lit, top, time, halo: 0.7 + 0.5 * t.lead });

    t.leadRing.material.opacity = 0.9 * t.lead;
    t.leadRing.visible = t.lead > 0.01;
    t.label.position.set(0, top + 0.62, 0);
    t.el.style.opacity = focus && focus !== t ? '0.12' : ''; // bei Kamerafahrt nur den Tisch im Fokus beschriften

    if (t.lead > 0.5 && !reducedMotion && Math.random() < dt * 3) {
      sparkle(flameTop(t), 1, { spread: 0.15, up: 0.5, life: 2.5, size: 0.035 });
    }
  });

  if (finale.active) updateFinale(dt, time);

  for (let i = ripples.length - 1; i >= 0; i--) {
    const r = ripples[i];
    r.age += dt;
    r.mesh.scale.setScalar(1 + r.age * 0.9);
    r.mesh.material.opacity = 0.7 * Math.max(0, 1 - r.age / 1.6);
    if (r.age > 1.6) { scene.remove(r.mesh); r.mesh.material.dispose(); ripples.splice(i, 1); }
  }

  for (let i = 0; i < MAX_PARTICLES; i++) {
    if (particles.life[i] >= particles.maxLife[i]) { particles.alpha[i] = 0; continue; }
    particles.life[i] += dt;
    const p = i * 3;
    particles.vel[p + 1] -= 0.6 * dt;
    particles.vel[p] *= 0.985;
    particles.vel[p + 2] *= 0.985;
    particles.pos[p] += particles.vel[p] * dt;
    particles.pos[p + 1] += particles.vel[p + 1] * dt;
    particles.pos[p + 2] += particles.vel[p + 2] * dt;
    const k = particles.life[i] / particles.maxLife[i];
    particles.alpha[i] = Math.min(1, k * 6) * (1 - k);
  }
  particleGeo.attributes.position.needsUpdate = true;
  particleGeo.attributes.aAlpha.needsUpdate = true;
  particleGeo.attributes.aSize.needsUpdate = true;

  renderer.render(scene, camera);
  labelRenderer.render(scene, camera);
}

if (renderer) renderer.setAnimationLoop(frame);

addEventListener('resize', () => {
  if (!renderer) return;
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  labelRenderer.setSize(innerWidth, innerHeight);
  particlePoints.material.uniforms.uScale.value = innerHeight * Math.min(devicePixelRatio, 2);
  frameCamera();
  if (finale.active) frameFinale();
});

// ---------- Daten → Szene ----------

function leaderOf(standings) {
  const [first, second] = standings || [];
  return first && first.points > 0 && second?.points !== first.points ? first : null;
}

function candleHeight(points, max) {
  return points > 0 ? CANDLE_MIN + 0.3 + (CANDLE_MAX - CANDLE_MIN - 0.3) * (points / max) : CANDLE_MIN;
}

function applyStandings(standings, only = null) {
  const max = Math.max(...standings.map((s) => s.points), 1);
  const leader = leaderOf(standings);
  for (const s of standings) {
    if (only != null && s.id !== only) continue;
    const t = tables.get(s.id);
    if (!t) continue;
    t.target = candleHeight(s.points, max);
    t.litTarget = s.points > 0 ? 1 : 0;
    t.leadTarget = leader?.id === s.id ? 1 : 0;
    t.el.classList.toggle('lead', leader?.id === s.id);
    t.el.classList.toggle('empty', s.points === 0);
    countUp(t.pointsEl, t.shownPoints, s.points, (v) => { t.shownPoints = v; });
    const extra = [];
    if (s.euros !== s.points) extra.push(`${fmt(s.euros)} €`);
    if (s.jokerPoints) extra.push(`Joker ${s.jokerPoints > 0 ? '+' : ''}${fmt(s.jokerPoints)}`);
    t.extraEl.textContent = extra.join(' · ');
  }
}

function hideStandings() {
  tables.forEach((t) => {
    t.target = CANDLE_MIN;
    t.litTarget = 0;
    t.leadTarget = 0;
    t.shownPoints = 0;
    t.pointsEl.textContent = '–';
    t.extraEl.textContent = '';
    t.el.classList.remove('lead');
    t.el.classList.add('empty');
  });
}

function renderRanking() {
  const list = $('ranking');
  const standings = state.revealed && !revealing ? state.standings : null;
  if (!standings) { list.replaceChildren(); return; }
  const count = renderer ? 3 : standings.length;
  const items = standings.slice(0, count).filter((s) => s.points > 0 || !renderer).map((s) => {
    const li = document.createElement('li');
    const pos = document.createElement('span');
    pos.className = 'pos';
    pos.textContent = s.rank;
    const name = document.createElement('span');
    name.textContent = s.name;
    const pts = document.createElement('span');
    pts.className = 'pts';
    pts.textContent = fmt(s.points);
    if (s.euros !== s.points) {
      const sub = document.createElement('span');
      sub.className = 'sub';
      sub.textContent = `${fmt(s.euros)} €`;
      pts.append(sub);
    }
    li.append(pos, name, pts);
    return li;
  });
  // Nur neu aufbauen, wenn sich etwas geändert hat (sonst flackert die Einblendung)
  const key = items.map((li) => li.textContent).join('|');
  if (list.dataset.key !== key) {
    list.dataset.key = key;
    list.replaceChildren(...items);
  }
}

function render(next) {
  if (state?.finished && !next.finished) { location.reload(); return; } // Live geht weiter: frisch starten
  const wasHidden = state && !state.revealed;
  state = next;
  clockOffset = next.serverTime - Date.now();

  $('hint').textContent = next.hint;
  $('count').textContent = next.paymentCount;
  countUp($('total'), shown.total, next.totalEuros, (v) => { shown.total = v; });
  renderModifiers();
  syncTables(next.tables);

  if (next.finished) {
    if (finale.active) renderFinaleUi(next);
    else startFinale();
    return;
  }

  if (!next.revealed) {
    showCover();
    hideStandings();
  } else if (wasHidden && !revealing) {
    reveal();
  } else if (!revealing) {
    applyStandings(next.standings);
  }
  renderRanking();
}

// ---------- Happy Hour & Underdog ----------

let hhInterval = null;
function renderModifiers() {
  $('underdog').classList.toggle('hidden', !state.underdog);
  if (state.underdog) $('ud-mult').textContent = mult(state.underdog.multiplier);

  clearInterval(hhInterval);
  const hh = state.happyHour;
  $('happy-hour').classList.toggle('hidden', !hh);
  if (!hh) return;
  $('hh-mult').textContent = mult(hh.multiplier);
  const tick = () => {
    const left = Math.max(0, hh.end - (Date.now() + clockOffset));
    $('hh-countdown').textContent = `${Math.floor(left / 60000)}:${String(Math.floor((left % 60000) / 1000)).padStart(2, '0')}`;
    $('hh-progress').style.width = `${(left / (hh.end - hh.start)) * 100}%`;
    if (left === 0) clearInterval(hhInterval);
  };
  tick();
  hhInterval = setInterval(tick, 250);
}

// ---------- Ereignisse ----------

function tableName(id) {
  return state?.tables?.find((t) => t.id === id)?.name ?? `Tisch ${id}`;
}

function handleEvent(event) {
  if (finale.active) return;
  const t = tables.get(event.tableId);
  switch (event.kind) {
    case 'payment':
      if (t && state.revealed) {
        ripple(t);
        sparkle(flameTop(t), 18, { spread: 0.35, up: 1.1, life: 1.8 });
      }
      tick(`${tableName(event.tableId)} hat nachgelegt`);
      break;
    case 'leadChange':
      if (revealing) break;
      announce('Neue Führung', tableName(event.tableId), 'übernimmt die Spitze');
      if (t) {
        focusOn(t.id);
        setTimeout(() => sparkle(flameTop(t), 90, { spread: 1.4, up: 2.2, life: 2.8, size: 0.06 }), 900);
      }
      break;
    case 'joker':
      announce('Joker vom Brautpaar', `${event.points > 0 ? '+' : ''}${fmt(event.points)} für ${tableName(event.tableId)}`, event.label);
      if (t) { ripple(t); focusOn(t.id, 3500); }
      break;
    case 'happyHour': {
      const minutes = Math.round((event.end - (Date.now() + clockOffset)) / 60000);
      announce('Happy Hour', `${mult(event.multiplier)}× pro Euro`, `für die nächsten ${minutes} Minuten`);
      break;
    }
    case 'happyHourEnd':
      tick('Die Happy Hour ist vorbei');
      break;
    case 'underdogOn':
      announce('Underdog-Boost', `${mult(event.multiplier)}×`, 'für den letzten Platz');
      break;
    case 'reset':
      tables.forEach((x) => { x.shownPoints = 0; });
      shown.total = 0;
      break;
  }
}

function tick(text) {
  const span = document.createElement('span');
  span.textContent = text;
  $('ticker').replaceChildren(span);
}

const queue = [];
function announce(kicker, big, small) {
  queue.push({ kicker, big, small });
  if (queue.length === 1) nextAnnouncement();
}

function nextAnnouncement() {
  const a = queue[0];
  if (!a) return;
  const card = document.createElement('div');
  card.className = 'announce-card';
  for (const [cls, text] of [['announce-kicker', a.kicker], ['announce-big', a.big], ['announce-small', a.small]]) {
    if (!text) continue;
    const d = document.createElement('div');
    d.className = cls;
    d.textContent = text;
    card.append(d);
  }
  $('announce').replaceChildren(card);
  setTimeout(() => {
    $('announce').replaceChildren();
    queue.shift();
    nextAnnouncement();
  }, 3700);
}

// ---------- Verdecken & Aufdecken ----------

function showCover() {
  const cover = $('cover');
  cover.classList.remove('hidden', 'fading');
  $('cover-count').textContent = '';
  $('cover-text').textContent = 'Der Zwischenstand ist gerade verdeckt.';
}

function reveal() {
  revealing = true;
  const count = $('cover-count');
  $('cover-text').textContent = 'Gleich wissen wir, welcher Tisch vorne liegt.';
  let n = 3;
  const show = () => {
    count.textContent = n;
    count.classList.remove('pop');
    void count.offsetWidth;
    count.classList.add('pop');
  };
  show();
  const timer = setInterval(() => {
    n -= 1;
    if (n > 0) { show(); return; }
    clearInterval(timer);
    $('cover').classList.add('fading');
    setTimeout(() => $('cover').classList.add('hidden'), 1200);
    growOneByOne();
  }, 1000);
}

// Kerzen wachsen nacheinander, vom letzten Platz bis zum ersten
function growOneByOne() {
  const order = [...(state.standings || [])].reverse();
  order.forEach((s, i) => setTimeout(() => {
    if (!state.revealed) return;
    applyStandings(state.standings, s.id);
    const t = tables.get(s.id);
    if (t && s.points > 0) ripple(t);
  }, 400 + i * 220));

  setTimeout(() => {
    revealing = false;
    if (!state.revealed) return;
    applyStandings(state.standings);
    renderRanking();
    const leader = leaderOf(state.standings);
    if (leader) {
      announce('Aktuell vorne', leader.name, `mit ${fmt(leader.points)} Punkten`);
      focusOn(leader.id);
      const t = tables.get(leader.id);
      if (t) setTimeout(() => sparkle(flameTop(t), 120, { spread: 1.6, up: 2.4, life: 3, size: 0.06 }), 800);
    }
  }, 600 + order.length * 220);
}

// ---------- Siegerehrung ----------

// Reihenfolge im Raum: 2 links, 1 Mitte, 3 rechts. delay = Sekunden bis die Stufe hochfährt.
const PODIUM = [
  { rank: 1, x: 0, height: 1.5, candleH: 1.0, delay: 3.6 },
  { rank: 2, x: -2.7, height: 1.0, candleH: 0.75, delay: 2.3 },
  { rank: 3, x: 2.7, height: 0.65, candleH: 0.6, delay: 1.3 },
];

const finale = { active: false, group: null, places: [], target: new THREE.Vector3(), dist: 16, winnerAt: null };

function startFinale() {
  finale.active = true;
  document.body.classList.add('finale-on');
  $('cover').classList.add('hidden');
  revealing = false;
  queue.length = 0;
  $('announce').replaceChildren();

  const now = clock.elapsedTime;
  tables.forEach((t) => { t.exitAt = now + 0.2 + Math.random() * 0.8; });

  const winners = (state.standings || []).filter((s) => s.points > 0).slice(0, 3);
  finale.group = new THREE.Group();
  finale.group.position.set(view.center.x, 0, view.center.z);
  scene.add(finale.group);
  finale.places = PODIUM.filter((p) => winners[p.rank - 1]).map((p) => buildPlace(p, winners[p.rank - 1], now));
  frameFinale();

  renderFinaleUi(state);
  const el = $('finale');
  el.classList.remove('hidden', 'show-winner', 'show-stats');
  const last = Math.max(0.5, ...finale.places.map((p) => p.delay));
  setTimeout(() => el.classList.add('show-winner'), (last + 1.3) * 1000);
  setTimeout(() => el.classList.add('show-stats'), (last + 2.6) * 1000);
}

function buildPlace(p, standing, now) {
  const block = new THREE.Mesh(geo.podium, mat.podium);
  block.position.x = p.x;
  block.scale.y = 0.001;
  block.castShadow = true;
  block.receiveShadow = true;

  const winner = p.rank === 1;
  const candleMat = new THREE.MeshStandardMaterial({
    color: winner ? GOLD : WAX, roughness: 0.5, emissive: winner ? GOLD : FLAME, emissiveIntensity: 0,
  });
  const candle = new THREE.Mesh(geo.candle, candleMat);
  candle.position.x = p.x;
  candle.scale.y = p.candleH;
  candle.castShadow = true;
  candle.visible = false;

  const fire = createFlame();
  const fireGroup = new THREE.Group();
  fireGroup.position.x = p.x;
  fireGroup.add(fire.flame, fire.halo, fire.light);

  const numEl = document.createElement('div');
  numEl.className = `podium-num${winner ? ' first' : ''}`;
  numEl.textContent = p.rank;
  const num = new CSS2DObject(numEl);

  const tagEl = document.createElement('div');
  tagEl.className = `tag podium${winner ? ' lead' : ''}`;
  tagEl.innerHTML = '<div class="tag-name"></div><div class="tag-points"></div><div class="tag-extra"></div>';
  tagEl.querySelector('.tag-name').textContent = standing.name;
  tagEl.querySelector('.tag-points').textContent = `${fmt(standing.points)} Punkte`;
  tagEl.querySelector('.tag-extra').textContent = standing.euros !== standing.points ? `${fmt(standing.euros)} €` : '';
  const tag = new CSS2DObject(tagEl);

  finale.group.add(block, candle, fireGroup, num, tag);
  return { ...p, block, candle, candleMat, fire, num, numEl, tag, tagEl, h: 0.001, v: 0, lit: 0, riseAt: now + p.delay, landed: false };
}

function frameFinale() {
  const vFov = THREE.MathUtils.degToRad(camera.fov);
  const hFov = 2 * Math.atan(Math.tan(vFov / 2) * camera.aspect);
  finale.dist = Math.max(17.5, 6.4 / Math.tan(hFov / 2));
  finale.target.set(view.center.x, 1.2, view.center.z); // Platz oben für den Siegernamen, unten für die Übersicht
}

function updateFinale(dt, time) {
  for (const p of finale.places) {
    if (time < p.riseAt) continue;
    p.v += (40 * (p.height - p.h) - 9 * p.v) * dt;
    p.h = Math.max(0.001, p.h + p.v * dt);
    p.block.scale.y = p.h;
    p.candle.visible = true;
    p.candle.position.y = p.h;
    p.num.position.set(p.x, p.h / 2, 1.3);
    p.tag.position.set(p.x, p.h + p.candleH + 0.8, 0);

    if (!p.landed && Math.abs(p.height - p.h) < 0.03 && Math.abs(p.v) < 0.25) {
      p.landed = true;
      p.numEl.classList.add('on');
      p.tagEl.classList.add('on');
      const top = finale.group.position.clone().add(new THREE.Vector3(p.x, p.h + p.candleH + 0.15, 0));
      if (p.rank === 1) {
        finale.winnerAt = time;
        sparkle(top, 160, { spread: 2.2, up: 2.8, life: 3.2, size: 0.065 });
      } else {
        sparkle(top, 30, { spread: 0.6, up: 1.2, life: 2 });
      }
    }
    if (p.landed) p.lit += (1 - p.lit) * (1 - Math.exp(-dt * 2.5));
    p.candleMat.emissiveIntensity = 0.08 * p.lit + (p.rank === 1 ? 0.25 : 0);
    updateFlame(p.fire, { lit: p.lit, top: p.h + p.candleH, time, halo: p.rank === 1 ? 1.3 : 0.8 });
  }

  // sanfter Goldregen über dem Treppchen
  if (finale.winnerAt != null && !reducedMotion && Math.random() < dt * 30) {
    const c = finale.group.position;
    sparkle(new THREE.Vector3(c.x + (Math.random() - 0.5) * 11, 7, c.z + (Math.random() - 0.5) * 5), 1, { spread: 0.15, up: -0.25, life: 6, size: 0.05 });
  }
}

function renderFinaleUi(s) {
  const standings = s.standings || [];
  const leader = leaderOf(standings);
  const top = standings[0];
  if (leader) {
    $('finale-kicker').textContent = 'Die Tischwette gewinnt';
    $('finale-title').textContent = leader.name;
    $('finale-sub').textContent = leader.euros !== leader.points
      ? `${fmt(leader.points)} Punkte · ${fmt(leader.euros)} € überwiesen`
      : `mit ${fmt(leader.euros)} €`;
  } else if (top && top.points > 0) {
    const tied = standings.filter((x) => x.points === top.points).map((x) => x.name);
    $('finale-kicker').textContent = 'Endstand';
    $('finale-title').textContent = 'Unentschieden!';
    $('finale-sub').textContent = `${tied.join(' & ')} mit je ${fmt(top.points)} Punkten`;
  } else {
    $('finale-kicker').textContent = 'Endstand';
    $('finale-title').textContent = 'Danke an alle!';
    $('finale-sub').textContent = '';
  }

  const joined = standings.filter((x) => x.points > 0).length;
  const stats = [
    [`${fmt(s.totalEuros)} €`, 'für das Brautpaar'],
    [fmt(s.paymentCount), s.paymentCount === 1 ? 'Überweisung' : 'Überweisungen'],
    [`${joined} von ${standings.length}`, 'Tischen haben mitgemacht'],
  ];
  if (s.paymentCount > 0) stats.push([`${fmt(Math.round(s.totalEuros / s.paymentCount))} €`, 'im Schnitt pro Überweisung']);
  $('finale-stats').replaceChildren(...stats.map(([value, label]) => {
    const d = document.createElement('div');
    d.className = 'stat';
    d.innerHTML = '<div class="stat-value"></div><div class="stat-label"></div>';
    d.querySelector('.stat-value').textContent = value;
    d.querySelector('.stat-label').textContent = label;
    return d;
  }));

  const onPodium = new Set(standings.filter((x) => x.points > 0).slice(0, 3).map((x) => x.id));
  $('finale-rest').replaceChildren(...standings.filter((x) => !onPodium.has(x.id)).map((x) => {
    const li = document.createElement('li');
    li.innerHTML = '<span class="pos"></span><span class="name"></span><span class="pts"></span>';
    li.querySelector('.pos').textContent = x.rank;
    li.querySelector('.name').textContent = x.name;
    li.querySelector('.pts').textContent = x.points > 0 ? fmt(x.points) : '–';
    return li;
  }));
}

// ---------- Hilfen ----------

const counters = new WeakMap();
function countUp(el, from, to, onStep) {
  cancelAnimationFrame(counters.get(el));
  if (from === to) { el.textContent = fmt(to); onStep(to); return; }
  const duration = 1400;
  let start = null;
  const step = (now) => {
    start ??= now;
    const k = Math.min((now - start) / duration, 1);
    const value = k === 1 ? to : Math.round(from + (to - from) * (1 - (1 - k) ** 3));
    el.textContent = fmt(value);
    onStep(value);
    if (k < 1) counters.set(el, requestAnimationFrame(step));
  };
  counters.set(el, requestAnimationFrame(step));
}

// ---------- Verbindung ----------

function connect() {
  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  ws.onopen = () => $('offline').classList.add('hidden');
  ws.onmessage = (msg) => {
    const data = JSON.parse(msg.data);
    if (data.type === 'state') render(data.state);
    if (data.type === 'event') handleEvent(data.event);
  };
  ws.onclose = () => {
    $('offline').classList.remove('hidden');
    setTimeout(connect, 2000);
  };
}

connect();
