/*
 * Sudoku-Löser · Ketten
 * X-Kette, XY-Kette, alternierende Ketten (AIC) und Forcing-Ketten.
 * Knoten sind Kandidaten (Zelle, Ziffer). Starke Verbindung „=“: mindestens
 * einer der beiden ist wahr. Schwache Verbindung „–“: höchstens einer ist wahr.
 */
(function () {
'use strict';
const SE = globalThis.SudokuEngine;
const { bit, pop, digitsOf, joinDe, cageAnalysis, T, techUtil } = SE;
const { mk, elimSummary, hlElims, hlPlace } = techUtil;

function buildStrong(st, o) {
  const p = st.p, N = p.N;
  const adj = new Array(p.n * N);
  const node = (c, d) => c * N + d - 1;
  const add = (u, v) => { (adj[u] || (adj[u] = [])).push(v); (adj[v] || (adj[v] = [])).push(u); };
  if (o.cells) for (let c = 0; c < p.n; c++) {
    if (st.values[c] || pop(st.cands[c]) !== 2) continue;
    const [x, y] = digitsOf(st.cands[c]);
    add(node(c, x), node(c, y));
  }
  const digitOk = d => !o.digit || o.digit === d;
  if (o.houses) for (const h of p.fullHouses) {
    let placed = 0;
    for (const c of h.cells) if (st.values[c]) placed |= bit(st.values[c]);
    for (let d = 1; d <= N; d++) {
      if (!digitOk(d) || (placed & bit(d))) continue;
      const P = h.cells.filter(c => !st.values[c] && (st.cands[c] & bit(d)));
      if (P.length === 2) add(node(P[0], d), node(P[1], d));
    }
  }
  if (o.cages) for (const sc of p.cages) {
    if (!sc.distinct) continue;
    const a = cageAnalysis(st, sc);
    if (!a.ok) continue;
    for (const d of digitsOf(a.required)) {
      if (!digitOk(d)) continue;
      const P = a.free.filter(c => st.cands[c] & bit(d));
      if (P.length === 2) add(node(P[0], d), node(P[1], d));
    }
  }
  return adj;
}

// Was folgt, wenn „A oder X“ wahr ist?
function chainResult(st, A, X) {
  const p = st.p, N = p.N, n = p.n;
  const ca = (A / N) | 0, da = (A % N) + 1, cx = (X / N) | 0, dx = (X % N) + 1;
  if (A === X) return { place: [{ cell: ca, digit: da }], elim: [], count: 1 };
  const elim = [];
  if (ca === cx) {
    for (const d of digitsOf(st.cands[ca])) if (d !== da && d !== dx) elim.push({ cell: ca, digit: d });
  } else if (da === dx) {
    for (let q = 0; q < n; q++) {
      if (q === ca || q === cx || st.values[q] || !(st.cands[q] & bit(da))) continue;
      if (p.sees[q * n + ca] && p.sees[q * n + cx]) elim.push({ cell: q, digit: da });
    }
  } else if (p.sees[ca * n + cx]) {
    if (st.cands[ca] & bit(dx)) elim.push({ cell: ca, digit: dx });
    if (st.cands[cx] & bit(da)) elim.push({ cell: cx, digit: da });
  }
  return elim.length ? { place: [], elim, count: elim.length } : null;
}

function searchChains(st, o) {
  const p = st.p, N = p.N, n = p.n, total = n * N;
  const adj = buildStrong(st, o);
  const parOff = new Int32Array(total), parOn = new Int32Array(total);
  const depth = new Int16Array(total * 2);
  let best = null;
  const reconstruct = s => {
    const path = [s];
    for (;;) {
      const node = s >> 1, on = s & 1;
      const par = on ? parOn[node] : parOff[node];
      if (par === -1) break;
      s = par - 1;
      path.unshift(s);
    }
    return path;
  };
  for (let A = 0; A < total; A++) {
    if (!adj[A]) continue;
    parOff.fill(0); parOn.fill(0);
    const queue = [A * 2];
    parOff[A] = -1; depth[A * 2] = 0;
    for (let qi = 0; qi < queue.length; qi++) {
      const s = queue[qi], u = s >> 1, on = s & 1, dep = depth[s];
      const lim = best ? Math.min(o.maxLen, best.len) : o.maxLen;
      if (dep + 1 > lim) continue;
      if (!on) {
        for (const v of adj[u] || []) {
          if (parOn[v]) continue;
          parOn[v] = s + 1; depth[v * 2 + 1] = dep + 1; queue.push(v * 2 + 1);
          const res = chainResult(st, A, v);
          if (!res) continue;
          const len = dep + 1;
          if (!best || len < best.len || (len === best.len && res.count > best.res.count)) best = { len, A, X: v, res, path: reconstruct(v * 2 + 1) };
        }
      } else {
        const c = (u / N) | 0, d = (u % N) + 1;
        const visit = v => { if (parOff[v]) return; parOff[v] = s + 1; depth[v * 2] = dep + 1; queue.push(v * 2); };
        if (o.sameCell) for (const e of digitsOf(st.cands[c])) if (e !== d) visit(c * N + e - 1);
        for (const q of p.peers[c]) if (!st.values[q] && (st.cands[q] & bit(d))) visit(q * N + d - 1);
      }
    }
  }
  return best;
}

function chainStep(st, best, tech, title) {
  const p = st.p, N = p.N;
  const lab = s => { const u = s >> 1; return `${p.cn((u / N) | 0)}(${(u % N) + 1})`; };
  let notation = lab(best.path[0]);
  for (let i = 1; i < best.path.length; i++) notation += ((best.path[i] & 1) ? ' = ' : ' – ') + lab(best.path[i]);
  const ca = (best.A / N) | 0, da = (best.A % N) + 1, cx = (best.X / N) | 0, dx = (best.X % N) + 1;
  const cands = best.path.map(s => { const u = s >> 1; return { c: (u / N) | 0, d: (u % N) + 1, cls: (s & 1) ? 'a' : 'b' }; });
  const links = [];
  for (let i = 1; i < best.path.length; i++) {
    const u = best.path[i - 1] >> 1, v = best.path[i] >> 1;
    links.push({ c1: (u / N) | 0, d1: (u % N) + 1, c2: (v / N) | 0, d2: (v % N) + 1, strong: !!(best.path[i] & 1) });
  }
  let text;
  if (best.res.place.length) {
    text = `${title}: ${notation}. Wäre ${p.cn(ca)} nicht ${da}, so folgte über die Kette, dass ${p.cn(ca)} doch ${da} ist – ein Widerspruch ⇒ ${p.cn(ca)} = ${da}`;
  } else {
    text = `${title}: ${notation}. Ist ${p.cn(ca)} nicht ${da}, folgt über die Kette ${p.cn(cx)} = ${dx}. Also gilt ${p.cn(ca)} = ${da} oder ${p.cn(cx)} = ${dx} ⇒ ${elimSummary(p, best.res.elim)}`;
  }
  return mk(tech, text, { place: best.res.place, elim: best.res.elim, hl: { cands: [...cands, ...hlElims(best.res.elim), ...hlPlace(best.res.place)], links } });
}

function xChain(st) {
  let best = null;
  for (let d = 1; d <= st.p.N; d++) {
    const b = searchChains(st, { digit: d, houses: true, cages: true, maxLen: 13 });
    if (b && (!best || b.len < best.len || (b.len === best.len && b.res.count > best.res.count))) best = b;
  }
  return best ? chainStep(st, best, T.xChain, `X-Kette auf ${(best.A % st.p.N) + 1}`) : null;
}
function xyChain(st) {
  const best = searchChains(st, { cells: true, maxLen: 15 });
  return best ? chainStep(st, best, T.xyChain, 'XY-Kette') : null;
}
function aic(st) {
  const best = searchChains(st, { cells: true, houses: true, cages: true, sameCell: true, maxLen: 13 });
  return best ? chainStep(st, best, T.aic, 'Alternierende Kette') : null;
}

/* ---------- Forcing-Ketten: Annahmen mit einfachen Techniken weiterverfolgen ---------- */
const { cageAnalysis: CA, sumAnalysis: SA, relGroupAnalysis: RA, lowDigit: LD } = SE;

// Ein schneller Folgerungsschritt ohne Erklärungstext: Einer, dann Varianten-Regeln.
// Rückgabe: true (Fortschritt), false (nichts), oder ein Text (Widerspruch).
function fastStep(st, trace) {
  const p = st.p;
  const place = (c, d) => { st.place(c, d); trace.push({ place: [{ cell: c, digit: d }] }); };
  for (let c = 0; c < p.n; c++) {
    if (st.values[c] || pop(st.cands[c]) !== 1) continue;
    place(c, LD(st.cands[c]));
    return true;
  }
  for (const h of p.houseOrder) {
    if (!h.full) continue;
    let once = 0, twice = 0, placed = 0;
    for (const c of h.cells) {
      if (st.values[c]) placed |= bit(st.values[c]);
      else { const m = st.cands[c]; twice |= once & m; once |= m; }
    }
    const hs = once & ~twice & ~placed;
    if (!hs) continue;
    const d = LD(hs);
    place(h.cells.find(c => !st.values[c] && (st.cands[c] & bit(d))), d);
    return true;
  }
  let progress = false;
  const apply = el => { for (const e of el) st.elim(e.cell, e.digit); if (el.length) progress = true; };
  for (const g of p.relGroups) {
    const r = RA(st, g);
    if (!r.ok) return `${g.desc} – nicht erfüllbar.`;
    apply(r.elim);
  }
  if (progress) return true;
  for (const sc of p.cages) {
    const r = sc.distinct ? CA(st, sc) : SA(st, sc, 5000);
    if (!r.ok) return `${sc.name} ist nicht erfüllbar.`;
    apply(r.elim);
  }
  for (const sc of [...p.otherSums, ...st.virtual]) {
    const r = SA(st, sc, 5000);
    if (!r.ok) return `${sc.desc} ist nicht erfüllbar.`;
    apply(r.elim);
  }
  return progress;
}

function propagate(st, ctx, maxSteps = 200, tier = 1) {
  const trace = [];
  const extra = tier === 2 ? [T.lockedCandidates, T.nakedPair, T.hiddenPair] : [];
  for (let i = 0; i < maxSteps; i++) {
    const bad = st.contradiction();
    if (bad) return { contradiction: bad, trace };
    if (st.isSolved()) return { solved: true, trace };
    const r = fastStep(st, trace);
    if (typeof r === 'string') return { contradiction: r, trace };
    if (r) continue;
    let step = null;
    for (const t of extra) { step = t.run(st, ctx); if (step) break; }
    if (!step) return { trace };
    if (step.contradiction) return { contradiction: step.text, trace };
    st.apply(step);
    trace.push(step);
  }
  return { trace };
}

function traceText(p, trace, stopCell = -1) {
  const pl = [];
  for (const s of trace) for (const x of s.place) {
    pl.push(`${p.cn(x.cell)}=${x.digit}`);
    if (x.cell === stopCell) return shorten(pl);
  }
  return shorten(pl);
}
function shorten(pl) {
  if (!pl.length) return '(direkt)';
  if (pl.length <= 8) return pl.join(' → ');
  return pl.slice(0, 7).join(' → ') + ` → … (${pl.length} Folgerungen)`;
}

function forcing(st, ctx) {
  return forcingTier(st, ctx, 1) || forcingTier(st, ctx, 2);
}

function forcingTier(st, ctx, tier) {
  const p = st.p, n = p.n;
  const branch = (cell, digit) => { const s = st.clone(); s.place(cell, digit); return { cell, digit, s, r: propagate(s, ctx, 150, tier) }; };

  const contraStep = (b, others, kindText) => {
    const elim = [{ cell: b.cell, digit: b.digit }];
    return mk(T.forcing, `${kindText}Annahme ${p.cn(b.cell)} = ${b.digit}: ${traceText(p, b.r.trace)} ⇒ Widerspruch: ${b.r.contradiction} Also ist ${p.cn(b.cell)} ≠ ${b.digit}.`,
      { name: 'Forcing-Kette (Widerspruch)', elim, hl: { cells: [{ c: b.cell, cls: 'focus' }], cands: hlElims(elim) } });
  };

  const commonStep = (branches, intro, label, focusHl) => {
    // gemeinsame Platzierung, die im ersten Zweig am frühesten auftaucht
    for (const s of branches[0].r.trace) for (const x of s.place) {
      if (st.values[x.cell]) continue;
      if (branches.every(b => b.s.values[x.cell] === x.digit)) {
        const place = [{ cell: x.cell, digit: x.digit }];
        const parts = branches.map(b => `Bei ${p.cn(b.cell)} = ${b.digit}: ${traceText(p, b.r.trace, x.cell)}.`);
        return mk(T.forcing, `${intro} ${parts.join(' ')} In jedem Fall gilt ${p.cn(x.cell)} = ${x.digit}.`,
          { name: label, place, hl: { cells: focusHl, cands: hlPlace(place) } });
      }
    }
    const elim = [];
    for (let q = 0; q < n; q++) {
      if (st.values[q]) continue;
      for (const d of digitsOf(st.cands[q])) {
        if (branches.every(b => (b.s.values[q] ? b.s.values[q] !== d : !(b.s.cands[q] & bit(d))))) elim.push({ cell: q, digit: d });
      }
    }
    if (!elim.length) return null;
    const parts = branches.map(b => `Bei ${p.cn(b.cell)} = ${b.digit}: ${traceText(p, b.r.trace)}.`);
    return mk(T.forcing, `${intro} ${parts.join(' ')} In jedem Fall gilt ${elimSummary(p, elim)}.`,
      { name: label, elim, hl: { cells: focusHl, cands: hlElims(elim) } });
  };

  // 1) Zellen mit zwei Kandidaten: kürzester Widerspruch
  const biv = [];
  for (let c = 0; c < n; c++) if (!st.values[c] && pop(st.cands[c]) === 2) biv.push(c);
  const cellResults = [];
  let bestContra = null;
  for (const c of biv) {
    const br = digitsOf(st.cands[c]).map(d => branch(c, d));
    cellResults.push(br);
    for (const b of br) {
      if (!b.r.contradiction) continue;
      if (br.every(x => x.r.contradiction)) return { contradiction: true, text: `${p.cn(c)} kann keine Ziffer mehr aufnehmen.` };
      if (!bestContra || b.r.trace.length < bestContra.r.trace.length) bestContra = b;
    }
  }
  if (bestContra) return contraStep(bestContra, null, '');
  // 2) gemeinsame Folgerungen beider Möglichkeiten einer Zelle
  for (const br of cellResults) {
    const c = br[0].cell;
    const s = commonStep(br, `Zellen-Forcing-Kette: ${p.cn(c)} ist ${joinDe(br.map(b => String(b.digit)))}.`, 'Zellen-Forcing-Kette', [{ c, cls: 'focus' }]);
    if (s) return s;
  }
  // 3) Häuser, in denen eine Ziffer nur zwei Plätze hat
  for (const h of p.houseOrder) {
    if (!h.full) continue;
    for (let d = 1; d <= p.N; d++) {
      if (h.cells.some(c => st.values[c] === d)) continue;
      const P = h.cells.filter(c => !st.values[c] && (st.cands[c] & bit(d)));
      if (P.length !== 2) continue;
      const br = P.map(c => branch(c, d));
      const bad = br.find(b => b.r.contradiction);
      if (bad) return contraStep(bad, br, `In ${h.name} steht die ${d} in ${joinDe(P.map(p.cn))}. `);
      const s = commonStep(br, `Haus-Forcing-Kette: In ${h.name} kann die ${d} nur in ${joinDe(P.map(p.cn))} stehen.`, 'Haus-Forcing-Kette', P.map(c => ({ c, cls: 'focus' })));
      if (s) return s;
    }
  }
  // 4) Zellen mit drei Kandidaten
  for (let c = 0; c < n; c++) {
    if (st.values[c] || pop(st.cands[c]) !== 3) continue;
    const br = digitsOf(st.cands[c]).map(d => branch(c, d));
    const bad = br.find(b => b.r.contradiction);
    if (bad) return contraStep(bad, br, '');
    const s = commonStep(br, `Zellen-Forcing-Kette: ${p.cn(c)} ist ${joinDe(br.map(b => String(b.digit)))}.`, 'Zellen-Forcing-Kette', [{ c, cls: 'focus' }]);
    if (s) return s;
  }
  // 5) Einzelne Annahmen in Zellen mit mehr Kandidaten: führt eine zum Widerspruch?
  let bestBad = null;
  for (let c = 0; c < n && tier === 1; c++) {
    if (st.values[c] || pop(st.cands[c]) < 4) continue;
    for (const d of digitsOf(st.cands[c])) {
      const b = branch(c, d);
      if (b.r.contradiction && (!bestBad || b.r.trace.length < bestBad.r.trace.length)) bestBad = b;
    }
  }
  if (bestBad) return contraStep(bestBad, null, '');
  return null;
}

T.xChain = { id: 'xChain', name: 'X-Kette', level: 4, run: xChain };
T.xyChain = { id: 'xyChain', name: 'XY-Kette', level: 5, run: xyChain };
T.aic = { id: 'aic', name: 'Alternierende Kette (AIC)', level: 5, run: aic };
T.forcing = { id: 'forcing', name: 'Forcing-Kette', level: 5, run: forcing };
SE.propagate = propagate;
})();
