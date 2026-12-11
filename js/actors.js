'use strict';
/* ============================================================
 * actors.js — Animali e proiettili
 * Animal: voletta, si posa su un ramo, cammina lungo i rami
 *         trasferendo il proprio peso (carico) e jostlando le mele.
 * Projectile: oggetto lanciato dall'utente; urta rami/mele
 *             trasferendo quantità di moto (impulsi) e rimbalzando.
 * ============================================================ */

const ANIMAL_TYPES = {
  uccello:  { mass: 0.35, speed: 2.2, jumpChance: 0.0007, label: 'Uccello',  emoji: '🐦', size: 7,  color: '#4a90d9' },
  scoiattolo:{ mass: 0.9, speed: 1.8, jumpChance: 0.0003, label: 'Scoiattolo', emoji: '🐿️', size: 9,  color: '#c07840' },
  gatto:    { mass: 2.6, speed: 2.2, jumpChance: 0.0003, label: 'Gatto',    emoji: '🐈', size: 13, color: '#888890' },
};

class Animal {
  /**
   * @param type  chiave di ANIMAL_TYPES
   * @param tree  albero su cui posarsi
   * @param world world per particelle di caduta
   */
  constructor(type, tree, world) {
    this.type = type;
    this.cfg = ANIMAL_TYPES[type];
    this.tree = tree;
    this.world = world;
    this.state = 'flying';
    // punto di ingresso dallo schermo
    const fromLeft = Math.random() < 0.5;
    this.x = fromLeft ? -30 : world.width + 30;
    this.y = 60 + Math.random() * 120;
    this.vx = (fromLeft ? 1 : -1) * (3 + Math.random() * 2);
    this.vy = 0;
    this.node = null;          // nodo su cui è posato
    this.targetNode = null;
    this.walkTimer = 0;
    this.wingPhase = Math.random() * Math.PI * 2;
    this.facing = 1;
    this.p = null;             // particella fisica quando cade
    this.grounded = false;
    this.life = 0;
    this.settle = 0;           // grace period dopo l'atterraggio (niente spavento immediato)
    // sceglie un ramo bersaglio (rametto con mele preferenzialmente)
    const candidates = tree.nodes.filter(n => n.type === 'twig' || n.type === 'branch');
    this.targetNode = candidates[Math.floor(Math.random() * candidates.length)];
  }

  update(dt) {
    this.life += dt;
    this.wingPhase += dt * (this.state === 'flying' ? 22 : 6);

    if (this.state === 'flying') {
      // movimento verso il nodo bersaglio con un'arcata da volo
      const t = this.targetNode.p;
      const dx = t.x - this.x, dy = t.y - 14 - this.y;
      const dist = Math.hypot(dx, dy);
      const sp = this.cfg.speed * 60 * dt;
      this.x += (dx / (dist || 1)) * sp;
      this.y += (dy / (dist || 1)) * sp - Math.sin(this.life * 6) * 0.6;
      this.facing = dx >= 0 ? 1 : -1;
      if (dist < 12) this.land();
      if (this.life > 30) this.state = 'gone';
      return;
    }

    if (this.state === 'perched') {
      const n = this.node;
      if (!n) { this.state = 'gone'; return; }
      // segue il nodo (si muove con il ramo) e gli applica il proprio peso
      this.x = n.p.x;
      this.y = n.p.y - n.thickness / 2 - this.cfg.size / 2;
      n.p.applyForce(0, this.cfg.mass * PHYS.GRAVITY * 1.2);
      // jostling: il movimento del ramo stressa le mele vicine
      if (n.p.speed > 3) this.tree.stressApplesNear(n, 40, n.p.speed * 0.15);

      // cammina lungo i rami
      this.walkTimer -= dt;
      if (this.walkTimer <= 0) {
        this.walkTimer = 1.5 + Math.random() * 3;
        const options = [...n.children, ...(n.parent ? [n.parent] : [])];
        if (options.length && Math.random() < 0.8) {
          const next = options[Math.floor(Math.random() * options.length)];
          // spostarsi stressa i gambi delle mele sul ramo
          this.tree.stressApplesNear(n, 30, this.cfg.mass * 2.0);
          this.node = next;
          this.facing = next.p.x > n.p.x ? 1 : -1;
        }
      }
      // può saltare via: solo dopo il grace period (niente partenze immediate dall'atterraggio)
      if (this.settle > 0) this.settle -= dt;
      else if (n.p.speed > 5 && Math.random() < 0.01) this.jumpOff(); // spaventata
      else if (Math.random() < this.cfg.jumpChance) this.jumpOff();
      return;
    }

    if (this.state === 'falling') {
      // particella libera: gravità + urto a terra
      const p = this.p;
      this.x = p.x; this.y = p.y;
      this.facing = p.vx >= 0 ? 1 : -1;
      if (p.y >= this.world.groundY - this.cfg.size / 2) {
        this.grounded = true;
        this.state = 'ground';
      }
      if (this.life > 20) this.state = 'gone';
    }

    if (this.state === 'ground') {
      if (this.life > 16) this.state = 'gone';
    }
  }

  land() {
    this.state = 'perched';
    this.node = this.targetNode;
    this.settle = 1.2;
    // l'atterraggio è uno urto: applica un impulso al ramo e stressa le mele
    const n = this.node;
    n.p.applyImpulse(this.facing * this.cfg.mass * 4, this.cfg.mass * 5);
    this.tree.stressApplesNear(n, 45, this.cfg.mass * 4);
    this.walkTimer = 1 + Math.random() * 2;
  }

  jumpOff() {
    const n = this.node;
    this.state = 'falling';
    this.p = this.world.addParticle(this.x, this.y, this.cfg.mass);
    this.p.radius = this.cfg.size / 2;
    this.p.applyImpulse((Math.random() < 0.5 ? -1 : 1) * this.cfg.mass * 3.5, -this.cfg.mass * 4.5);
    this.node = null;
  }

  get load() { return this.state === 'perched' ? this.cfg.mass : 0; }

  /** Rimuove la particella fisica dal mondo (quando l'animale spareisce) */
  cleanup() {
    if (this.p) {
      const i = this.world.particles.indexOf(this.p);
      if (i >= 0) this.world.particles.splice(i, 1);
      this.p = null;
    }
  }
}

/* ------------------------------------------------------------ */

class Projectile {
  constructor(x, y, vx, vy, world) {
    this.p = world.addParticle(x, y, 1.2);
    this.p.radius = 8;
    // vx, vy in px/s → impulso = Δvelocità per substep (dt_sub = 1/120 s)
    this.p.applyImpulse(vx * this.p.mass / 120, vy * this.p.mass / 120);
    this.world = world;
    this.age = 0;
    this.restTimer = 0;
    this.trail = [];
    this.kind = Math.random() < 0.5 ? 'rock' : 'ball';
    this.color = this.kind === 'rock' ? '#7a7a82' : '#e0a030';
  }

  update(dt, tree) {
    this.age += dt;
    const p = this.p;
    this.trail.push({ x: p.x, y: p.y });
    if (this.trail.length > 12) this.trail.shift();

    if (this.age > 8) return false; // rimuovi dopo 8s

    // --- collisione con i nodi dell'albero ---
    for (const n of tree.nodes) {
      const dx = p.x - n.p.x, dy = p.y - n.p.y;
      const rr = p.radius + n.thickness / 2 + 2;
      const d2 = dx * dx + dy * dy;
      if (d2 < rr * rr && d2 > 0.01) {
        const d = Math.sqrt(d2);
        const nx = dx / d, ny = dy / d;
        // quantità di moto trasferita al ramo (impulso)
        const relVx = p.vx, relVy = p.vy;
        const impact = Math.hypot(relVx, relVy) * p.mass;
        n.p.applyImpulse(relVx * p.mass * 0.65, relVy * p.mass * 0.65);
        // stress sulle mele vicine all'urto (impact è in px/substep × massa)
        tree.stressApplesNear(n, 35, impact * 0.75);
        // separa e fai rimbalzare il proiettile
        p.x = n.p.x + nx * rr;
        p.y = n.p.y + ny * rr;
        const dot = relVx * nx + relVy * ny;
        const rx = (relVx - 2 * dot * nx) * 0.45;
        const ry = (relVy - 2 * dot * ny) * 0.45;
        p.ox = p.x - rx;
        p.oy = p.y - ry;
        return true;
      }
    }

    // --- collisione diretta con le mele ---
    for (const apple of tree.apples) {
      if (apple.state !== 'hanging') continue;
      const dx = p.x - apple.p.x, dy = p.y - apple.p.y;
      const rr = p.radius + apple.r;
      if (dx * dx + dy * dy < rr * rr) {
        const hit = Math.min(12, Math.hypot(p.vx, p.vy) * p.mass * 1.4);
        tree.shockApple(apple, p.vx * p.mass * 0.25, p.vy * p.mass * 0.25, hit);
        p.ox = p.x + p.vx * 0.3;
        p.oy = p.y + p.vy * 0.3;
        return true;
      }
    }

    // --- riposo a terra ---
    if (p.y >= this.world.groundY - p.radius - 0.5 && Math.abs(p.vy) < 0.5) {
      this.restTimer += dt;
      if (this.restTimer > 1.5) return false;
    } else {
      this.restTimer = 0;
    }
    return true;
  }

  cleanup() {
    const i = this.world.particles.indexOf(this.p);
    if (i >= 0) this.world.particles.splice(i, 1);
  }
}