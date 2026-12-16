/*
 * Sudoku-Löser · Schrödinger-Sudoku
 * Ziffern 0–9 in einem 9×9-Gitter. Jede Zeile, Spalte und jeder Block enthält jede der zehn
 * Ziffern genau einmal – deshalb steht in jeder Zeile, Spalte und jedem Block genau eine
 * „Schrödinger-Zelle“ mit zwei Ziffern.
 * Eigenes Modell (Zellwert = Bitmaske über die Ziffern 0–9) mit Backtracking-Löser.
 */
(function () {
'use strict';
const SE = globalThis.SudokuEngine;

const ALL = 0x3ff;
const popc = m => { let k = 0; while (m) { m &= m - 1; k++; } return k; };
const digits = m => { const r = []; for (let d = 0; d < 10; d++) if (m & (1 << d)) r.push(d); return r; };

const HOUSES = [];
for (let r = 0; r < 9; r++) HOUSES.push([...Array(9).keys()].map(c => r * 9 + c));
for (let c = 0; c < 9; c++) HOUSES.push([...Array(9).keys()].map(r => r * 9 + c));
for (let b = 0; b < 9; b++) HOUSES.push([...Array(9).keys()].map(i => (3 * ((b / 3) | 0) + ((i / 3) | 0)) * 9 + 3 * (b % 3) + (i % 3)));
const HOF = [...Array(81).keys()].map(c => [(c / 9) | 0, 9 + (c % 9), 18 + 3 * ((c / 27) | 0) + (((c % 9) / 3) | 0)]);

/** Vorgaben einlesen: Zeichenkette mit „.“ für leer und „[12]“ für zwei Ziffern, oder Array von Masken/Strings. */
function parseGivens(g) {
  const out = new Array(81).fill(0);
  if (Array.isArray(g)) {
    g.forEach((v, i) => { out[i] = typeof v === 'number' ? v : [...String(v)].reduce((m, ch) => (/\d/.test(ch) ? m | (1 << +ch) : m), 0); });
    return out;
  }
  const s = String(g || '').replace(/\s|\|/g, '');
  let i = 0, k = 0;
  while (i < s.length && k < 81) {
    const ch = s[i];
    if (ch === '[') { const j = s.indexOf(']', i); out[k++] = [...s.slice(i + 1, j)].reduce((m, x) => m | (1 << +x), 0); i = j + 1; }
    else { out[k++] = /\d/.test(ch) ? 1 << +ch : 0; i++; }
  }
  return out;
}
const formatCell = m => (!m ? '.' : popc(m) === 1 ? String(digits(m)[0]) : '[' + digits(m).join('') + ']');
const formatGivens = gv => gv.map(formatCell).join('');

/**
 * Zählt Lösungen (bis limit). opts.random: Zufallsquelle für die Reihenfolge.
 * Liefert { count, solution, aborted }.
 */
function search(givens, limit = 2, opts = {}) {
  const val = new Int16Array(81), used = new Int16Array(27), pair = new Uint8Array(27), open = new Int8Array(27).fill(9);
  const maxNodes = opts.maxNodes || 400000, rnd = opts.random;
  let nodes = 0, count = 0, aborted = false, solution = null;
  const put = (c, m) => {
    val[c] = m;
    for (const h of HOF[c]) { used[h] |= m; open[h]--; if (popc(m) === 2) pair[h] = 1; }
  };
  const take = (c, m) => {
    val[c] = 0;
    for (const h of HOF[c]) { used[h] &= ~m; open[h]++; if (popc(m) === 2) pair[h] = 0; }
  };
  for (let c = 0; c < 81; c++) {
    const m = givens[c];
    if (!m) continue;
    for (const h of HOF[c]) if ((used[h] & m) || (popc(m) === 2 && pair[h])) return { count: 0, solution: null, aborted: false };
    put(c, m);
  }
  const feasible = () => {
    for (let h = 0; h < 27; h++) {
      const rem = ALL & ~used[h];
      if (popc(rem) !== open[h] + (pair[h] ? 0 : 1)) return false;
      let avail = 0, canPair = pair[h] ? 1 : 0;
      for (const c of HOUSES[h]) {
        if (val[c]) continue;
        const a = ALL & ~(used[HOF[c][0]] | used[HOF[c][1]] | used[HOF[c][2]]);
        avail |= a;
        if (!canPair && !pair[HOF[c][0]] && !pair[HOF[c][1]] && !pair[HOF[c][2]] && popc(a) >= 2) canPair = 1;
      }
      if ((avail & rem) !== rem || !canPair) return false;
    }
    return true;
  };
  const optionsOf = c => {
    const a = ALL & ~(used[HOF[c][0]] | used[HOF[c][1]] | used[HOF[c][2]]);
    const ds = digits(a), out = ds.map(d => 1 << d);
    if (!pair[HOF[c][0]] && !pair[HOF[c][1]] && !pair[HOF[c][2]]) for (let i = 0; i < ds.length; i++) for (let j = i + 1; j < ds.length; j++) out.push((1 << ds[i]) | (1 << ds[j]));
    return out;
  };
  const rec = () => {
    if (aborted || count >= limit) return;
    if (++nodes > maxNodes) { aborted = true; return; }
    if (!feasible()) return;
    let best = -1, bo = null;
    for (let c = 0; c < 81; c++) {
      if (val[c]) continue;
      const o = optionsOf(c);
      if (!bo || o.length < bo.length) { best = c; bo = o; if (o.length <= 1) break; }
    }
    if (best < 0) { count++; if (!solution) solution = Array.from(val); return; }
    if (rnd) for (let i = bo.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [bo[i], bo[j]] = [bo[j], bo[i]]; }
    for (const m of bo) {
      put(best, m);
      rec();
      take(best, m);
      if (aborted || count >= limit) return;
    }
  };
  rec();
  return { count, solution, aborted, nodes };
}

function check(values) {
  for (const h of HOUSES) {
    let m = 0, k = 0;
    for (const c of h) { if (!values[c] || (m & values[c])) return false; m |= values[c]; if (popc(values[c]) === 2) k++; }
    if (m !== ALL || k !== 1) return false;
  }
  return true;
}

function generate(seed, opts = {}) {
  const rnd = SE.gen.rng(seed);
  const full = search(new Array(81).fill(0), 1, { random: rnd, maxNodes: 2000000 });
  if (!full.solution) return null;
  const sol = full.solution;
  const g = sol.slice();
  const order = SE.shuffle([...Array(81).keys()], rnd);
  for (const c of order) {
    const sym = 80 - c, o1 = g[c], o2 = g[sym];
    g[c] = 0; g[sym] = 0;
    const r = search(g, 2, { maxNodes: opts.maxNodes || 60000 });
    if (r.aborted || r.count !== 1) { g[c] = o1; g[sym] = o2; }
  }
  return { def: { layout: 'schroedinger', title: opts.title || 'Schrödinger', variant: 'schroedinger', givens: formatGivens(g) }, solution: sol };
}

SE.schroedinger = { parseGivens, formatGivens, formatCell, search, check, generate, digits, popc, HOUSES };
})();

/* Gemeinsame Aufgaben für Oberfläche und Rechen-Arbeiter (nur einfache Daten hinein und heraus). */
(function () {
'use strict';
const SE = globalThis.SudokuEngine;
SE.runTask = function (cmd, args) {
  if (cmd === 'brute') {
    if (args.def.layout === 'schroedinger') {
      const r = SE.schroedinger.search(SE.schroedinger.parseGivens(args.def.givens), 2, { maxNodes: args.maxNodes || 2000000 });
      return { count: r.count, solution: r.solution, aborted: r.aborted };
    }
    const p = SE.compile(args.def);
    const st = SE.State.initial(p);
    if (st.contradiction()) return { count: 0, solution: null, aborted: false };
    const r = SE.bruteForce(p, st, 2, { maxNodes: args.maxNodes || 400000 });
    return { count: r.count, solution: r.solution ? Array.from(r.solution) : null, aborted: r.aborted };
  }
  if (cmd === 'solve') {
    const r = SE.solve(args.def, args.opts || {});
    return {
      ok: r.ok, error: r.error, solved: r.solved, stuck: r.stuck, rating: r.rating, stats: r.stats, ms: r.ms,
      solutionCount: r.solutionCount, unique: r.unique, solution: r.solution, final: r.final, initial: r.initial,
      steps: (r.steps || []).map(s => ({ tech: s.tech, name: s.name, level: s.level, text: s.text, place: s.place, elim: s.elim, hl: s.hl, before: s.before })),
    };
  }
  if (cmd === 'hint') {
    // Nächste Schritte ab dem aktuellen Spielstand, bis eine Ziffer feststeht
    const p = SE.compile(args.def);
    const st = SE.State.initial(p);
    const bf = SE.bruteForce(p, st, 2, { maxNodes: 300000 });
    const ctx = { unique: !bf.aborted && bf.count === 1, solution: bf.solution, solutionCount: bf.aborted ? null : bf.count };
    for (const [c, v] of args.placed || []) if (!st.values[c]) st.place(c, v);
    const bad = st.contradiction();
    if (bad) return { error: bad, steps: [] };
    const techs = SE.TECH_ORDER.map(id => SE.T[id]).filter(Boolean);
    const steps = [];
    const max = args.all ? 4000 : 80;
    while (!st.isSolved() && steps.length < max) {
      let step = null;
      for (const t of techs) { step = t.run(st, ctx); if (step) break; }
      if (!step) break;
      if (step.contradiction) return { error: step.text, steps: [] };
      step.before = st.snapshot();
      st.apply(step);
      steps.push({ tech: step.tech, name: step.name, level: step.level, text: step.text, place: step.place, elim: step.elim, hl: step.hl, before: step.before });
      if (step.place.length && !args.all) break;
    }
    return { steps, solved: st.isSolved() };
  }
  if (cmd === 'generate') {
    const g = SE.gen.generate(args.type, args.seed, args.opts || {});
    if (!g) return null;
    return { def: g.def.layout === 'schroedinger' ? g.def : SE.exportDef(g.def), solution: g.solution };
  }
  throw new Error('Unbekannte Aufgabe: ' + cmd);
};
})();
