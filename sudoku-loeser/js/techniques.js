/*
 * Sudoku-Löser · Menschliche Techniken
 * Jede Technik sucht im aktuellen Zustand nach genau einer Anwendung und
 * liefert einen Schritt { name, level, text, place, elim, hl } oder null.
 * Der Löser probiert die Techniken immer von leicht nach schwer.
 */
(function () {
'use strict';
const SE = globalThis.SudokuEngine;
const { bit, pop, digitsOf, lowDigit, joinDe, cageAnalysis, sumAnalysis, relGroupAnalysis, relExactAnalysis, exactAnalysis } = SE;

/* ---------- Text-Hilfen ---------- */
const setText = m => '{' + digitsOf(m).join(',') + '}';
const cellsText = (p, cells) => joinDe(cells.map(p.cn));

/** Fasst Eliminierungen kurz zusammen, z. B. „Z1S2, Z1S3 ≠ 4; Z5S5 ≠ 3,8“. */
function elimSummary(p, elims) {
  const byCell = new Map();
  for (const { cell, digit } of elims) byCell.set(cell, (byCell.get(cell) || 0) | bit(digit));
  const byMask = new Map();
  for (const [c, m] of byCell) { if (!byMask.has(m)) byMask.set(m, []); byMask.get(m).push(c); }
  return [...byMask].map(([m, cs]) => `${cs.sort((a, b) => a - b).map(p.cn).join(', ')} ≠ ${digitsOf(m).join(',')}`).join('; ');
}
function placeSummary(p, places) { return places.map(x => `${p.cn(x.cell)} = ${x.digit}`).join(', '); }

function mk(tech, text, o = {}) {
  return {
    tech: tech.id, name: o.name || tech.name, level: o.level || tech.level, text,
    place: o.place || [], elim: o.elim || [], hl: o.hl || {}, addVirtual: o.addVirtual || null,
  };
}
const contradictionStep = text => ({ contradiction: true, text });

const T = {}; // Technik-Beschreibungen, unten befüllt
const def = (id, name, level, run, extra = {}) => { T[id] = Object.assign({ id, name, level, run }, extra); };

// Hervorhebungs-Helfer
const hlElims = elims => elims.map(e => ({ c: e.cell, d: e.digit, cls: 'elim' }));
const hlPlace = places => places.map(e => ({ c: e.cell, d: e.digit, cls: 'place' }));

/* ---------- Einer ---------- */
function fullHouse(st) {
  const p = st.p;
  for (const h of p.houseOrder) {
    if (!h.full) continue;
    let free = -1, cnt = 0, have = 0;
    for (const c of h.cells) { if (st.values[c]) have |= bit(st.values[c]); else { cnt++; free = c; } }
    if (cnt !== 1) continue;
    const m = h.need & ~have;
    if (pop(m) !== 1) continue;
    const d = lowDigit(m);
    if (!(st.cands[free] & bit(d))) continue;
    const place = [{ cell: free, digit: d }];
    return mk(T.fullHouse, `In ${h.name} ist nur noch ${p.cn(free)} frei – dort fehlt die ${d}.`,
      { place, hl: { houses: [h.id], cands: hlPlace(place) } });
  }
  return null;
}

function nakedSingle(st) {
  const p = st.p;
  for (let c = 0; c < p.n; c++) {
    if (st.values[c] || pop(st.cands[c]) !== 1) continue;
    const d = lowDigit(st.cands[c]);
    const place = [{ cell: c, digit: d }];
    return mk(T.nakedSingle, `${p.cn(c)} hat nur noch einen Kandidaten: ${d}. Alle anderen Ziffern sind durch Zellen ausgeschlossen, die ${p.cn(c)} sieht.`,
      { place, hl: { cells: [{ c, cls: 'focus' }], cands: hlPlace(place) } });
  }
  return null;
}

function hiddenSingle(st) {
  const p = st.p;
  for (const h of p.houseOrder) {
    if (!h.full) continue;
    let once = 0, twice = 0, placed = 0;
    for (const c of h.cells) {
      if (st.values[c]) placed |= bit(st.values[c]);
      else { const m = st.cands[c]; twice |= once & m; once |= m; }
    }
    const hs = once & ~twice & ~placed & h.need;
    if (!hs) continue;
    const d = lowDigit(hs);
    const pos = h.cells.find(c => !st.values[c] && (st.cands[c] & bit(d)));
    const place = [{ cell: pos, digit: d }];
    return mk(T.hiddenSingle, `In ${h.name} kann die ${d} nur in ${p.cn(pos)} stehen.`,
      { place, hl: { houses: [h.id], cands: hlPlace(place) } });
  }
  return null;
}

/* ---------- Varianten-Regeln ---------- */
function relations(st) {
  const p = st.p;
  for (const g of p.relGroups) {
    const r = relGroupAnalysis(st, g);
    if (!r.ok) return contradictionStep(`${g.desc} – nicht erfüllbar.`);
    if (!r.elim.length) continue;
    return mk(T.relations, `${g.desc} ⇒ ${elimSummary(p, r.elim)}`,
      { name: g.label, elim: r.elim, hl: { cells: g.cells.map(c => ({ c, cls: 'focus' })), cands: hlElims(r.elim) } });
  }
  return null;
}

function cageCombos(st) {
  const p = st.p;
  for (const sc of p.cages) {
    if (!sc.distinct) {
      const r = sumAnalysis(st, sc);
      if (!r.ok) return contradictionStep(`${sc.name} ist nicht erfüllbar.`);
      if (r.elim.length) return mk(T.cageCombos, `${sc.name}: Die Summe lässt sich nur so bilden ⇒ ${elimSummary(p, r.elim)}`,
        { elim: r.elim, hl: { cages: [sc.idx], cands: hlElims(r.elim) } });
      continue;
    }
    const a = cageAnalysis(st, sc);
    if (!a.ok) return contradictionStep(`${sc.name} ist nicht erfüllbar.`);
    if (!a.elim.length) continue;
    const combos = a.combos.map(m => digitsOf(m).join('+'));
    let t = `${sc.name}`;
    if (a.free.length < sc.cells.length) t += `: bereits gesetzt ${digitsOf(a.used).join(', ')}, für ${a.free.length} freie Zellen bleibt die Summe ${a.rem}`;
    t += combos.length === 1 ? `. Einzige mögliche Kombination: ${combos[0]}`
      : combos.length <= 6 ? `. Mögliche Kombinationen: ${combos.join(', ')}`
        : `. ${combos.length} Kombinationen sind möglich`;
    t += ` ⇒ ${elimSummary(p, a.elim)}`;
    return mk(T.cageCombos, t, { elim: a.elim, hl: { cages: [sc.idx], cells: a.free.map(c => ({ c, cls: 'focus' })), cands: hlElims(a.elim) } });
  }
  return null;
}

function sums(st) {
  const p = st.p;
  for (const sc of [...p.otherSums, ...st.virtual]) {
    if (sc.cells.every(c => st.values[c])) continue;
    const r = sumAnalysis(st, sc);
    if (!r.ok) return contradictionStep(`${sc.desc} ist nicht erfüllbar.`);
    if (!r.elim.length) continue;
    const name = sc.kind === 'arrow' ? 'Pfeil' : sc.kind === 'virtual' ? 'Summe (45-Regel)' : 'Summenlinie';
    return mk(T.sums, `${sc.desc} ⇒ ${elimSummary(p, r.elim)}`,
      { name, elim: r.elim, hl: { cells: sc.cells.map(c => ({ c, cls: 'focus' })), cands: hlElims(r.elim) } });
  }
  return null;
}

/* Regeln, die nur als Ganzes auswertbar sind (Sandwich, Renban, Hochhaus, Indizierung …) */
function variantRules(st) {
  const p = st.p;
  for (const ex of p.exacts) {
    if (ex.cells.every(c => st.values[c])) continue;
    const r = exactAnalysis(st, ex);
    if (!r.ok) return contradictionStep(`${ex.desc} – nicht erfüllbar.`);
    if (!r.elim.length) continue;
    const why = ex.why ? ex.why + ' ' : '';
    return mk(T.variantRules, `${ex.desc}. ${why}Geht man alle Belegungen durch, die diese Regel erfüllen, kommen manche Kandidaten nie vor ⇒ ${elimSummary(p, r.elim)}`,
      { name: ex.label, level: ex.level, elim: r.elim, hl: { cells: ex.cells.map(c => ({ c, cls: 'focus' })), cands: hlElims(r.elim), exact: p.exacts.indexOf(ex) } });
  }
  return null;
}

function relChains(st) {
  const p = st.p;
  for (const g of p.relChains) {
    if (g.cells.every(c => st.values[c])) continue;
    const r = relExactAnalysis(st, g.cells, g.rels);
    if (!r.ok) return contradictionStep(`${g.desc} – nicht erfüllbar.`);
    if (!r.elim.length) continue;
    return mk(T.relChains, `${g.desc}: Betrachtet man die Kette als Ganzes, lassen sich manche Ziffern nicht passend fortsetzen ⇒ ${elimSummary(p, r.elim)}`,
      { name: g.label, elim: r.elim, hl: { cells: g.cells.map(c => ({ c, cls: 'focus' })), cands: hlElims(r.elim) } });
  }
  return null;
}

/* ---------- Eingesperrte Kandidaten (Pointing / Claiming / Käfig) ---------- */
function lockedCandidates(st) {
  const p = st.p, n = p.n;
  const groups = p.houseOrder.map(h => ({ h, cells: h.cells, kind: h.kind, name: h.name, digits: h.full ? h.need : 0 }));
  for (const sc of p.cages) {
    if (!sc.distinct) continue;
    const a = cageAnalysis(st, sc);
    if (a.ok && a.required) groups.push({ cells: sc.cells, kind: 'cage', name: sc.desc, digits: a.required, cage: sc.idx });
  }
  for (const g of groups) {
    for (const d of digitsOf(g.digits)) {
      if (g.cells.some(c => st.values[c] === d)) continue;
      const P = g.cells.filter(c => !st.values[c] && (st.cands[c] & bit(d))).sort((a, b) => a - b);
      if (P.length < 2) continue;
      const elim = [];
      for (const x of p.peers[P[0]]) {
        if (st.values[x] || !(st.cands[x] & bit(d)) || P.includes(x)) continue;
        if (P.every(q => p.sees[q * n + x])) elim.push({ cell: x, digit: d });
      }
      if (!elim.length) continue;
      elim.sort((a, b) => a.cell - b.cell);
      const H2 = p.cellHouses[P[0]].find(h => h !== g.h && P.every(c => p.cellHouses[c].includes(h)));
      const ps = cellsText(p, P), es = elimSummary(p, elim);
      let name, text;
      if (g.kind === 'box' && H2 && (H2.kind === 'row' || H2.kind === 'col')) {
        name = 'Zeigende Kandidaten (Pointing)';
        text = `In ${g.name} kann die ${d} nur in ${ps} stehen – alle in ${H2.name}. Die ${d} von ${H2.name} liegt also in ${g.name} ⇒ ${es}`;
      } else if ((g.kind === 'row' || g.kind === 'col') && H2 && H2.kind === 'box') {
        name = 'Box-Linien-Reduktion (Claiming)';
        text = `In ${g.name} kann die ${d} nur in ${ps} stehen – alle in ${H2.name}. Die ${d} von ${H2.name} liegt also in ${g.name} ⇒ ${es}`;
      } else if (g.kind === 'cage') {
        name = 'Käfig-Zeiger';
        text = `${g.name} muss in jeder möglichen Kombination die ${d} enthalten; sie kann nur in ${ps} stehen. Jede Zelle, die all diese sieht, kann keine ${d} sein ⇒ ${es}`;
      } else {
        name = 'Eingesperrte Kandidaten';
        text = `In ${g.name} kann die ${d} nur in ${ps} stehen. Zellen, die alle diese Positionen sehen, können keine ${d} sein ⇒ ${es}`;
      }
      const hl = { cands: [...P.map(c => ({ c, d, cls: 'focus' })), ...hlElims(elim)] };
      if (g.h) hl.houses = [g.h.id]; else hl.cages = [g.cage];
      return mk(T.lockedCandidates, text, { name, elim, hl });
    }
  }
  return null;
}

/* ---------- 45-Regel (Innies / Outies) ---------- */
function innies(st) {
  const p = st.p;
  if (!p.cages.length) return null;
  const TOT = p.houseSum;
  const MAXC = 5;
  for (const R of p.regions45) {
    const touched = new Map(); // Käfig → { inside, outside }
    const uncovered = [];
    for (const c of R.cells) {
      const ci = p.cageOf[c];
      if (ci < 0) { uncovered.push(c); continue; }
      if (!touched.has(ci)) touched.set(ci, null);
    }
    let sumFull = 0;
    const full = [], partial = [];
    for (const ci of touched.keys()) {
      const cg = p.cages[ci];
      const ins = cg.cells.filter(c => R.inR[c]), out = cg.cells.filter(c => !R.inR[c]);
      if (!out.length) { full.push(cg); sumFull += cg.target; } else partial.push({ cg, ins, out });
    }
    if (!partial.length && !uncovered.length) continue;
    const base = R.k * TOT - sumFull;
    const variants = [];
    // nur Innies
    variants.push({ pos: [...uncovered, ...partial.flatMap(x => x.ins)], neg: [], target: base, kind: 'innies' });
    // nur Outies (nur ohne unbedeckte Zellen)
    if (!uncovered.length) {
      const sp = partial.reduce((s, x) => s + x.cg.target, 0);
      variants.push({ pos: partial.flatMap(x => x.out), neg: [], target: sp - base, kind: 'outies' });
    }
    // gemischt: je Käfig die kleinere Seite
    {
      const pos = [...uncovered], neg = [];
      let target = base;
      for (const x of partial) {
        if (x.out.length < x.ins.length) { neg.push(...x.out); target -= x.cg.target; } else pos.push(...x.ins);
      }
      if (neg.length) variants.push({ pos, neg, target, kind: 'mixed' });
    }
    for (const v of variants) {
      let pos = v.pos, neg = v.neg, target = v.target;
      if (!pos.length && !neg.length) continue;
      if (pos.length + neg.length > MAXC) continue;
      if (!pos.length) { pos = neg; neg = []; target = -target; }
      const cells = [...pos, ...neg], coeffs = [...pos.map(() => 1), ...neg.map(() => -1)];
      if (cells.every(c => st.values[c])) continue;
      const key = cells.map((c, i) => c * 2 + (coeffs[i] < 0 ? 1 : 0)).sort((a, b) => a - b).join(',') + '=' + target;
      if (st.vkeys.has(key)) continue;
      if (!neg.length && p.cages.some(cg => cg.target === target && cg.cells.length === pos.length && pos.every(c => cg.cells.includes(c)))) continue;
      const expr = pos.map(p.cn).join(' + ') + neg.map(c => ' − ' + p.cn(c)).join('');
      const why = `${R.name} enthält jede Ziffer ${R.k > 1 ? R.k + '-mal' : 'einmal'} (Summe ${R.k * TOT})` +
        (full.length ? `; vollständig darin liegende Käfige ergeben zusammen ${sumFull}` : '') +
        (v.kind === 'outies' ? '; die übrigen Zellen der angeschnittenen Käfige ragen hinaus' : '') +
        (v.kind === 'mixed' ? '; angeschnittene Käfige werden jeweils über ihre kleinere Seite verrechnet' : '');
      const label = v.kind === 'innies' ? 'Innies' : v.kind === 'outies' ? 'Outies' : 'Innies/Outies';
      const name = `${TOT}-Regel (${label})`;
      const hl = { cells: [...pos.map(c => ({ c, cls: 'a' })), ...neg.map(c => ({ c, cls: 'b' }))], region: R.cells };
      const vc = { kind: 'virtual', cells, coeffs, target, key, name: `${TOT}-Regel ${R.name}`, desc: `${TOT}-Regel (${R.name}): ${expr} = ${target}` };
      if (cells.length === 1) {
        const c = cells[0];
        const d = coeffs[0] * target;
        if (st.values[c]) continue;
        if (!(d >= 1 && d <= p.N && (st.cands[c] & bit(d)))) return contradictionStep(`${TOT}-Regel in ${R.name}: ${p.cn(c)} müsste ${d} sein.`);
        const place = [{ cell: c, digit: d }];
        return mk(T.innies, `${why}. Also ${expr} = ${target} ⇒ ${p.cn(c)} = ${d}`, { name, place, hl: Object.assign(hl, { cands: hlPlace(place) }) });
      }
      const r = sumAnalysis(st, vc);
      if (!r.ok) return contradictionStep(`${TOT}-Regel in ${R.name}: ${expr} = ${target} ist nicht erfüllbar.`);
      if (!r.elim.length) continue;
      return mk(T.innies, `${why}. Also ${expr} = ${target} ⇒ ${elimSummary(p, r.elim)}`,
        { name, elim: r.elim, addVirtual: vc, hl: Object.assign(hl, { cands: hlElims(r.elim) }) });
    }
  }
  return null;
}

/* ---------- Nackte und versteckte Gruppen ---------- */
function* combinations(arr, k, start = 0, acc = []) {
  if (acc.length === k) { yield acc.slice(); return; }
  for (let i = start; i <= arr.length - (k - acc.length); i++) {
    acc.push(arr[i]);
    yield* combinations(arr, k, i + 1, acc);
    acc.pop();
  }
}
const SUBSET_NAMES = { 2: 'Paar', 3: 'Tripel', 4: 'Quadrupel' };

function nakedSubset(k, tech) {
  return st => {
    const p = st.p, n = p.n;
    const groups = p.houseOrder.map(h => ({ cells: h.cells, name: h.name, house: h.id }));
    for (const sc of p.cages) if (sc.distinct) groups.push({ cells: sc.cells, name: sc.desc, cage: sc.idx });
    for (const g of groups) {
      const U = g.cells.filter(c => !st.values[c] && pop(st.cands[c]) >= 2 && pop(st.cands[c]) <= k);
      if (U.length < k) continue;
      for (const S of combinations(U, k)) {
        let union = 0;
        for (const c of S) union |= st.cands[c];
        if (pop(union) !== k) continue;
        const elim = [];
        for (const d of digitsOf(union)) {
          const Sd = S.filter(c => st.cands[c] & bit(d));
          for (const x of p.peers[Sd[0]]) {
            if (st.values[x] || !(st.cands[x] & bit(d)) || S.includes(x)) continue;
            if (Sd.every(q => p.sees[q * n + x])) elim.push({ cell: x, digit: d });
          }
        }
        if (!elim.length) continue;
        const hl = { cands: [...S.flatMap(c => digitsOf(st.cands[c]).map(d => ({ c, d, cls: 'focus' }))), ...hlElims(elim)] };
        if (g.house != null) hl.houses = [g.house]; else hl.cages = [g.cage];
        return mk(tech, `Nacktes ${SUBSET_NAMES[k]} in ${g.name}: ${cellsText(p, S)} enthalten zusammen nur ${setText(union)}. Diese ${k} Ziffern verteilen sich auf genau diese Zellen ⇒ ${elimSummary(p, elim)}`,
          { elim, hl });
      }
    }
    return null;
  };
}

function hiddenSubset(k, tech) {
  return st => {
    const p = st.p;
    for (const h of p.houseOrder) {
      if (!h.full) continue;
      const U = h.cells.filter(c => !st.values[c]);
      if (U.length <= k) continue;
      let placed = 0;
      for (const c of h.cells) if (st.values[c]) placed |= bit(st.values[c]);
      const pos = new Map();
      for (let d = 1; d <= p.N; d++) {
        if (placed & bit(d)) continue;
        let m = 0;
        U.forEach((c, i) => { if (st.cands[c] & bit(d)) m |= 1 << i; });
        const cnt = pop(m & 0xffff);
        if (cnt >= 2 && cnt <= k) pos.set(d, m);
      }
      const ds = [...pos.keys()];
      if (ds.length < k) continue;
      for (const D of combinations(ds, k)) {
        let um = 0;
        for (const d of D) um |= pos.get(d);
        if (pop(um & 0xffff) !== k) continue;
        const cells = U.filter((c, i) => um & (1 << i));
        let dm = 0;
        for (const d of D) dm |= bit(d);
        const elim = [];
        for (const c of cells) for (const d of digitsOf(st.cands[c] & ~dm)) elim.push({ cell: c, digit: d });
        if (!elim.length) continue;
        return mk(tech, `Verstecktes ${SUBSET_NAMES[k]} in ${h.name}: Die Ziffern ${joinDe(D.map(String))} können nur in ${cellsText(p, cells)} stehen. Dort ist für andere Ziffern kein Platz ⇒ ${elimSummary(p, elim)}`,
          { elim, hl: { houses: [h.id], cands: [...cells.flatMap(c => D.filter(d => st.cands[c] & bit(d)).map(d => ({ c, d, cls: 'focus' }))), ...hlElims(elim)] } });
      }
    }
    return null;
  };
}

/* ---------- Fische: X-Wing, Swordfish, Jellyfish ---------- */
const FISH_NAMES = { 2: 'X-Wing', 3: 'Swordfish', 4: 'Jellyfish' };
/*
 * Fische werden je Gitter gesucht (Zeilen als Basis, Spalten als Deckung oder umgekehrt).
 * Jede Zelle eines Gitters liegt in genau einer Deck-Linie; die Deckung wird als Bitmaske geführt.
 */
function fishGroups(p) {
  if (p._fishGroups) return p._fishGroups;
  const out = [];
  const tags = [...new Set(p.houses.filter(h => h.grid != null && (h.kind === 'row' || h.kind === 'col')).map(h => h.grid))];
  for (const g of tags) for (const [bk, ck] of [['row', 'col'], ['col', 'row']]) {
    const B = p.houses.filter(h => h.grid === g && h.kind === bk && h.full);
    const C = p.houses.filter(h => h.grid === g && h.kind === ck);
    if (B.length < 2 || C.length < 2 || C.length > 30) continue;
    const idx = new Int16Array(p.n).fill(-1);
    let ok = true;
    C.forEach((h, j) => { for (const c of h.cells) { if (idx[c] >= 0) ok = false; idx[c] = j; } });
    const seen = new Uint8Array(p.n);
    for (const h of B) for (const c of h.cells) { if (seen[c]) ok = false; seen[c] = 1; }
    if (ok) out.push({ B, C, idx, bk, ck });
  }
  return (p._fishGroups = out);
}
function fishLines(st, grp, d, max) {
  const out = [];
  for (const h of grp.B) {
    if (!(h.need & bit(d))) continue;
    let m = 0, placed = false, bad = false;
    const P = [];
    for (const c of h.cells) {
      if (st.values[c] === d) { placed = true; break; }
      if (st.values[c] || !(st.cands[c] & bit(d))) continue;
      const j = grp.idx[c];
      if (j < 0) { bad = true; break; }
      m |= 1 << j; P.push(c);
    }
    if (placed || bad) continue;
    if (P.length >= 2 && pop(m) <= max) out.push({ h, P, m });
  }
  return out;
}
const houseList = hs => joinDe(hs.map(h => h.name));
const lineWord = k => (k === 'row' ? 'Zeilen' : 'Spalten');
function fish(k, tech) {
  return st => {
    const p = st.p;
    for (let d = 1; d <= p.N; d++) {
      for (const grp of fishGroups(p)) {
        const lines = fishLines(st, grp, d, k);
        if (lines.length < k) continue;
        for (const L of combinations(lines, k)) {
          let um = 0;
          for (const l of L) um |= l.m;
          if (pop(um) !== k) continue;
          const covers = grp.C.filter((h, j) => um & (1 << j));
          const baseCells = new Set(L.flatMap(l => l.P));
          const elim = [];
          for (const h of covers) for (const c of h.cells) {
            if (!baseCells.has(c) && !st.values[c] && (st.cands[c] & bit(d))) elim.push({ cell: c, digit: d });
          }
          if (!elim.length) continue;
          elim.sort((a, b) => a.cell - b.cell);
          const hlc = [...baseCells].map(c => ({ c, d, cls: 'focus' }));
          return mk(tech, `${FISH_NAMES[k]} auf ${d}: In ${houseList(L.map(l => l.h))} kann die ${d} nur in ${houseList(covers)} stehen. Diese ${lineWord(grp.ck)} bekommen ihre ${d} also aus diesen ${lineWord(grp.bk)} ⇒ ${elimSummary(p, elim)}`,
            { elim, hl: { cands: [...hlc, ...hlElims(elim)] } });
        }
      }
    }
    return null;
  };
}

/* ---------- Starke Verbindungen auf einer Ziffer ---------- */
function strongLinksForDigit(st, d) {
  const p = st.p, out = [];
  for (const h of p.houseOrder) {
    if (!h.full) continue;
    if (h.cells.some(c => st.values[c] === d)) continue;
    const P = h.cells.filter(c => !st.values[c] && (st.cands[c] & bit(d)));
    if (P.length === 2) out.push({ a: P[0], b: P[1], h });
  }
  return out;
}

/* Skyscraper, 2-String-Kite, Turbot-Fisch: zwei starke Verbindungen, schwach verknüpft */
function turbot(st) {
  const p = st.p, n = p.n, N = p.N;
  for (let d = 1; d <= N; d++) {
    const L = strongLinksForDigit(st, d);
    for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
      const A = L[i], B = L[j];
      const sa = new Set([A.a, A.b]);
      if (sa.has(B.a) && sa.has(B.b)) continue;
      for (const [x, y] of [[A.a, A.b], [A.b, A.a]]) for (const [u, v] of [[B.a, B.b], [B.b, B.a]]) {
        if (y === u || x === v || x === u || y === v) continue;
        if (!p.sees[y * n + u]) continue;
        const elim = [];
        for (let z = 0; z < n; z++) {
          if (z === x || z === v || z === y || z === u) continue;
          if (st.values[z] || !(st.cands[z] & bit(d))) continue;
          if (p.sees[z * n + x] && p.sees[z * n + v]) elim.push({ cell: z, digit: d });
        }
        if (!elim.length) continue;
        const ka = A.h.kind, kb = B.h.kind;
        let name = 'Turbot-Fisch';
        if (ka === kb && ka === 'row' && p.col(y) === p.col(u)) name = 'Skyscraper';
        else if (ka === kb && ka === 'col' && p.row(y) === p.row(u)) name = 'Skyscraper';
        else if (((ka === 'row' && kb === 'col') || (ka === 'col' && kb === 'row')) && p.boxOf[y] === p.boxOf[u]) name = '2-String-Kite';
        const text = `${name} auf ${d}: In ${A.h.name} steht die ${d} in ${p.cn(x)} oder ${p.cn(y)}, in ${B.h.name} in ${p.cn(u)} oder ${p.cn(v)}. ` +
          `${p.cn(y)} und ${p.cn(u)} sehen sich, können also nicht beide ${d} sein – damit ist ${p.cn(x)} oder ${p.cn(v)} eine ${d} ⇒ ${elimSummary(p, elim)}`;
        return mk(T.turbot, text, {
          name, elim, hl: {
            cands: [{ c: x, d, cls: 'a' }, { c: y, d, cls: 'b' }, { c: u, d, cls: 'b' }, { c: v, d, cls: 'a' }, ...hlElims(elim)],
            links: [{ c1: x, d1: d, c2: y, d2: d, strong: true }, { c1: y, d1: d, c2: u, d2: d, strong: false }, { c1: u, d1: d, c2: v, d2: d, strong: true }],
          },
        });
      }
    }
  }
  return null;
}

/* ---------- Wings ---------- */
function xyWing(st) {
  const p = st.p, n = p.n;
  for (let P = 0; P < n; P++) {
    if (st.values[P] || pop(st.cands[P]) !== 2) continue;
    const [x, y] = digitsOf(st.cands[P]);
    const wings = p.peers[P].filter(q => !st.values[q] && pop(st.cands[q]) === 2);
    for (const A of wings) {
      const ma = st.cands[A];
      if (!(ma & bit(x)) || (ma & bit(y))) continue;
      const z = lowDigit(ma & ~bit(x));
      for (const B of wings) {
        if (B === A || st.cands[B] !== (bit(y) | bit(z))) continue;
        const elim = [];
        for (let c = 0; c < n; c++) {
          if (c === A || c === B || c === P || st.values[c] || !(st.cands[c] & bit(z))) continue;
          if (p.sees[c * n + A] && p.sees[c * n + B]) elim.push({ cell: c, digit: z });
        }
        if (!elim.length) continue;
        return mk(T.xyWing, `XY-Wing: Angelpunkt ${p.cn(P)} ${setText(st.cands[P])} sieht die Flügel ${p.cn(A)} ${setText(ma)} und ${p.cn(B)} ${setText(st.cands[B])}. ` +
          `Ist ${p.cn(P)} = ${x}, wird ${p.cn(A)} zur ${z}; ist ${p.cn(P)} = ${y}, wird ${p.cn(B)} zur ${z}. Zellen, die beide Flügel sehen, können keine ${z} sein ⇒ ${elimSummary(p, elim)}`,
        { elim, hl: { cells: [{ c: P, cls: 'focus' }, { c: A, cls: 'a' }, { c: B, cls: 'a' }], cands: [{ c: A, d: z, cls: 'a' }, { c: B, d: z, cls: 'a' }, ...hlElims(elim)] } });
      }
    }
  }
  return null;
}

function xyzWing(st) {
  const p = st.p, n = p.n;
  for (let P = 0; P < n; P++) {
    if (st.values[P] || pop(st.cands[P]) !== 3) continue;
    const mp = st.cands[P];
    const wings = p.peers[P].filter(q => !st.values[q] && pop(st.cands[q]) === 2 && (st.cands[q] & ~mp) === 0);
    for (let i = 0; i < wings.length; i++) for (let j = i + 1; j < wings.length; j++) {
      const A = wings[i], B = wings[j];
      const ma = st.cands[A], mb = st.cands[B];
      if (ma === mb || (ma | mb) !== mp) continue;
      const z = lowDigit(ma & mb);
      const elim = [];
      for (let c = 0; c < n; c++) {
        if (c === A || c === B || c === P || st.values[c] || !(st.cands[c] & bit(z))) continue;
        if (p.sees[c * n + A] && p.sees[c * n + B] && p.sees[c * n + P]) elim.push({ cell: c, digit: z });
      }
      if (!elim.length) continue;
      return mk(T.xyzWing, `XYZ-Wing: ${p.cn(P)} ${setText(mp)} mit den Flügeln ${p.cn(A)} ${setText(ma)} und ${p.cn(B)} ${setText(mb)}. ` +
        `Eine der drei Zellen ist in jedem Fall die ${z}. Zellen, die alle drei sehen, können keine ${z} sein ⇒ ${elimSummary(p, elim)}`,
      { elim, hl: { cells: [{ c: P, cls: 'focus' }, { c: A, cls: 'a' }, { c: B, cls: 'a' }], cands: [{ c: P, d: z, cls: 'a' }, { c: A, d: z, cls: 'a' }, { c: B, d: z, cls: 'a' }, ...hlElims(elim)] } });
    }
  }
  return null;
}

function wWing(st) {
  const p = st.p, n = p.n, N = p.N;
  const bival = [];
  for (let c = 0; c < n; c++) if (!st.values[c] && pop(st.cands[c]) === 2) bival.push(c);
  const linksCache = new Map();
  const links = d => { if (!linksCache.has(d)) linksCache.set(d, strongLinksForDigit(st, d)); return linksCache.get(d); };
  for (let i = 0; i < bival.length; i++) for (let j = i + 1; j < bival.length; j++) {
    const A = bival[i], B = bival[j];
    if (st.cands[A] !== st.cands[B] || p.sees[A * n + B]) continue;
    const [d1, d2] = digitsOf(st.cands[A]);
    for (const [x, y] of [[d1, d2], [d2, d1]]) {
      for (const L of links(x)) {
        for (const [s1, s2] of [[L.a, L.b], [L.b, L.a]]) {
          if (s1 === A || s1 === B || s2 === A || s2 === B) continue;
          if (!p.sees[s1 * n + A] || !p.sees[s2 * n + B]) continue;
          const elim = [];
          for (let c = 0; c < n; c++) {
            if (c === A || c === B || st.values[c] || !(st.cands[c] & bit(y))) continue;
            if (p.sees[c * n + A] && p.sees[c * n + B]) elim.push({ cell: c, digit: y });
          }
          if (!elim.length) continue;
          return mk(T.wWing, `W-Wing: ${p.cn(A)} und ${p.cn(B)} haben beide ${setText(st.cands[A])}. In ${L.h.name} steht die ${x} in ${p.cn(s1)} oder ${p.cn(s2)}; ${p.cn(s1)} sieht ${p.cn(A)}, ${p.cn(s2)} sieht ${p.cn(B)}. ` +
            `Wären beide Zellen ${x}, bliebe in ${L.h.name} kein Platz für die ${x} – also ist mindestens eine der beiden die ${y} ⇒ ${elimSummary(p, elim)}`,
          { elim, hl: { cells: [{ c: A, cls: 'a' }, { c: B, cls: 'a' }], cands: [{ c: A, d: y, cls: 'a' }, { c: B, d: y, cls: 'a' }, { c: s1, d: x, cls: 'b' }, { c: s2, d: x, cls: 'b' }, ...hlElims(elim)],
            links: [{ c1: A, d1: x, c2: s1, d2: x, strong: false }, { c1: s1, d1: x, c2: s2, d2: x, strong: true }, { c1: s2, d1: x, c2: B, d2: x, strong: false }] } });
        }
      }
    }
  }
  return null;
}

/* ---------- Eindeutigkeit (nur klassische Rätsel mit genau einer Lösung) ---------- */
function uniqueRect(st, ctx) {
  const p = st.p, n = p.n, N = p.N;
  if (!ctx || !ctx.unique || !p.isPlain) return null;
  for (let r1 = 0; r1 < N; r1++) for (let r2 = r1 + 1; r2 < N; r2++)
    for (let c1 = 0; c1 < N; c1++) for (let c2 = c1 + 1; c2 < N; c2++) {
      const cells = [r1 * N + c1, r1 * N + c2, r2 * N + c1, r2 * N + c2];
      if (cells.some(c => st.values[c])) continue;
      if (new Set(cells.map(c => p.boxOf[c])).size !== 2) continue;
      const common = cells.reduce((m, c) => m & st.cands[c], p.full);
      if (pop(common) < 2) continue;
      for (const [a, b] of combinations(digitsOf(common), 2)) {
        const ab = bit(a) | bit(b);
        const exact = cells.filter(c => st.cands[c] === ab);
        const extra = cells.filter(c => st.cands[c] !== ab);
        const rect = cellsText(p, cells);
        const hlBase = cells.flatMap(c => [{ c, d: a, cls: 'focus' }, { c, d: b, cls: 'focus' }]);
        // Typ 1
        if (exact.length === 3) {
          const t = extra[0];
          const elim = [a, b].map(d => ({ cell: t, digit: d }));
          return mk(T.uniqueRect, `Eindeutiges Rechteck (Typ 1) mit ${setText(ab)} in ${rect}: Stünden in allen vier Zellen nur ${a} und ${b}, könnte man sie vertauschen und das Rätsel hätte zwei Lösungen. ${p.cn(t)} muss also eine andere Ziffer bekommen ⇒ ${elimSummary(p, elim)}`,
            { name: 'Eindeutiges Rechteck (Typ 1)', elim, hl: { cands: [...hlBase, ...hlElims(elim)] } });
        }
        const sameSide = (x, y) => p.row(x) === p.row(y) || p.col(x) === p.col(y);
        // Typ 2 / Typ 5: alle Zellen mit Zusatzziffern haben genau dieselbe eine Zusatzziffer
        const ex = extra.map(c => st.cands[c] & ~ab);
        if (extra.length >= 2 && pop(ex[0]) === 1 && ex.every(x => x === ex[0])) {
          const z = lowDigit(ex[0]);
          const elim = [];
          for (const c of p.peers[extra[0]]) {
            if (cells.includes(c) || st.values[c] || !(st.cands[c] & bit(z))) continue;
            if (extra.every(f => p.sees[c * n + f])) elim.push({ cell: c, digit: z });
          }
          if (elim.length) {
            const typ = extra.length === 2 && sameSide(extra[0], extra[1]) ? 2 : 5;
            return mk(T.uniqueRect, `Eindeutiges Rechteck (Typ ${typ}) mit ${setText(ab)} in ${rect}: Wäre keine der Zellen ${cellsText(p, extra)} die ${z}, stünden im Rechteck nur ${a} und ${b} – zwei Lösungen. Also ist eine davon die ${z} ⇒ ${elimSummary(p, elim)}`,
              { name: `Eindeutiges Rechteck (Typ ${typ})`, elim, hl: { cands: [...hlBase, ...extra.map(c => ({ c, d: z, cls: 'a' })), ...hlElims(elim)] } });
          }
        }
        // Verstecktes Rechteck: Ecke A = {a,b}; in Zeile und Spalte der Gegenecke steht u nur im Rechteck
        for (const A of exact) {
          const D = cells.find(c => p.row(c) !== p.row(A) && p.col(c) !== p.col(A));
          for (const [u, w] of [[a, b], [b, a]]) {
            if (!(st.cands[D] & bit(w))) continue;
            const inRect = c => cells.includes(c);
            const rowOk = p.houses.find(h => h.kind === 'row' && h.cells.includes(D)).cells.every(c => st.values[c] || !(st.cands[c] & bit(u)) || inRect(c));
            const colOk = p.houses.find(h => h.kind === 'col' && h.cells.includes(D)).cells.every(c => st.values[c] || !(st.cands[c] & bit(u)) || inRect(c));
            if (!rowOk || !colOk) continue;
            const elim = [{ cell: D, digit: w }];
            return mk(T.uniqueRect, `Verstecktes Rechteck mit ${setText(ab)} in ${rect}: ${p.cn(A)} hat nur ${a} und ${b}. In Zeile ${p.row(D) + 1} und in Spalte ${p.col(D) + 1} kann die ${u} nur in Ecken des Rechtecks stehen. ` +
              `Wäre ${p.cn(D)} die ${w}, müssten die beiden Nachbarecken die ${u} sein und ${p.cn(A)} die ${w} – ein Rechteck aus zwei Ziffern, das man vertauschen könnte ⇒ ${elimSummary(p, elim)}`,
            { name: 'Verstecktes Rechteck', elim, hl: { cands: [...hlBase, ...cells.filter(c => c !== A).map(c => ({ c, d: u, cls: 'a' })), ...hlElims(elim)] } });
          }
        }
        if (exact.length !== 2) continue;
        const [e1, e2] = exact, [f1, f2] = extra;
        if (!sameSide(e1, e2)) continue; // Boden muss eine Seite sein
        // Typ 3: die Zusatzziffern des Dachs bilden mit anderen Zellen eine nackte Gruppe
        const X = (st.cands[f1] | st.cands[f2]) & ~ab;
        if (pop(X) >= 2 && pop(X) <= 3) {
          for (const h of p.houses) {
            if (!h.full || !h.cells.includes(f1) || !h.cells.includes(f2)) continue;
            const others = h.cells.filter(c => c !== f1 && c !== f2 && !st.values[c] && pop(st.cands[c] | X) <= 4);
            for (let k = 1; k <= 3; k++) {
              for (const S of combinations(others, k)) {
                let U = X;
                for (const c of S) U |= st.cands[c];
                if (pop(U) !== k + 1) continue;
                const elim = [];
                for (const c of h.cells) {
                  if (c === f1 || c === f2 || S.includes(c) || st.values[c]) continue;
                  for (const d of digitsOf(st.cands[c] & U)) elim.push({ cell: c, digit: d });
                }
                if (!elim.length) continue;
                return mk(T.uniqueRect, `Eindeutiges Rechteck (Typ 3) mit ${setText(ab)} in ${rect}: ${p.cn(f1)} oder ${p.cn(f2)} muss eine der Zusatzziffern ${setText(X)} bekommen, sonst gäbe es zwei Lösungen. ` +
                  `Zusammen mit ${cellsText(p, S)} bilden sie in ${h.name} eine nackte Gruppe aus ${setText(U)} ⇒ ${elimSummary(p, elim)}`,
                { name: 'Eindeutiges Rechteck (Typ 3)', elim, hl: { houses: [h.id], cands: [...hlBase, ...[f1, f2].flatMap(c => digitsOf(st.cands[c] & X).map(d => ({ c, d, cls: 'a' }))),
                  ...S.flatMap(c => digitsOf(st.cands[c]).map(d => ({ c, d, cls: 'b' }))), ...hlElims(elim)] } });
              }
            }
          }
        }
        // Typ 4
        for (const h of p.houses) {
          if (!h.full || !h.cells.includes(f1) || !h.cells.includes(f2)) continue;
          for (const [u, w] of [[a, b], [b, a]]) {
            const P = h.cells.filter(c => !st.values[c] && (st.cands[c] & bit(u)));
            if (P.length !== 2) continue;
            const elim = [f1, f2].filter(c => st.cands[c] & bit(w)).map(c => ({ cell: c, digit: w }));
            if (!elim.length) continue;
            return mk(T.uniqueRect, `Eindeutiges Rechteck (Typ 4) mit ${setText(ab)} in ${rect}: In ${h.name} kann die ${u} nur in ${p.cn(f1)} oder ${p.cn(f2)} stehen. Wäre dort zusätzlich die ${w}, entstünde das verbotene Rechteck ⇒ ${elimSummary(p, elim)}`,
              { name: 'Eindeutiges Rechteck (Typ 4)', elim, hl: { cands: [...hlBase, { c: f1, d: u, cls: 'a' }, { c: f2, d: u, cls: 'a' }, ...hlElims(elim)] } });
          }
        }
      }
    }
  return null;
}

function bugPlusOne(st, ctx) {
  const p = st.p;
  if (!ctx || !ctx.unique || !p.isPlain) return null;
  let tri = -1;
  for (let c = 0; c < p.n; c++) {
    if (st.values[c]) continue;
    const k = pop(st.cands[c]);
    if (k === 2) continue;
    if (k === 3 && tri < 0) { tri = c; continue; }
    return null;
  }
  if (tri < 0) return null;
  const rowH = p.cellHouses[tri].find(h => h.kind === 'row');
  for (const d of digitsOf(st.cands[tri])) {
    const cnt = rowH.cells.filter(c => !st.values[c] && (st.cands[c] & bit(d))).length;
    if (cnt === 3) {
      const place = [{ cell: tri, digit: d }];
      return mk(T.bug, `BUG+1: Alle offenen Zellen außer ${p.cn(tri)} haben genau zwei Kandidaten. Wäre ${p.cn(tri)} nicht ${d}, hätte das Rätsel mehrere Lösungen ⇒ ${p.cn(tri)} = ${d}`,
        { place, hl: { cands: hlPlace(place) } });
    }
  }
  return null;
}

/* ---------- Finned / Sashimi-Fische ---------- */
function finnedFish(k, tech) {
  return st => {
    const p = st.p, n = p.n;
    for (let d = 1; d <= p.N; d++) {
      for (const grp of fishGroups(p)) {
        const lines = fishLines(st, grp, d, k + 3);
        if (lines.length < k) continue;
        for (const L of combinations(lines, k)) {
          let um = 0;
          for (const l of L) um |= l.m;
          const uc = pop(um);
          if (uc <= k || uc > k + 3) continue;
          const cols = [];
          for (let j = 0; j < grp.C.length; j++) if (um & (1 << j)) cols.push(j);
          let baseSet = null;
          for (const J of combinations(cols, k)) {
            let cm = 0;
            for (const j of J) cm |= 1 << j;
            if (L.some(l => !(l.m & cm))) continue;
            const fins = [];
            for (const l of L) for (const c of l.P) if (!(cm & (1 << grp.idx[c]))) fins.push(c);
            if (!fins.length || fins.length > 4) continue;
            if (!baseSet) baseSet = new Set(L.flatMap(l => l.P));
            const covers = J.map(j => grp.C[j]);
            const elim = [];
            for (const h of covers) for (const c of h.cells) {
              if (baseSet.has(c) || st.values[c] || !(st.cands[c] & bit(d))) continue;
              if (fins.every(f => p.sees[f * n + c])) elim.push({ cell: c, digit: d });
            }
            if (!elim.length) continue;
            elim.sort((a, b) => a.cell - b.cell);
            const sashimi = L.some(l => pop(l.m & cm) < 2);
            const name = `${sashimi ? 'Sashimi' : 'Finned'} ${FISH_NAMES[k]}`;
            const cw = lineWord(grp.ck);
            const hlc = [...baseSet].filter(c => cm & (1 << grp.idx[c])).map(c => ({ c, d, cls: 'focus' }));
            const finT = fins.length === 1 ? `der Flosse ${p.cn(fins[0])}` : `den Flossen ${cellsText(p, fins)}`;
            return mk(tech, `${name} auf ${d}: In ${houseList(L.map(l => l.h))} steht die ${d} in ${houseList(covers)} – oder in ${finT}. ` +
              `Ohne Flosse wäre es ein ${FISH_NAMES[k]}, der die ${d} aus dem Rest dieser ${cw} entfernt; ist dagegen eine Flosse die ${d}, sind alle Zellen ausgeschlossen, die ${fins.length === 1 ? 'sie' : 'alle Flossen'} sehen. ` +
              `In beiden Fällen gilt ⇒ ${elimSummary(p, elim)}`,
            { name, elim, hl: { cands: [...hlc, ...fins.map(c => ({ c, d, cls: 'b' })), ...hlElims(elim)] } });
          }
        }
      }
    }
    return null;
  };
}

/* ---------- Empty Rectangle ---------- */
function emptyRect(st) {
  const p = st.p, N = p.N;
  for (let d = 1; d <= N; d++) {
    const L = strongLinksForDigit(st, d);
    if (!L.length) continue;
    for (const B of p.houses) {
      if (B.kind !== 'box' || B.cells.some(c => st.values[c] === d)) continue;
      const P = B.cells.filter(c => !st.values[c] && (st.cands[c] & bit(d)));
      if (P.length < 2) continue;
      const inB = new Set(B.cells);
      const rows = [...new Set(B.cells.map(p.row))], cols = [...new Set(B.cells.map(p.col))];
      for (const r of rows) for (const cc of cols) {
        if (!P.every(x => p.row(x) === r || p.col(x) === cc)) continue;
        if (P.every(x => p.row(x) === r) || P.every(x => p.col(x) === cc)) continue;
        for (const lk of L) {
          if (lk.h === B) continue;
          for (const [X, Y] of [[lk.a, lk.b], [lk.b, lk.a]]) {
            if (inB.has(X) || inB.has(Y)) continue;
            let Z = -1, how = '';
            if (p.row(X) === r) { Z = p.cellAt(p.row(Y), cc); how = 'row'; }
            else if (p.col(X) === cc) { Z = p.cellAt(r, p.col(Y)); how = 'col'; }
            else continue;
            if (Z < 0 || Z === X || Z === Y || inB.has(Z) || st.values[Z] || !(st.cands[Z] & bit(d))) continue;
            // allgemein prüfen: Z sieht Y, und jede Position im Block wird von X oder Z gesehen
            if (!p.sees[Z * p.n + Y] || !P.every(q => p.sees[q * p.n + X] || p.sees[q * p.n + Z])) continue;
            const elim = [{ cell: Z, digit: d }];
            const lineX = how === 'row' ? `Zeile ${r + 1}` : `Spalte ${cc + 1}`;
            const lineZ = how === 'row' ? `Spalte ${cc + 1}` : `Zeile ${r + 1}`;
            return mk(T.emptyRect, `Empty Rectangle auf ${d}: In ${B.name} kann die ${d} nur in Zeile ${r + 1} oder Spalte ${cc + 1} stehen. ` +
              `In ${lk.h.name} steht die ${d} in ${p.cn(X)} oder ${p.cn(Y)}. Wäre ${p.cn(Z)} eine ${d}, dann nicht ${p.cn(Y)}, also ${p.cn(X)} – ` +
              `${p.cn(X)} sperrt ${lineX}, ${p.cn(Z)} sperrt ${lineZ}, und in ${B.name} bliebe kein Platz für die ${d} ⇒ ${elimSummary(p, elim)}`,
            { elim, hl: { houses: [B.id], cands: [...P.map(c => ({ c, d, cls: 'focus' })), { c: X, d, cls: 'a' }, { c: Y, d, cls: 'b' }, ...hlElims(elim)],
              links: [{ c1: X, d1: d, c2: Y, d2: d, strong: true }] } });
          }
        }
      }
    }
  }
  return null;
}

/* ---------- WXYZ-Wing ---------- */
function wxyzWing(st) {
  const p = st.p, n = p.n;
  for (let P = 0; P < n; P++) {
    if (st.values[P]) continue;
    const mp = st.cands[P], kp = pop(mp);
    if (kp < 2 || kp > 4) continue;
    const wings = p.peers[P].filter(q => !st.values[q] && pop(st.cands[q]) >= 2 && pop(st.cands[q] | mp) <= 4);
    if (wings.length < 3) continue;
    for (const W of combinations(wings, 3)) {
      let U = mp;
      for (const q of W) U |= st.cands[q];
      if (pop(U) !== 4) continue;
      const cells = [P, ...W];
      let z = 0, free = 0;
      for (const d of digitsOf(U)) {
        const Cd = cells.filter(c => st.cands[c] & bit(d));
        let ok = true;
        for (let i = 0; i < Cd.length && ok; i++) for (let j = i + 1; j < Cd.length; j++) if (!p.sees[Cd[i] * n + Cd[j]]) { ok = false; break; }
        if (!ok) { free++; z = d; }
      }
      if (free !== 1) continue;
      const Z = cells.filter(c => st.cands[c] & bit(z));
      const elim = [];
      for (const x of p.peers[Z[0]]) {
        if (cells.includes(x) || st.values[x] || !(st.cands[x] & bit(z))) continue;
        if (Z.every(q => p.sees[q * n + x])) elim.push({ cell: x, digit: z });
      }
      if (!elim.length) continue;
      return mk(T.wxyzWing, `WXYZ-Wing: Die vier Zellen ${cellsText(p, cells)} enthalten zusammen nur ${setText(U)}. ` +
        `Jede dieser Ziffern außer der ${z} kann darin höchstens einmal vorkommen, weil sich die betreffenden Zellen gegenseitig sehen. Vier Zellen brauchen aber vier verschiedene Einträge – ` +
        `also ist mindestens eine von ihnen die ${z}. Zellen, die alle ${z}-Kandidaten davon sehen, können keine ${z} sein ⇒ ${elimSummary(p, elim)}`,
      { elim, hl: { cells: [{ c: P, cls: 'focus' }, ...W.map(c => ({ c, cls: 'a' }))], cands: [...Z.map(c => ({ c, d: z, cls: 'a' })), ...hlElims(elim)] } });
    }
  }
  return null;
}

/* ---------- Phistomefel-Ring (9×9 mit Standardblöcken) ---------- */
let PHISTO = null;
function phistoSets() {
  if (PHISTO) return PHISTO;
  const A = [], R = [], cr = [0, 1, 7, 8];
  for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) {
    if (cr.includes(r) && cr.includes(c)) A.push(r * 9 + c);
    if (r >= 2 && r <= 6 && c >= 2 && c <= 6 && (r === 2 || r === 6 || c === 2 || c === 6)) R.push(r * 9 + c);
  }
  return (PHISTO = { A, R });
}
function hasStdBoxes9(p) {
  if (p._std9 !== undefined) return p._std9;
  let ok = p.isStdGrid && p.N === 9 && p.G === 9;
  for (let c = 0; ok && c < 81; c++) if (p.boxOf[c] !== ((p.row(c) / 3) | 0) * 3 + ((p.col(c) / 3) | 0)) ok = false;
  return (p._std9 = ok);
}
/** Alle möglichen Verteilungen einer Ziffer auf eine Zellmenge: welche Anzahlen gehen, welche Zellen kommen vor. */
function digitLayouts(st, S, d) {
  const p = st.p, n = p.n;
  const set = new Set(S);
  const placed = S.filter(c => st.values[c] === d).length;
  const cand = S.filter(c => !st.values[c] && (st.cands[c] & bit(d)));
  const forced = []; // Häuser, deren Ziffer d sicher in S liegt (als Bitmaske über cand)
  for (const h of p.fullHouses) {
    if (h.cells.some(c => st.values[c] === d)) continue;
    const hc = h.cells.filter(c => !st.values[c] && (st.cands[c] & bit(d)));
    if (hc.length && hc.every(c => set.has(c))) forced.push(hc.reduce((m, c) => m | (1 << cand.indexOf(c)), 0));
  }
  const conflict = cand.map((c, i) => cand.reduce((m, o, j) => (j !== i && p.sees[c * n + o] ? m | (1 << j) : m), 0));
  const any = [], all = [];
  const rec = (i, chosen, blocked, size) => {
    if (i === cand.length) {
      if (forced.every(f => f & chosen)) {
        any[size] = (any[size] || 0) | chosen;
        all[size] = all[size] === undefined ? chosen : all[size] & chosen;
      }
      return;
    }
    rec(i + 1, chosen, blocked, size);
    if (!(blocked & (1 << i))) rec(i + 1, chosen | (1 << i), blocked | conflict[i], size + 1);
  };
  rec(0, 0, 0, 0);
  const sizes = [];
  for (let s = 0; s < any.length; s++) if (any[s] !== undefined) sizes.push(s);
  return { placed, cand, any, all, sizes, min: placed + Math.min(...sizes), max: placed + Math.max(...sizes) };
}
function phistomefel(st) {
  const p = st.p;
  if (!hasStdBoxes9(p)) return null;
  const { A, R } = phistoSets();
  const cnt = (lo, hi) => (lo === hi ? `genau ${lo}-mal` : `${lo}- bis ${hi}-mal`);
  for (let d = 1; d <= 9; d++) {
    const LA = digitLayouts(st, A, d), LR = digitLayouts(st, R, d);
    if (!LA.sizes.length || !LR.sizes.length) continue;
    const lo = Math.max(LA.min, LR.min), hi = Math.min(LA.max, LR.max);
    if (lo > hi) continue;
    const elim = [], place = [], why = [];
    for (const [L, sideName] of [[LA, 'in den Ecken'], [LR, 'im Ring']]) {
      const e0 = elim.length, p0 = place.length;
      let anyAll = 0, anyOk = 0, allOk = -1, allAll = -1, okSizes = 0;
      for (const s of L.sizes) {
        anyAll |= L.any[s]; allAll &= L.all[s];
        if (L.placed + s >= lo && L.placed + s <= hi) { anyOk |= L.any[s]; allOk &= L.all[s]; okSizes++; }
      }
      if (!okSizes) return null;
      L.cand.forEach((c, i) => {
        if ((anyAll & (1 << i)) && !(anyOk & (1 << i))) elim.push({ cell: c, digit: d });
        else if ((allOk & (1 << i)) && !(allAll & (1 << i))) place.push({ cell: c, digit: d });
      });
      if (place.length > p0) why.push(`${sideName} geht das nur mit einer ${d} in ${cellsText(p, place.slice(p0).map(x => x.cell))}`);
      if (elim.length > e0) why.push(`mit einer ${d} in ${cellsText(p, elim.slice(e0).map(x => x.cell))} wäre die Anzahl ${sideName} falsch`);
    }
    if (!elim.length && !place.length) continue;
    const res = [place.length ? placeSummary(p, place) : '', elim.length ? elimSummary(p, elim) : ''].filter(Boolean).join('; ');
    return mk(T.phistomefel, `Phistomefel-Ring: Die 16 Eckfelder (Zeilen 1, 2, 8, 9 × Spalten 1, 2, 8, 9) enthalten immer genau dieselben Ziffern wie der Ring aus 16 Feldern um die Mitte (Rand von Z3–7/S3–7). ` +
      `Die ${d} passt in die Ecken ${cnt(LA.min, LA.max)}, in den Ring ${cnt(LR.min, LR.max)} – auf beiden Seiten muss es also ${cnt(lo, hi)} sein. ` +
      `${why.join('; ').replace(/^./, ch => ch.toUpperCase())} ⇒ ${res}`,
    { place, elim, hl: { cells: [...A.map(c => ({ c, cls: 'a' })), ...R.map(c => ({ c, cls: 'b' }))], cands: [...hlPlace(place), ...hlElims(elim)] } });
  }
  return null;
}

/* ---------- Register ---------- */
def('fullHouse', 'Letzte freie Zelle', 1, fullHouse);
def('nakedSingle', 'Nackter Einer', 1, nakedSingle);
def('hiddenSingle', 'Versteckter Einer', 1, hiddenSingle);
def('relations', 'Varianten-Regel', 1, relations);
def('cageCombos', 'Käfig-Kombinationen', 1, cageCombos);
def('sums', 'Summen', 2, sums);
def('lockedCandidates', 'Eingesperrte Kandidaten', 2, lockedCandidates);
def('innies', '45-Regel', 2, innies);
def('relChains', 'Varianten-Kette', 2, relChains);
def('variantRules', 'Varianten-Regel (ganz)', 2, variantRules);
def('nakedPair', 'Nacktes Paar', 2, null);
def('hiddenPair', 'Verstecktes Paar', 2, null);
def('nakedTriple', 'Nacktes Tripel', 3, null);
def('hiddenTriple', 'Verstecktes Tripel', 3, null);
def('xWing', 'X-Wing', 3, null);
def('turbot', 'Turbot-Fisch', 3, turbot);
def('xyWing', 'XY-Wing', 3, xyWing);
def('nakedQuad', 'Nacktes Quadrupel', 4, null);
def('hiddenQuad', 'Verstecktes Quadrupel', 4, null);
def('xyzWing', 'XYZ-Wing', 4, xyzWing);
def('wWing', 'W-Wing', 4, wWing);
def('swordfish', 'Swordfish', 4, null);
def('jellyfish', 'Jellyfish', 4, null);
def('uniqueRect', 'Eindeutiges Rechteck', 4, uniqueRect);
def('bug', 'BUG+1', 4, bugPlusOne);
def('phistomefel', 'Phistomefel-Ring', 3, phistomefel);
def('finnedXWing', 'Finned X-Wing', 4, null);
def('finnedSwordfish', 'Finned Swordfish', 4, null);
def('finnedJellyfish', 'Finned Jellyfish', 5, null);
def('emptyRect', 'Empty Rectangle', 4, emptyRect);
def('wxyzWing', 'WXYZ-Wing', 4, wxyzWing);
T.nakedPair.run = nakedSubset(2, T.nakedPair);
T.nakedTriple.run = nakedSubset(3, T.nakedTriple);
T.nakedQuad.run = nakedSubset(4, T.nakedQuad);
T.hiddenPair.run = hiddenSubset(2, T.hiddenPair);
T.hiddenTriple.run = hiddenSubset(3, T.hiddenTriple);
T.hiddenQuad.run = hiddenSubset(4, T.hiddenQuad);
T.xWing.run = fish(2, T.xWing);
T.swordfish.run = fish(3, T.swordfish);
T.jellyfish.run = fish(4, T.jellyfish);
T.finnedXWing.run = finnedFish(2, T.finnedXWing);
T.finnedSwordfish.run = finnedFish(3, T.finnedSwordfish);
T.finnedJellyfish.run = finnedFish(4, T.finnedJellyfish);

SE.T = T;
SE.techUtil = { mk, elimSummary, placeSummary, setText, cellsText, contradictionStep, hlElims, hlPlace, strongLinksForDigit, combinations };
})();
