/*
 * Sudoku-Löser · Generator
 * Erzeugt zufällige, eindeutig lösbare Rätsel (klassisch und Varianten).
 * Wird für Beispiele, Tests und den „Zufallsrätsel“-Knopf benutzt.
 */
(function () {
'use strict';
const SE = globalThis.SudokuEngine;
const { compile, normalizeDef, State, bruteForce, shuffle } = SE;

function rng(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (arr, rnd) => arr[Math.floor(rnd() * arr.length)];

function withGivens(base, givens) {
  const d = Object.assign({}, normalizeDef(base));
  d.givens = Array.from(givens);
  return d;
}

/** Zufällige vollständige Lösung für die Regeln von `base` (ohne Vorgaben). */
function randomSolution(base, rnd, maxNodes = 300000) {
  const d = withGivens(base, new Array(normalizeDef(base).size ** 2).fill(0));
  const p = compile(d);
  const r = bruteForce(p, State.initial(p), 1, { random: rnd, maxNodes });
  return r.solution ? Array.from(r.solution) : null;
}

function countSolutions(def, limit = 2, maxNodes = 60000) {
  const p = compile(def);
  const st = State.initial(p);
  if (st.contradiction()) return { count: 0, aborted: false };
  return bruteForce(p, st, limit, { maxNodes });
}

/** Entfernt Vorgaben in zufälliger Reihenfolge, solange das Rätsel eindeutig bleibt. */
function minimize(def, rnd, opts = {}) {
  const N = def.size, n = N * N;
  const g = def.givens.slice();
  const order = shuffle([...Array(n).keys()].filter(c => g[c]), rnd);
  const keep = opts.keep || 0;
  for (const c of order) {
    if (g.filter(Boolean).length <= keep) break;
    const sym = opts.symmetric ? n - 1 - c : c;
    const old = g[c], old2 = g[sym];
    g[c] = 0; g[sym] = 0;
    const r = countSolutions(Object.assign({}, def, { givens: g }), 2, opts.maxNodes || 60000);
    if (r.aborted || r.count !== 1) { g[c] = old; g[sym] = old2; }
  }
  return Object.assign({}, def, { givens: g });
}

/* ---------- Hilfen für Gitter-Nachbarschaft ---------- */
const orth = (N, c) => {
  const r = (c / N) | 0, k = c % N, out = [];
  if (r > 0) out.push(c - N); if (r < N - 1) out.push(c + N);
  if (k > 0) out.push(c - 1); if (k < N - 1) out.push(c + 1);
  return out;
};
const king = (N, c) => {
  const r = (c / N) | 0, k = c % N, out = [];
  for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
    if (!dr && !dc) continue;
    const r2 = r + dr, c2 = k + dc;
    if (r2 >= 0 && r2 < N && c2 >= 0 && c2 < N) out.push(r2 * N + c2);
  }
  return out;
};

/** Zufällige Killer-Käfige passend zu einer Lösung (keine Wiederholung im Käfig). */
function randomCages(N, sol, rnd, opts = {}) {
  const n = N * N, minS = opts.minSize || 2, maxS = opts.maxSize || 4;
  const cageOf = new Int16Array(n).fill(-1);
  const cages = [];
  for (const start of shuffle([...Array(n).keys()], rnd)) {
    if (cageOf[start] >= 0) continue;
    const target = minS + Math.floor(rnd() * (maxS - minS + 1));
    const cells = [start];
    cageOf[start] = cages.length;
    let used = 1 << sol[start];
    while (cells.length < target) {
      const front = [];
      for (const c of cells) for (const q of orth(N, c)) if (cageOf[q] < 0 && !(used & (1 << sol[q]))) front.push(q);
      if (!front.length) break;
      const q = pick(front, rnd);
      cells.push(q); cageOf[q] = cages.length; used |= 1 << sol[q];
    }
    cages.push(cells);
  }
  // Einzelzellen möglichst an Nachbarkäfige hängen
  for (let i = 0; i < cages.length; i++) {
    if (cages[i].length !== 1) continue;
    const c = cages[i][0];
    for (const q of shuffle(orth(N, c), rnd)) {
      const j = cageOf[q];
      if (j === i || cages[j].length >= maxS + 1) continue;
      if (cages[j].some(x => sol[x] === sol[c])) continue;
      cages[j].push(c); cageOf[c] = j; cages[i] = [];
      break;
    }
  }
  return cages.filter(cl => cl.length).map(cl => ({ sum: cl.reduce((s, c) => s + sol[c], 0), cells: cl }));
}

/** Zufällige Jigsaw-Regionen durch Tauschen von Randzellen benachbarter Blöcke. */
function randomJigsaw(N, box, rnd, swaps = 400) {
  const n = N * N, [bh, bw] = box;
  const reg = new Int8Array(n);
  for (let c = 0; c < n; c++) reg[c] = (((c / N | 0) / bh) | 0) * (N / bw) + (((c % N) / bw) | 0);
  const connected = r => {
    const cells = []; for (let c = 0; c < n; c++) if (reg[c] === r) cells.push(c);
    const seen = new Set([cells[0]]), st = [cells[0]];
    while (st.length) { const c = st.pop(); for (const q of orth(N, c)) if (reg[q] === r && !seen.has(q)) { seen.add(q); st.push(q); } }
    return seen.size === cells.length;
  };
  for (let k = 0; k < swaps; k++) {
    const a = Math.floor(rnd() * n);
    const nb = orth(N, a).filter(q => reg[q] !== reg[a]);
    if (!nb.length) continue;
    const b0 = pick(nb, rnd);
    const A = reg[a], B = reg[b0];
    // Zelle b aus B, die an A grenzt und ≠ b0 sein darf
    const cand = [];
    for (let c = 0; c < n; c++) if (reg[c] === B && c !== a && orth(N, c).some(q => reg[q] === A && q !== c)) cand.push(c);
    if (!cand.length) continue;
    const b = pick(cand, rnd);
    reg[a] = B; reg[b] = A;
    if (!connected(A) || !connected(B)) { reg[a] = A; reg[b] = B; }
  }
  return Array.from(reg);
}

/** Thermometer: Pfade mit streng steigenden Ziffern. */
function randomThermos(N, sol, rnd, count, used = new Set()) {
  const n = N * N, out = [];
  for (let tries = 0; tries < count * 40 && out.length < count; tries++) {
    let c = Math.floor(rnd() * n);
    if (used.has(c)) continue;
    const path = [c];
    const len = 3 + Math.floor(rnd() * 4);
    while (path.length < len) {
      const nx = king(N, c).filter(q => !used.has(q) && !path.includes(q) && sol[q] > sol[c]);
      if (!nx.length) break;
      c = pick(nx, rnd); path.push(c);
    }
    if (path.length < 3) continue;
    path.forEach(q => used.add(q));
    out.push(path);
  }
  return out;
}

/** Pfeile: Kreiszelle = Summe der Pfeilzellen. */
function randomArrows(N, sol, rnd, count, used = new Set()) {
  const n = N * N, out = [];
  for (let tries = 0; tries < count * 60 && out.length < count; tries++) {
    const circle = Math.floor(rnd() * n);
    if (used.has(circle) || sol[circle] < 3) continue;
    const len = 2 + Math.floor(rnd() * 2);
    const path = [];
    let c = circle, sum = 0;
    while (path.length < len) {
      const nx = king(N, c).filter(q => !used.has(q) && q !== circle && !path.includes(q) && sum + sol[q] <= sol[circle]);
      if (!nx.length) break;
      c = pick(nx, rnd); path.push(c); sum += sol[c];
    }
    if (sum !== sol[circle] || path.length < 2) continue;
    [circle, ...path].forEach(q => used.add(q));
    out.push({ circle, path });
  }
  return out;
}

function adjacentPairs(N) {
  const out = [];
  for (let c = 0; c < N * N; c++) {
    if (c % N + 1 < N) out.push([c, c + 1]);
    if ((c / N | 0) + 1 < N) out.push([c, c + N]);
  }
  return out;
}

/** Alle Kropki-Punkte einer Lösung (für „alle Punkte gegeben“). */
function allKropki(N, sol, rnd) {
  const white = [], black = [];
  for (const [a, b] of adjacentPairs(N)) {
    const x = sol[a], y = sol[b];
    const w = Math.abs(x - y) === 1, k = x === 2 * y || y === 2 * x;
    if (w && k) (rnd() < 0.5 ? white : black).push([a, b]);
    else if (w) white.push([a, b]);
    else if (k) black.push([a, b]);
  }
  return { white, black };
}

function allXV(N, sol) {
  const x = [], v = [];
  for (const [a, b] of adjacentPairs(N)) {
    if (sol[a] + sol[b] === 10) x.push([a, b]);
    else if (sol[a] + sol[b] === 5) v.push([a, b]);
  }
  return { x, v };
}

function someGreater(N, sol, rnd, frac) {
  const out = [];
  for (const [a, b] of adjacentPairs(N)) if (rnd() < frac) out.push(sol[a] > sol[b] ? [a, b] : [b, a]);
  return out;
}

function randomWhispers(N, sol, rnd, count, used = new Set()) {
  const n = N * N, out = [], diff = Math.ceil(N / 2);
  for (let tries = 0; tries < count * 60 && out.length < count; tries++) {
    let c = Math.floor(rnd() * n);
    if (used.has(c)) continue;
    const path = [c], len = 4 + Math.floor(rnd() * 4);
    while (path.length < len) {
      const nx = king(N, c).filter(q => !used.has(q) && !path.includes(q) && Math.abs(sol[q] - sol[c]) >= diff);
      if (!nx.length) break;
      c = pick(nx, rnd); path.push(c);
    }
    if (path.length < 4) continue;
    path.forEach(q => used.add(q));
    out.push(path);
  }
  return out;
}

/**
 * Baut ein zufälliges Rätsel. type: classic, killer, x, windoku, antiknight, antiking,
 * nonconsec, jigsaw, thermo, arrow, kropki, xv, greater, evenodd, whisper.
 */
function generate(type, seed = Date.now(), opts = {}) {
  const rnd = rng(seed);
  const N = opts.size || 9;
  const base = Object.assign({ size: N }, opts.base || {});
  if (type === 'x') base.diagonal = 'both';
  if (type === 'windoku') base.windoku = true;
  if (type === 'antiknight') base.antiKnight = true;
  if (type === 'antiking') base.antiKing = true;
  if (type === 'nonconsec') base.nonConsecutive = true;
  let sol = null;
  for (let attempt = 0; attempt < 8 && !sol; attempt++) {
    // manche zufälligen Jigsaw-Layouts haben gar keine Lösung – dann neues Layout
    if (type === 'jigsaw') base.regions = randomJigsaw(N, SE.DEFAULT_BOX[N], rnd);
    sol = randomSolution(base, rnd, 60000);
    if (type !== 'jigsaw') break;
  }
  if (!sol) return null;
  const def = withGivens(base, sol);
  let keep = 0;
  if (type === 'killer') {
    def.cages = randomCages(N, sol, rnd, { minSize: 2, maxSize: opts.maxCage || 4 });
  } else if (type === 'thermo') {
    def.thermos = randomThermos(N, sol, rnd, opts.count || Math.round(N * 0.8));
  } else if (type === 'arrow') {
    def.arrows = randomArrows(N, sol, rnd, opts.count || Math.round(N * 0.8));
  } else if (type === 'kropki') {
    const k = allKropki(N, sol, rnd); def.kropkiWhite = k.white; def.kropkiBlack = k.black; def.kropkiNegative = true;
  } else if (type === 'xv') {
    const k = allXV(N, sol); def.xvX = k.x; def.xvV = k.v; def.xvNegative = true;
  } else if (type === 'greater') {
    def.greater = someGreater(N, sol, rnd, opts.frac || 0.5);
  } else if (type === 'evenodd') {
    const cells = shuffle([...Array(N * N).keys()], rnd).slice(0, Math.round(N * N * 0.3));
    def.even = cells.filter(c => sol[c] % 2 === 0); def.odd = cells.filter(c => sol[c] % 2 === 1);
  } else if (type === 'whisper') {
    def.whispers = randomWhispers(N, sol, rnd, opts.count || Math.round(N * 0.7));
  }
  if (opts.keep) keep = opts.keep;
  const out = minimize(def, rnd, { symmetric: opts.symmetric, keep, maxNodes: opts.maxNodes });
  out.title = opts.title || '';
  return { def: out, solution: sol };
}

SE.gen = { rng, randomSolution, countSolutions, minimize, randomCages, randomJigsaw, randomThermos, randomArrows, allKropki, allXV, someGreater, randomWhispers, generate, withGivens };
})();
