/*
 * Sudoku-Löser · Generator
 * Erzeugt zufällige, eindeutig lösbare Rätsel für alle Varianten.
 * Ablauf: zufällige Lösung → Hinweise aus der Lösung ablesen → Vorgaben (und ggf. Hinweise)
 * entfernen, solange das Rätsel eindeutig bleibt.
 */
(function () {
'use strict';
const SE = globalThis.SudokuEngine;
const { compile, normalizeDef, State, bruteForce, shuffle, outsideCells, littleKillerCells } = SE;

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
const randInt = (rnd, a, b) => a + Math.floor(rnd() * (b - a + 1));

function withGivens(base, givens) {
  const d = Object.assign({}, normalizeDef(base));
  d.givens = Array.from(givens, v => (v > 0 ? v : 0));
  return d;
}
const blank = base => { const d = normalizeDef(base); return withGivens(d, new Array(d.width * d.height).fill(0)); };

/** Zufällige vollständige Lösung für die Regeln von `base` (optional mit vorgegebenen Ziffern). */
function randomSolution(base, rnd, maxNodes = 300000, givens = null) {
  const b = blank(base);
  if (givens) b.givens = Array.from(givens);
  const p = compile(b);
  const r = bruteForce(p, State.initial(p), 1, { random: rnd, maxNodes });
  return r.solution ? Array.from(r.solution) : null;
}

function countSolutions(def, limit = 2, maxNodes = 60000) {
  const p = compile(def);
  const st = State.initial(p);
  if (st.contradiction()) return { count: 0, aborted: false };
  return bruteForce(p, st, limit, { maxNodes });
}
const isUnique = (def, maxNodes) => { const r = countSolutions(def, 2, maxNodes); return !r.aborted && r.count === 1; };

/** Entfernt Vorgaben in zufälliger Reihenfolge, solange das Rätsel eindeutig bleibt. */
function minimize(def, rnd, opts = {}) {
  const n = def.width * def.height;
  const g = def.givens.slice();
  const order = shuffle([...Array(n).keys()].filter(c => g[c]), rnd);
  const keep = opts.keep || 0;
  const deadline = opts.deadline || Infinity;
  for (const c of order) {
    if (Date.now() > deadline) break;
    if (!g[c] || g.filter(Boolean).length <= keep) continue;
    const sym = opts.symmetric ? n - 1 - c : c;
    const old = g[c], old2 = g[sym];
    g[c] = 0; g[sym] = 0;
    if (!isUnique(Object.assign({}, def, { givens: g }), opts.maxNodes || 60000)) { g[c] = old; g[sym] = old2; }
  }
  return Object.assign({}, def, { givens: g });
}

/**
 * Macht ein Rätsel menschlich lösbar: Solange der Löser ohne Raten (und ohne die in
 * opts.disabled genannten Techniken) steckenbleibt, wird eine weitere Ziffer der Lösung vorgegeben.
 */
function humanize(def, sol, opts = {}) {
  const disabled = opts.disabled || ['forcing'];
  let d = def;
  for (let round = 0; round < (opts.maxRounds || 60); round++) {
    const r = SE.solve(d, { allowGuess: false, disabled, maxNodes: opts.maxNodes || 150000 });
    if (r.solved && r.ok) return { def: d, result: r, added: round };
    if (!r.final) return null;
    const open = [];
    for (let c = 0; c < r.final.values.length; c++) if (r.final.values[c] === 0 && sol[c] > 0) open.push(c);
    if (!open.length) return null;
    let best = -1, bc = -1;
    for (const c of open) { const k = SE.pop(r.final.cands[c]); if (k > bc) { bc = k; best = c; } }
    const g = d.givens.slice();
    g[best] = sol[best];
    d = Object.assign({}, d, { givens: g });
  }
  return null;
}

/** Entfernt Einträge einer Hinweisliste (z. B. Außenhinweise), solange das Rätsel eindeutig bleibt. */
function minimizeList(def, key, rnd, opts = {}) {
  let list = def[key].slice();
  for (const item of shuffle(list.slice(), rnd)) {
    if (list.length <= (opts.keep || 0)) break;
    const trial = list.filter(x => x !== item);
    if (isUnique(Object.assign({}, def, { [key]: trial }), opts.maxNodes || 60000)) list = trial;
  }
  return Object.assign({}, def, { [key]: list });
}

/* ---------- Nachbarschaft auf der Leinwand ---------- */
function geom(def) {
  const p = compile(blank(def));
  const act = [];
  for (let c = 0; c < p.n; c++) if (p.active[c]) act.push(c);
  const wrap = def.torus;
  const at = (r, c) => {
    if (wrap) { r = (r + p.H) % p.H; c = (c + p.W) % p.W; }
    return p.cellAt(r, c);
  };
  const nb = (c, dirs) => dirs.map(([dr, dc]) => at(p.row(c) + dr, p.col(c) + dc)).filter(q => q >= 0);
  const ORTH = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  const KING = [...ORTH, [-1, -1], [-1, 1], [1, -1], [1, 1]];
  return { p, act, at, orth: c => nb(c, ORTH), king: c => nb(c, KING) };
}

/* ---------- Käfige ---------- */
function randomCages(g, sol, rnd, opts = {}) {
  const { act, orth } = g, minS = opts.minSize || 2, maxS = opts.maxSize || 4;
  const cageOf = new Map();
  const cages = [];
  for (const start of shuffle(act.slice(), rnd)) {
    if (cageOf.has(start)) continue;
    const target = randInt(rnd, minS, maxS);
    const cells = [start];
    cageOf.set(start, cages.length);
    let used = 1 << sol[start];
    while (cells.length < target) {
      const front = [];
      for (const c of cells) for (const q of orth(c)) if (!cageOf.has(q) && !(used & (1 << sol[q]))) front.push(q);
      if (!front.length) break;
      const q = pick(front, rnd);
      cells.push(q); cageOf.set(q, cages.length); used |= 1 << sol[q];
    }
    cages.push(cells);
  }
  // Einzelzellen möglichst an Nachbarkäfige hängen
  for (let i = 0; i < cages.length; i++) {
    if (cages[i].length !== 1) continue;
    const c = cages[i][0];
    for (const q of shuffle(orth(c), rnd)) {
      const j = cageOf.get(q);
      if (j === i || cages[j].length >= maxS + 1) continue;
      if (cages[j].some(x => sol[x] === sol[c])) continue;
      cages[j].push(c); cageOf.set(c, j); cages[i] = [];
      break;
    }
  }
  return cages.filter(cl => cl.length).map(cl => ({ sum: cl.reduce((s, c) => s + sol[c], 0), cells: cl }));
}

/** Zufällige Jigsaw-Regionen durch Tauschen von Randzellen benachbarter Regionen (wrap: Torus). */
function randomJigsaw(N, box, rnd, swaps = 400, wrap = false) {
  const n = N * N, [bh, bw] = box;
  const reg = new Int8Array(n);
  for (let c = 0; c < n; c++) reg[c] = (((c / N | 0) / bh) | 0) * (N / bw) + (((c % N) / bw) | 0);
  const orth = c => {
    const r = (c / N) | 0, k = c % N, out = [];
    for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      let r2 = r + dr, k2 = k + dc;
      if (wrap) { r2 = (r2 + N) % N; k2 = (k2 + N) % N; } else if (r2 < 0 || r2 >= N || k2 < 0 || k2 >= N) continue;
      out.push(r2 * N + k2);
    }
    return out;
  };
  const connected = r => {
    const cells = []; for (let c = 0; c < n; c++) if (reg[c] === r) cells.push(c);
    const seen = new Set([cells[0]]), st = [cells[0]];
    while (st.length) { const c = st.pop(); for (const q of orth(c)) if (reg[q] === r && !seen.has(q)) { seen.add(q); st.push(q); } }
    return seen.size === cells.length;
  };
  // Torus: erst alle Regionen verschieben, damit sie über den Rand laufen
  if (wrap) {
    const dr = randInt(rnd, 1, bh - 1 || 1), dc = randInt(rnd, 1, bw - 1 || 1), old = reg.slice();
    for (let c = 0; c < n; c++) { const r = (c / N) | 0, k = c % N; reg[((r + dr) % N) * N + (k + dc) % N] = old[c]; }
  }
  for (let k = 0; k < swaps; k++) {
    const a = Math.floor(rnd() * n);
    const nb = orth(a).filter(q => reg[q] !== reg[a]);
    if (!nb.length) continue;
    const A = reg[a], B = reg[pick(nb, rnd)];
    const cand = [];
    for (let c = 0; c < n; c++) if (reg[c] === B && c !== a && orth(c).some(q => reg[q] === A)) cand.push(c);
    if (!cand.length) continue;
    const b = pick(cand, rnd);
    reg[a] = B; reg[b] = A;
    if (!connected(A) || !connected(B)) { reg[a] = A; reg[b] = B; }
  }
  return Array.from(reg);
}

/* ---------- Linien ---------- */
/**
 * Läuft zufällig über die Leinwand. ok(vals, v) entscheidet, ob eine Zelle mit Ziffer v angehängt
 * werden darf; accept(vals) markiert brauchbare Längen. Linien kreuzen sich nicht diagonal.
 */
function growPaths(g, sol, rnd, o) {
  const { act, p } = g;
  const nbrs = o.orth ? g.orth : g.king;
  const used = o.used || new Set(), segs = o.segs || new Set();
  const key = (a, b) => (a < b ? a + ',' + b : b + ',' + a);
  const crosses = (a, b) => {
    const dr = p.row(b) - p.row(a), dc = p.col(b) - p.col(a);
    if (!dr || !dc) return false;
    const x = g.at(p.row(a), p.col(b)), y = g.at(p.row(b), p.col(a));
    return x >= 0 && y >= 0 && segs.has(key(x, y));
  };
  const out = [];
  for (let t = 0; t < o.count * (o.tries || 120) && out.length < o.count; t++) {
    let c = pick(act, rnd);
    if (used.has(c) || (o.start && !o.start(sol[c]))) continue;
    const path = [c], vals = [sol[c]];
    const target = randInt(rnd, o.minLen, o.maxLen);
    let best = null;
    const local = new Set();
    while (path.length < target) {
      const nx = nbrs(c).filter(q => !used.has(q) && !path.includes(q) && !crosses(c, q) && !local.has(key(g.at(p.row(c), p.col(q)), g.at(p.row(q), p.col(c)))) && o.ok(vals, sol[q], q, path));
      if (!nx.length) break;
      const q = pick(nx, rnd);
      local.add(key(c, q));
      c = q; path.push(q); vals.push(sol[q]);
      if (path.length >= o.minLen && (!o.accept || o.accept(vals, path))) best = path.slice();
    }
    if (!best) continue;
    best.forEach(q => used.add(q));
    for (let i = 0; i + 1 < best.length; i++) segs.add(key(best[i], best[i + 1]));
    out.push(best);
  }
  return out;
}

/** Linien, die von der Mitte nach außen wachsen (Palindrom, Reißverschluss). */
function growSymmetric(g, sol, rnd, o) {
  const { act } = g, used = o.used || new Set(), out = [];
  for (let t = 0; t < o.count * 150 && out.length < o.count; t++) {
    const c = pick(act, rnd);
    if (used.has(c)) continue;
    let L = [c], R = [c], center = [c];
    if (rnd() < 0.5) {
      const nx = g.king(c).filter(q => !used.has(q) && o.pairOk(sol[c], sol[q], true));
      if (!nx.length) continue;
      const q = pick(nx, rnd);
      L = [c]; R = [q]; center = [c, q];
    }
    const ref = center.length === 1 ? sol[c] : sol[c] + sol[R[0]];
    const half = randInt(rnd, o.minHalf, o.maxHalf);
    const inPath = new Set(center);
    let grown = 0;
    while (grown < half) {
      const a = L[L.length - 1], b = R[R.length - 1];
      const opts = [];
      for (const x of g.king(a)) for (const y of g.king(b)) {
        if (x === y || used.has(x) || used.has(y) || inPath.has(x) || inPath.has(y)) continue;
        if (o.ok(sol[x], sol[y], ref)) opts.push([x, y]);
      }
      if (!opts.length) break;
      const [x, y] = pick(opts, rnd);
      L.push(x); R.push(y); inPath.add(x); inPath.add(y); grown++;
    }
    if (grown < o.minHalf) continue;
    const path = center.length === 1 ? [...L.slice(1).reverse(), c, ...R.slice(1)] : [...L.slice().reverse(), ...R];
    path.forEach(q => used.add(q));
    out.push(path);
  }
  return out;
}

const LINE_GEN = {
  thermo: { minLen: 3, maxLen: 6, ok: (v, x) => x > v[v.length - 1] },
  whisper: { minLen: 3, maxLen: 7, ok: (v, x, q, pa, N) => Math.abs(x - v[v.length - 1]) >= Math.ceil(N / 2) },
  dutch: { minLen: 3, maxLen: 7, ok: (v, x, q, pa, N) => Math.abs(x - v[v.length - 1]) >= Math.floor(N / 2) },
  renban: { minLen: 3, maxLen: 5, ok: (v, x) => !v.includes(x) && Math.max(...v, x) - Math.min(...v, x) <= 4, accept: v => Math.max(...v) - Math.min(...v) === v.length - 1 },
  nabner: { minLen: 2, maxLen: 4, ok: (v, x) => v.every(y => Math.abs(x - y) >= 2) },
  parity: { minLen: 3, maxLen: 7, ok: (v, x) => (x + v[v.length - 1]) % 2 === 1 },
  entropic: { minLen: 3, maxLen: 7, ok: (v, x) => { const c = d => Math.floor((d - 1) / 3); const k = v.length; return c(x) !== c(v[k - 1]) && (k < 2 || c(x) !== c(v[k - 2])); } },
  modular: { minLen: 3, maxLen: 7, ok: (v, x) => { const k = v.length; return x % 3 !== v[k - 1] % 3 && (k < 2 || x % 3 !== v[k - 2] % 3); } },
  ten: {
    minLen: 3, maxLen: 7,
    ok: (v, x, q, pa, N) => { let s = 0; for (const y of v) { s += y; if (s === N + 1) s = 0; } return s + x <= N + 1; },
    accept: (v, pa, N) => { let s = 0, segs = 0; for (const y of v) { s += y; if (s === N + 1) { s = 0; segs++; } } return s === 0 && segs >= 2; },
  },
  between: {
    minLen: 3, maxLen: 5, ok: () => true,
    accept: v => { const lo = Math.min(v[0], v[v.length - 1]), hi = Math.max(v[0], v[v.length - 1]); return v.slice(1, -1).every(x => x > lo && x < hi); },
  },
  lockout: {
    minLen: 3, maxLen: 5, ok: () => true,
    accept: (v, pa, N) => {
      const a = v[0], b = v[v.length - 1], lo = Math.min(a, b), hi = Math.max(a, b);
      return hi - lo >= Math.round(N * 4 / 9) && v.slice(1, -1).every(x => x < lo || x > hi);
    },
  },
};

function randomLines(g, sol, rnd, type, count, shared = {}) {
  const N = g.p.N;
  if (type === 'palindrome' || type === 'zipper') {
    const ok = type === 'palindrome' ? (x, y) => x === y : (x, y, ref) => x + y === ref;
    return growSymmetric(g, sol, rnd, {
      count, minHalf: type === 'palindrome' ? 2 : 1, maxHalf: 3, used: shared.used,
      pairOk: (x, y) => (type === 'palindrome' ? x === y : true), ok,
    });
  }
  if (type === 'regionSum') {
    const bo = g.p.boxOf;
    return growPaths(g, sol, rnd, {
      count, minLen: 3, maxLen: 8, tries: 400, used: shared.used, segs: shared.segs, ok: () => true,
      accept: (v, path) => {
        const sums = [];
        path.forEach((c, i) => { if (!i || bo[c] !== bo[path[i - 1]]) sums.push(0); sums[sums.length - 1] += v[i]; });
        return sums.length >= 2 && sums.every(s => s === sums[0]);
      },
    });
  }
  const L = LINE_GEN[type];
  return growPaths(g, sol, rnd, {
    count, minLen: L.minLen, maxLen: L.maxLen, used: shared.used, segs: shared.segs, tries: L.accept ? 300 : 120,
    ok: (v, x, q, pa) => L.ok(v, x, q, pa, N), accept: L.accept ? (v, pa) => L.accept(v, pa, N) : null,
  });
}

/** Pfeile: Kreiszelle = Summe der Pfeilzellen. */
function randomArrows(g, sol, rnd, count, used = new Set()) {
  const out = [];
  for (let t = 0; t < count * 80 && out.length < count; t++) {
    const circle = pick(g.act, rnd);
    if (used.has(circle) || sol[circle] < 3) continue;
    const len = randInt(rnd, 2, 3);
    const path = [];
    let c = circle, sum = 0;
    while (path.length < len) {
      const nx = g.king(c).filter(q => !used.has(q) && q !== circle && !path.includes(q) && sum + sol[q] <= sol[circle]);
      if (!nx.length) break;
      c = pick(nx, rnd); path.push(c); sum += sol[c];
    }
    if (sum !== sol[circle] || path.length < 2) continue;
    [circle, ...path].forEach(q => used.add(q));
    out.push({ circle, path });
  }
  return out;
}

/* ---------- Markierungen zwischen Nachbarn ---------- */
function adjacentPairs(g) {
  const out = [];
  for (const c of g.act) for (const [dr, dc] of [[0, 1], [1, 0]]) {
    const q = g.at(g.p.row(c) + dr, g.p.col(c) + dc);
    if (q >= 0 && q !== c) out.push([c, q]);
  }
  return out;
}
function allKropki(g, sol, rnd) {
  const white = [], black = [];
  for (const [a, b] of adjacentPairs(g)) {
    const x = sol[a], y = sol[b];
    const w = Math.abs(x - y) === 1, k = x === 2 * y || y === 2 * x;
    if (w && k) (rnd() < 0.5 ? white : black).push([a, b]);
    else if (w) white.push([a, b]);
    else if (k) black.push([a, b]);
  }
  return { white, black };
}
function allXV(g, sol) {
  const x = [], v = [];
  for (const [a, b] of adjacentPairs(g)) {
    if (sol[a] + sol[b] === 10) x.push([a, b]);
    else if (sol[a] + sol[b] === 5) v.push([a, b]);
  }
  return { x, v };
}

/* ---------- Außenhinweise ---------- */
function outsideClues(def, sol, type, sides) {
  const out = [];
  for (const side of sides) for (let index = 1; index <= (side === 'T' || side === 'B' ? def.width : def.height); index++) {
    const o = { type, side, index };
    const cl = outsideCells(def, o);
    const v = cl.map(c => sol[c]);
    if (v.some(x => !(x > 0))) continue;
    if (type === 'sandwich') {
      const i = v.indexOf(1), j = v.indexOf(def.digits), lo = Math.min(i, j), hi = Math.max(i, j);
      o.value = v.slice(lo + 1, hi).reduce((s, x) => s + x, 0);
    } else if (type === 'skyscraper') {
      let mx = 0, k = 0; for (const x of v) if (x > mx) { mx = x; k++; } o.value = k;
    } else if (type === 'room') o.value = v[v[0] - 1];
    else if (type === 'outside') o.digits = v.slice(0, 3);
    out.push(o);
  }
  return out;
}

/* ---------- Varianten-Katalog ---------- */
/*
 * Jede Variante: base(rnd) liefert die Grundregeln (ohne Vorgaben), clues(def, sol, g, rnd) trägt
 * Hinweise ein, die aus der Lösung abgelesen werden. trim: Hinweislisten, die danach ausgedünnt werden.
 */
const V = [];
const variant = (id, name, cat, o = {}) => V.push(Object.assign({ id, name, cat, base: () => ({}) }, o));
const linesOf = (type, count) => (def, sol, g, rnd, sh) => { for (const l of randomLines(g, sol, rnd, type, count, sh)) def.lines.push({ type, cells: l }); };

// Klassisch und Regionen
variant('classic', 'Klassisch', 'Grundformen', { symmetric: true });
variant('jigsaw', 'Chaos-Sudoku (Jigsaw)', 'Grundformen', { base: rnd => ({ regions: randomJigsaw(9, [3, 3], rnd) }), retries: 8 });
variant('torus', 'Toroidal (Wrap-Around)', 'Grundformen', { base: rnd => ({ torus: true, regions: randomJigsaw(9, [3, 3], rnd, 500, true) }), retries: 8 });
variant('x', 'X-Sudoku (Diagonal)', 'Zusatzregionen', { base: () => ({ diagonal: 'both' }), symmetric: true });
variant('windoku', 'Windoku / Hyper-Sudoku', 'Zusatzregionen', { base: () => ({ windoku: true }), symmetric: true });
variant('asterisk', 'Asterisk', 'Zusatzregionen', { base: () => ({ asterisk: true }), symmetric: true });
variant('girandola', 'Girandola', 'Zusatzregionen', { base: () => ({ girandola: true }), symmetric: true });
variant('centerdot', 'Center Dot (Blockmitten)', 'Zusatzregionen', { base: () => ({ centerDot: true }), symmetric: true });
variant('argyle', 'Argyle', 'Zusatzregionen', { base: () => ({ argyle: true }), symmetric: true });
variant('disjoint', 'Disjunkte Gruppen', 'Zusatzregionen', { base: () => ({ disjointGroups: true }), symmetric: true });
variant('extra', 'Zusatzregionen (Extra Regions)', 'Zusatzregionen', {
  clues: (def, sol, g, rnd) => {
    const used = new Set();
    for (let t = 0; t < 400 && def.extraRegions.length < 4; t++) {
      const s = pick(g.act, rnd);
      if (used.has(s)) continue;
      const cl = [s]; let m = 1 << sol[s];
      const size = randInt(rnd, 5, 9);
      while (cl.length < size) {
        const fr = cl.flatMap(c => g.orth(c)).filter(q => !used.has(q) && !cl.includes(q) && !(m & (1 << sol[q])));
        if (!fr.length) break;
        const q = pick(fr, rnd); cl.push(q); m |= 1 << sol[q];
      }
      if (cl.length < 5) continue;
      if (cl.every(c => g.p.boxOf[c] === g.p.boxOf[cl[0]]) || cl.every(c => g.p.row(c) === g.p.row(cl[0])) || cl.every(c => g.p.col(c) === g.p.col(cl[0]))) continue;
      cl.forEach(c => used.add(c));
      def.extraRegions.push(cl);
    }
  },
});
// Nachbarschaftsverbote
variant('antiknight', 'Anti-Springer', 'Verbote', { base: () => ({ antiKnight: true }), symmetric: true });
variant('antiking', 'Anti-König', 'Verbote', { base: () => ({ antiKing: true }), symmetric: true });
variant('notouch', 'No-Touch', 'Verbote', { base: () => ({ antiKing: true, title: 'No-Touch' }), symmetric: true });
variant('antiqueen', 'Anti-Dame (9)', 'Verbote', {
  base: () => ({ antiQueen: [9] }), symmetric: true,
  // Die Neunen zuerst setzen: eine pro Zeile, Spalte und Block, keine zwei auf einer Diagonale
  prefill: rnd => {
    const cols = [], g = new Array(81).fill(0);
    const rec = r => {
      if (r === 9) return true;
      for (const c of shuffle([...Array(9).keys()], rnd)) {
        if (cols.includes(c)) continue;
        if (cols.some((c2, r2) => Math.abs(c2 - c) === r - r2)) continue;
        if (cols.some((c2, r2) => ((r2 / 3) | 0) === ((r / 3) | 0) && ((c2 / 3) | 0) === ((c / 3) | 0))) continue;
        cols.push(c);
        if (rec(r + 1)) return true;
        cols.pop();
      }
      return false;
    };
    rec(0);
    cols.forEach((c, r) => { g[r * 9 + c] = 9; });
    return g;
  },
});
variant('nonconsec', 'Nicht-benachbart (Non-Consecutive)', 'Verbote', { base: () => ({ nonConsecutive: true }), maxNodes: 30000 });
// Summen
variant('killer', 'Killer', 'Summen', { clues: (def, sol, g, rnd, sh, o) => { def.cages = randomCages(g, sol, rnd, { minSize: 2, maxSize: o.maxCage || 4 }); } });
variant('arrow', 'Pfeil-Sudoku', 'Summen', { clues: (def, sol, g, rnd) => { def.arrows = randomArrows(g, sol, rnd, 9); } });
variant('littlekiller', 'Little Killer', 'Summen', {
  clues: (def, sol, g, rnd) => {
    const all = [];
    const N = def.size;
    for (let i = 0; i < N; i++) {
      all.push({ r: -1, c: i, dr: 1, dc: 1 }, { r: -1, c: i, dr: 1, dc: -1 }, { r: N, c: i, dr: -1, dc: 1 }, { r: N, c: i, dr: -1, dc: -1 });
      all.push({ r: i, c: -1, dr: 1, dc: 1 }, { r: i, c: -1, dr: -1, dc: 1 }, { r: i, c: N, dr: 1, dc: -1 }, { r: i, c: N, dr: -1, dc: -1 });
    }
    const seen = new Set();
    for (const lk of shuffle(all, rnd)) {
      const cl = littleKillerCells(def, lk);
      if (cl.length < 2 || cl.length > 7) continue;
      const k = cl.slice().sort((a, b) => a - b).join(',');
      if (seen.has(k)) continue;
      seen.add(k);
      def.littleKillers.push(Object.assign(lk, { sum: cl.reduce((s, c) => s + sol[c], 0) }));
      if (def.littleKillers.length >= 12) break;
    }
  },
  trim: ['littleKillers'],
});
variant('sandwich', 'Sandwich', 'Außenhinweise', { clues: (def, sol) => { def.outside = outsideClues(def, sol, 'sandwich', ['T', 'L']); }, trim: ['outside'] });
variant('skyscraper', 'Hochhaus (Skyscraper)', 'Außenhinweise', { clues: (def, sol) => { def.outside = outsideClues(def, sol, 'skyscraper', ['T', 'B', 'L', 'R']); }, trim: ['outside'] });
variant('rooms', 'Nummerierte Räume', 'Außenhinweise', { clues: (def, sol) => { def.outside = outsideClues(def, sol, 'room', ['T', 'B', 'L', 'R']); }, trim: ['outside'] });
variant('outside', 'Außen-Sudoku (Outside)', 'Außenhinweise', {
  clues: (def, sol, g, rnd) => {
    def.outside = outsideClues(def, sol, 'outside', ['T', 'B', 'L', 'R']).map(o => Object.assign(o, { digits: shuffle(o.digits.slice(), rnd).slice(0, randInt(rnd, 1, 2)).sort((a, b) => a - b) }));
  },
  trim: ['outside'],
});
// Linien
variant('thermo', 'Thermo', 'Linien', { clues: (def, sol, g, rnd) => { def.thermos = randomLines(g, sol, rnd, 'thermo', 8); } });
variant('whisper', 'Deutsche Flüsterlinien', 'Linien', { clues: linesOf('whisper', 7) });
variant('dutch', 'Holländische Flüsterlinien', 'Linien', { clues: linesOf('dutch', 8) });
variant('renban', 'Renban', 'Linien', { clues: linesOf('renban', 8) });
variant('palindrome', 'Palindrom-Linien', 'Linien', { clues: linesOf('palindrome', 7) });
variant('regionsum', 'Regionensummen-Linien', 'Linien', { clues: linesOf('regionSum', 7) });
variant('nabner', 'Nabner', 'Linien', { clues: linesOf('nabner', 9) });
variant('zipper', 'Reißverschluss-Linien (Zipper)', 'Linien', { clues: linesOf('zipper', 7) });
variant('entropic', 'Entropie-Linien', 'Linien', { clues: linesOf('entropic', 7) });
variant('modular', 'Modular-Linien', 'Linien', { clues: linesOf('modular', 7) });
variant('ten', 'Zehner-Linien', 'Linien', { clues: linesOf('ten', 7) });
variant('between', 'Zwischen-Linien (Between)', 'Linien', { clues: linesOf('between', 8) });
variant('lockout', 'Lockout-Linien', 'Linien', { clues: linesOf('lockout', 7) });
variant('parity', 'Paritätslinien', 'Linien', { clues: linesOf('parity', 7) });
// Markierungen
variant('kropki', 'Kropki', 'Markierungen', { clues: (def, sol, g, rnd) => { const k = allKropki(g, sol, rnd); def.kropkiWhite = k.white; def.kropkiBlack = k.black; def.kropkiNegative = true; } });
variant('consecutive', 'Consecutive Pairs (Nachbarpaare)', 'Markierungen', {
  clues: (def, sol, g) => { def.kropkiWhite = adjacentPairs(g).filter(([a, b]) => Math.abs(sol[a] - sol[b]) === 1); def.whiteNegative = true; },
});
variant('xv', 'XV', 'Markierungen', { clues: (def, sol, g) => { const k = allXV(g, sol); def.xvX = k.x; def.xvV = k.v; def.xvNegative = true; } });
variant('difference', 'Differenz-Sudoku', 'Markierungen', {
  clues: (def, sol, g, rnd) => { def.diffs = adjacentPairs(g).filter(() => rnd() < 0.3).map(cells => ({ cells, value: Math.abs(sol[cells[0]] - sol[cells[1]]) })); },
  trim: ['diffs'],
});
variant('ratio', 'Verhältnis-Sudoku (Ratio)', 'Markierungen', {
  clues: (def, sol, g, rnd) => {
    def.ratios = adjacentPairs(g).filter(([a, b]) => { const x = Math.max(sol[a], sol[b]), y = Math.min(sol[a], sol[b]); return x % y === 0 && rnd() < 0.8; })
      .map(cells => ({ cells, value: Math.max(sol[cells[0]], sol[cells[1]]) / Math.min(sol[cells[0]], sol[cells[1]]) }));
  },
  trim: ['ratios'],
});
variant('greater', 'Größer/Kleiner', 'Markierungen', { clues: (def, sol, g, rnd, sh, o) => { def.greater = adjacentPairs(g).filter(() => rnd() < (o.frac || 0.5)).map(([a, b]) => (sol[a] > sol[b] ? [a, b] : [b, a])); } });
variant('quadruple', 'Quadrupel (Quadruple)', 'Markierungen', {
  clues: (def, sol, g, rnd) => {
    const N = def.size, seen = new Set();
    for (let t = 0; t < 200 && def.quads.length < 14; t++) {
      const r = randInt(rnd, 0, N - 2), c = randInt(rnd, 0, N - 2), k = r * N + c;
      if (seen.has(k)) continue;
      seen.add(k);
      const ds = [sol[k], sol[k + 1], sol[k + N], sol[k + N + 1]];
      def.quads.push({ cell: k, digits: shuffle(ds, rnd).slice(0, randInt(rnd, 2, 4)).sort((a, b) => a - b) });
    }
  },
  trim: ['quads'],
});
variant('evenodd', 'Gerade/Ungerade', 'Markierungen', {
  clues: (def, sol, g, rnd) => { const cells = shuffle(g.act.slice(), rnd).slice(0, 24); def.even = cells.filter(c => sol[c] % 2 === 0); def.odd = cells.filter(c => sol[c] % 2 === 1); },
});
variant('fortress', 'Festung (Fortress)', 'Markierungen', {
  clues: (def, sol, g, rnd) => {
    const shaded = new Set();
    for (const c of shuffle(g.act.slice(), rnd)) {
      if (shaded.size >= 20) break;
      if (g.orth(c).every(q => shaded.has(q) || sol[c] > sol[q])) shaded.add(c);
    }
    def.fortress = [...shaded];
  },
});
// Besondere Regeln
variant('magic', 'Magisches Quadrat', 'Besondere Regeln', { base: () => ({ magic: ['Z4S4'] }), symmetric: true });
variant('indexcol', 'Spalten-Indizierung (1-5-9)', 'Besondere Regeln', { base: () => ({ indexColumns: [1, 5, 9] }) });
variant('indexrow', 'Zeilen-Indizierung (1-5-9)', 'Besondere Regeln', { base: () => ({ indexRows: [1, 5, 9] }) });
variant('indexbox', 'Block-Indizierung (1-5-9)', 'Besondere Regeln', { base: () => ({ indexBoxes: [1, 5, 9] }) });
variant('fog', 'Nebel (Fog of War)', 'Besondere Regeln', { base: () => ({ fog: true }), clues: (def, sol, g, rnd) => { def.thermos = randomLines(g, sol, rnd, 'thermo', 7); } });
variant('doppelganger', 'Doppelgänger', 'Besondere Regeln', { base: () => ({ layout: 'doppelganger' }), maxNodes: 80000 });
variant('cube', 'Würfel / 3D (Sudo-Cube)', 'Besondere Regeln', { base: () => ({ layout: 'cube' }) });
// Mehrere Gitter
for (const [id, name] of [['samurai', 'Samurai (Gattai-5)'], ['gattai8', 'Gattai-8'], ['flower', 'Flower'], ['butterfly', 'Butterfly'], ['sohei', 'Sohei'],
  ['twin', 'Overlapping (2 Gitter)'], ['triple', 'Overlapping (3 Gitter)'], ['clueless', 'Clueless'], ['explosion', 'Clueless Explosion']])
  variant(id, name, 'Mehrere Gitter', { base: () => ({ layout: id }), symmetric: true, maxNodes: 40000, big: true });
variant('samuraikiller', 'Samurai-Killer', 'Mehrere Gitter', {
  base: () => ({ layout: 'samurai' }), maxNodes: 40000, big: true,
  clues: (def, sol, g, rnd) => { def.cages = randomCages(g, sol, rnd, { minSize: 2, maxSize: 4 }); },
});
variant('schroedinger', 'Schrödinger', 'Besondere Regeln', { special: 'schroedinger' });

const VARIANTS = new Map(V.map(v => [v.id, v]));
const ALIASES = { hyper: 'windoku', samurai5: 'samurai', gattai5: 'samurai', '3d': 'cube', overlapping: 'twin', whispers: 'whisper', xsudoku: 'x', chaos: 'jigsaw' };

/**
 * Baut ein zufälliges Rätsel einer Variante. opts: size (bei Grundformen), keep, maxNodes, deadline.
 * Liefert { def, solution } (Schrödinger: eigenes Format).
 */
function generate(type, seed = Date.now(), opts = {}) {
  const v = VARIANTS.get(ALIASES[type] || type);
  if (!v) throw new Error(`Unbekannte Variante: ${type}`);
  const rnd = rng(seed);
  if (v.special === 'schroedinger') return SE.schroedinger.generate(seed, opts);
  let base, sol = null;
  for (let attempt = 0; attempt < (v.retries || 3) && !sol; attempt++) {
    base = Object.assign({}, v.base(rnd), opts.base || {});
    if (opts.size && !base.layout) base.size = opts.size;
    sol = randomSolution(base, rnd, v.big ? 2000000 : 200000, v.prefill ? v.prefill(rnd) : null);
  }
  if (!sol) return null;
  const def = withGivens(base, sol);
  const g = geom(def);
  const shared = { used: new Set(), segs: new Set() };
  if (v.clues) v.clues(def, sol, g, rnd, shared, opts);
  const maxNodes = opts.maxNodes || v.maxNodes || 60000;
  let out = minimize(def, rnd, { symmetric: opts.symmetric ?? v.symmetric, keep: opts.keep || 0, maxNodes, deadline: opts.deadline });
  for (const k of v.trim || []) out = minimizeList(out, k, rnd, { maxNodes });
  out.title = opts.title || v.name;
  out.variant = v.id;
  if (opts.humanize) {
    const h = humanize(out, sol, { disabled: opts.disabled, maxNodes: opts.maxNodes });
    if (!h) return null;
    return { def: h.def, solution: sol, result: h.result, added: h.added };
  }
  return { def: out, solution: sol };
}

SE.gen = {
  rng, randomSolution, countSolutions, isUnique, minimize, minimizeList, humanize, randomCages, randomJigsaw, randomLines, randomArrows,
  allKropki, allXV, outsideClues, generate, withGivens, geom, VARIANTS, VARIANT_LIST: V,
};
})();
