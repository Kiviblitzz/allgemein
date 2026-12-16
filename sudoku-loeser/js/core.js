/*
 * Sudoku-Löser · Kern
 * Bit-Hilfen, Zellnamen, Einlesen einer Rätsel-Definition und „Kompilieren“
 * zu einer Struktur, mit der die Techniken arbeiten: Häuser, die
 * „sehen sich“-Matrix, Beziehungen (Thermo, Kropki, XV …) und Summen.
 *
 * Alle Dateien der Engine hängen sich an globalThis.SudokuEngine, damit sie
 * im Browser (auch per file://) und in Node gleichermaßen funktionieren.
 */
(function () {
'use strict';
const SE = (globalThis.SudokuEngine = globalThis.SudokuEngine || {});

/* ---------- Bits: Kandidaten werden als Bitmaske gespeichert (Ziffer d = Bit d-1) ---------- */
const POP = new Uint8Array(1 << 16);
for (let i = 1; i < POP.length; i++) POP[i] = POP[i >> 1] + (i & 1);
const bit = d => 1 << (d - 1);
const pop = m => POP[m & 0xffff];
function digitsOf(m) { const r = []; for (let d = 1; m; d++, m >>>= 1) if (m & 1) r.push(d); return r; }
const lowDigit = m => 32 - Math.clz32(m & -m);

function joinDe(list) {
  if (list.length <= 1) return list.join('');
  return list.slice(0, -1).join(', ') + ' und ' + list[list.length - 1];
}

const DEFAULT_BOX = { 4: [2, 2], 6: [2, 3], 8: [2, 4], 9: [3, 3], 10: [2, 5], 12: [3, 4], 14: [2, 7], 15: [3, 5], 16: [4, 4] };

/* ---------- Einlesen ---------- */
function parseCell(ref, N) {
  let r, c;
  if (typeof ref === 'number') { if (ref < 0 || ref >= N * N) throw new Error(`Zellindex außerhalb: ${ref}`); return ref; }
  if (Array.isArray(ref)) { r = +ref[0]; c = +ref[1]; }
  else {
    const m = /^\s*[rRzZ](\d+)\s*[cCsS](\d+)\s*$/.exec(String(ref));
    if (!m) throw new Error(`Ungültige Zellangabe: „${ref}“ (erwartet z. B. Z3S7 oder r3c7)`);
    r = +m[1]; c = +m[2];
  }
  if (!(r >= 1 && r <= N && c >= 1 && c <= N)) throw new Error(`Zelle außerhalb des Gitters: ${JSON.stringify(ref)}`);
  return (r - 1) * N + (c - 1);
}

function parseDigitChar(ch, N) {
  if (ch === '.' || ch === '0' || ch === '-' || ch === '_' || ch === '*') return 0;
  if (ch >= '1' && ch <= '9') return +ch;
  const u = ch.toUpperCase();
  if (N > 9 && u >= 'A' && u <= 'G') return u.charCodeAt(0) - 55; // A=10 … G=16
  return -1;
}

function parseGivens(g, N) {
  const n = N * N;
  if (g == null) return new Array(n).fill(0);
  let arr;
  if (Array.isArray(g)) {
    arr = (Array.isArray(g[0]) ? g.flat() : g).map(x => (x === null || x === '.' || x === '' ? 0 : +x));
  } else {
    arr = [];
    for (const ch of String(g)) {
      if (/\s|\||\+|,/.test(ch)) continue;
      const v = parseDigitChar(ch, N);
      if (v < 0) throw new Error(`Unbekanntes Zeichen in den Vorgaben: „${ch}“`);
      arr.push(v);
    }
  }
  if (arr.length !== n) throw new Error(`Die Vorgaben haben ${arr.length} Felder, erwartet ${n} (${N}×${N}).`);
  for (const v of arr) if (!(Number.isInteger(v) && v >= 0 && v <= N)) throw new Error(`Ungültige Vorgabe: ${v}`);
  return arr;
}

function parseRegions(rg, N) {
  const n = N * N;
  let keys;
  if (Array.isArray(rg)) keys = (Array.isArray(rg[0]) ? rg.flat() : rg).map(String);
  else keys = [...String(rg)].filter(ch => !/\s|\||,/.test(ch));
  if (keys.length !== n) throw new Error(`Die Regionen-Angabe hat ${keys.length} Felder, erwartet ${n}.`);
  const map = new Map(), out = [];
  for (const k of keys) { if (!map.has(k)) map.set(k, map.size); out.push(map.get(k)); }
  if (map.size !== N) throw new Error(`Es müssen genau ${N} Regionen sein (gefunden: ${map.size}).`);
  const count = new Array(N).fill(0);
  out.forEach(r => count[r]++);
  count.forEach((k, i) => { if (k !== N) throw new Error(`Region ${i + 1} hat ${k} statt ${N} Zellen.`); });
  return out;
}

function guessSize(input) {
  if (input.size) return +input.size;
  const g = input.givens ?? input.grid ?? input.puzzle;
  if (typeof g === 'string') {
    const len = [...g].filter(ch => !/\s|\||\+|,/.test(ch)).length;
    const s = Math.round(Math.sqrt(len));
    if (s * s === len) return s;
  } else if (Array.isArray(g)) {
    const len = Array.isArray(g[0]) ? g.length * g[0].length : g.length;
    const s = Math.round(Math.sqrt(len));
    if (s * s === len) return s;
  }
  return 9;
}

/** Wandelt eine (lockere) Benutzer-Definition in eine normierte Form mit Zellindizes um. */
function normalizeDef(input) {
  if (input == null) input = {};
  if (typeof input === 'string') {
    const t = input.trim();
    input = t.startsWith('{') ? JSON.parse(t) : { givens: t };
  }
  if (input._normalized) return input;
  const N = guessSize(input);
  if (!(N >= 2 && N <= 16)) throw new Error(`Größe ${N} wird nicht unterstützt (2–16).`);
  const C = ref => parseCell(ref, N);
  const cells = arr => (arr || []).map(C);
  const pairs = arr => (arr || []).map(pr => { const a = C(pr[0]), b = C(pr[1]); return [a, b]; });
  const lines = arr => (arr || []).map(cells).filter(l => l.length);
  let diagonal = input.diagonal ?? input.x ?? false;
  if (diagonal === true) diagonal = 'both';
  if (!['both', 'main', 'anti'].includes(diagonal)) diagonal = false;

  const def = {
    _normalized: true,
    size: N,
    title: input.title || '',
    box: input.box ? [+input.box[0], +input.box[1]] : (DEFAULT_BOX[N] || null),
    givens: parseGivens(input.givens ?? input.grid ?? input.puzzle, N),
    regions: input.regions ? parseRegions(input.regions, N) : null,
    diagonal,
    windoku: !!(input.windoku || input.hyper),
    antiKnight: !!input.antiKnight,
    antiKing: !!input.antiKing,
    nonConsecutive: !!input.nonConsecutive,
    disjointGroups: !!input.disjointGroups,
    killerDistinct: input.killerDistinct !== false,
    cages: [],
    thermos: lines(input.thermos || input.thermo),
    arrows: (input.arrows || []).map(a => Array.isArray(a)
      ? { circle: C(a[0]), path: cells(a.slice(1)) }
      : { circle: C(a.circle), path: cells(a.path) }),
    kropkiWhite: pairs(input.kropki?.white || input.kropkiWhite),
    kropkiBlack: pairs(input.kropki?.black || input.kropkiBlack),
    kropkiNegative: !!(input.kropki?.negative || input.kropkiNegative),
    xvX: pairs(input.xv?.x || input.xvX),
    xvV: pairs(input.xv?.v || input.xvV),
    xvNegative: !!(input.xv?.negative || input.xvNegative),
    greater: pairs(input.greater || input.inequalities),
    even: cells(input.even),
    odd: cells(input.odd),
    sums: (input.sums || input.littleKillers || []).map(s => ({ sum: +s.sum, cells: cells(s.cells) })),
    whispers: lines(input.whispers),
    palindromes: lines(input.palindromes),
    extraRegions: lines(input.extraRegions),
  };
  if (def.box && !def.regions && def.box[0] * def.box[1] !== N) throw new Error(`Blockgröße ${def.box.join('×')} passt nicht zu ${N}×${N}.`);
  for (const c of input.cages || []) def.cages.push({ sum: +c.sum, cells: cells(c.cells) });
  if (input.cageLayout) {
    const lay = Array.isArray(input.cageLayout) ? input.cageLayout.join('') : String(input.cageLayout);
    const keys = [...lay].filter(ch => !/\s|\||,/.test(ch));
    if (keys.length !== N * N) throw new Error(`cageLayout hat ${keys.length} Felder, erwartet ${N * N}.`);
    const groups = new Map();
    keys.forEach((k, i) => { if (k === '.' || k === '-') return; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(i); });
    const sums = input.cageSums || {};
    for (const [k, cl] of groups) {
      if (sums[k] == null) throw new Error(`Für Käfig „${k}“ fehlt die Summe in cageSums.`);
      def.cages.push({ sum: +sums[k], cells: cl });
    }
  }
  for (const k of ['cages', 'sums']) for (const c of def[k]) {
    if (!Number.isFinite(c.sum)) throw new Error('Jeder Käfig bzw. jede Summenlinie braucht eine Summe.');
    if (!c.cells.length) throw new Error('Leerer Käfig.');
  }
  return def;
}

/** Erzeugt eine gut lesbare JSON-Definition (Zellen als „Z1S1“). */
function exportDef(def) {
  const N = def.size;
  const cn = c => 'Z' + ((c / N | 0) + 1) + 'S' + (c % N + 1);
  const dch = v => (v ? (v <= 9 ? String(v) : String.fromCharCode(55 + v)) : '.');
  const out = { size: N };
  if (def.title) out.title = def.title;
  if (def.box && (!DEFAULT_BOX[N] || DEFAULT_BOX[N].join() !== def.box.join())) out.box = def.box;
  const rows = [];
  for (let r = 0; r < N; r++) rows.push(def.givens.slice(r * N, r * N + N).map(dch).join(''));
  out.givens = rows.join(N <= 9 ? '' : '');
  if (def.regions) {
    const ch = i => '123456789ABCDEFG'[i];
    out.regions = def.regions.map(ch).join('');
  }
  if (def.diagonal) out.diagonal = def.diagonal;
  for (const k of ['windoku', 'antiKnight', 'antiKing', 'nonConsecutive', 'disjointGroups']) if (def[k]) out[k] = true;
  if (def.killerDistinct === false) out.killerDistinct = false;
  if (def.cages.length) out.cages = def.cages.map(c => ({ sum: c.sum, cells: c.cells.map(cn) }));
  if (def.thermos.length) out.thermos = def.thermos.map(t => t.map(cn));
  if (def.arrows.length) out.arrows = def.arrows.map(a => ({ circle: cn(a.circle), path: a.path.map(cn) }));
  if (def.kropkiWhite.length || def.kropkiBlack.length || def.kropkiNegative) {
    out.kropki = { white: def.kropkiWhite.map(p => p.map(cn)), black: def.kropkiBlack.map(p => p.map(cn)) };
    if (def.kropkiNegative) out.kropki.negative = true;
  }
  if (def.xvX.length || def.xvV.length || def.xvNegative) {
    out.xv = { x: def.xvX.map(p => p.map(cn)), v: def.xvV.map(p => p.map(cn)) };
    if (def.xvNegative) out.xv.negative = true;
  }
  if (def.greater.length) out.greater = def.greater.map(p => p.map(cn));
  if (def.even.length) out.even = def.even.map(cn);
  if (def.odd.length) out.odd = def.odd.map(cn);
  if (def.sums.length) out.sums = def.sums.map(s => ({ sum: s.sum, cells: s.cells.map(cn) }));
  if (def.whispers.length) out.whispers = def.whispers.map(l => l.map(cn));
  if (def.palindromes.length) out.palindromes = def.palindromes.map(l => l.map(cn));
  if (def.extraRegions.length) out.extraRegions = def.extraRegions.map(l => l.map(cn));
  return out;
}

/* ---------- Kompilieren ---------- */
function compile(input) {
  const def = normalizeDef(input);
  const N = def.size, n = N * N;
  const p = { N, n, def, full: (1 << N) - 1, houseSum: N * (N + 1) / 2 };
  p.cn = c => 'Z' + ((c / N | 0) + 1) + 'S' + (c % N + 1);
  p.givens = Int8Array.from(def.givens);
  const row = c => (c / N) | 0, col = c => c % N;
  p.row = row; p.col = col;

  // Blöcke bzw. Jigsaw-Regionen
  const boxOf = new Int8Array(n);
  if (def.regions) {
    if (def.regions.length !== n) throw new Error(`Die Regionen-Angabe hat ${def.regions.length} Felder, erwartet ${n}.`);
    const count = new Array(N).fill(0);
    for (let c = 0; c < n; c++) {
      const r = def.regions[c];
      if (!(Number.isInteger(r) && r >= 0 && r < N)) throw new Error(`Ungültige Region bei ${p.cn(c)}.`);
      boxOf[c] = r; count[r]++;
    }
    count.forEach((k, i) => { if (k !== N) throw new Error(`Region ${i + 1} hat ${k} statt ${N} Zellen.`); });
  } else if (def.box) {
    const [bh, bw] = def.box, perRow = N / bw;
    for (let c = 0; c < n; c++) boxOf[c] = ((row(c) / bh) | 0) * perRow + ((col(c) / bw) | 0);
  } else throw new Error(`Für ${N}×${N} gibt es keine Standard-Blöcke – bitte Regionen angeben.`);
  p.boxOf = boxOf;

  // Häuser: Gruppen, in denen jede Ziffer höchstens (bei N Zellen: genau) einmal vorkommt
  p.houses = []; p.fullHouses = [];
  const addHouse = (kind, name, cells) => {
    const cl = [...new Set(cells)];
    const h = { id: p.houses.length, kind, name, cells: cl, full: cl.length === N };
    p.houses.push(h);
    if (h.full) p.fullHouses.push(h);
    return h;
  };
  const range = k => [...Array(k).keys()];
  for (let r = 0; r < N; r++) addHouse('row', `Zeile ${r + 1}`, range(N).map(c => r * N + c));
  for (let c = 0; c < N; c++) addHouse('col', `Spalte ${c + 1}`, range(N).map(r => r * N + c));
  const boxLabel = def.regions ? 'Region' : 'Block';
  for (let b = 0; b < N; b++) addHouse('box', `${boxLabel} ${b + 1}`, range(n).filter(c => boxOf[c] === b));
  if (def.diagonal === 'both' || def.diagonal === 'main') addHouse('diag', 'Hauptdiagonale ↘', range(N).map(i => i * N + i));
  if (def.diagonal === 'both' || def.diagonal === 'anti') addHouse('diag', 'Nebendiagonale ↙', range(N).map(i => i * N + (N - 1 - i)));
  p.warnings = [];
  if (def.windoku) {
    const b = def.box && def.box[0] === def.box[1] ? def.box[0] : 0;
    if (!b) p.warnings.push('Windoku braucht quadratische Blöcke – ignoriert.');
    else {
      const offs = [];
      for (let o = 1; o + b <= N; o += b + 1) offs.push(o);
      let k = 1;
      for (const r0 of offs) for (const c0 of offs) {
        const cl = [];
        for (let r = r0; r < r0 + b; r++) for (let c = c0; c < c0 + b; c++) cl.push(r * N + c);
        addHouse('window', `Fenster ${k++}`, cl);
      }
    }
  }
  if (def.disjointGroups) {
    if (def.regions || !def.box) p.warnings.push('Disjunkte Gruppen brauchen Standard-Blöcke – ignoriert.');
    else {
      const [bh, bw] = def.box;
      for (let i = 0; i < N; i++) {
        const dr = (i / bw) | 0, dc = i % bw, cl = [];
        for (let b = 0; b < N; b++) {
          const br = ((b / (N / bw)) | 0) * bh, bc = (b % (N / bw)) * bw;
          cl.push((br + dr) * N + bc + dc);
        }
        addHouse('disjoint', `Disjunkte Gruppe ${i + 1}`, cl);
      }
    }
  }
  def.extraRegions.forEach((cl, i) => addHouse('extra', `Zusatzregion ${i + 1}`, cl));
  p.cellHouses = range(n).map(() => []);
  for (const h of p.houses) for (const c of h.cells) p.cellHouses[c].push(h);
  const kindOrder = { box: 0, row: 1, col: 2 };
  p.houseOrder = p.houses.slice().sort((a, b) => (kindOrder[a.kind] ?? 3) - (kindOrder[b.kind] ?? 3) || a.id - b.id);

  // „Sehen sich“-Matrix: zwei Zellen, die nie dieselbe Ziffer haben dürfen
  const sees = new Uint8Array(n * n);
  p.sees = sees;
  const link = (a, b) => { if (a !== b) { sees[a * n + b] = 1; sees[b * n + a] = 1; } };
  const clique = cl => { for (let i = 0; i < cl.length; i++) for (let j = i + 1; j < cl.length; j++) link(cl[i], cl[j]); };
  for (const h of p.houses) clique(h.cells);

  // Käfige (Killer) – dürfen sich nicht überlappen
  p.cageOf = new Int16Array(n).fill(-1);
  def.cages.forEach((cg, i) => {
    for (const c of cg.cells) {
      if (p.cageOf[c] >= 0) throw new Error(`Käfige überlappen bei ${p.cn(c)}.`);
      p.cageOf[c] = i;
    }
    if (def.killerDistinct) clique(cg.cells);
  });
  for (const t of def.thermos) clique(t); // streng steigend ⇒ alle verschieden

  const inside = (r, c) => r >= 0 && r < N && c >= 0 && c < N;
  if (def.antiKnight || def.antiKing) {
    const moves = [];
    if (def.antiKnight) moves.push([1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]);
    if (def.antiKing) moves.push([1, 1], [1, -1], [-1, 1], [-1, -1]);
    for (let c = 0; c < n; c++) for (const [dr, dc] of moves) {
      const r2 = row(c) + dr, c2 = col(c) + dc;
      if (inside(r2, c2)) link(c, r2 * N + c2);
    }
  }
  for (const pr of [...def.kropkiWhite, ...def.kropkiBlack, ...def.greater]) link(pr[0], pr[1]);
  const whisperDiff = Math.ceil(N / 2);
  for (const l of def.whispers) for (let i = 0; i + 1 < l.length; i++) link(l[i], l[i + 1]);

  // Beziehungen zwischen zwei Zellen, gebündelt in Gruppen (eine Gruppe = ein Schritt)
  p.relGroups = [];
  p.relsOf = range(n).map(() => []);
  const makeRel = (a, b, test) => {
    const distinct = sees[a * n + b];
    const fwd = new Int32Array(N + 1), bwd = new Int32Array(N + 1);
    for (let x = 1; x <= N; x++) for (let y = 1; y <= N; y++)
      if (test(x, y) && !(distinct && x === y)) { fwd[x] |= bit(y); bwd[y] |= bit(x); }
    const r = { a, b, fwd, bwd };
    p.relsOf[a].push(r); p.relsOf[b].push(r);
    return r;
  };
  const addGroup = (kind, label, desc, rels) => {
    const cells = [...new Set(rels.flatMap(r => [r.a, r.b]))];
    p.relGroups.push({ kind, label, desc, rels, cells });
  };
  const cn = p.cn;
  for (const t of def.thermos) {
    if (t.length < 2) continue;
    const rels = [];
    for (let i = 0; i + 1 < t.length; i++) rels.push(makeRel(t[i], t[i + 1], (x, y) => x < y));
    addGroup('thermo', 'Thermometer', `Thermometer ${cn(t[0])}→${cn(t[t.length - 1])}: Die Ziffern steigen vom Kolben aus streng an`, rels);
  }
  for (const [a, b] of def.kropkiWhite)
    addGroup('kropki', 'Kropki (weißer Punkt)', `Weißer Punkt zwischen ${cn(a)} und ${cn(b)}: aufeinanderfolgende Ziffern`, [makeRel(a, b, (x, y) => Math.abs(x - y) === 1)]);
  for (const [a, b] of def.kropkiBlack)
    addGroup('kropki', 'Kropki (schwarzer Punkt)', `Schwarzer Punkt zwischen ${cn(a)} und ${cn(b)}: eine Ziffer ist das Doppelte der anderen`, [makeRel(a, b, (x, y) => x === 2 * y || y === 2 * x)]);
  for (const [a, b] of def.xvX)
    addGroup('xv', 'XV (X)', `X zwischen ${cn(a)} und ${cn(b)}: Summe 10`, [makeRel(a, b, (x, y) => x + y === 10)]);
  for (const [a, b] of def.xvV)
    addGroup('xv', 'XV (V)', `V zwischen ${cn(a)} und ${cn(b)}: Summe 5`, [makeRel(a, b, (x, y) => x + y === 5)]);
  for (const [a, b] of def.greater)
    addGroup('greater', 'Größer/Kleiner', `${cn(a)} > ${cn(b)}`, [makeRel(a, b, (x, y) => x > y)]);
  for (const l of def.whispers) {
    if (l.length < 2) continue;
    const rels = [];
    for (let i = 0; i + 1 < l.length; i++) rels.push(makeRel(l[i], l[i + 1], (x, y) => Math.abs(x - y) >= whisperDiff));
    addGroup('whisper', 'Flüsterlinie', `Flüsterlinie ${cn(l[0])}→${cn(l[l.length - 1])}: Nachbarn auf der Linie unterscheiden sich um mindestens ${whisperDiff}`, rels);
  }
  for (const l of def.palindromes) {
    const rels = [];
    for (let i = 0; i < (l.length >> 1); i++) rels.push(makeRel(l[i], l[l.length - 1 - i], (x, y) => x === y));
    if (rels.length) addGroup('palindrome', 'Palindrom', `Palindrom ${cn(l[0])}→${cn(l[l.length - 1])}: liest sich vorwärts wie rückwärts`, rels);
  }
  // „Negative“ Regeln: Nachbarn ohne Markierung
  const pairKey = (a, b) => (a < b ? a * n + b : b * n + a);
  const kropkiPairs = new Set([...def.kropkiWhite, ...def.kropkiBlack].map(([a, b]) => pairKey(a, b)));
  const xvPairs = new Set([...def.xvX, ...def.xvV].map(([a, b]) => pairKey(a, b)));
  const adjPairs = [];
  for (let c = 0; c < n; c++) {
    if (col(c) + 1 < N) adjPairs.push([c, c + 1]);
    if (row(c) + 1 < N) adjPairs.push([c, c + N]);
  }
  if (def.nonConsecutive) for (const [a, b] of adjPairs)
    addGroup('nonconsec', 'Nicht-benachbart', `Nicht-benachbart: ${cn(a)} und ${cn(b)} dürfen nicht aufeinanderfolgen`, [makeRel(a, b, (x, y) => Math.abs(x - y) !== 1)]);
  if (def.kropkiNegative) for (const [a, b] of adjPairs) {
    if (kropkiPairs.has(pairKey(a, b))) continue;
    addGroup('kropkiNeg', 'Kropki (kein Punkt)', `Kein Punkt zwischen ${cn(a)} und ${cn(b)}: weder aufeinanderfolgend noch im Verhältnis 1:2`,
      [makeRel(a, b, (x, y) => Math.abs(x - y) !== 1 && x !== 2 * y && y !== 2 * x)]);
  }
  if (def.xvNegative) for (const [a, b] of adjPairs) {
    if (xvPairs.has(pairKey(a, b))) continue;
    addGroup('xvNeg', 'XV (kein Zeichen)', `Kein X/V zwischen ${cn(a)} und ${cn(b)}: Summe weder 5 noch 10`,
      [makeRel(a, b, (x, y) => x + y !== 5 && x + y !== 10)]);
  }

  // Ketten aus Markierungen (zusammenhängende Punkte/Zeichen) und Linien für die exakte Analyse
  p.relChains = [];
  {
    const positive = p.relGroups.filter(g => ['kropki', 'xv', 'greater'].includes(g.kind));
    const parent = new Map();
    const find = x => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
    const unite = (a, b) => { for (const x of [a, b]) if (!parent.has(x)) parent.set(x, x); parent.set(find(a), find(b)); };
    for (const g of positive) for (const r of g.rels) unite(r.a, r.b);
    const comps = new Map();
    for (const x of parent.keys()) { const r = find(x); if (!comps.has(r)) comps.set(r, []); comps.get(r).push(x); }
    const allRels = p.relGroups.flatMap(g => g.rels);
    for (const cells of comps.values()) {
      if (cells.length < 3 || cells.length > 10) continue;
      const set = new Set(cells);
      const rels = allRels.filter(r => set.has(r.a) && set.has(r.b));
      cells.sort((a, b) => a - b);
      p.relChains.push({ cells, rels, label: 'Markierungs-Kette', desc: `Zusammenhängende Markierungen ${cells.map(cn).join(', ')} (sich sehende Zellen sind verschieden)` });
    }
    for (const g of p.relGroups) if (['thermo', 'whisper', 'palindrome'].includes(g.kind) && g.cells.length >= 3 && g.cells.length <= 12)
      p.relChains.push({ cells: g.cells, rels: g.rels, label: g.label + ' (ganze Linie)', desc: `${g.desc}; dazu sind sich sehende Zellen der Linie verschieden` });
  }

  // Summen: Käfige, Pfeile, Summenlinien (lineare Bedingung Σ k_i·x_i = Ziel)
  p.cages = def.cages.map((cg, i) => {
    const anchor = Math.min(...cg.cells);
    return {
      kind: 'cage', idx: i, cells: cg.cells.slice(), coeffs: cg.cells.map(() => 1), target: cg.sum,
      distinct: def.killerDistinct, anchor,
      name: `Käfig ${cn(anchor)} (Summe ${cg.sum}, ${cg.cells.length} Zellen)`,
      desc: `Käfig ${cn(anchor)} (Summe ${cg.sum})`,
    };
  });
  p.otherSums = [];
  for (const a of def.arrows) {
    if (!a.path.length) continue;
    p.otherSums.push({
      kind: 'arrow', cells: [a.circle, ...a.path], coeffs: [1, ...a.path.map(() => -1)], target: 0,
      name: `Pfeil ${cn(a.circle)}`, desc: `Pfeil: ${cn(a.circle)} = ${a.path.map(cn).join(' + ')}`,
    });
  }
  for (const s of def.sums) {
    p.otherSums.push({
      kind: 'sum', cells: s.cells.slice(), coeffs: s.cells.map(() => 1), target: s.sum,
      name: `Summenlinie ${cn(s.cells[0])}`, desc: `Summenlinie: ${s.cells.map(cn).join(' + ')} = ${s.sum}`,
    });
  }

  // Regionen für die 45-Regel (nur bei Käfigen)
  p.regions45 = [];
  if (p.cages.length) {
    const addReg = (name, cells, k) => {
      const inR = new Uint8Array(n);
      for (const c of cells) inR[c] = 1;
      p.regions45.push({ name, cells, k, inR });
    };
    const bandName = (w, s, len) => (len === 1 ? `${w} ${s + 1}` : `${w}n ${s + 1}–${s + len}`);
    for (let len = 1; len < N; len++) for (let s = 0; s + len <= N; s++) {
      const rc = [], cc = [];
      for (let r = s; r < s + len; r++) for (let c = 0; c < N; c++) { rc.push(r * N + c); cc.push(c * N + r); }
      addReg(bandName('Zeile', s, len), rc, len);
      addReg(bandName('Spalte', s, len), cc, len);
    }
    const boxes = p.houses.filter(h => h.kind === 'box');
    for (const b of boxes) addReg(b.name, b.cells, 1);
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const A = boxes[i], B = boxes[j];
      const touch = A.cells.some(c => B.cells.some(d => (Math.abs(row(c) - row(d)) + Math.abs(col(c) - col(d))) === 1));
      if (touch) addReg(`${A.name} + ${B.name}`, [...A.cells, ...B.cells], 2);
    }
    for (const h of p.houses) if (h.full && !['row', 'col', 'box'].includes(h.kind)) addReg(h.name, h.cells, 1);
  }

  // Anfangskandidaten (gerade/ungerade)
  p.initMask = new Int32Array(n).fill(p.full);
  let evenM = 0, oddM = 0;
  for (let d = 1; d <= N; d++) { if (d % 2) oddM |= bit(d); else evenM |= bit(d); }
  for (const c of def.even) p.initMask[c] &= evenM;
  for (const c of def.odd) p.initMask[c] &= oddM;

  // Peers als Listen
  p.peers = range(n).map(c => { const l = []; for (let d = 0; d < n; d++) if (sees[c * n + d]) l.push(d); return l; });

  p.isPlain = !p.cages.length && !p.otherSums.length && !p.relGroups.length && !def.thermos.length &&
    !def.antiKnight && !def.antiKing && !def.even.length && !def.odd.length &&
    p.houses.every(h => ['row', 'col', 'box'].includes(h.kind));
  return p;
}

Object.assign(SE, { bit, pop, digitsOf, lowDigit, joinDe, parseCell, normalizeDef, exportDef, compile, DEFAULT_BOX });
})();
