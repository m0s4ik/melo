'use strict';
/* ============================================================
 * tree.js — Struttura del melo
 * - Nodi (particelle) per tronco, rami e rametti
 * - Vincoli rigidi (lunghezza) + morbidi (flessione)
 * - Mele appese con gambi che si rompono sotto stress
 * - Foglielegate ai rami (reazione al moto + vento)
 * ============================================================ */

const TREE = {
  TRUNK_HEIGHT: 230,
  TRUNK_SEGMENTS: 7,
  TRUNK_MASS: 6,          // massa per segmento del tronco (inerzia)
  BRANCH_MASS: 1.6,
  TWIG_MASS: 0.5,
  APPLE_MASS: 0.45,
  STEM_LENGTH: 16,
  STEM_STIFFNESS: 0.55,   // elastico: la mela dondola come pendolo
  STEM_BREAK_STRAIN: 0.55, // allungamento relativo che rompe il picciolo
  STEM_SHOCK_LIMIT: 9,     // impulso accumulato prima del distacco
  STEM_SHOCK_SPEED: 3.5,   // velocità dell'ancora (px/substep) oltre la quale lo shock conta
  // Molle di forma (shape matching): K = ω² per tipo → freq naturale ~0.6–1.8 Hz.
  // Tengono il tronco in piedi: un'asta vincolata alla base è in equilibrio instabile.
  HOME_K: { trunk: 120, branch: 60, twig: 26 },
};

class TreeNode {
  constructor(x, y, mass, type) {
    this.p = null;              //Particle assegnata dal world
    this.type = type;           // 'trunk' | 'branch' | 'twig'
    this.thickness = 1;
    this.parent = null;
    this.children = [];
    this.leaves = [];           // offset fogli {dx,dy,r,shade,phase}
    this.apples = [];
    this.hx = 0; this.hy = 0;   // posizione di costruzione (molla di forma)
  }
}

class Apple {
  constructor(anchor, x, y) {
    this.anchor = anchor;
    this.p = null;
    this.stem = null;
    this.state = 'hanging';     // 'hanging' | 'falling' | 'resting'
    this.shock = 0;             // stress accumulato dal gambi
    this.r = 7 + Math.random() * 2.5;
    this.hue = 4 + Math.random() * 14;  // variazione di rosso
    this.spin = 0;
  }
}

class Tree {
  constructor(world, baseX, baseY) {
    this.world = world;
    this.baseX = baseX;
    this.baseY = baseY;
    this.nodes = [];
    this.branches = [];         // catene di nodi (per il disegno)
    this.apples = [];
    this.constraintsByNode = new Map();
    this.root = null;
    this.build();
    // Molle di forma: ogni nodo richiama la sua posizione di costruzione
    // (elasticità del legno) — senza questo il tronco si rovescia al primo frame.
    this.world.onSubstep = () => this.applyHome();
    this.settle();
  }

  /** Pre-assestamento: fa girare la fisica ~2s prima del primo frame,
   *  cosi il transiente di costruzione non shocka le mele (criterio T1). */
  settle() {
    for (let i = 0; i < 180; i++) this.world.step(1 / 60);
  }

  /** Molle di forma (shape matching): richiama ogni nodo alla posizione costruita.
   *  Chiamate a ogni substep da world.onSubstep (le forze si azzerano a ogni substep). */
  applyHome() {
    const K = TREE.HOME_K;
    for (const n of this.nodes) {
      const p = n.p;
      if (p.invMass === 0) continue;
      const k = K[n.type] || 30;
      p.fx += (n.hx - p.x) * k * p.mass;
      p.fy += (n.hy - p.y) * k * p.mass;
    }
  }

  addNode(x, y, mass, type, pinned = false) {
    const n = new TreeNode(x, y, mass, type);
    n.p = this.world.addParticle(x, y, mass, pinned);
    n.p.treeNode = n;
    n.hx = x; n.hy = y;
    n.p.radius = type === 'trunk' ? 7 : type === 'branch' ? 4 : 2.5;
    // il vento spinge di più le extremities leggere
    n.p.windFactor = type === 'trunk' ? 0.25 : type === 'branch' ? 0.8 : 1.5;
    this.nodes.push(n);
    this.constraintsByNode.set(n, []);
    return n;
  }

  connect(a, b, stiffness = 1, bend = false, rest = null) {
    const c = this.world.addConstraint(a.p, b.p, rest, stiffness, bend);
    c.treeA = a; c.treeB = b;
    this.constraintsByNode.get(a).push(c);
    this.constraintsByNode.get(b).push(c);
    return c;
  }

  build() {
    const segLen = TREE.TRUNK_HEIGHT / TREE.TRUNK_SEGMENTS;
    // --- Tronco: catena di nodi, base incollata al terreno ---
    let prev = this.addNode(this.baseX, this.baseY, TREE.TRUNK_MASS * 2, 'trunk', true);
    prev.thickness = 26;
    this.root = prev;
    const trunkNodes = [prev];
    for (let i = 1; i <= TREE.TRUNK_SEGMENTS; i++) {
      const t = i / TREE.TRUNK_SEGMENTS;
      const sway = (Math.random() - 0.5) * 6;
      const n = this.addNode(
        this.baseX + sway,
        this.baseY - segLen * i,
        TREE.TRUNK_MASS, 'trunk'
      );
      n.thickness = 26 * (1 - t * 0.55);
      n.parent = prev;
      prev.children.push(n);
      this.connect(prev, n, 1.0);                    // lunghezza (rigido)
      if (prev.parent) this.connect(prev.parent, n, 0.5, true); // flessione
      trunkNodes.push(n);
      prev = n;
    }
    this.branches.push({ nodes: trunkNodes, kind: 'trunk' });

    // --- Rami principali sul tronco ---
    const branchHeights = [3, 4, 5, 6, 7]; // indici dei nodi tronco da cui parte un ramo
    let side = 1;
    for (const hi of branchHeights) {
      const node = trunkNodes[Math.min(hi, trunkNodes.length - 1)];
      const hFrac = hi / TREE.TRUNK_SEGMENTS;         // più in alto = più corto
      const len = 120 * (1.15 - hFrac * 0.75) * (0.85 + Math.random() * 0.3);
      const angle = -Math.PI / 2 + side * (0.7 + Math.random() * 0.5); // verso l'alto e lateralmente
      this.growBranch(node, angle, len, 9 * (1 - hFrac * 0.4), 0);
      side *= -1;
    }
    // ramo in cima (apicale)
    this.growBranch(trunkNodes[trunkNodes.length - 1], -Math.PI / 2 + (Math.random() - 0.5) * 0.3, 70, 6, 0);

    // --- Mele e foglie sui rametti ---
    this.decorate();
  }

  /** Crescita ricorsiva di un ramo: catena di segmenti + rametti figli */
  growBranch(startNode, angle, length, thickness, depth) {
    const segs = Math.max(3, Math.round(length / 26));
    const chain = [startNode];
    let prev = startNode;
    const dx = Math.cos(angle) * (length / segs);
    const dy = Math.sin(angle) * (length / segs);
    for (let i = 1; i <= segs; i++) {
      const t = i / segs;
      // curvatura: i rami tendono a salire poi ad arcuarsi verso il basso
      const curve = Math.sin(t * Math.PI) * 0.25 - t * t * 0.35;
      const a = angle + curve * (angle > -Math.PI / 2 ? 1 : -1) * 0.6;
      const n = this.addNode(
        prev.p.x + Math.cos(a) * (length / segs),
        prev.p.y + Math.sin(a) * (length / segs),
        depth === 0 ? TREE.BRANCH_MASS : TREE.TWIG_MASS,
        depth < 2 ? 'branch' : 'twig'
      );
      n.thickness = Math.max(1.5, thickness * (1 - t * 0.75));
      n.parent = prev;
      prev.children.push(n);
      this.connect(prev, n, 0.95);
      if (prev.parent) this.connect(prev.parent, n, 0.35, true); // resistenza a piegarsi
      chain.push(n);
      prev = n;

      // rametti secondari
      if (depth < 2 && i >= 2 && i < segs && Math.random() < 0.7) {
        const subAngle = a + (Math.random() < 0.5 ? 1 : -1) * (0.5 + Math.random() * 0.6);
        this.growBranch(n, subAngle, length * (0.45 + Math.random() * 0.2), thickness * 0.5, depth + 1);
      }
    }
    this.branches.push({ nodes: chain, kind: depth === 0 ? 'branch' : 'twig' });
  }

  /** Appende foglie sui rametti e mele sui rami fertili */
  decorate() {
    for (const n of this.nodes) {
      if (n.type === 'twig') {
        // ciuffo di foglie
        const count = 4 + Math.floor(Math.random() * 4);
        for (let i = 0; i < count; i++) {
          n.leaves.push({
            dx: (Math.random() - 0.5) * 26,
            dy: (Math.random() - 0.5) * 22 - 4,
            r: 5 + Math.random() * 6,
            shade: Math.random(),
            phase: Math.random() * Math.PI * 2,
          });
        }
      }
      // mele: sui rametti e sui rami esterni
      if ((n.type === 'twig' && Math.random() < 0.65) ||
          (n.type === 'branch' && Math.random() < 0.28)) {
        if (n.apples.length < 2 && Math.random() < 0.75) {
          this.attachApple(n);
        }
      }
    }
  }

  attachApple(node) {
    const apple = new Apple(node, node.p.x, node.p.y);
    apple.p = this.world.addParticle(
      node.p.x + (Math.random() - 0.5) * 3,
      node.p.y + TREE.STEM_LENGTH,
      TREE.APPLE_MASS
    );
    apple.p.radius = apple.r;
    apple.p.treeApple = apple;              // per le collisioni dei proiettili
    apple.stem = this.world.addConstraint(
      apple.p, node.p,
      TREE.STEM_LENGTH, TREE.STEM_STIFFNESS
    );
    apple.stem.apple = apple;
    this.apples.push(apple);
    node.apples.push(apple);
    return apple;
  }

  /* ---------- Dinamica delle mele ---------- */

  updateApples(dt) {
    for (const apple of this.apples) {
      if (apple.state === 'hanging') {
        const stem = apple.stem;
        if (stem.broken) { this.dropApple(apple); continue; }
        // Stress: allungamento del picciolo + urti trasmessi dall'ancora
        const anchor = apple.anchor.p;
        const stretch = Math.hypot(apple.p.x - anchor.x, apple.p.y - anchor.y);
        const strainRatio = (stretch - stem.rest) / stem.rest;
        if (strainRatio > TREE.STEM_BREAK_STRAIN) {
          stem.broken = true; this.dropApple(apple); continue;
        }
        // La velocità dell'ancora (urto/scossa) stressa il gambo:
        // conta solo oltre una soglia — un'oscillazione normale non basta
        const anchorSpeed = anchor.speed;
        if (anchorSpeed > TREE.STEM_SHOCK_SPEED) {
          apple.shock += (anchorSpeed - TREE.STEM_SHOCK_SPEED) * dt * 30;
        }
        apple.shock *= 0.985; // rilassamento graduale
        if (apple.shock > TREE.STEM_SHOCK_LIMIT) {
          stem.broken = true; this.dropApple(apple);
        }
      } else if (apple.state === 'falling') {
        apple.spin += apple.p.vx * 0.05;
        this.collideAppleWithBranches(apple);
        // appoggio a terra → riposo
        if (apple.p.y >= this.world.groundY - apple.r - 1 && Math.abs(apple.p.vy) < 0.8) {
          apple.state = 'resting';
        }
      }
    }
  }

  /** Le mele in caduta urtano i rami: rimbalzo + possibile distacco di altre mele */
  collideAppleWithBranches(apple) {
    const p = apple.p;
    for (const n of this.nodes) {
      if (n === apple.anchor) continue;
      const dx = p.x - n.p.x, dy = p.y - n.p.y;
      const rr = apple.r + n.thickness / 2;
      const d2 = dx * dx + dy * dy;
      if (d2 < rr * rr && d2 > 0.01) {
        const d = Math.sqrt(d2);
        const nx = dx / d, ny = dy / d;
        // velocità reale PRIMA della separazione (la correzione di posizione
        // non deve creare velocità spurie: in Verlet lo farebbe)
        const vx = p.x - p.ox, vy = p.y - p.oy;
        // separazione: sposta x e ox dello stesso delta → velocità preservata
        const px0 = p.x, py0 = p.y;
        p.x = n.p.x + nx * rr;
        p.y = n.p.y + ny * rr;
        p.ox += p.x - px0;
        p.oy += p.y - py0;
        // rifletti solo la componente normale, solo se ci si sta avvicinando
        const vn = vx * nx + vy * ny;
        if (vn < 0) {
          const j = -(1 + PHYS.RESTITUTION) * vn;
          p.ox = p.x - (vx + j * nx);
          p.oy = p.y - (vy + j * ny);
        }
        // trasferimento di una parte della quantità di moto al ramo
        n.p.applyImpulse(-vx * p.mass * 0.4, -vy * p.mass * 0.4);
        // stress solo se l'urto è energico: un contatto delicato non deve staccare mele
        const relSpeed = Math.hypot(p.vx - n.p.vx, p.vy - n.p.vy);
        if (relSpeed > 2.5) this.stressApplesNear(n, 30, relSpeed * 0.6);
        break;
      }
    }
  }

  dropApple(apple) {
    apple.state = 'falling';
    apple.stem.broken = true;
    if (this.onAppleDetached) this.onAppleDetached(apple);
  }

  /** Impulso diretto su una mela (es. colpita da un proiettile) */
  shockApple(apple, ix, iy, amount = 4) {
    if (apple.state !== 'hanging') return;
    apple.p.applyImpulse(ix, iy);
    apple.shock += amount;
    if (apple.shock > TREE.STEM_SHOCK_LIMIT) {
      apple.stem.broken = true;
      this.dropApple(apple);
    }
  }

  stressApplesNear(node, radius, amount) {
    for (const n of this.nodes) {
      const d = Math.hypot(n.p.x - node.p.x, n.p.y - node.p.y);
      if (d < radius) {
        for (const apple of n.apples) {
          if (apple.state === 'hanging') apple.shock += amount * (1 - d / radius);
        }
      }
    }
  }

  hangingApples() {
    return this.apples.filter(a => a.state === 'hanging').length;
  }

  reset() {
    // Rimuove dal mondo particelle e vincoli dell'albero (animali e proiettili restano)
    this.world.particles = this.world.particles.filter(p => !p.treeNode && !p.treeApple);
    this.world.constraints = this.world.constraints.filter(c => !c.treeA && !c.treeB && !c.apple);
    this.nodes = [];
    this.branches = [];
    this.apples = [];
    this.constraintsByNode = new Map();
    this.root = null;
    this.build();   // include decorate()
    this.settle();
  }
}