'use strict';
/* ============================================================
 * main.js — Loop, input, rendering e UI
 * ============================================================ */

const App = {
  canvas: null, ctx: null,
  world: null, tree: null,
  animals: [], projectiles: [],
  mode: 'grab',                 // 'grab' | 'throw'
  grabbed: null,                // nodo trainato dal mouse
  aiming: null,                 // {sx, sy, cx, cy}
  mouse: { x: 0, y: 0 },
  shake: { active: false, t: 0, phase: 0 },
  windOn: false,
  gustTimer: 2,
  time: 0,
  clouds: [],
  grass: [],
};

const DPR = Math.min(window.devicePixelRatio || 1, 2);
const SUB_DT = 1 / 120;         // deve coincidere con dt/SUBSTEPS in physics

/* ---------------- Audio (sintesi minimale) ---------------- */
let audioCtx = null;
function ensureAudio() {
  if (!audioCtx) {
    try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { /* no audio */ }
  }
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
}
function playPlop() {
  if (!audioCtx) return;
  const t0 = audioCtx.currentTime;
  const o = audioCtx.createOscillator(), g = audioCtx.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(320, t0);
  o.frequency.exponentialRampToValueAtTime(70, t0 + 0.16);
  g.gain.setValueAtTime(0.12, t0);
  g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.18);
  o.connect(g); g.connect(audioCtx.destination);
  o.start(t0); o.stop(t0 + 0.2);
}
function playThud(strength = 1) {
  if (!audioCtx) return;
  const t0 = audioCtx.currentTime;
  const o = audioCtx.createOscillator(), g = audioCtx.createGain();
  o.type = 'triangle';
  o.frequency.setValueAtTime(120 + Math.random() * 40, t0);
  o.frequency.exponentialRampToValueAtTime(45, t0 + 0.1);
  g.gain.setValueAtTime(Math.min(0.2, 0.06 * strength), t0);
  g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.12);
  o.connect(g); g.connect(audioCtx.destination);
  o.start(t0); o.stop(t0 + 0.14);
}

/* ---------------- Inizializzazione ---------------- */
function init() {
  App.canvas = document.getElementById('scene');
  App.ctx = App.canvas.getContext('2d');
  resize();
  window.addEventListener('resize', resize);

  buildWorld();
  initInput();
  initUI();

  let last = performance.now();
  function frame(now) {
    let dt = (now - last) / 1000;
    last = now;
    if (dt > 0.05) dt = 0.05;
    App.time += dt;
    update(dt);
    render();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  App.canvas.width = w * DPR;
  App.canvas.height = h * DPR;
  App.canvas.style.width = w + 'px';
  App.canvas.style.height = h + 'px';
  App.ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  if (App.world) {
    App.world.width = w;
    App.world.height = h;
    App.world.groundY = h - 60;
  }
}

function buildWorld() {
  const w = window.innerWidth, h = window.innerHeight;
  App.world = new World(w, h);
  App.world.groundY = h - 60;
  App.tree = new Tree(App.world, w * 0.5, App.world.groundY);
  App.tree.onAppleDetached = () => playPlop();
  App.animals = [];
  App.projectiles = [];
  App.grabbed = null;
  App.aiming = null;
  // nuvole
  App.clouds = [];
  for (let i = 0; i < 5; i++) {
    App.clouds.push({
      x: Math.random() * w,
      y: 40 + Math.random() * 140,
      s: 0.6 + Math.random() * 0.9,
      v: 6 + Math.random() * 10,
    });
  }
  // ciuffi d'erba deterministic
  App.grass = [];
  for (let i = 0; i < 90; i++) {
    App.grass.push({
      x: Math.random() * w,
      h: 5 + Math.random() * 9,
      lean: (Math.random() - 0.5) * 4,
      shade: Math.random(),
    });
  }
  updateStats();
}

/* ---------------- Input ---------------- */
function canvasPos(e) {
  const r = App.canvas.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
}

function nearestNode(x, y, maxDist) {
  let best = null, bd = maxDist;
  for (const n of App.tree.nodes) {
    const d = Math.hypot(n.p.x - x, n.p.y - y);
    if (d < bd) { bd = d; best = n; }
  }
  return best;
}

function nearestAnimal(x, y, maxDist) {
  let best = null, bd = maxDist;
  for (const a of App.animals) {
    if (a.state === 'gone') continue;
    const d = Math.hypot(a.x - x, a.y - y);
    if (d < bd) { bd = d; best = a; }
  }
  return best;
}

function initInput() {
  const c = App.canvas;
  c.addEventListener('pointerdown', e => {
    ensureAudio();
    const pos = canvasPos(e);
    App.mouse = pos;
    c.setPointerCapture(e.pointerId);
    if (App.mode === 'throw') {
      App.aiming = { sx: pos.x, sy: pos.y, cx: pos.x, cy: pos.y };
      return;
    }
    // modalità afferra: spaventa animali o prende un nodo
    const animal = nearestAnimal(pos.x, pos.y, 30);
    if (animal && animal.state === 'perched') {
      animal.jumpOff();
      playThud(0.5);
      return;
    }
    App.grabbed = nearestNode(pos.x, pos.y, 50);
  });

  c.addEventListener('pointermove', e => {
    const pos = canvasPos(e);
    App.mouse = pos;
    if (App.aiming) { App.aiming.cx = pos.x; App.aiming.cy = pos.y; }
  });

  c.addEventListener('pointerup', e => {
    const pos = canvasPos(e);
    if (App.aiming) {
      const dx = pos.x - App.aiming.sx;
      const dy = pos.y - App.aiming.sy;
      const len = Math.hypot(dx, dy);
      if (len > 8) {
        const sp = Math.min(len * 3.2, 1500);   // px/s
        const vx = dx / len * sp, vy = dy / len * sp;
        App.projectiles.push(new Projectile(App.aiming.sx, App.aiming.sy, vx, vy, App.world));
        playThud(0.7);
      }
      App.aiming = null;
    }
    App.grabbed = null;
  });

  c.addEventListener('pointercancel', () => { App.grabbed = null; App.aiming = null; });

  window.addEventListener('keydown', e => {
    if (e.key === 's' || e.key === 'S') triggerShake();
    if (e.key === 't' || e.key === 'T') setMode(App.mode === 'throw' ? 'grab' : 'throw');
    if (e.key === 'r' || e.key === 'R') buildWorld();
    if (e.key === 'w' || e.key === 'W') toggleWind();
  });
}

/* ---------------- UI ---------------- */
function initUI() {
  document.getElementById('btn-shake').addEventListener('click', () => { ensureAudio(); triggerShake(); });
  document.getElementById('btn-throw').addEventListener('click', () => setMode(App.mode === 'throw' ? 'grab' : 'throw'));
  document.getElementById('btn-bird').addEventListener('click', () => addAnimal('uccello'));
  document.getElementById('btn-squirrel').addEventListener('click', () => addAnimal('scoiattolo'));
  document.getElementById('btn-cat').addEventListener('click', () => addAnimal('gatto'));
  document.getElementById('btn-wind').addEventListener('click', toggleWind);
  document.getElementById('btn-reset').addEventListener('click', () => { ensureAudio(); buildWorld(); });
}

function setMode(m) {
  App.mode = m;
  document.getElementById('btn-throw').classList.toggle('active', m === 'throw');
  App.canvas.style.cursor = m === 'throw' ? 'crosshair' : 'grab';
}

function addAnimal(type) {
  ensureAudio();
  App.animals.push(new Animal(type, App.tree, App.world));
}

function triggerShake() {
  App.shake.active = true;
  App.shake.t = 0.9;
  App.shake.phase = 0;
}

function toggleWind() {
  App.windOn = !App.windOn;
  document.getElementById('btn-wind').classList.toggle('active', App.windOn);
  if (!App.windOn) { App.world.wind.x = 0; App.world.wind.gust = 0; }
}

function updateStats() {
  const hanging = App.tree.hangingApples();
  const fallen = App.tree.apples.length - hanging;
  document.getElementById('stat-apples').textContent = hanging;
  document.getElementById('stat-fallen').textContent = fallen;
  const load = App.animals.reduce((s, a) => s + a.load, 0);
  document.getElementById('stat-load').textContent = load.toFixed(1) + ' kg';
  document.getElementById('stat-wind').textContent =
    App.windOn ? Math.round(Math.abs(App.world.wind.x + App.world.wind.gust)) + ' px/s²' : 'zero';
}

/* ---------------- Update ---------------- */
function update(dt) {
  const world = App.world, tree = App.tree;

  /* --- vento --- */
  if (App.windOn) {
    world.wind.x = 45 * Math.sin(App.time * 0.35) + 25 * Math.sin(App.time * 1.7 + 2);
    App.gustTimer -= dt;
    if (App.gustTimer <= 0) {
      App.gustTimer = 2 + Math.random() * 4;
      world.wind.gust = (Math.random() < 0.5 ? -1 : 1) * (60 + Math.random() * 90);
    }
    world.wind.gust *= 0.985;
  }

  /* --- nuvole --- */
  for (const cl of App.clouds) {
    cl.x += (cl.v + world.wind.x * 0.25) * dt;
    if (cl.x > world.width + 120) cl.x = -120;
    if (cl.x < -120) cl.x = world.width + 120;
  }

  /* --- forze continue (peso animali, molla del traino) --- */
  world.clearSustained();

  if (App.grabbed && App.grabbed.p.invMass > 0) {
    const p = App.grabbed.p;
    // molla smorzata verso il mouse (in accelerazione)
    const K = 110, C = 13;
    const ax = (App.mouse.x - p.x) * K - p.vx * 120 * C;
    const ay = (App.mouse.y - p.y) * K - p.vy * 120 * C;
    world.addSustainedForce(p, ax * p.mass, ay * p.mass);
  }

  /* --- scuotimento --- */
  if (App.shake.active) {
    App.shake.t -= dt;
    App.shake.phase += dt * Math.PI * 2 * 9.5;   // ~9.5 Hz
    if (App.shake.t <= 0) App.shake.active = false;
    const amp = 650; // px/s — scuotimento: sensibile ma non immediato (accumulo su shake ripetuti)
    for (const p of world.particles) {
      if (p.invMass === 0 || !p.treeNode) continue;
      const hFrac = Math.min(1, Math.max(0.1, (world.groundY - p.y) / 300));
      const dv = Math.sin(App.shake.phase) * amp * hFrac;
      p.applyImpulse(dv * p.mass / 120, 0);
    }
  }

  /* --- animali --- */
  for (const a of App.animals) a.update(dt);
  for (let i = App.animals.length - 1; i >= 0; i--) {
    if (App.animals[i].state === 'gone') {
      App.animals[i].cleanup();
      App.animals.splice(i, 1);
    }
  }

  /* --- fisica --- */
  world.step(dt);

  /* --- mele --- */
  tree.updateApples(dt);

  /* --- proiettili --- */
  for (let i = App.projectiles.length - 1; i >= 0; i--) {
    const pr = App.projectiles[i];
    const alive = pr.update(dt, tree);
    if (!alive) { pr.cleanup(); App.projectiles.splice(i, 1); }
  }

  updateStats();
}

/* ---------------- Render ---------------- */
function render() {
  const ctx = App.ctx, w = App.world.width, h = App.world.height;

  drawSky(ctx, w, h);
  drawHills(ctx, w, h);
  drawGround(ctx, w, h);
  drawTree(ctx);
  drawLeaves(ctx);
  drawApples(ctx);
  for (const a of App.animals) drawAnimal(ctx, a);
  for (const pr of App.projectiles) drawProjectile(ctx, pr);
  drawAim(ctx);
  drawGrab(ctx);
}

function drawSky(ctx, w, h) {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#aaddff');
  g.addColorStop(0.6, '#d8efff');
  g.addColorStop(1, '#eef8e8');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // sole
  const sx = w * 0.82, sy = h * 0.16;
  const sg = ctx.createRadialGradient(sx, sy, 5, sx, sy, 90);
  sg.addColorStop(0, 'rgba(255,240,180,0.95)');
  sg.addColorStop(0.35, 'rgba(255,230,140,0.5)');
  sg.addColorStop(1, 'rgba(255,230,140,0)');
  ctx.fillStyle = sg;
  ctx.beginPath(); ctx.arc(sx, sy, 90, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#fff3c0';
  ctx.beginPath(); ctx.arc(sx, sy, 26, 0, Math.PI * 2); ctx.fill();
  // nuvole
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  for (const cl of App.clouds) {
    ctx.beginPath();
    ctx.ellipse(cl.x, cl.y, 46 * cl.s, 16 * cl.s, 0, 0, Math.PI * 2);
    ctx.ellipse(cl.x + 30 * cl.s, cl.y + 6 * cl.s, 34 * cl.s, 13 * cl.s, 0, 0, Math.PI * 2);
    ctx.ellipse(cl.x - 32 * cl.s, cl.y + 8 * cl.s, 28 * cl.s, 11 * cl.s, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawHills(ctx, w, h) {
  const gy = App.world.groundY;
  ctx.fillStyle = '#b9d9a0';
  ctx.beginPath(); ctx.ellipse(w * 0.22, gy + 30, w * 0.42, 90, 0, Math.PI, 0); ctx.fill();
  ctx.fillStyle = '#a8cf8e';
  ctx.beginPath(); ctx.ellipse(w * 0.8, gy + 40, w * 0.5, 120, 0, Math.PI, 0); ctx.fill();
}

function drawGround(ctx, w, h) {
  const gy = App.world.groundY;
  const g = ctx.createLinearGradient(0, gy, 0, h);
  g.addColorStop(0, '#7ab648');
  g.addColorStop(1, '#4e7d32');
  ctx.fillStyle = g;
  ctx.fillRect(0, gy, w, h - gy);
  ctx.strokeStyle = 'rgba(255,255,255,0.25)';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(w, gy); ctx.stroke();
  // erba
  for (const gr of App.grass) {
    ctx.strokeStyle = gr.shade < 0.5 ? '#5d9438' : '#8cc454';
    ctx.lineWidth = 1.5;
    const sway = App.world.wind.x * 0.02;
    ctx.beginPath();
    ctx.moveTo(gr.x, gy + 2);
    ctx.quadraticCurveTo(gr.x + gr.lean + sway, gy - gr.h * 0.6, gr.x + gr.lean * 1.6 + sway * 2, gy - gr.h);
    ctx.stroke();
  }
}

function drawTree(ctx) {
  ctx.lineCap = 'round';
  // primo passaggio: contorno scuro
  for (const n of App.tree.nodes) {
    if (!n.parent) continue;
    ctx.strokeStyle = '#3d2a18';
    ctx.lineWidth = n.thickness + 3;
    ctx.beginPath();
    ctx.moveTo(n.parent.p.x, n.parent.p.y);
    ctx.lineTo(n.p.x, n.p.y);
    ctx.stroke();
  }
  // secondo passaggio: colore interno
  for (const n of App.tree.nodes) {
    if (!n.parent) continue;
    ctx.strokeStyle = n.type === 'trunk' ? '#6b4a2f' : n.type === 'branch' ? '#7a5636' : '#8a6540';
    ctx.lineWidth = Math.max(1, n.thickness);
    ctx.beginPath();
    ctx.moveTo(n.parent.p.x, n.parent.p.y);
    ctx.lineTo(n.p.x, n.p.y);
    ctx.stroke();
  }
}

function drawLeaves(ctx) {
  const t = App.time;
  const windX = App.world.wind.x + App.world.wind.gust;
  for (const n of App.tree.nodes) {
    if (!n.leaves.length) continue;
    // le foglie restano un istante indietro rispetto al ramo (inerzia)
    const lagX = -n.p.vx * 2.5;
    const lagY = -n.p.vy * 1.5;
    const sway = Math.sin(t * 2.2 + n.p.x * 0.05) * 1.8 + windX * 0.015;
    for (const leaf of n.leaves) {
      const x = n.p.x + leaf.dx + lagX + sway;
      const y = n.p.y + leaf.dy + lagY + Math.sin(t * 3 + leaf.phase) * 1.4;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(leaf.phase + sway * 0.06);
      ctx.fillStyle = leaf.shade < 0.45 ? '#3e8e3e' : leaf.shade < 0.8 ? '#54a854' : '#6fbf5a';
      ctx.beginPath();
      ctx.ellipse(0, 0, leaf.r, leaf.r * 0.55, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
}

function drawApples(ctx) {
  for (const apple of App.tree.apples) {
    const p = apple.p;
    // picciolo (solo se ancora appesa)
    if (apple.state === 'hanging') {
      ctx.strokeStyle = '#5a3d22';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(apple.anchor.p.x, apple.anchor.p.y);
      ctx.lineTo(p.x, p.y - apple.r + 1);
      ctx.stroke();
    }
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(apple.state === 'hanging' ? 0 : apple.spin);
    const g = ctx.createRadialGradient(-apple.r * 0.3, -apple.r * 0.35, apple.r * 0.2, 0, 0, apple.r);
    g.addColorStop(0, `hsl(${apple.hue + 8}, 85%, 58%)`);
    g.addColorStop(1, `hsl(${apple.hue}, 80%, 42%)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, apple.r, 0, Math.PI * 2);
    ctx.fill();
    // lucchetto
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.beginPath();
    ctx.ellipse(-apple.r * 0.35, -apple.r * 0.4, apple.r * 0.22, apple.r * 0.13, -0.6, 0, Math.PI * 2);
    ctx.fill();
    // picciolo disegnato + fogliolina
    ctx.strokeStyle = '#5a3d22';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, -apple.r + 1);
    ctx.lineTo(1.5, -apple.r - 3.5);
    ctx.stroke();
    ctx.fillStyle = '#4d9a4d';
    ctx.beginPath();
    ctx.ellipse(4, -apple.r - 3, 3.4, 1.7, 0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function drawAnimal(ctx, a) {
  const s = a.cfg.size;
  ctx.save();
  ctx.translate(a.x, a.y);
  ctx.scale(a.facing, 1);
  const flap = Math.sin(a.wingPhase);

  if (a.type === 'uccello') {
    // corpo
    ctx.fillStyle = a.cfg.color;
    ctx.beginPath(); ctx.ellipse(0, 0, s, s * 0.62, -0.15, 0, Math.PI * 2); ctx.fill();
    // testa
    ctx.beginPath(); ctx.arc(s * 0.75, -s * 0.42, s * 0.42, 0, Math.PI * 2); ctx.fill();
    // becco
    ctx.fillStyle = '#e8a13a';
    ctx.beginPath();
    ctx.moveTo(s * 1.1, -s * 0.45);
    ctx.lineTo(s * 1.55, -s * 0.35);
    ctx.lineTo(s * 1.1, -s * 0.25);
    ctx.closePath(); ctx.fill();
    // occhio
    ctx.fillStyle = '#222';
    ctx.beginPath(); ctx.arc(s * 0.85, -s * 0.5, s * 0.08, 0, Math.PI * 2); ctx.fill();
    // ala battente
    ctx.fillStyle = '#3a76b8';
    ctx.save();
    ctx.translate(-s * 0.1, -s * 0.1);
    ctx.rotate(flap * 0.9 - 0.2);
    ctx.beginPath(); ctx.ellipse(0, 0, s * 0.75, s * 0.34, 0.4, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    // coda
    ctx.strokeStyle = a.cfg.color;
    ctx.lineWidth = s * 0.3;
    ctx.beginPath();
    ctx.moveTo(-s * 0.85, 0);
    ctx.lineTo(-s * 1.4, -s * 0.3);
    ctx.stroke();
  } else if (a.type === 'scoiattolo') {
    // coda arricciata
    ctx.strokeStyle = '#a5623a';
    ctx.lineWidth = s * 0.55;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-s * 0.6, 0);
    ctx.quadraticCurveTo(-s * 1.7, -s * 0.4, -s * 1.25, -s * 1.3);
    ctx.stroke();
    // corpo
    ctx.fillStyle = a.cfg.color;
    ctx.beginPath(); ctx.ellipse(0, 0, s * 0.85, s * 0.55, 0, 0, Math.PI * 2); ctx.fill();
    // testa
    ctx.beginPath(); ctx.arc(s * 0.7, -s * 0.35, s * 0.4, 0, Math.PI * 2); ctx.fill();
    // orecchio
    ctx.beginPath();
    ctx.moveTo(s * 0.55, -s * 0.65);
    ctx.lineTo(s * 0.68, -s * 1.0);
    ctx.lineTo(s * 0.82, -s * 0.62);
    ctx.closePath(); ctx.fill();
    // occhio + muso
    ctx.fillStyle = '#222';
    ctx.beginPath(); ctx.arc(s * 0.82, -s * 0.4, s * 0.07, 0, Math.PI * 2); ctx.fill();
  } else { // gatto
    // coda
    ctx.strokeStyle = a.cfg.color;
    ctx.lineWidth = s * 0.28;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-s * 0.8, -s * 0.1);
    ctx.quadraticCurveTo(-s * 1.6, -s * 0.5, -s * 1.35, -s * 1.1 + flap * s * 0.15);
    ctx.stroke();
    // corpo
    ctx.fillStyle = a.cfg.color;
    ctx.beginPath(); ctx.ellipse(0, 0, s * 0.95, s * 0.5, 0, 0, Math.PI * 2); ctx.fill();
    // testa
    ctx.beginPath(); ctx.arc(s * 0.8, -s * 0.35, s * 0.42, 0, Math.PI * 2); ctx.fill();
    // orecchie
    ctx.beginPath();
    ctx.moveTo(s * 0.52, -s * 0.6); ctx.lineTo(s * 0.6, -s * 1.0); ctx.lineTo(s * 0.78, -s * 0.68);
    ctx.moveTo(s * 0.85, -s * 0.7); ctx.lineTo(s * 0.98, -s * 1.0); ctx.lineTo(s * 1.08, -s * 0.62);
    ctx.closePath(); ctx.fill();
    // occhio
    ctx.fillStyle = '#222';
    ctx.beginPath(); ctx.arc(s * 0.92, -s * 0.4, s * 0.07, 0, Math.PI * 2); ctx.fill();
    // zampi
    ctx.strokeStyle = a.cfg.color;
    ctx.lineWidth = s * 0.16;
    ctx.beginPath();
    ctx.moveTo(-s * 0.4, s * 0.4); ctx.lineTo(-s * 0.45, s * 0.75);
    ctx.moveTo(s * 0.45, s * 0.4); ctx.lineTo(s * 0.5, s * 0.75);
    ctx.stroke();
  }
  ctx.restore();
}

function drawProjectile(ctx, pr) {
  // scia
  ctx.strokeStyle = 'rgba(120,120,130,0.3)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  for (let i = 0; i < pr.trail.length; i++) {
    const t = pr.trail[i];
    if (i === 0) ctx.moveTo(t.x, t.y); else ctx.lineTo(t.x, t.y);
  }
  ctx.stroke();
  const p = pr.p;
  if (pr.kind === 'rock') {
    ctx.fillStyle = pr.color;
    ctx.beginPath();
    ctx.moveTo(p.x - 7, p.y - 2);
    ctx.lineTo(p.x - 3, p.y - 7);
    ctx.lineTo(p.x + 4, p.y - 6);
    ctx.lineTo(p.x + 8, p.y + 1);
    ctx.lineTo(p.x + 3, p.y + 7);
    ctx.lineTo(p.x - 5, p.y + 5);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#55555c';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  } else {
    ctx.fillStyle = pr.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, 8, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#b07818';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(p.x, p.y, 8, 0.4, 2.4); ctx.stroke();
    ctx.beginPath(); ctx.arc(p.x, p.y, 8, 3.6, 5.6); ctx.stroke();
  }
}

function drawAim(ctx) {
  if (!App.aiming) return;
  const { sx, sy, cx, cy } = App.aiming;
  const dx = cx - sx, dy = cy - sy;
  const len = Math.hypot(dx, dy);
  if (len < 4) return;
  // linea tratteggiata
  ctx.strokeStyle = 'rgba(40,40,60,0.65)';
  ctx.lineWidth = 2.5;
  ctx.setLineDash([7, 6]);
  ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(cx, cy); ctx.stroke();
  ctx.setLineDash([]);
  // freccia
  const ang = Math.atan2(dy, dx);
  ctx.fillStyle = 'rgba(40,40,60,0.8)';
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx - 12 * Math.cos(ang - 0.4), cy - 12 * Math.sin(ang - 0.4));
  ctx.lineTo(cx - 12 * Math.cos(ang + 0.4), cy - 12 * Math.sin(ang + 0.4));
  ctx.closePath(); ctx.fill();
  //trajectory prevista (balistica, senza collisioni)
  const sp = Math.min(len * 3.2, 1500);
  const vx = dx / len * sp, vy = dy / len * sp;
  ctx.fillStyle = 'rgba(40,40,60,0.4)';
  for (let i = 1; i <= 14; i++) {
    const t = i * 0.07;
    const x = sx + vx * t;
    const y = sy + vy * t + 0.5 * PHYS.GRAVITY * t * t;
    if (y > App.world.groundY) break;
    ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2); ctx.fill();
  }
}

function drawGrab(ctx) {
  if (!App.grabbed) return;
  const p = App.grabbed.p;
  ctx.strokeStyle = 'rgba(255,255,255,0.7)';
  ctx.lineWidth = 2;
  ctx.setLineDash([4, 4]);
  ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(App.mouse.x, App.mouse.y); ctx.stroke();
  ctx.setLineDash([]);
  ctx.beginPath(); ctx.arc(p.x, p.y, 10, 0, Math.PI * 2); ctx.stroke();
}

/* --- avvio --- */
window.addEventListener('DOMContentLoaded', init);