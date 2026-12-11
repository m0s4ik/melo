'use strict';
/* ============================================================
 * physics.js — Motore fisico basato su integrazione di Verlet
 * - Particelle con massa, inerzia e smorzamento
 * - Vincoli di distanza (elasticità) con solve iterativo
 * - Vincoli "morbidi" per la resistenza alla flessione
 * - Gravità, vento, urti (impulsi), collisione con il suolo
 * ============================================================ */

const PHYS = {
  GRAVITY: 1500,        // px/s^2
  DAMPING: 0.988,       // smorzamento viscoso (inerzia)
  ITERATIONS: 7,        // iterazioni del solve dei vincoli
  SUBSTEPS: 2,          // sottostep per frame (stabilità)
  FRICTION: 0.6,        // attrito orizzontale a terra
  RESTITUTION: 0.35,    // elasticità negli urti con il suolo
};

class Particle {
  constructor(x, y, mass = 1, pinned = false) {
    this.x = x; this.y = y;
    this.ox = x; this.oy = y;   // posizione precedente (memorizza la velocità)
    this.fx = 0; this.fy = 0;   // forza accumulata
    this.mass = mass;
    this.pinned = pinned;
    this.invMass = pinned ? 0 : 1 / mass;
    this.radius = 3;
    this.gravityScale = 1;      // moltiplicatore gravità locale (es. foglie leggere)
  }
  applyForce(fx, fy) { this.fx += fx; this.fy += fy; }
  /* Impulso istantaneo: agisce sulla velocità (Δpos tra frame) */
  applyImpulse(ix, iy) {
    if (this.invMass === 0) return;
    this.ox -= ix * this.invMass;
    this.oy -= iy * this.invMass;
  }
  get vx() { return this.x - this.ox; }
  get vy() { return this.y - this.oy; }
  get speed() { return Math.hypot(this.vx, this.vy); }
}

class Constraint {
  /**
   * @param a, b        particelle collegate
   * @param rest        lunghezza a riposo (default: distanza attuale)
   * @param stiffness   0..1 (1 = rigido)
   * @param bend        se true è un vincolo di "flessione" (più morbido)
   */
  constructor(a, b, rest = null, stiffness = 1, bend = false) {
    this.a = a; this.b = b;
    this.rest = rest !== null ? rest : Math.hypot(b.x - a.x, b.y - a.y);
    this.stiffness = stiffness;
    this.bend = bend;
    this.broken = false;
    this.strain = 0;          // deformazione normalizzata (0..1+)
    this.force = 0;           // tensione stimata nel vincolo
  }
  solve() {
    if (this.broken) return;
    const a = this.a, b = this.b;
    const dx = b.x - a.x, dy = b.y - a.y;
    let dist = Math.hypot(dx, dy);
    if (dist < 1e-6) dist = 1e-6;
    const diff = (dist - this.rest) / dist;
    const totalInv = a.invMass + b.invMass;
    if (totalInv === 0) return;
    // Fattore di rigidezza: i vincoli di flessione sono più cedevoli
    const k = this.bend ? this.stiffness * 0.35 : this.stiffness;
    const cx = dx * diff * k;
    const cy = dy * diff * k;
    const ra = a.invMass / totalInv;
    const rb = b.invMass / totalInv;
    if (!a.pinned) { a.x += cx * ra; a.y += cy * ra; }
    if (!b.pinned) { b.x -= cx * rb; b.y -= cy * rb; }
    // Metriche per propagazione del carico / rottura
    this.strain = Math.abs(dist - this.rest) / this.rest;
    this.force = Math.abs(dist - this.rest) * totalInv; // tensione approssimata
  }
}

class World {
  constructor(width, height) {
    this.particles = [];
    this.constraints = [];
    this.width = width;
    this.height = height;
    this.groundY = height - 60;
    this.wind = { x: 0, gust: 0 };   // vento globale (px/s^2 applicato come forza/massa)
    this.time = 0;
    this.sustained = [];             // forze continue {p, fx, fy} riapplicate a ogni substep
    this.onSubstep = null;           // callback(h) a ogni substep (es. molle di forma dell'albero)
    this.onConstraintBreak = null;  // callback (constraint) => void
  }

  addSustainedForce(p, fx, fy) { this.sustained.push({ p, fx, fy }); }
  clearSustained() { this.sustained.length = 0; }

  addParticle(x, y, mass, pinned) {
    const p = new Particle(x, y, mass, pinned);
    this.particles.push(p);
    return p;
  }
  addConstraint(a, b, rest, stiffness, bend) {
    const c = new Constraint(a, b, rest, stiffness, bend);
    this.constraints.push(c);
    return c;
  }

  step(dt) {
    const sub = PHYS.SUBSTEPS;
    const h = dt / sub;
    for (let s = 0; s < sub; s++) this.substep(h);
    this.time += dt;
  }

  substep(h) {
    if (this.onSubstep) this.onSubstep(h);   // es. molle di forma: force ri-calcolate ogni substep
    const g = PHYS.GRAVITY;
    const windX = this.wind.x + this.wind.gust;
    // --- 1) Integrazione di Verlet ---
    for (const p of this.particles) {
      if (p.invMass === 0) { p.fx = 0; p.fy = 0; continue; }
      p.fx += windX * p.mass * (p.windFactor !== undefined ? p.windFactor : 1);
      p.fy += g * p.mass * p.gravityScale;
      for (const s of this.sustained) { s.p.fx += s.fx; s.p.fy += s.fy; }
      const vx = (p.x - p.ox) * PHYS.DAMPING;
      const vy = (p.y - p.oy) * PHYS.DAMPING;
      p.ox = p.x; p.oy = p.y;
      p.x += vx + p.fx * p.invMass * h * h;
      p.y += vy + p.fy * p.invMass * h * h;
      p.fx = 0; p.fy = 0;
    }
    // --- 2) Solve iterativo dei vincoli (propagazione delle forze) ---
    for (let i = 0; i < PHYS.ITERATIONS; i++) {
      for (const c of this.constraints) c.solve();
      this.collideGround();
      this.collideBounds();
    }
  }

  collideGround() {
    for (const p of this.particles) {
      if (p.invMass === 0) continue;
      const floor = this.groundY - p.radius;
      if (p.y > floor) {
        const vy = p.y - p.oy;
        p.y = floor;
        // rimbalzo verticale + attrito orizzontale
        p.oy = p.y + vy * PHYS.RESTITUTION;
        p.ox = p.x - (p.x - p.ox) * (1 - PHYS.FRICTION);
      }
    }
  }

  collideBounds() {
    for (const p of this.particles) {
      if (p.invMass === 0) continue;
      // la velocità va letta PRIMA di correggere la posizione (regola Verlet)
      if (p.x < p.radius) { const vx = p.x - p.ox; p.x = p.radius; p.ox = p.x + vx * 0.3; }
      if (p.x > this.width - p.radius) { const vx = p.x - p.ox; p.x = this.width - p.radius; p.ox = p.x + vx * 0.3; }
      if (p.y < p.radius) { p.y = p.radius; p.oy = p.y; }
    }
  }

  /** Applicazione di un impulso a tutte le particelle (es. scossa) */
  shakeImpulse(ix, iy, scaleFn) {
    for (const p of this.particles) {
      if (p.invMass === 0) continue;
      const s = scaleFn ? scaleFn(p) : 1;
      p.applyImpulse(ix * s, iy * s);
    }
  }
}