/* Harness headless della fisica del melo.
 * Replica ESATTAMENTE il loop di main.js (App.update):
 *   dt = 1/60 (frame rAF) → world.step(dt) esegue SUBSTEPS=2 substep da 1/120
 *   ordine per frame: scuotimento → animali → world.step → tree.updateApples → proiettili
 * NB: `new Tree(...)` costruisce E decora già da sé: qui NON chiamare build()/decorate().
 */
global.window = { addEventListener() {} };
const fs = require('fs');
const vm = require('vm');
const ctx = vm.createContext({ window: global.window, console, Math, performance });
vm.runInContext(fs.readFileSync('js/physics.js', 'utf8'), ctx);
vm.runInContext(fs.readFileSync('js/tree.js', 'utf8'), ctx);
vm.runInContext(fs.readFileSync('js/actors.js', 'utf8'), ctx);

vm.runInContext(`
const DT = 1 / 60; // frame time, come nel browser

function makeWorld() {
  const w = new World(1200, 700);
  w.groundY = w.height - 60;
  const t = new Tree(w, 600, w.groundY); // costruttore: build() + decorate()
  return { w, t, animals: [], projectiles: [], shake: { active: false, t: 0, phase: 0 }, time: 0 };
}

function triggerShake(S) { S.shake.active = true; S.shake.t = 0.9; S.shake.phase = 0; }

/* un frame, ordine identico a main.js */
function stepFrame(S) {
  const { w, t } = S;
  S.time += DT;

  // 1) scuotimento (main.js: una volta per frame, prima di world.step)
  if (S.shake.active) {
    S.shake.t -= DT;
    S.shake.phase += DT * Math.PI * 2 * 9.5; // ~9.5 Hz
    if (S.shake.t <= 0) S.shake.active = false;
    const amp = 650; // px/s
    for (const p of w.particles) {
      if (p.invMass === 0 || !p.treeNode) continue;
      const hFrac = Math.min(1, Math.max(0.1, (w.groundY - p.y) / 300));
      const dv = Math.sin(S.shake.phase) * amp * hFrac;
      p.applyImpulse(dv * p.mass / 120, 0);
    }
  }

  // 2) animali (+ rimozione 'gone', come main.js)
  for (const a of S.animals) a.update(DT);
  for (let i = S.animals.length - 1; i >= 0; i--) {
    if (S.animals[i].state === 'gone') S.animals.splice(i, 1);
  }

  // 3) fisica
  w.step(DT);

  // 4) mele
  t.updateApples(DT);

  // 5) proiettili (update → boolean; cleanup se morto)
  for (let i = S.projectiles.length - 1; i >= 0; i--) {
    const alive = S.projectiles[i].update(DT, t);
    if (!alive) S.projectiles.splice(i, 1);
  }
}

function stepWorld(S, seconds) {
  const n = Math.round(seconds / DT);
  for (let i = 0; i < n; i++) stepFrame(S);
}

function nanCount(S) {
  let bad = 0;
  const chk = (v) => { if (!Number.isFinite(v)) bad++; };
  for (const p of S.w.particles) { chk(p.x); chk(p.y); chk(p.ox); chk(p.oy); }
  for (const c of S.w.constraints) chk(c.rest);
  for (const a of S.t.apples) { chk(a.p.x); chk(a.p.y); chk(a.shock); }
  for (const a of S.animals) { chk(a.x); chk(a.y); if (a.p) { chk(a.p.x); chk(a.p.y); } }
  for (const p of S.projectiles) { chk(p.p.x); chk(p.p.y); }
  return bad;
}
function maxNodeSpeed(S) {
  let m = 0;
  for (const p of S.w.particles) if (p.treeNode && p.invMass > 0) m = Math.max(m, p.speed);
  return m;
}
function stateCode(a) { return a.state === 'flying' ? 'f' : a.state === 'perched' ? 'p' : a.state === 'falling' ? 'F' : a.state === 'ground' ? 'g' : 'x'; }

/* ---- dimensionamento albero (un solo Tree per world) ---- */
{
  const S = makeWorld();
  console.log('albero tipo — nodi ' + S.t.nodes.length + ' rametti ' + S.t.branches.filter(b => b.kind === 'twig').length +
    ' mele ' + S.t.apples.length);
}

/* ---- TEST 1: quiete 4s (nessuna mela deve cadere) ---- */
{
  const S = makeWorld();
  const n0 = S.t.hangingApples();
  let fallen = 0; S.t.onAppleDetached = () => fallen++;
  stepWorld(S, 4);
  console.log('T1 quiete 4s — appese ' + n0 + ' -> ' + S.t.hangingApples() + ' | cadute ' + fallen +
    ' | NaN ' + nanCount(S) + ' | maxSpeed ' + maxNodeSpeed(S).toFixed(2));
}

/* ---- TEST 2: scuotimento 0.9s + assestamento 3s ---- */
{
  const S = makeWorld();
  const n0 = S.t.hangingApples();
  let fallen = 0; S.t.onAppleDetached = () => fallen++;
  triggerShake(S);
  let maxDurante = 0;
  for (let i = 0; i < Math.round(0.9 / DT); i++) { stepFrame(S); maxDurante = Math.max(maxDurante, maxNodeSpeed(S)); }
  stepWorld(S, 3);
  console.log('T2 scuotimento — appese ' + n0 + ' -> ' + S.t.hangingApples() + ' | cadute ' + fallen +
    ' | maxSpeed durante ' + maxDurante.toFixed(2) + ' | dopo ' + maxNodeSpeed(S).toFixed(2) + ' | NaN ' + nanCount(S));
}

/* ---- TEST 3: uccello 14s (vola → si posa → cammina → salta) ---- */
{
  const S = makeWorld();
  const bird = new Animal('uccello', S.t, S.w);
  S.animals.push(bird);
  let maxLoad = 0; const stati = []; let secondiPosato = 0;
  for (let i = 0; i < Math.round(14 / DT); i++) {
    stepFrame(S);
    maxLoad = Math.max(maxLoad, bird.load);
    if (bird.state === 'perched') secondiPosato += DT;
    if (i % 120 === 0) stati.push(stateCode(bird));
  }
  console.log('T3 uccello — load max ' + maxLoad.toFixed(2) + ' | stati ' + stati.join('') + ' -> ' + bird.state +
    ' | posato ' + secondiPosato.toFixed(1) + 's | appese ' + S.t.hangingApples() + '/' + S.t.apples.length + ' | NaN ' + nanCount(S));
}

/* ---- TEST 4: gatto 30s (peso 2.6 → deve stressare/staccare mele) ---- */
{
  const S = makeWorld();
  const cat = new Animal('gatto', S.t, S.w);
  S.animals.push(cat);
  const n0 = S.t.hangingApples();
  let fallen = 0; S.t.onAppleDetached = () => fallen++;
  let maxLoad = 0; const stati = [];
  for (let i = 0; i < Math.round(30 / DT); i++) {
    stepFrame(S);
    maxLoad = Math.max(maxLoad, cat.load);
    if (i % 120 === 0) stati.push(stateCode(cat));
  }
  console.log('T4 gatto — stati ' + stati.join('') + ' -> ' + cat.state + ' | load max ' + maxLoad.toFixed(2) +
    ' | appese ' + n0 + ' -> ' + S.t.hangingApples() + ' (cadute ' + fallen + ') | NaN ' + nanCount(S));
}

/* ---- TEST 5: scoiattolo 24s ---- */
{
  const S = makeWorld();
  const sq = new Animal('scoiattolo', S.t, S.w);
  S.animals.push(sq);
  let secondiPosato = 0; const stati = [];
  for (let i = 0; i < Math.round(24 / DT); i++) {
    stepFrame(S);
    if (sq.state === 'perched') secondiPosato += DT;
    if (i % 120 === 0) stati.push(stateCode(sq));
  }
  console.log('T5 scoiattolo — stati ' + stati.join('') + ' -> ' + sq.state + ' | posato ' + secondiPosato.toFixed(1) +
    's | appese ' + S.t.hangingApples() + '/' + S.t.apples.length + ' | NaN ' + nanCount(S));
}

/* ---- TEST 6: proiettile verso la chioma ---- */
{
  const S = makeWorld();
  const n0 = S.t.hangingApples();
  let fallen = 0; S.t.onAppleDetached = () => fallen++;
  S.projectiles.push(new Projectile(150, 300, 1400, -150, S.w));
  let maxSpeed = 0, framesVita = 0;
  for (let i = 0; i < Math.round(6 / DT); i++) {
    stepFrame(S);
    if (S.projectiles.length) {
      const pr = S.projectiles[0];
      maxSpeed = Math.max(maxSpeed, Math.hypot(pr.p.vx, pr.p.vy));
      framesVita = i;
    }
  }
  console.log('T6 proiettile — vivo ' + framesVita + ' frame | appese ' + n0 + ' -> ' + S.t.hangingApples() +
    ' (cadute ' + fallen + ') | maxSpeed ' + maxSpeed.toFixed(1) + ' px/substep | NaN ' + nanCount(S));
}

/* ---- TEST 7: caos — gatto + 3 scuotimenti + vento ---- */
{
  const S = makeWorld();
  const cat = new Animal('gatto', S.t, S.w);
  S.animals.push(cat);
  const n0 = S.t.hangingApples();
  let fallen = 0; S.t.onAppleDetached = () => fallen++;
  const shakeAt = [2, 6, 10, 14];
  for (let i = 0; i < Math.round(20 / DT); i++) {
    // vento come main.js
    S.w.wind.x = 45 * Math.sin(S.time * 0.35) + 25 * Math.sin(S.time * 1.7 + 2);
    if (shakeAt.some(ts => S.time >= ts && S.time < ts + DT)) triggerShake(S);
    stepFrame(S);
  }
  console.log('T7 caos — gatto ' + cat.state + ' | appese ' + n0 + ' -> ' + S.t.hangingApples() + ' (cadute ' + fallen +
    ') | maxSpeed ' + maxNodeSpeed(S).toFixed(2) + ' | NaN ' + nanCount(S));
}
`, ctx);