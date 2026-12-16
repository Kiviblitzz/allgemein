/*
 * Sudoku-Löser · Analysen ohne Erklärungstext
 * Käfig-Kombinationen, allgemeine Summen (Pfeile, Summenlinien, 45-Regel)
 * und Zwei-Zellen-Beziehungen. Die Techniken und der Backtracking-Löser
 * nutzen dieselben Funktionen.
 */
(function () {
'use strict';
const SE = globalThis.SudokuEngine;
const { bit, pop, digitsOf } = SE;

/* ---------- Käfige mit verschiedenen Ziffern: Kombinationen + Zuordnung ---------- */

// Alle Teilmengen von `avail` mit k Ziffern und Summe `target` (als Bitmasken).
function combosFor(avail, k, target, N) {
  const out = [];
  (function rec(d, left, sum, mask) {
    if (left === 0) { if (sum === target) out.push(mask); return; }
    if (d > N) return;
    const minS = left * d + (left * (left - 1)) / 2;
    const maxS = left * N - (left * (left - 1)) / 2;
    if (sum + minS > target || sum + maxS < target) return;
    if (avail & bit(d)) rec(d + 1, left - 1, sum + d, mask | bit(d));
    rec(d + 1, left, sum, mask);
  })(1, k, 0, 0);
  return out;
}

// Perfekte Zuordnung Zellen→Ziffern (Kuhn); optional mit fester Kante fixCell→fixDigit.
function findMatching(masks, fixCell, fixDigit) {
  const k = masks.length;
  const owner = new Int8Array(17).fill(-1);
  const assign = new Int8Array(k);
  const fixBit = fixCell >= 0 ? bit(fixDigit) : 0;
  if (fixCell >= 0) { owner[fixDigit] = fixCell; assign[fixCell] = fixDigit; }
  let visited = 0;
  const augment = i => {
    let m = masks[i] & ~fixBit & ~visited;
    while (m) {
      const b = m & -m; m &= m - 1;
      if (visited & b) continue;
      visited |= b;
      const d = 32 - Math.clz32(b);
      if (owner[d] < 0 || augment(owner[d])) { owner[d] = i; assign[i] = d; return true; }
    }
    return false;
  };
  for (let i = 0; i < k; i++) {
    if (i === fixCell) continue;
    visited = 0;
    if (!augment(i)) return null;
  }
  return assign;
}

/** Analyse eines Käfigs mit lauter verschiedenen Ziffern. */
function cageAnalysis(st, sc) {
  const p = st.p, N = p.N;
  let rem = sc.target, used = 0;
  const free = [];
  for (const c of sc.cells) {
    const v = st.values[c];
    if (v) { if (used & bit(v)) return { ok: false }; used |= bit(v); rem -= v; } else free.push(c);
  }
  if (!free.length) return { ok: rem === 0, elim: [], combos: [], required: 0, free, rem };
  let avail = 0;
  for (const c of free) avail |= st.cands[c];
  avail &= ~used;
  const raw = combosFor(avail, free.length, rem, N);
  const support = new Int32Array(free.length);
  const combos = [];
  for (const combo of raw) {
    const masks = free.map(c => st.cands[c] & combo);
    if (masks.some(m => !m)) continue;
    const first = findMatching(masks, -1, 0);
    if (!first) continue;
    combos.push(combo);
    const sup = new Int32Array(free.length);
    first.forEach((d, i) => { sup[i] |= bit(d); });
    for (let i = 0; i < free.length; i++) {
      for (const d of digitsOf(masks[i] & ~sup[i])) {
        const m2 = findMatching(masks, i, d);
        if (m2) m2.forEach((dd, j) => { sup[j] |= bit(dd); });
      }
    }
    for (let i = 0; i < free.length; i++) support[i] |= sup[i];
  }
  if (!combos.length) return { ok: false, combos: [], free, rem };
  const elim = [];
  free.forEach((c, i) => { for (const d of digitsOf(st.cands[c] & ~support[i])) elim.push({ cell: c, digit: d }); });
  let required = p.full;
  for (const m of combos) required &= m;
  return { ok: true, elim, combos, required, free, rem, used };
}

/* ---------- Allgemeine lineare Summe Σ k_i·x_i = Ziel (k_i = ±1) ---------- */
/**
 * Verschiedenheit wird nur zwischen Zellen erzwungen, die sich sehen.
 * Erst eine schnelle DP-Abschätzung, dann eine exakte Suche mit Budget;
 * ist das Budget erschöpft, gilt der Rest als möglich (bleibt korrekt, nur schwächer).
 */
function sumAnalysis(st, sc, budget = 60000) {
  const p = st.p, N = p.N, n = p.n;
  const cells = sc.cells, co = sc.coeffs, m = cells.length, T = sc.target;
  const masks = cells.map(c => st.mask(c));
  if (masks.some(x => !x)) return { ok: false };
  const order = [...Array(m).keys()].sort((a, b) => pop(masks[a]) - pop(masks[b]));
  const OFF = N * m, W = 2 * OFF + 1;
  const suf = new Array(m + 1);
  suf[m] = new Uint8Array(W); suf[m][OFF] = 1;
  for (let t = m - 1; t >= 0; t--) {
    const s = new Uint8Array(W), nx = suf[t + 1], k = co[order[t]], ds = digitsOf(masks[order[t]]);
    for (let x = 0; x < W; x++) if (nx[x]) for (const d of ds) { const y = x + k * d; if (y >= 0 && y < W) s[y] = 1; }
    suf[t] = s;
  }
  if (T + OFF < 0 || T + OFF >= W || !suf[0][T + OFF]) return { ok: false };
  const pre = new Array(m + 1);
  pre[0] = new Uint8Array(W); pre[0][OFF] = 1;
  for (let t = 0; t < m; t++) {
    const s = new Uint8Array(W), pv = pre[t], k = co[order[t]], ds = digitsOf(masks[order[t]]);
    for (let x = 0; x < W; x++) if (pv[x]) for (const d of ds) { const y = x + k * d; if (y >= 0 && y < W) s[y] = 1; }
    pre[t + 1] = s;
  }
  // Relaxierte Unterstützung (ohne Verschiedenheit)
  const relaxed = new Int32Array(m);
  for (let t = 0; t < m; t++) {
    const k = co[order[t]];
    for (const d of digitsOf(masks[order[t]])) {
      for (let x = 0; x < W; x++) {
        if (!pre[t][x]) continue;
        const need = T + OFF - (x - OFF) - k * d; // Index in suf[t+1]
        if (need >= 0 && need < W && suf[t + 1][need]) { relaxed[t] |= bit(d); break; }
      }
    }
  }
  // Exakte Suche
  const val = new Int8Array(m), supported = new Int32Array(m);
  const oc = order.map(i => cells[i]);
  let nodes = 0, exhausted = false, fixT = -1, fixD = 0;
  const dfs = (t, sum) => {
    if (++nodes > budget) { exhausted = true; return false; }
    if (t === m) return sum === T;
    const needIdx = T - sum + OFF;
    if (needIdx < 0 || needIdx >= W || !suf[t][needIdx]) return false;
    let mk = masks[order[t]];
    if (t === fixT) mk &= bit(fixD);
    const ci = oc[t];
    for (let u = 0; u < t; u++) if (p.sees[ci * n + oc[u]]) mk &= ~bit(val[u]);
    const k = co[order[t]];
    while (mk) {
      const b = mk & -mk; mk &= mk - 1;
      const d = 32 - Math.clz32(b);
      val[t] = d;
      if (dfs(t + 1, sum + k * d)) return true;
      if (exhausted) return false;
    }
    return false;
  };
  outer:
  for (let t = 0; t < m; t++) {
    for (const d of digitsOf(relaxed[t])) {
      if (supported[t] & bit(d)) continue;
      fixT = t; fixD = d;
      if (dfs(0, 0)) { for (let u = 0; u < m; u++) supported[u] |= bit(val[u]); }
      else if (exhausted) {
        for (let u = 0; u < m; u++) supported[u] |= relaxed[u];
        break outer;
      }
    }
  }
  for (let t = 0; t < m; t++) if (!supported[t]) return { ok: false };
  const elim = [];
  for (let t = 0; t < m; t++) {
    const c = oc[t];
    if (st.values[c]) continue;
    for (const d of digitsOf(st.cands[c] & ~supported[t])) elim.push({ cell: c, digit: d });
  }
  return { ok: true, elim, exact: !exhausted };
}

/* ---------- Zwei-Zellen-Beziehungen einer Gruppe bis zum Stillstand ---------- */
function relGroupAnalysis(st, g) {
  // Schneller Weg für eine einzelne Beziehung: ein Durchgang genügt
  if (g.rels.length === 1) {
    const r = g.rels[0], ma = st.mask(r.a), mb = st.mask(r.b);
    let na = 0, nb = 0;
    for (let m = ma; m; m &= m - 1) { const b = m & -m; if (r.fwd[32 - Math.clz32(b)] & mb) na |= b; }
    for (let m = mb; m; m &= m - 1) { const b = m & -m; if (r.bwd[32 - Math.clz32(b)] & ma) nb |= b; }
    if (!na || !nb) return { ok: false };
    const elim = [];
    if (!st.values[r.a]) for (let m = ma & ~na; m; m &= m - 1) elim.push({ cell: r.a, digit: 32 - Math.clz32(m & -m) });
    if (!st.values[r.b]) for (let m = mb & ~nb; m; m &= m - 1) elim.push({ cell: r.b, digit: 32 - Math.clz32(m & -m) });
    return { ok: true, elim };
  }
  const map = new Map();
  for (const c of g.cells) map.set(c, st.mask(c));
  let changed = true, guard = 0;
  while (changed && guard++ < 200) {
    changed = false;
    for (const r of g.rels) {
      const ma = map.get(r.a), mb = map.get(r.b);
      let na = 0, nb = 0;
      for (let m = ma; m; m &= m - 1) { const b = m & -m; if (r.fwd[32 - Math.clz32(b)] & mb) na |= b; }
      for (let m = mb; m; m &= m - 1) { const b = m & -m; if (r.bwd[32 - Math.clz32(b)] & ma) nb |= b; }
      if (!na || !nb) return { ok: false };
      if (na !== ma) { map.set(r.a, na); changed = true; }
      if (nb !== mb) { map.set(r.b, nb); changed = true; }
    }
  }
  const elim = [];
  for (const c of g.cells) {
    if (st.values[c]) continue;
    for (const d of digitsOf(st.cands[c] & ~map.get(c))) elim.push({ cell: c, digit: d });
  }
  return { ok: true, elim };
}

/**
 * Exakte Analyse einer Gruppe von Beziehungen über mehrere Zellen: Für jeden
 * Kandidaten wird eine Belegung gesucht, die alle Beziehungen erfüllt und in
 * der sich sehende Zellen verschieden sind. Mit Budget (danach: alles erlaubt).
 */
function relExactAnalysis(st, cells, rels, budget = 20000) {
  const p = st.p, n = p.n, m = cells.length;
  const idx = new Map(cells.map((c, i) => [c, i]));
  const masks = cells.map(c => st.mask(c));
  if (masks.some(x => !x)) return { ok: false };
  const order = [...Array(m).keys()].sort((a, b) => pop(masks[a]) - pop(masks[b]));
  const pos = new Int32Array(m); order.forEach((v, t) => { pos[v] = t; });
  // Beziehungen je Position: Prüfung, sobald beide Enden belegt sind
  const checks = order.map(() => []);
  for (const r of rels) {
    const ia = idx.get(r.a), ib = idx.get(r.b);
    if (ia === undefined || ib === undefined) continue;
    const later = pos[ia] > pos[ib] ? ia : ib;
    checks[pos[later]].push(r);
  }
  const val = new Int8Array(m), sup = new Int32Array(m);
  const valOf = c => val[pos[idx.get(c)]];
  let nodes = 0, exhausted = false, fixT = -1, fixD = 0;
  const dfs = t => {
    if (++nodes > budget) { exhausted = true; return false; }
    if (t === m) return true;
    const ci = cells[order[t]];
    let mk = masks[order[t]];
    if (t === fixT) mk &= bit(fixD);
    for (let u = 0; u < t; u++) if (p.sees[ci * n + cells[order[u]]]) mk &= ~bit(val[u]);
    while (mk) {
      const b = mk & -mk; mk &= mk - 1;
      val[t] = 32 - Math.clz32(b);
      let ok = true;
      for (const r of checks[t]) if (!(r.fwd[valOf(r.a)] & bit(valOf(r.b)))) { ok = false; break; }
      if (ok && dfs(t + 1)) return true;
      if (exhausted) return false;
    }
    return false;
  };
  outer:
  for (let t = 0; t < m; t++) {
    for (const d of digitsOf(masks[order[t]])) {
      if (sup[t] & bit(d)) continue;
      fixT = t; fixD = d;
      if (dfs(0)) for (let u = 0; u < m; u++) sup[u] |= bit(val[u]);
      else if (exhausted) { for (let u = 0; u < m; u++) sup[u] = masks[order[u]]; break outer; }
    }
  }
  for (let t = 0; t < m; t++) if (!sup[t]) return { ok: false };
  const elim = [];
  for (let t = 0; t < m; t++) {
    const c = cells[order[t]];
    if (st.values[c]) continue;
    for (const d of digitsOf(st.cands[c] & ~sup[t])) elim.push({ cell: c, digit: d });
  }
  return { ok: true, elim, exact: !exhausted };
}

/* ---------- Exakte Regeln (Sandwich, Hochhaus, Linien …) ---------- */

/** Folge über ein volles Haus mit Zustandsautomat: dynamische Programmierung über (benutzte Ziffern, Zustand). */
function seqSupport(st, ex, masks, budget) {
  const m = ex.cells.length;
  const memo = new Map(), sup = new Int32Array(m);
  let nodes = 0, exhausted = false;
  const rec = (i, used, s) => {
    if (i === m) return ex.accept(s);
    const key = (s * 32 + i) * 65536 + used;
    const hit = memo.get(key);
    if (hit !== undefined) return hit;
    if (++nodes > budget) { exhausted = true; return false; }
    let ok = false;
    let mk = masks[i] & ~(ex.distinct ? used : 0);
    while (mk) {
      const b = mk & -mk; mk &= mk - 1;
      const d = 32 - Math.clz32(b);
      const s2 = ex.step(s, d, i);
      if (s2 < 0) continue;
      if (rec(i + 1, used | b, s2)) { sup[i] |= b; ok = true; }
      if (exhausted) return false;
    }
    memo.set(key, ok);
    return ok;
  };
  const any = rec(0, 0, ex.init);
  if (exhausted) return null;
  return any ? sup : new Int32Array(m);
}

/** Beliebige Zellen: Tiefensuche mit Teilprüfung; sich sehende Zellen sind verschieden. */
function dfsSupport(st, ex, masks, budget) {
  const p = st.p, n = p.n, cells = ex.cells, m = cells.length;
  const order = ex.order || [...Array(m).keys()];
  const vals = new Int8Array(m), sup = new Int32Array(m);
  const blockers = order.map((idx, t) => {
    const out = [];
    for (let u = 0; u < t; u++) if (ex.distinct || p.sees[cells[idx] * n + cells[order[u]]]) out.push(order[u]);
    return out;
  });
  let nodes = 0, exhausted = false, fixI = -1, fixD = 0;
  const dfs = t => {
    if (++nodes > budget) { exhausted = true; return false; }
    if (t === m) return ex.check(vals);
    const idx = order[t];
    let mk = masks[idx];
    if (idx === fixI) mk &= bit(fixD);
    for (const u of blockers[t]) mk &= ~bit(vals[u]);
    while (mk) {
      const b = mk & -mk; mk &= mk - 1;
      vals[idx] = 32 - Math.clz32(b);
      if ((!ex.partial || ex.partial(vals)) && dfs(t + 1)) return true;
      if (exhausted) { vals[idx] = 0; return false; }
    }
    vals[idx] = 0;
    return false;
  };
  for (let i = 0; i < m; i++) {
    for (const d of digitsOf(masks[i])) {
      if (sup[i] & bit(d)) continue;
      fixI = i; fixD = d;
      vals.fill(0);
      if (dfs(0)) { for (let u = 0; u < m; u++) sup[u] |= bit(vals[u]); }
      else if (exhausted) return null;
    }
  }
  return sup;
}

/** Wertet eine exakte Regel aus: welche Kandidaten passen in keine gültige Belegung? */
function exactAnalysis(st, ex, budget) {
  const masks = ex.cells.map(c => st.mask(c));
  if (masks.some(x => !x)) return { ok: false };
  const key = masks.join(',');
  const cache = ex._cache || (ex._cache = new Map());
  let sup = cache.get(key);
  if (sup === undefined) {
    sup = ex.type === 'seq' ? seqSupport(st, ex, masks, budget || 400000) : dfsSupport(st, ex, masks, budget || 60000);
    if (cache.size > 400) cache.clear();
    cache.set(key, sup);
  }
  if (!sup) return { ok: true, elim: [], exact: false };
  const elim = [];
  for (let i = 0; i < ex.cells.length; i++) {
    if (!sup[i]) return { ok: false };
    const c = ex.cells[i];
    if (st.values[c]) continue;
    for (const d of digitsOf(st.cands[c] & ~sup[i])) elim.push({ cell: c, digit: d });
  }
  return { ok: true, elim, exact: true, sup };
}

function exactHolds(ex, values) {
  const v = ex.cells.map(c => values[c]);
  if (ex.type === 'seq') {
    let s = ex.init, used = 0;
    for (let i = 0; i < v.length; i++) {
      if (ex.distinct) { if (used & bit(v[i])) return false; used |= bit(v[i]); }
      s = ex.step(s, v[i], i);
      if (s < 0) return false;
    }
    return ex.accept(s);
  }
  const vals = Int8Array.from(v);
  return (!ex.partial || ex.partial(vals)) && ex.check(vals);
}

/** Prüft ein vollständig ausgefülltes Gitter gegen alle Regeln. */
function verifyComplete(p, values) {
  const n = p.n;
  for (let c = 0; c < n; c++) if (p.active[c] && !(values[c] > 0)) return false;
  for (let c = 0; c < n; c++) for (const q of p.peers[c]) if (q > c && values[q] === values[c]) return false;
  for (const g of p.relGroups) for (const r of g.rels) if (!(r.fwd[values[r.a]] & bit(values[r.b]))) return false;
  for (const sc of [...p.cages, ...p.otherSums]) {
    let s = 0;
    sc.cells.forEach((c, i) => { s += sc.coeffs[i] * values[c]; });
    if (s !== sc.target) return false;
  }
  for (let c = 0; c < n; c++) if (p.active[c] && !(p.initMask[c] & bit(values[c]))) return false;
  for (const ex of p.exacts) if (!exactHolds(ex, values)) return false;
  return true;
}

Object.assign(SE, { combosFor, findMatching, cageAnalysis, sumAnalysis, relGroupAnalysis, relExactAnalysis, exactAnalysis, exactHolds, verifyComplete });
})();
