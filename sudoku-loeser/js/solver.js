/*
 * Sudoku-Löser · Lösungsschleife, Backtracking und Bewertung
 */
(function () {
'use strict';
const SE = globalThis.SudokuEngine;
const { bit, pop, digitsOf, lowDigit, compile, State, T, techUtil,
  cageAnalysis, sumAnalysis, relGroupAnalysis, exactAnalysis, verifyComplete } = SE;

const LEVEL_NAMES = { 1: 'Leicht', 2: 'Mittel', 3: 'Schwer', 4: 'Sehr schwer', 5: 'Extrem', 6: 'Nur mit Raten' };

const TECH_ORDER = [
  'fullHouse', 'nakedSingle', 'hiddenSingle',
  'relations', 'cageCombos', 'sums', 'variantRules',
  'lockedCandidates', 'innies', 'relChains',
  'nakedPair', 'hiddenPair', 'nakedTriple', 'hiddenTriple', 'phistomefel',
  'xWing', 'turbot', 'xyWing',
  'nakedQuad', 'hiddenQuad', 'xyzWing', 'wWing', 'swordfish', 'jellyfish',
  'finnedXWing', 'emptyRect', 'uniqueRect', 'bug', 'wxyzWing',
  'finnedSwordfish', 'finnedJellyfish', 'xChain',
  'xyChain', 'aic', 'forcing',
  'guess',
];

/* ---------- Backtracking (für Eindeutigkeit, Kontrolle und als letzter Ausweg) ---------- */
function shuffle(a, rnd) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

function bruteForce(p, st0, limit = 2, opts = {}) {
  const maxNodes = opts.maxNodes || 200000;
  const rnd = opts.random || null;
  let count = 0, nodes = 0, aborted = false, solution = null;
  const cons = [
    ...p.relGroups.map(g => ({ t: 'rel', g, cells: g.cells })),
    ...p.cages.map(sc => ({ t: sc.distinct ? 'cage' : 'sum', sc, cells: sc.cells })),
    ...p.otherSums.map(sc => ({ t: 'sum', sc, cells: sc.cells })),
    ...p.exacts.map(ex => ({ t: 'ex', ex, cells: ex.cells })),
  ];
  const quiet = new Map(); // Bedingung → Zustands-Hash, bei dem sie nichts mehr bringt
  const hashOf = (st, cells) => {
    let h = 0x811c9dc5;
    for (const c of cells) h = Math.imul(h ^ (st.values[c] * 131071 + st.cands[c]), 16777619);
    return h;
  };
  const propagate = st => {
    for (;;) {
      if (st.broken) return false;
      let changed = false;
      for (let c = 0; c < p.n; c++) {
        if (st.values[c]) continue;
        const m = st.cands[c];
        if (!m) return false;
        if (pop(m) === 1) { st.place(c, lowDigit(m)); changed = true; if (st.broken) return false; }
      }
      for (const h of p.fullHouses) {
        let once = 0, twice = 0, placed = 0;
        for (const c of h.cells) {
          if (st.values[c]) placed |= bit(st.values[c]);
          else { const m = st.cands[c]; twice |= once & m; once |= m; }
        }
        if (((once | placed) & h.need) !== h.need) return false;
        let hs = once & ~twice & ~placed & h.need;
        while (hs) {
          const b = hs & -hs; hs &= hs - 1;
          const d = 32 - Math.clz32(b);
          const c = h.cells.find(x => !st.values[x] && (st.cands[x] & b));
          if (c === undefined) return false;
          st.place(c, d); changed = true;
          if (st.broken) return false;
        }
      }
      if (changed) continue;
      for (const k of cons) {
        const hv = hashOf(st, k.cells);
        if (quiet.get(k) === hv) continue;
        const r = k.t === 'rel' ? relGroupAnalysis(st, k.g) : k.t === 'cage' ? cageAnalysis(st, k.sc) : k.t === 'ex' ? exactAnalysis(st, k.ex) : sumAnalysis(st, k.sc, 20000);
        if (!r.ok) return false;
        if (r.elim.length) { for (const e of r.elim) st.elim(e.cell, e.digit); changed = true; }
        else quiet.set(k, hv);
      }
      if (!changed) return true;
    }
  };
  const rec = st => {
    if (aborted || count >= limit) return;
    if (++nodes > maxNodes) { aborted = true; return; }
    if (!propagate(st)) return;
    let best = -1, bc = 99;
    for (let c = 0; c < p.n; c++) {
      if (st.values[c]) continue;
      const k = pop(st.cands[c]);
      if (k < bc) { bc = k; best = c; if (k === 2) break; }
    }
    if (best < 0) {
      if (verifyComplete(p, st.values)) { count++; if (!solution) solution = Int8Array.from(st.values); if (opts.onSolution) opts.onSolution(st.values); }
      return;
    }
    const ds = digitsOf(st.cands[best]);
    if (rnd) shuffle(ds, rnd);
    for (const d of ds) {
      const s2 = st.clone();
      s2.place(best, d);
      rec(s2);
      if (aborted || count >= limit) return;
    }
  };
  rec(st0.clone());
  return { count, solution, aborted, nodes };
}

/* ---------- Letzter Ausweg: Raten (mit Backtracking bestätigt) ---------- */
function guess(st, ctx) {
  const p = st.p;
  let sol = ctx.solution;
  const fits = s => s && [...Array(p.n).keys()].every(c => (st.values[c] ? st.values[c] === s[c] : (st.cands[c] & bit(s[c]))));
  if (!fits(sol)) {
    const r = bruteForce(p, st, 1, { maxNodes: 2000000 });
    sol = r.solution;
    if (!sol) return techUtil.contradictionStep('Von hier aus gibt es keine Lösung mehr.');
    ctx.solution = sol;
  }
  let best = -1, bc = 99;
  for (let c = 0; c < p.n; c++) {
    if (st.values[c]) continue;
    const k = pop(st.cands[c]);
    if (k < bc) { bc = k; best = c; }
  }
  const d = sol[best];
  const place = [{ cell: best, digit: d }];
  const multi = ctx.solutionCount != null && ctx.solutionCount > 1 ? ' Achtung: Das Rätsel hat mehr als eine Lösung, daher kann Logik allein es nicht beenden.' : '';
  return techUtil.mk(T.guess, `Keine logische Technik greift mehr.${multi} ${p.cn(best)} ${techUtil.setText(st.cands[best])} wird durch Ausprobieren bestimmt: Mit ${d} lässt sich das Rätsel zu Ende lösen ⇒ ${p.cn(best)} = ${d}`,
    { place, hl: { cells: [{ c: best, cls: 'focus' }], cands: techUtil.hlPlace(place) } });
}
T.guess = { id: 'guess', name: 'Raten (Ausprobieren)', level: 6, run: guess };

/* ---------- Hauptfunktion ---------- */
function solve(input, opts = {}) {
  const t0 = Date.now();
  let p;
  try { p = input && input.houses && input.sees ? input : compile(input); }
  catch (e) { return { ok: false, error: e.message, steps: [] }; }
  const st = State.initial(p);
  const initial = st.snapshot();
  const base = { puzzle: p, initial, steps: [], warnings: p.warnings };
  const bad0 = st.contradiction();
  if (bad0) return Object.assign(base, { ok: false, error: 'Die Vorgaben widersprechen sich: ' + bad0 });
  const bf = bruteForce(p, st, 2, { maxNodes: opts.maxNodes || 150000 });
  if (!bf.aborted && bf.count === 0) return Object.assign(base, { ok: false, error: 'Das Rätsel hat keine Lösung.', solutionCount: 0 });
  const ctx = { unique: !bf.aborted && bf.count === 1, solution: bf.solution, solutionCount: bf.aborted ? null : bf.count };
  const disabled = new Set(opts.disabled || []);
  if (opts.allowGuess === false) disabled.add('guess');
  const techs = TECH_ORDER.map(id => T[id]).filter(t => t && !disabled.has(t.id));
  const steps = [];
  let stuck = false, error = null;
  const maxSteps = opts.maxSteps || 3000;
  const st2 = st;
  while (!st2.isSolved()) {
    if (steps.length >= maxSteps) { error = 'Abbruch: zu viele Schritte.'; break; }
    let step = null;
    for (const t of techs) { step = t.run(st2, ctx); if (step) break; }
    if (!step) { stuck = true; break; }
    if (step.contradiction) { error = 'Widerspruch: ' + step.text; break; }
    step.before = st2.snapshot();
    st2.apply(step);
    steps.push(step);
    if (opts.onStep) opts.onStep(step, steps.length);
    const bad = st2.contradiction();
    if (bad) { error = `Nach Schritt ${steps.length} (${step.name}) entstand ein Widerspruch: ${bad}`; break; }
  }
  // Statistik und Bewertung
  const statMap = new Map();
  let maxLevel = 0, hardest = null;
  for (const s of steps) {
    const e = statMap.get(s.name) || { name: s.name, level: s.level, count: 0 };
    e.count++;
    statMap.set(s.name, e);
    if (s.level > maxLevel) { maxLevel = s.level; hardest = s.name; }
  }
  const stats = [...statMap.values()].sort((a, b) => a.level - b.level || b.count - a.count);
  return Object.assign(base, {
    ok: !error, error, stuck, solved: st2.isSolved(), steps, final: st2.snapshot(),
    solutionCount: ctx.solutionCount, unique: ctx.unique, solution: ctx.solution ? Array.from(ctx.solution) : null,
    rating: { level: maxLevel, name: LEVEL_NAMES[maxLevel] || '–', hardest }, stats, ms: Date.now() - t0,
  });
}

Object.assign(SE, { solve, bruteForce, LEVEL_NAMES, TECH_ORDER, shuffle });
})();
