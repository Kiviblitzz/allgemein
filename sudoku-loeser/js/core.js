/*
 * Sudoku-Löser · Kern
 * Bit-Hilfen, Zellnamen, Einlesen einer Rätsel-Definition und „Kompilieren“
 * zu einer Struktur, mit der die Techniken arbeiten: Häuser, die
 * „sehen sich“-Matrix, Beziehungen (Thermo, Kropki, XV …), Summen und
 * exakte Regeln (Sandwich, Hochhaus, Renban, Linien …).
 *
 * Geometrie: Alle Zellen liegen auf einer Leinwand aus W×H Feldern
 * (Index = Zeile·W + Spalte). Ein normales Sudoku ist eine Leinwand mit einem
 * Gitter; Samurai & Co. legen mehrere Gitter auf eine größere Leinwand.
 * Felder, die zu keinem Gitter gehören, sind inaktiv (Wert −1 im Zustand).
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
const DEFAULT_SYMBOLS = '123456789ABCDEFG';

/* ---------- Mehrfach-Gitter (Samurai & Co.) ---------- */
const range = k => [...Array(k).keys()];
const LAYOUTS = {
  samurai: { label: 'Samurai (Gattai-5)', W: 21, H: 21, grids: [[0, 0, 'oben links'], [0, 12, 'oben rechts'], [6, 6, 'Mitte'], [12, 0, 'unten links'], [12, 12, 'unten rechts']] },
  gattai8: { label: 'Gattai-8', W: 33, H: 21, grids: [[0, 0, 'oben links'], [0, 12, 'oben Mitte'], [0, 24, 'oben rechts'], [6, 6, 'Mitte links'], [6, 18, 'Mitte rechts'], [12, 0, 'unten links'], [12, 12, 'unten Mitte'], [12, 24, 'unten rechts']] },
  flower: { label: 'Flower', W: 15, H: 15, grids: [[3, 3, 'Mitte'], [0, 3, 'oben'], [6, 3, 'unten'], [3, 0, 'links'], [3, 6, 'rechts']] },
  butterfly: { label: 'Butterfly', W: 12, H: 12, grids: [[0, 0, 'oben links'], [0, 3, 'oben rechts'], [3, 0, 'unten links'], [3, 3, 'unten rechts']] },
  sohei: { label: 'Sohei', W: 21, H: 21, grids: [[0, 6, 'oben'], [6, 0, 'links'], [6, 12, 'rechts'], [12, 6, 'unten']] },
  twin: { label: 'Zwilling (Gattai-2)', W: 15, H: 15, grids: [[0, 0, 'oben links'], [6, 6, 'unten rechts']] },
  triple: { label: 'Gattai-3', W: 21, H: 21, grids: [[0, 0, 'oben'], [6, 6, 'Mitte'], [12, 12, 'unten']] },
  clueless: { label: 'Clueless 1', W: 27, H: 27, grids: range(9).map(i => [9 * ((i / 3) | 0), 9 * (i % 3), `Gitter ${i + 1}`]), tenth: 'boxes' },
  explosion: { label: 'Clueless Explosion', W: 27, H: 27, grids: range(9).map(i => [9 * ((i / 3) | 0), 9 * (i % 3), `Gitter ${i + 1}`]), tenth: 'centers' },
  doppelganger: { label: 'Doppelgänger', W: 13, H: 13, grids: [[0, 0, '']], digits: 10, symbols: '1234567890' },
  cube: { label: 'Würfel (3×3×3)', W: 9, H: 9, grids: [], custom: 'cube' },
};

/* ---------- Einlesen ---------- */
function parseRC(ref) {
  if (Array.isArray(ref)) return [+ref[0], +ref[1]];
  const m = /^\s*[rRzZ](-?\d+)\s*[cCsS](-?\d+)\s*$/.exec(String(ref));
  if (!m) throw new Error(`Ungültige Zellangabe: „${ref}“ (erwartet z. B. Z3S7 oder r3c7)`);
  return [+m[1], +m[2]];
}
function parseCell(ref, W, H = W) {
  if (typeof ref === 'number') { if (ref < 0 || ref >= W * H) throw new Error(`Zellindex außerhalb: ${ref}`); return ref; }
  const [r, c] = parseRC(ref);
  if (!(r >= 1 && r <= H && c >= 1 && c <= W)) throw new Error(`Zelle außerhalb des Gitters: ${JSON.stringify(ref)}`);
  return (r - 1) * W + (c - 1);
}

function parseSymbol(ch, symbols) {
  if (ch === '.' || ch === '-' || ch === '_' || ch === '*') return 0;
  const i = symbols.indexOf(ch.toUpperCase());
  if (i >= 0) return i + 1;
  if (ch === '0') return 0;
  return -1;
}

function parseGivenString(g, symbols, expect) {
  const arr = [];
  for (const ch of String(g)) {
    if (/\s|\||\+|,/.test(ch)) continue;
    const v = parseSymbol(ch, symbols);
    if (v < 0) throw new Error(`Unbekanntes Zeichen in den Vorgaben: „${ch}“`);
    arr.push(v);
  }
  if (expect && arr.length !== expect) throw new Error(`Die Vorgaben haben ${arr.length} Felder, erwartet ${expect}.`);
  return arr;
}

function parseRegions(rg, n, N) {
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
  if (input.layout) return 9;
  const g = input.givens ?? input.grid ?? input.puzzle;
  let len = 0;
  if (typeof g === 'string') len = [...g].filter(ch => !/\s|\||\+|,/.test(ch)).length;
  else if (Array.isArray(g)) len = Array.isArray(g[0]) ? g.length * g[0].length : g.length;
  const s = Math.round(Math.sqrt(len));
  return s * s === len && s >= 2 ? s : 9;
}

const LINE_TYPES = {
  whisper: 'Deutsche Flüsterlinie', dutch: 'Holländische Flüsterlinie', renban: 'Renban-Linie', palindrome: 'Palindrom',
  regionSum: 'Regionensummen-Linie', nabner: 'Nabner-Linie', zipper: 'Reißverschluss-Linie', entropic: 'Entropie-Linie',
  modular: 'Modular-Linie', ten: 'Zehner-Linie', between: 'Zwischen-Linie', lockout: 'Lockout-Linie', parity: 'Paritätslinie',
};
const LINE_KEYS = {
  whispers: 'whisper', dutchWhispers: 'dutch', renbans: 'renban', palindromes: 'palindrome', regionSumLines: 'regionSum',
  nabners: 'nabner', zippers: 'zipper', entropics: 'entropic', modulars: 'modular', tenLines: 'ten', betweens: 'between',
  lockouts: 'lockout', parityLines: 'parity',
};
const OUTSIDE_TYPES = { sandwich: 'Sandwich', skyscraper: 'Hochhaus', room: 'Nummerierter Raum', outside: 'Außenhinweis' };
const DIRS = { dr: [1, 1], dl: [1, -1], ur: [-1, 1], ul: [-1, -1] };

/** Wandelt eine (lockere) Benutzer-Definition in eine normierte Form mit Zellindizes um. */
function normalizeDef(input) {
  if (input == null) input = {};
  if (typeof input === 'string') {
    const t = input.trim();
    input = t.startsWith('{') ? JSON.parse(t) : { givens: t };
  }
  if (input._normalized) return input;
  const layout = input.layout && LAYOUTS[input.layout] ? input.layout : null;
  const L = layout ? LAYOUTS[layout] : null;
  const G = layout ? 9 : guessSize(input);
  if (!(G >= 2 && G <= 16)) throw new Error(`Größe ${G} wird nicht unterstützt (2–16).`);
  const N = L?.digits || G;
  const symbols = L?.symbols || DEFAULT_SYMBOLS.slice(0, N);
  let W = G, H = G, grids = [{ r: 0, c: 0, name: '' }];
  if (L) {
    W = L.W; H = L.H;
    grids = L.grids.map(([r, c, name]) => ({ r, c, name: name || '' }));
  } else if (Array.isArray(input.grids) && input.grids.length) {
    grids = input.grids.map((g, i) => (Array.isArray(g) ? { r: +g[0], c: +g[1], name: g[2] || `Gitter ${i + 1}` } : { r: +g.r, c: +g.c, name: g.name || `Gitter ${i + 1}` }));
    W = Math.max(...grids.map(g => g.c + G)); H = Math.max(...grids.map(g => g.r + G));
  }
  const n = W * H;
  const C = ref => parseCell(ref, W, H);
  const cells = arr => (arr || []).map(C);
  const pairs = arr => (arr || []).map(pr => [C(pr[0] ?? pr.cells[0]), C(pr[1] ?? pr.cells[1])]);
  const lines = arr => (arr || []).map(cells).filter(l => l.length);
  let diagonal = input.diagonal ?? input.x ?? false;
  if (diagonal === true) diagonal = 'both';
  if (!['both', 'main', 'anti'].includes(diagonal)) diagonal = false;
  let antiQueen = input.antiQueen ?? false;
  if (antiQueen === true) antiQueen = [N];
  if (Array.isArray(antiQueen)) antiQueen = antiQueen.map(Number).filter(d => d >= 1 && d <= N);
  else antiQueen = false;

  // Vorgaben: eine Zeichenkette für die ganze Leinwand oder eine je Gitter
  let givens = new Array(n).fill(0);
  const g = input.givens ?? input.grid ?? input.puzzle;
  if (Array.isArray(g) && typeof g[0] === 'string' && grids.length > 1 && g.length === grids.length) {
    grids.forEach((gr, i) => {
      const arr = parseGivenString(g[i], symbols, G * G);
      arr.forEach((v, k) => {
        if (!v) return;
        const c = (gr.r + ((k / G) | 0)) * W + gr.c + (k % G);
        if (givens[c] && givens[c] !== v) throw new Error(`Widersprüchliche Vorgaben bei Z${((c / W) | 0) + 1}S${(c % W) + 1}.`);
        givens[c] = v;
      });
    });
  } else if (g != null) {
    let arr;
    if (Array.isArray(g)) arr = (Array.isArray(g[0]) ? g.flat() : g).map(x => (x === null || x === '.' || x === '' ? 0 : +x));
    else arr = parseGivenString(g, symbols, 0);
    if (arr.length === G * G && n !== G * G && grids.length === 1) {
      const gr = grids[0];
      arr.forEach((v, k) => { givens[(gr.r + ((k / G) | 0)) * W + gr.c + (k % G)] = v; });
    } else if (arr.length === n) givens = arr;
    else throw new Error(`Die Vorgaben haben ${arr.length} Felder, erwartet ${n} (${W}×${H}).`);
    for (const v of givens) if (!(Number.isInteger(v) && v >= 0 && v <= N)) throw new Error(`Ungültige Vorgabe: ${v}`);
  }

  // Linien (alle Linienarten in einer Liste)
  const lineList = [];
  for (const l of input.lines || []) {
    if (!LINE_TYPES[l.type]) throw new Error(`Unbekannte Linienart: ${l.type}`);
    const cl = cells(l.cells);
    if (cl.length) lineList.push({ type: l.type, cells: cl });
  }
  for (const [key, type] of Object.entries(LINE_KEYS)) for (const cl of lines(input[key])) lineList.push({ type, cells: cl });

  // Außenhinweise: Sandwich, Hochhaus, Nummerierte Räume, Außen-Sudoku
  const outside = [];
  const addOut = (type, o) => {
    const side = String(o.side || 'T').toUpperCase()[0];
    if (!'TBLR'.includes(side)) throw new Error(`Seite muss T, B, L oder R sein: ${o.side}`);
    const index = +o.index;
    const len = side === 'T' || side === 'B' ? W : H;
    if (!(index >= 1 && index <= len)) throw new Error(`Außenhinweis: Index ${o.index} außerhalb.`);
    const e = { type, side, index };
    if (type === 'outside') e.digits = (Array.isArray(o.digits) ? o.digits : String(o.digits ?? o.value).split('')).map(Number).filter(Boolean);
    else e.value = +o.value;
    outside.push(e);
  };
  for (const o of input.outside || []) addOut(o.type, o);
  for (const o of input.sandwiches || []) addOut('sandwich', o);
  for (const o of input.skyscrapers || []) addOut('skyscraper', o);
  for (const o of input.rooms || input.numberedRooms || []) addOut('room', o);
  for (const o of input.outsideClues || []) addOut('outside', o);

  const littleKillers = (input.littleKillers || []).filter(lk => lk.at || lk.r != null).map(lk => {
    let r, c;
    if (lk.at != null) { [r, c] = parseRC(lk.at); r -= 1; c -= 1; } else { r = +lk.r; c = +lk.c; }
    const [dr, dc] = DIRS[lk.dir] || [+lk.dr, +lk.dc];
    return { r, c, dr, dc, sum: +lk.sum };
  });

  const def = {
    _normalized: true,
    size: G, digits: N, symbols, layout, width: W, height: H, grids,
    title: input.title || '',
    variant: input.variant || '',
    rulesText: input.rulesText || '',
    box: input.box ? [+input.box[0], +input.box[1]] : (DEFAULT_BOX[G] || null),
    givens,
    regions: input.regions ? parseRegions(input.regions, n, G) : null,
    diagonal,
    windoku: !!(input.windoku || input.hyper),
    antiKnight: !!input.antiKnight,
    antiKing: !!(input.antiKing || input.noTouch),
    antiQueen,
    nonConsecutive: !!input.nonConsecutive,
    disjointGroups: !!input.disjointGroups,
    torus: !!input.torus,
    asterisk: !!input.asterisk, girandola: !!input.girandola, centerDot: !!input.centerDot, argyle: !!input.argyle,
    fog: !!input.fog,
    killerDistinct: input.killerDistinct !== false,
    cages: [],
    thermos: lines(input.thermos || input.thermo),
    arrows: (input.arrows || []).map(a => Array.isArray(a)
      ? { circle: C(a[0]), path: cells(a.slice(1)) }
      : { circle: C(a.circle), path: cells(a.path) }),
    kropkiWhite: pairs(input.kropki?.white || input.kropkiWhite || input.consecutivePairs),
    kropkiBlack: pairs(input.kropki?.black || input.kropkiBlack),
    kropkiNegative: !!(input.kropki?.negative || input.kropkiNegative),
    whiteNegative: !!input.consecutiveNegative,
    diffs: (input.differences || input.diffs || []).map(o => ({ cells: pairs([o.cells])[0], value: +o.value })),
    ratios: (input.ratios || []).map(o => ({ cells: pairs([o.cells])[0], value: +o.value })),
    xvX: pairs(input.xv?.x || input.xvX),
    xvV: pairs(input.xv?.v || input.xvV),
    xvNegative: !!(input.xv?.negative || input.xvNegative),
    greater: pairs(input.greater || input.inequalities),
    even: cells(input.even),
    odd: cells(input.odd),
    fortress: cells(input.fortress),
    sums: (input.sums || []).map(s => ({ sum: +s.sum, cells: cells(s.cells) })),
    littleKillers,
    outside,
    lines: lineList,
    quads: (input.quads || input.quadruples || []).map(q => ({ cell: C(q.cell), digits: (Array.isArray(q.digits) ? q.digits : String(q.digits).split('')).map(Number).filter(Boolean) })),
    magic: cells(input.magic || input.magicSquares),
    indexing: [],
    extraRegions: lines(input.extraRegions),
  };
  // Little Killer im alten Format (nur Zellen)
  for (const lk of input.littleKillers || []) if (lk.cells && lk.at == null && lk.r == null) def.sums.push({ sum: +lk.sum, cells: cells(lk.cells) });
  // Indizierung
  for (const ix of input.indexing || []) def.indexing.push({ type: ix.type, cell: C(ix.cell) });
  const addIx = (type, list) => {
    for (const k of list || []) for (let i = 0; i < G; i++) {
      let r, c;
      if (type === 'col') { r = i; c = k - 1; }
      else if (type === 'row') { r = k - 1; c = i; }
      else { const [bh, bw] = def.box; const b = i, pos = k - 1; r = ((b / (G / bw)) | 0) * bh + ((pos / bw) | 0); c = (b % (G / bw)) * bw + (pos % bw); }
      def.indexing.push({ type, cell: r * W + c });
    }
  };
  addIx('col', input.indexColumns); addIx('row', input.indexRows); addIx('box', input.indexBoxes);

  if (def.box && !def.regions && def.box[0] * def.box[1] !== G) throw new Error(`Blockgröße ${def.box.join('×')} passt nicht zu ${G}×${G}.`);
  for (const c of input.cages || []) def.cages.push({ sum: +c.sum, cells: cells(c.cells) });
  if (input.cageLayout) {
    const lay = Array.isArray(input.cageLayout) ? input.cageLayout.join('') : String(input.cageLayout);
    const keys = [...lay].filter(ch => !/\s|\||,/.test(ch));
    if (keys.length !== n) throw new Error(`cageLayout hat ${keys.length} Felder, erwartet ${n}.`);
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

/** Zellen eines Gitters bzw. aktive Felder der Leinwand. */
function activeMask(def) {
  const W = def.width, H = def.height, n = W * H, G = def.size;
  const act = new Uint8Array(n);
  if (def.layout === 'cube') { for (let z = 0; z < 3; z++) for (let i = 0; i < 9; i++) act[(3 * z + ((i / 3) | 0)) * W + 3 * z + (i % 3)] = 1; return act; }
  for (const gr of def.grids) for (let r = 0; r < G; r++) for (let c = 0; c < G; c++) act[(gr.r + r) * W + gr.c + c] = 1;
  if (def.layout === 'doppelganger') {
    for (let i = 0; i < 9; i++) { act[i * W + 10] = 1; act[10 * W + i] = 1; act[(10 + ((i / 3) | 0)) * W + 10 + (i % 3)] = 1; }
  }
  return act;
}

/** Zellen, die ein Außenhinweis betrifft (von der Hinweisseite aus gelesen). */
function outsideCells(def, o) {
  const W = def.width, H = def.height, k = o.index - 1, out = [];
  if (o.side === 'T') for (let r = 0; r < H; r++) out.push(r * W + k);
  if (o.side === 'B') for (let r = H - 1; r >= 0; r--) out.push(r * W + k);
  if (o.side === 'L') for (let c = 0; c < W; c++) out.push(k * W + c);
  if (o.side === 'R') for (let c = W - 1; c >= 0; c--) out.push(k * W + c);
  return out;
}

function littleKillerCells(def, lk) {
  const W = def.width, H = def.height, act = activeMask(def), out = [];
  let r = lk.r + lk.dr, c = lk.c + lk.dc;
  while (r >= 0 && r < H && c >= 0 && c < W) { if (act[r * W + c]) out.push(r * W + c); r += lk.dr; c += lk.dc; }
  return out;
}

/** Erzeugt eine gut lesbare JSON-Definition (Zellen als „Z1S1“). */
function exportDef(def) {
  const W = def.width, H = def.height, G = def.size;
  const cn = c => 'Z' + ((c / W | 0) + 1) + 'S' + (c % W + 1);
  const dch = v => (v ? def.symbols[v - 1] : '.');
  const out = {};
  if (def.layout) out.layout = def.layout; else out.size = G;
  if (def.title) out.title = def.title;
  if (def.variant) out.variant = def.variant;
  if (def.rulesText) out.rulesText = def.rulesText;
  if (!def.layout && def.grids.length > 1) out.grids = def.grids.map(g => [g.r, g.c, g.name]);
  if (def.box && (!DEFAULT_BOX[G] || DEFAULT_BOX[G].join() !== def.box.join())) out.box = def.box;
  if (def.grids.length > 1 && def.layout !== 'cube') {
    out.givens = def.grids.map(gr => { let s = ''; for (let r = 0; r < G; r++) for (let c = 0; c < G; c++) s += dch(def.givens[(gr.r + r) * W + gr.c + c]); return s; });
  } else out.givens = def.givens.map(dch).join('');
  if (def.regions) out.regions = def.regions.map(i => '123456789ABCDEFG'[i]).join('');
  if (def.diagonal) out.diagonal = def.diagonal;
  for (const k of ['windoku', 'antiKnight', 'antiKing', 'nonConsecutive', 'disjointGroups', 'torus', 'asterisk', 'girandola', 'centerDot', 'argyle', 'fog']) if (def[k]) out[k] = true;
  if (def.antiQueen) out.antiQueen = def.antiQueen;
  if (def.killerDistinct === false) out.killerDistinct = false;
  if (def.cages.length) out.cages = def.cages.map(c => ({ sum: c.sum, cells: c.cells.map(cn) }));
  if (def.thermos.length) out.thermos = def.thermos.map(t => t.map(cn));
  if (def.arrows.length) out.arrows = def.arrows.map(a => ({ circle: cn(a.circle), path: a.path.map(cn) }));
  if (def.kropkiWhite.length || def.kropkiBlack.length || def.kropkiNegative) {
    out.kropki = { white: def.kropkiWhite.map(p => p.map(cn)), black: def.kropkiBlack.map(p => p.map(cn)) };
    if (def.kropkiNegative) out.kropki.negative = true;
  }
  if (def.whiteNegative) out.consecutiveNegative = true;
  if (def.diffs.length) out.differences = def.diffs.map(o => ({ cells: o.cells.map(cn), value: o.value }));
  if (def.ratios.length) out.ratios = def.ratios.map(o => ({ cells: o.cells.map(cn), value: o.value }));
  if (def.xvX.length || def.xvV.length || def.xvNegative) {
    out.xv = { x: def.xvX.map(p => p.map(cn)), v: def.xvV.map(p => p.map(cn)) };
    if (def.xvNegative) out.xv.negative = true;
  }
  if (def.greater.length) out.greater = def.greater.map(p => p.map(cn));
  if (def.even.length) out.even = def.even.map(cn);
  if (def.odd.length) out.odd = def.odd.map(cn);
  if (def.fortress.length) out.fortress = def.fortress.map(cn);
  if (def.sums.length) out.sums = def.sums.map(s => ({ sum: s.sum, cells: s.cells.map(cn) }));
  if (def.littleKillers.length) out.littleKillers = def.littleKillers.map(lk => ({ at: `Z${lk.r + 1}S${lk.c + 1}`, dir: (lk.dr > 0 ? 'd' : 'u') + (lk.dc > 0 ? 'r' : 'l'), sum: lk.sum }));
  if (def.outside.length) out.outside = def.outside.map(o => ({ type: o.type, side: o.side, index: o.index, ...(o.type === 'outside' ? { digits: o.digits.join('') } : { value: o.value }) }));
  if (def.lines.length) out.lines = def.lines.map(l => ({ type: l.type, cells: l.cells.map(cn) }));
  if (def.quads.length) out.quads = def.quads.map(q => ({ cell: cn(q.cell), digits: q.digits.join('') }));
  if (def.magic.length) out.magic = def.magic.map(cn);
  if (def.indexing.length) out.indexing = def.indexing.map(ix => ({ type: ix.type, cell: cn(ix.cell) }));
  if (def.extraRegions.length) out.extraRegions = def.extraRegions.map(l => l.map(cn));
  return out;
}

/* ---------- Kompilieren ---------- */
function compile(input) {
  const def = normalizeDef(input);
  const G = def.size, N = def.digits, W = def.width, H = def.height, n = W * H;
  const p = { N, G, W, H, n, def, full: (1 << N) - 1, houseSum: N * (N + 1) / 2, symbols: def.symbols };
  p.cn = c => 'Z' + ((c / W | 0) + 1) + 'S' + (c % W + 1);
  p.sym = d => (d > 0 ? def.symbols[d - 1] : '');
  p.givens = Int8Array.from(def.givens);
  const row = c => (c / W) | 0, col = c => c % W;
  p.row = row; p.col = col;
  p.active = activeMask(def);
  p.cellAt = (r, c) => (r >= 0 && r < H && c >= 0 && c < W && p.active[r * W + c] ? r * W + c : -1);
  p.grids = def.grids.map(gr => Object.assign({ size: G }, gr));
  p.warnings = [];
  const multi = p.grids.length > 1 || !!def.layout;
  for (let c = 0; c < n; c++) if (def.givens[c] && !p.active[c]) throw new Error(`Vorgabe außerhalb der Gitter bei ${p.cn(c)}.`);
  const isStdGrid = !def.layout && p.grids.length === 1 && W === G && H === G;

  // Blöcke bzw. Jigsaw-Regionen (boxOf: −1 = kein Block)
  const boxOf = new Int16Array(n).fill(-1);
  if (def.regions) {
    if (!isStdGrid) throw new Error('Eigene Regionen gibt es nur bei einem einzelnen Gitter.');
    if (def.regions.length !== n) throw new Error(`Die Regionen-Angabe hat ${def.regions.length} Felder, erwartet ${n}.`);
    const count = new Array(G).fill(0);
    for (let c = 0; c < n; c++) {
      const r = def.regions[c];
      if (!(Number.isInteger(r) && r >= 0 && r < G)) throw new Error(`Ungültige Region bei ${p.cn(c)}.`);
      boxOf[c] = r; count[r]++;
    }
    count.forEach((k, i) => { if (k !== G) throw new Error(`Region ${i + 1} hat ${k} statt ${G} Zellen.`); });
  } else if (def.box && def.layout !== 'cube') {
    const [bh, bw] = def.box, perRow = G / bw;
    p.grids.forEach((gr, gi) => {
      for (let r = 0; r < G; r++) for (let c = 0; c < G; c++) {
        const cell = (gr.r + r) * W + gr.c + c;
        if (boxOf[cell] < 0) boxOf[cell] = gi * G + ((r / bh) | 0) * perRow + ((c / bw) | 0);
      }
    });
  } else if (def.layout !== 'cube') throw new Error(`Für ${G}×${G} gibt es keine Standard-Blöcke – bitte Regionen angeben.`);
  p.boxOf = boxOf;

  // Häuser: Gruppen, in denen jede Ziffer höchstens (bei vollen Häusern: genau) einmal vorkommt
  p.houses = []; p.fullHouses = [];
  const houseKeys = new Map();
  const addHouse = (kind, name, cells, need, grid) => {
    const cl = [...new Set(cells)].filter(c => p.active[c]).sort((a, b) => a - b);
    if (cl.length < 2) return null;
    const key = cl.join(',');
    if (houseKeys.has(key)) return houseKeys.get(key);
    if (need == null) need = cl.length === N ? p.full : 0;
    const h = { id: p.houses.length, kind, name, cells: cl, need, full: need !== 0 && pop(need) === cl.length, grid: grid ?? null };
    houseKeys.set(key, h);
    p.houses.push(h);
    if (h.full) p.fullHouses.push(h);
    return h;
  };
  const gname = gr => (multi && gr.name ? ` (${gr.name})` : '');
  const doppel = def.layout === 'doppelganger';
  const missRow = r => r * W + 10, missCol = c => 10 * W + c, missBox = b => (10 + ((b / 3) | 0)) * W + 10 + (b % 3);
  if (def.layout === 'cube') {
    // 3×3×3-Würfel: Block z liegt bei (3z, 3z); Zelle (x, y) im Block bei (3z + y, 3z + x)
    const at = (x, y, z) => (3 * z + y) * W + 3 * z + x;
    for (let z = 0; z < 3; z++) addHouse('box', `Schicht ${z + 1} (Block)`, range(9).map(i => at(i % 3, (i / 3) | 0, z)));
    for (let y = 0; y < 3; y++) addHouse('row', `Waagrechte Schicht ${y + 1}`, range(9).map(i => at(i % 3, y, (i / 3) | 0)), null, 'cube');
    for (let x = 0; x < 3; x++) addHouse('col', `Senkrechte Schicht ${x + 1}`, range(9).map(i => at(x, i % 3, (i / 3) | 0)), null, 'cube');
    for (let z = 0; z < 3; z++) for (let i = 0; i < 9; i++) boxOf[at(i % 3, (i / 3) | 0, z)] = z;
  }
  (def.layout === 'cube' ? [] : p.grids).forEach((gr, gi) => {
    for (let r = 0; r < G; r++) addHouse('row', `Zeile ${gr.r + r + 1}${gname(gr)}`, [...range(G).map(c => (gr.r + r) * W + gr.c + c), ...(doppel ? [missRow(r)] : [])], null, gi);
    for (let c = 0; c < G; c++) addHouse('col', `Spalte ${gr.c + c + 1}${gname(gr)}`, [...range(G).map(r => (gr.r + r) * W + gr.c + c), ...(doppel ? [missCol(c)] : [])], null, gi);
  });
  const boxLabel = def.regions ? 'Region' : 'Block';
  const boxIds = [...new Set(boxOf)].filter(b => b >= 0).sort((a, b) => a - b);
  for (const b of boxIds) {
    const gi = def.regions ? 0 : Math.floor(b / G), gr = p.grids[gi] || p.grids[0];
    const cl = range(n).filter(c => boxOf[c] === b);
    if (def.layout === 'cube') continue;
    addHouse('box', `${boxLabel} ${(b % G) + 1}${gname(gr)}`, [...cl, ...(doppel ? [missBox(b % G)] : [])]);
  }
  if (doppel) {
    const digits19 = p.full & ~bit(10);
    addHouse('extra', 'Fehlende Ziffern der Zeilen', range(9).map(missRow), digits19);
    addHouse('extra', 'Fehlende Ziffern der Spalten', range(9).map(missCol), digits19);
    addHouse('extra', 'Fehlende Ziffern der Blöcke', range(9).map(missBox), digits19);
  }
  // Zusatzregionen je Gitter
  for (const gr of def.layout === 'cube' ? [] : p.grids) {
    const at = (r, c) => (gr.r + r) * W + gr.c + c;
    if (def.diagonal === 'both' || def.diagonal === 'main') addHouse('diag', `Hauptdiagonale ↘${gname(gr)}`, range(G).map(i => at(i, i)));
    if (def.diagonal === 'both' || def.diagonal === 'anti') addHouse('diag', `Nebendiagonale ↙${gname(gr)}`, range(G).map(i => at(i, G - 1 - i)));
    if (def.windoku) {
      const b = def.box && def.box[0] === def.box[1] ? def.box[0] : 0;
      if (!b) p.warnings.push('Windoku braucht quadratische Blöcke – ignoriert.');
      else {
        const offs = [];
        for (let o = 1; o + b <= G; o += b + 1) offs.push(o);
        let k = 1;
        for (const r0 of offs) for (const c0 of offs) {
          const cl = [];
          for (let r = r0; r < r0 + b; r++) for (let c = c0; c < c0 + b; c++) cl.push(at(r, c));
          addHouse('window', `Fenster ${k++}${gname(gr)}`, cl);
        }
      }
    }
    if (def.disjointGroups) {
      if (def.regions || !def.box) p.warnings.push('Disjunkte Gruppen brauchen Standard-Blöcke – ignoriert.');
      else {
        const [bh, bw] = def.box;
        for (let i = 0; i < G; i++) {
          const dr = (i / bw) | 0, dc = i % bw, cl = [];
          for (let b = 0; b < G; b++) {
            const br = ((b / (G / bw)) | 0) * bh, bc = (b % (G / bw)) * bw;
            cl.push(at(br + dr, bc + dc));
          }
          addHouse('disjoint', `Disjunkte Gruppe ${i + 1}${gname(gr)}`, cl);
        }
      }
    }
    if (G === 9) {
      if (def.asterisk) addHouse('extra', `Asterisk-Region${gname(gr)}`, [[1, 4], [2, 2], [2, 6], [4, 1], [4, 4], [4, 7], [6, 2], [6, 6], [7, 4]].map(([r, c]) => at(r, c)));
      if (def.girandola) addHouse('extra', `Girandola-Region${gname(gr)}`, [[0, 0], [0, 8], [1, 4], [4, 1], [4, 4], [4, 7], [7, 4], [8, 0], [8, 8]].map(([r, c]) => at(r, c)));
      if (def.centerDot) addHouse('extra', `Blockmitten${gname(gr)}`, range(9).map(b => at(3 * ((b / 3) | 0) + 1, 3 * (b % 3) + 1)));
      if (def.argyle) {
        const diag = (r, c, dr, dc) => { const l = []; while (r >= 0 && r < 9 && c >= 0 && c < 9) { l.push(at(r, c)); r += dr; c += dc; } return l; };
        const lines = [diag(0, 1, 1, 1), diag(1, 0, 1, 1), diag(0, 4, 1, 1), diag(4, 0, 1, 1), diag(0, 7, 1, -1), diag(1, 8, 1, -1), diag(0, 4, 1, -1), diag(4, 8, 1, -1)];
        lines.forEach((l, i) => addHouse('argyle', `Argyle-Linie ${i + 1}${gname(gr)}`, l));
      }
    } else if (def.asterisk || def.girandola || def.centerDot || def.argyle) p.warnings.push('Asterisk, Girandola, Blockmitten und Argyle gibt es nur bei 9×9.');
  }
  // Clueless: das zehnte Gitter
  const tenth = def.layout && LAYOUTS[def.layout].tenth;
  if (tenth) {
    const T = (R, Cc) => {
      const gi = ((R / 3) | 0) * 3 + ((Cc / 3) | 0), gr = p.grids[gi];
      const ir = R % 3, ic = Cc % 3;
      return tenth === 'boxes' ? (gr.r + 3 + ir) * W + gr.c + 3 + ic : (gr.r + 3 * ir + 1) * W + gr.c + 3 * ic + 1;
    };
    p.tenth = range(81).map(i => T((i / 9) | 0, i % 9));
    for (let R = 0; R < 9; R++) addHouse('row', `Zeile ${R + 1} (10. Gitter)`, range(9).map(Cc => T(R, Cc)), null, 'tenth');
    for (let Cc = 0; Cc < 9; Cc++) addHouse('col', `Spalte ${Cc + 1} (10. Gitter)`, range(9).map(R => T(R, Cc)), null, 'tenth');
    for (let b = 0; b < 9; b++) addHouse('box', `Block ${b + 1} (10. Gitter)`, range(9).map(i => T(3 * ((b / 3) | 0) + ((i / 3) | 0), 3 * (b % 3) + (i % 3))));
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
      if (!p.active[c]) throw new Error(`Käfig-Zelle ${p.cn(c)} liegt außerhalb der Gitter.`);
      if (p.cageOf[c] >= 0) throw new Error(`Käfige überlappen bei ${p.cn(c)}.`);
      p.cageOf[c] = i;
    }
    if (def.killerDistinct) clique(cg.cells);
  });
  for (const t of def.thermos) clique(t); // streng steigend ⇒ alle verschieden

  // Nachbarschaft auf der Leinwand (bei Torus mit Umlauf)
  const wrap = def.torus && isStdGrid;
  const neighbor = (c, dr, dc) => {
    let r = row(c) + dr, k = col(c) + dc;
    if (wrap) { r = (r + H) % H; k = (k + W) % W; }
    return p.cellAt(r, k);
  };
  const moves = [];
  if (def.antiKnight) moves.push([1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]);
  if (def.antiKing) moves.push([1, 1], [1, -1], [-1, 1], [-1, -1]);
  if (moves.length) for (let c = 0; c < n; c++) if (p.active[c]) for (const [dr, dc] of moves) { const q = neighbor(c, dr, dc); if (q >= 0) link(c, q); }
  // Anti-Dame: gleiche Ziffern (aus der Liste) nicht auf einer Diagonale
  const queenPairs = [];
  if (def.antiQueen && def.antiQueen.length) {
    for (let c = 0; c < n; c++) if (p.active[c]) for (const [dr, dc] of [[1, 1], [1, -1]]) {
      for (let k = 1; ; k++) {
        const r2 = row(c) + dr * k, c2 = col(c) + dc * k;
        if (r2 < 0 || r2 >= H || c2 < 0 || c2 >= W) break;
        const q = p.cellAt(r2, c2);
        if (q >= 0) queenPairs.push([c, q]);
      }
    }
    if (def.antiQueen.length === N) for (const [a, b] of queenPairs) link(a, b);
  }
  for (const pr of [...def.kropkiWhite, ...def.kropkiBlack, ...def.greater]) link(pr[0], pr[1]);
  for (const o of def.diffs) if (o.value > 0) link(o.cells[0], o.cells[1]);
  for (const o of def.ratios) if (o.value !== 1) link(o.cells[0], o.cells[1]);
  const whisperDiff = Math.ceil(N / 2), dutchDiff = Math.max(1, Math.floor(N / 2));
  for (const l of def.lines) {
    if (['whisper', 'dutch', 'parity'].includes(l.type)) for (let i = 0; i + 1 < l.cells.length; i++) link(l.cells[i], l.cells[i + 1]);
    if (l.type === 'renban' || l.type === 'nabner') clique(l.cells);
  }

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
    if (!rels.length) return;
    const cells = [...new Set(rels.flatMap(r => [r.a, r.b]))];
    p.relGroups.push({ kind, label, desc, rels, cells });
  };
  const cn = p.cn;
  const lineName = l => `${cn(l[0])}→${cn(l[l.length - 1])}`;
  for (const t of def.thermos) {
    if (t.length < 2) continue;
    const rels = [];
    for (let i = 0; i + 1 < t.length; i++) rels.push(makeRel(t[i], t[i + 1], (x, y) => x < y));
    addGroup('thermo', 'Thermometer', `Thermometer ${lineName(t)}: Die Ziffern steigen vom Kolben aus streng an`, rels);
  }
  for (const [a, b] of def.kropkiWhite)
    addGroup('kropki', 'Kropki (weißer Punkt)', `Weißer Punkt zwischen ${cn(a)} und ${cn(b)}: aufeinanderfolgende Ziffern`, [makeRel(a, b, (x, y) => Math.abs(x - y) === 1)]);
  for (const [a, b] of def.kropkiBlack)
    addGroup('kropki', 'Kropki (schwarzer Punkt)', `Schwarzer Punkt zwischen ${cn(a)} und ${cn(b)}: eine Ziffer ist das Doppelte der anderen`, [makeRel(a, b, (x, y) => x === 2 * y || y === 2 * x)]);
  for (const { cells: [a, b], value } of def.diffs)
    addGroup('kropki', 'Differenz', `Differenz ${value} zwischen ${cn(a)} und ${cn(b)}: Die Ziffern unterscheiden sich um genau ${value}`, [makeRel(a, b, (x, y) => Math.abs(x - y) === value)]);
  for (const { cells: [a, b], value } of def.ratios)
    addGroup('kropki', 'Verhältnis', `Verhältnis ${value} zwischen ${cn(a)} und ${cn(b)}: Eine Ziffer ist das ${value}-Fache der anderen`, [makeRel(a, b, (x, y) => x === value * y || y === value * x)]);
  for (const [a, b] of def.xvX)
    addGroup('xv', 'XV (X)', `X zwischen ${cn(a)} und ${cn(b)}: Summe 10`, [makeRel(a, b, (x, y) => x + y === 10)]);
  for (const [a, b] of def.xvV)
    addGroup('xv', 'XV (V)', `V zwischen ${cn(a)} und ${cn(b)}: Summe 5`, [makeRel(a, b, (x, y) => x + y === 5)]);
  for (const [a, b] of def.greater)
    addGroup('greater', 'Größer/Kleiner', `${cn(a)} > ${cn(b)}`, [makeRel(a, b, (x, y) => x > y)]);
  // Festung: graue Zellen sind größer als ihre weißen Nachbarn
  {
    const shaded = new Set(def.fortress);
    for (const a of def.fortress) for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const b = neighbor(a, dr, dc);
      if (b < 0 || shaded.has(b)) continue;
      link(a, b);
      addGroup('greater', 'Festung', `Festung: Die graue Zelle ${cn(a)} ist größer als ihr Nachbar ${cn(b)}`, [makeRel(a, b, (x, y) => x > y)]);
    }
  }
  if (def.antiQueen && def.antiQueen.length && def.antiQueen.length < N) {
    const D = new Set(def.antiQueen);
    addGroup('antiQueen', 'Anti-Dame', `Anti-Dame: Die ${joinDe(def.antiQueen.map(String))} darf sich auf keiner Diagonale wiederholen`,
      queenPairs.map(([a, b]) => makeRel(a, b, (x, y) => !(x === y && D.has(x)))));
  }
  for (const l of def.lines) {
    const cl = l.cells;
    if (cl.length < 2) continue;
    const rels = [];
    if (l.type === 'whisper') {
      for (let i = 0; i + 1 < cl.length; i++) rels.push(makeRel(cl[i], cl[i + 1], (x, y) => Math.abs(x - y) >= whisperDiff));
      addGroup('whisper', 'Deutsche Flüsterlinie', `Deutsche Flüsterlinie ${lineName(cl)}: Nachbarn auf der Linie unterscheiden sich um mindestens ${whisperDiff}`, rels);
    } else if (l.type === 'dutch') {
      for (let i = 0; i + 1 < cl.length; i++) rels.push(makeRel(cl[i], cl[i + 1], (x, y) => Math.abs(x - y) >= dutchDiff));
      addGroup('whisper', 'Holländische Flüsterlinie', `Holländische Flüsterlinie ${lineName(cl)}: Nachbarn auf der Linie unterscheiden sich um mindestens ${dutchDiff}`, rels);
    } else if (l.type === 'parity') {
      for (let i = 0; i + 1 < cl.length; i++) rels.push(makeRel(cl[i], cl[i + 1], (x, y) => (x + y) % 2 === 1));
      addGroup('parity', 'Paritätslinie', `Paritätslinie ${lineName(cl)}: Gerade und ungerade Ziffern wechseln sich ab`, rels);
    } else if (l.type === 'palindrome') {
      for (let i = 0; i < (cl.length >> 1); i++) rels.push(makeRel(cl[i], cl[cl.length - 1 - i], (x, y) => x === y));
      addGroup('palindrome', 'Palindrom', `Palindrom ${lineName(cl)}: liest sich vorwärts wie rückwärts`, rels);
    } else if (l.type === 'nabner') {
      for (let i = 0; i < cl.length; i++) for (let j = i + 1; j < cl.length; j++) rels.push(makeRel(cl[i], cl[j], (x, y) => Math.abs(x - y) >= 2));
      addGroup('nabner', 'Nabner-Linie', `Nabner-Linie ${lineName(cl)}: lauter verschiedene Ziffern, keine zwei davon aufeinanderfolgend`, rels);
    }
  }
  // „Negative“ Regeln: Nachbarn ohne Markierung
  const pairKey = (a, b) => (a < b ? a * n + b : b * n + a);
  const kropkiPairs = new Set([...def.kropkiWhite, ...def.kropkiBlack, ...def.diffs.map(o => o.cells), ...def.ratios.map(o => o.cells)].map(([a, b]) => pairKey(a, b)));
  const xvPairs = new Set([...def.xvX, ...def.xvV].map(([a, b]) => pairKey(a, b)));
  const adjPairs = [];
  for (let c = 0; c < n; c++) {
    if (!p.active[c]) continue;
    for (const [dr, dc] of [[0, 1], [1, 0]]) { const q = neighbor(c, dr, dc); if (q >= 0 && q !== c) adjPairs.push([c, q]); }
  }
  if (def.nonConsecutive) for (const [a, b] of adjPairs)
    addGroup('nonconsec', 'Nicht-benachbart', `Nicht-benachbart: ${cn(a)} und ${cn(b)} dürfen nicht aufeinanderfolgen`, [makeRel(a, b, (x, y) => Math.abs(x - y) !== 1)]);
  if (def.kropkiNegative) for (const [a, b] of adjPairs) {
    if (kropkiPairs.has(pairKey(a, b))) continue;
    addGroup('kropkiNeg', 'Kropki (kein Punkt)', `Kein Punkt zwischen ${cn(a)} und ${cn(b)}: weder aufeinanderfolgend noch im Verhältnis 1:2`,
      [makeRel(a, b, (x, y) => Math.abs(x - y) !== 1 && x !== 2 * y && y !== 2 * x)]);
  } else if (def.whiteNegative) for (const [a, b] of adjPairs) {
    if (kropkiPairs.has(pairKey(a, b))) continue;
    addGroup('kropkiNeg', 'Aufeinanderfolgend (kein Punkt)', `Kein Punkt zwischen ${cn(a)} und ${cn(b)}: nicht aufeinanderfolgend`,
      [makeRel(a, b, (x, y) => Math.abs(x - y) !== 1)]);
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
    const allRels = p.relGroups.filter(g => g.kind !== 'antiQueen').flatMap(g => g.rels);
    for (const cells of comps.values()) {
      if (cells.length < 3 || cells.length > 10) continue;
      const set = new Set(cells);
      const rels = allRels.filter(r => set.has(r.a) && set.has(r.b));
      cells.sort((a, b) => a - b);
      p.relChains.push({ cells, rels, label: 'Markierungs-Kette', desc: `Zusammenhängende Markierungen ${cells.map(cn).join(', ')} (sich sehende Zellen sind verschieden)` });
    }
    for (const g of p.relGroups) if (['thermo', 'whisper', 'palindrome', 'parity', 'nabner'].includes(g.kind) && g.cells.length >= 3 && g.cells.length <= 12)
      p.relChains.push({ cells: g.cells, rels: g.rels, label: g.label + ' (ganze Linie)', desc: `${g.desc}; dazu sind sich sehende Zellen der Linie verschieden` });
  }

  // Summen: Käfige, Pfeile, Summenlinien, Little Killer, magische Quadrate (Σ k_i·x_i = Ziel)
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
  for (const lk of def.littleKillers) {
    const cl = littleKillerCells(def, lk);
    if (!cl.length) continue;
    p.otherSums.push({
      kind: 'littleKiller', cells: cl, coeffs: cl.map(() => 1), target: lk.sum,
      name: `Little Killer ${lk.sum}`, desc: `Little Killer ${lk.sum}: Die Diagonale ${lineName(cl)} ergibt zusammen ${lk.sum}`,
    });
  }
  for (const tl of def.magic) {
    const at = (r, c) => tl + r * W + c, M = 15;
    const lines3 = [
      ...range(3).map(r => [at(r, 0), at(r, 1), at(r, 2)]), ...range(3).map(c => [at(0, c), at(1, c), at(2, c)]),
      [at(0, 0), at(1, 1), at(2, 2)], [at(0, 2), at(1, 1), at(2, 0)],
    ];
    for (const cl of lines3) p.otherSums.push({
      kind: 'magic', cells: cl, coeffs: [1, 1, 1], target: M,
      name: `Magisches Quadrat ${cn(tl)}`, desc: `Magisches Quadrat ${cn(tl)}: ${cl.map(cn).join(' + ')} = ${M}`,
    });
  }

  // Exakte Regeln (werden durch vollständiges Durchprobieren der betroffenen Zellen ausgewertet)
  p.exacts = [];
  buildExacts(p, def, { whisperDiff, dutchDiff });

  // Regionen für die 45-Regel (nur bei Käfigen), je Gitter
  p.regions45 = [];
  if (p.cages.length) {
    const addReg = (name, cells, k) => {
      const inR = new Uint8Array(n);
      for (const c of cells) inR[c] = 1;
      p.regions45.push({ name, cells, k, inR });
    };
    const bandName = (w, s, len, gn) => (len === 1 ? `${w} ${s + 1}` : `${w}n ${s + 1}–${s + len}`) + gn;
    for (const gr of p.grids) {
      const gn = gname(gr);
      for (let len = 1; len < G; len++) for (let s = 0; s + len <= G; s++) {
        const rc = [], cc = [];
        for (let r = s; r < s + len; r++) for (let c = 0; c < G; c++) { rc.push((gr.r + r) * W + gr.c + c); cc.push((gr.r + c) * W + gr.c + r); }
        addReg(bandName('Zeile', gr.r + s, len, gn), rc, len);
        addReg(bandName('Spalte', gr.c + s, len, gn), cc, len);
      }
    }
    const boxes = p.houses.filter(h => h.kind === 'box' && h.full);
    for (const b of boxes) addReg(b.name, b.cells, 1);
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const A = boxes[i], B = boxes[j];
      if (A.cells.some(c => B.cells.includes(c))) continue;
      const touch = A.cells.some(c => B.cells.some(d => (Math.abs(row(c) - row(d)) + Math.abs(col(c) - col(d))) === 1));
      if (touch) addReg(`${A.name} + ${B.name}`, [...A.cells, ...B.cells], 2);
    }
    for (const h of p.houses) if (h.full && !['row', 'col', 'box'].includes(h.kind)) addReg(h.name, h.cells, 1);
  }

  // Anfangskandidaten (inaktiv, gerade/ungerade, Doppelgänger-Streifen)
  p.initMask = new Int32Array(n);
  for (let c = 0; c < n; c++) p.initMask[c] = p.active[c] ? p.full : 0;
  let evenM = 0, oddM = 0;
  for (let d = 1; d <= N; d++) { if (d % 2) oddM |= bit(d); else evenM |= bit(d); }
  for (const c of def.even) p.initMask[c] &= evenM;
  for (const c of def.odd) p.initMask[c] &= oddM;
  if (doppel) for (let i = 0; i < 9; i++) for (const c of [missRow(i), missCol(i), missBox(i)]) p.initMask[c] &= ~bit(10);

  // Peers als Listen
  p.peers = range(n).map(c => { const l = []; if (!p.active[c]) return l; for (let d = 0; d < n; d++) if (sees[c * n + d]) l.push(d); return l; });

  p.isStdGrid = isStdGrid;
  p.isPlain = isStdGrid && N === G && !p.cages.length && !p.otherSums.length && !p.relGroups.length && !p.exacts.length && !def.thermos.length &&
    !def.antiKnight && !def.antiKing && !def.even.length && !def.odd.length &&
    p.houses.every(h => ['row', 'col', 'box'].includes(h.kind));
  return p;
}

/* ---------- Exakte Regeln ---------- */
/*
 * Zwei Arten:
 *  - 'seq': eine Folge von Zellen eines vollen Hauses (alle verschieden), ausgewertet mit
 *    einem Zustandsautomaten init/step/accept (Sandwich, Hochhaus, Räume, Indizierung …).
 *  - 'dfs': beliebige Zellen; Suche mit Teilprüfung partial(vals) und Endprüfung check(vals).
 *    vals[i] = 0 heißt „noch offen“. Sich sehende Zellen sind automatisch verschieden.
 */
function buildExacts(p, def, { dutchDiff }) {
  const N = p.N, W = p.W, cn = p.cn;
  const add = ex => { if (ex.cells.length && ex.cells.every(c => p.active[c])) p.exacts.push(ex); };
  const lineName = l => `${cn(l[0])}→${cn(l[l.length - 1])}`;
  const sideText = o => {
    const k = o.index;
    return { T: `über Spalte ${k}`, B: `unter Spalte ${k}`, L: `links von Zeile ${k}`, R: `rechts von Zeile ${k}` }[o.side];
  };
  for (const o of def.outside) {
    const cells = outsideCells(def, o).filter(c => p.active[c]);
    if (cells.length !== N) { p.warnings.push(`${OUTSIDE_TYPES[o.type]} ${sideText(o)} braucht eine volle Zeile/Spalte – ignoriert.`); continue; }
    const base = { cells, outside: o, type: 'seq', distinct: true };
    if (o.type === 'sandwich') {
      const T = o.value;
      add(Object.assign(base, {
        kind: 'sandwich', label: 'Sandwich', level: 2,
        desc: `Sandwich ${T} ${sideText(o)}: Die Ziffern zwischen der 1 und der ${N} ergeben zusammen ${T}`,
        init: 0,
        step: (s, d) => {
          const ph = s >> 8, sum = s & 255;
          if (d === 1 || d === N) { if (ph === 0) return 256; if (ph === 1) return sum === T ? 512 : -1; return -1; }
          if (ph === 1) return sum + d > T ? -1 : s + d;
          return s;
        },
        accept: s => s >> 8 === 2,
      }));
    } else if (o.type === 'skyscraper') {
      const T = o.value;
      add(Object.assign(base, {
        kind: 'skyscraper', label: 'Hochhaus', level: 2,
        desc: `Hochhaus ${T} ${sideText(o)}: Von dort aus sieht man genau ${T} Hochhäuser – jede Ziffer ist ein Haus dieser Höhe, höhere verdecken niedrigere`,
        init: 0,
        step: (s, d) => { const mx = s >> 5, cnt = s & 31; if (d > mx) return cnt + 1 > T ? -1 : d * 32 + cnt + 1; return s; },
        accept: s => (s & 31) === T,
      }));
    } else if (o.type === 'room') {
      const X = o.value;
      add(Object.assign(base, {
        kind: 'room', label: 'Nummerierter Raum', level: 2,
        desc: `Nummerierter Raum ${X} ${sideText(o)}: Steht in der ersten Zelle die Ziffer f, so steht die ${X} in der f-ten Zelle`,
        init: 0,
        step: (s, d, i) => {
          if (i === 0) { if (d === 1 && X !== 1) return -1; return d; }
          if (i === s - 1 && d !== X) return -1;
          return s;
        },
        accept: () => true,
      }));
    } else if (o.type === 'outside') {
      let req = 0;
      for (const d of o.digits) req |= bit(d);
      add(Object.assign(base, {
        kind: 'outsideClue', label: 'Außenhinweis', level: 1,
        desc: `Außenhinweis ${o.digits.join('')} ${sideText(o)}: Diese Ziffern stehen in den ersten drei Zellen`,
        init: 0,
        step: (s, d, i) => (i < 3 && (req & bit(d)) ? s | bit(d) : s),
        accept: s => s === req,
      }));
    }
  }
  // Indizierung: Spalte (Ziffer X in Spalte k ⇒ die k steht in Spalte X der Zeile), Zeile, Block
  for (const ix of def.indexing) {
    const hk = ix.type === 'col' ? 'row' : ix.type === 'row' ? 'col' : 'box';
    const hh = p.cellHouses[ix.cell].find(x => x.kind === hk && x.full);
    if (!hh) { p.warnings.push(`Indizierung bei ${cn(ix.cell)} braucht ein volles Haus – ignoriert.`); continue; }
    const seqCells = hh.cells.slice().sort((a, b) => a - b);
    const j0 = seqCells.indexOf(ix.cell), kk = j0 + 1;
    const nm = { col: 'Spalten', row: 'Zeilen', box: 'Block' }[ix.type];
    const what = { col: 'Spalte X dieser Zeile', row: 'Zeile X dieser Spalte', box: 'Position X dieses Blocks' }[ix.type];
    add({
      kind: 'index', label: `${nm}-Indizierung`, level: 2, type: 'seq', distinct: true,
      cells: seqCells, mark: ix.cell, indexType: ix.type,
      desc: `${nm}-Indizierung in ${cn(ix.cell)}: Steht dort die Ziffer X, so steht die ${kk} in ${what}`,
      init: 0,
      step: (s, d, i) => { let X = s >> 5, pk = s & 31; if (i === j0) X = d; if (d === kk) pk = i + 1; return X * 32 + pk; },
      accept: s => (s >> 5) > 0 && (s & 31) === (s >> 5),
    });
  }
  // Linien mit exakter Auswertung
  const lockDiff = Math.max(1, Math.round(N * 4 / 9));
  for (const l of def.lines) {
    const cl = l.cells, m = cl.length;
    if (m < 2) continue;
    const base = { cells: cl, line: l, type: 'dfs' };
    if (l.type === 'renban') {
      add(Object.assign(base, {
        kind: 'renban', label: 'Renban-Linie', level: 2, distinct: true,
        desc: `Renban-Linie ${lineName(cl)}: ${m} verschiedene, lückenlos aufeinanderfolgende Ziffern in beliebiger Reihenfolge`,
        partial: v => { let lo = 99, hi = 0; for (const x of v) if (x) { if (x < lo) lo = x; if (x > hi) hi = x; } return hi - lo <= m - 1; },
        check: v => Math.max(...v) - Math.min(...v) === m - 1,
      }));
    } else if (l.type === 'zipper') {
      const order = []; for (let i = 0, j = m - 1; i <= j; i++, j--) { order.push(i); if (j !== i) order.push(j); }
      const ok = (v, full) => {
        let tot = 0;
        for (let i = 0, j = m - 1; i < j; i++, j--) {
          if (!v[i] || !v[j]) { if (full) return false; continue; }
          const s = v[i] + v[j];
          if (!tot) tot = s; else if (s !== tot) return false;
        }
        if (m % 2) { const c = v[(m - 1) / 2]; if (c && tot && c !== tot) return false; if (full && !c) return false; }
        return true;
      };
      add(Object.assign(base, {
        kind: 'zipper', label: 'Reißverschluss-Linie', level: 2, order,
        desc: `Reißverschluss-Linie ${lineName(cl)}: Gleich weit von der Mitte entfernte Ziffern ergeben stets dieselbe Summe${m % 2 ? ' – nämlich die Ziffer in der Mitte' : ''}`,
        partial: v => ok(v, false), check: v => ok(v, true),
      }));
    } else if (l.type === 'entropic' || l.type === 'modular') {
      const g3 = Math.max(1, N / 3);
      const cls = l.type === 'entropic' ? (d => Math.floor((d - 1) / g3)) : (d => d % 3);
      const ok = v => {
        for (let i = 0; i + 2 < m; i++) {
          const a = v[i], b = v[i + 1], c = v[i + 2];
          if (a && b && c) { const x = cls(a), y = cls(b), z = cls(c); if (x === y || y === z || x === z) return false; }
          else { if (a && b && cls(a) === cls(b)) return false; if (b && c && cls(b) === cls(c)) return false; if (a && c && cls(a) === cls(c)) return false; }
        }
        if (m === 2 && v[0] && v[1] && cls(v[0]) === cls(v[1])) return false;
        return true;
      };
      const ent = l.type === 'entropic';
      add(Object.assign(base, {
        kind: l.type, label: ent ? 'Entropie-Linie' : 'Modular-Linie', level: 2,
        desc: ent ? `Entropie-Linie ${lineName(cl)}: Je drei aufeinanderfolgende Zellen enthalten eine kleine (1–3), eine mittlere (4–6) und eine große (7–9) Ziffer`
          : `Modular-Linie ${lineName(cl)}: Je drei aufeinanderfolgende Zellen haben verschiedene Reste beim Teilen durch 3`,
        partial: ok, check: ok,
      }));
    } else if (l.type === 'ten') {
      const T = N + 1;
      const run = (v, full) => { let s = 0; for (let i = 0; i < m; i++) { if (!v[i]) return full ? false : true; s += v[i]; if (s === T) s = 0; else if (s > T) return false; } return s === 0; };
      add(Object.assign(base, {
        kind: 'ten', label: 'Zehner-Linie', level: 2,
        desc: `Zehner-Linie ${lineName(cl)}: Die Linie zerfällt in Abschnitte, die jeweils ${T} ergeben`,
        partial: v => run(v, false), check: v => run(v, true),
      }));
    } else if (l.type === 'between') {
      const order = [0, m - 1, ...range(m).slice(1, m - 1)];
      const ok = v => {
        const a = v[0], b = v[m - 1];
        if (!a || !b) return true;
        const lo = Math.min(a, b), hi = Math.max(a, b);
        for (let i = 1; i < m - 1; i++) if (v[i] && !(v[i] > lo && v[i] < hi)) return false;
        return true;
      };
      add(Object.assign(base, {
        kind: 'between', label: 'Zwischen-Linie', level: 2, order,
        desc: `Zwischen-Linie ${lineName(cl)}: Die Ziffern auf der Linie liegen echt zwischen den Ziffern in den beiden Kreisen`,
        partial: ok, check: ok,
      }));
    } else if (l.type === 'lockout') {
      const order = [0, m - 1, ...range(m).slice(1, m - 1)];
      const ok = v => {
        const a = v[0], b = v[m - 1];
        if (!a || !b) return true;
        if (Math.abs(a - b) < lockDiff) return false;
        const lo = Math.min(a, b), hi = Math.max(a, b);
        for (let i = 1; i < m - 1; i++) if (v[i] && v[i] >= lo && v[i] <= hi) return false;
        return true;
      };
      add(Object.assign(base, {
        kind: 'lockout', label: 'Lockout-Linie', level: 2, order,
        desc: `Lockout-Linie ${lineName(cl)}: Die Rauten unterscheiden sich um mindestens ${lockDiff}; die Ziffern auf der Linie liegen nicht zwischen ihnen und sind ihnen nicht gleich`,
        partial: ok, check: ok,
      }));
    } else if (l.type === 'regionSum') {
      const seg = []; let cur = [];
      cl.forEach((c, i) => { if (i && p.boxOf[c] !== p.boxOf[cl[i - 1]]) { seg.push(cur); cur = []; } cur.push(i); });
      seg.push(cur);
      if (seg.length < 2) continue;
      const ok = (v, full) => {
        let tot = 0;
        for (const s of seg) {
          if (s.some(i => !v[i])) { if (full) return false; continue; }
          const x = s.reduce((a, i) => a + v[i], 0);
          if (!tot) tot = x; else if (x !== tot) return false;
        }
        return true;
      };
      add(Object.assign(base, {
        kind: 'regionSum', label: 'Regionensummen-Linie', level: 2,
        desc: `Regionensummen-Linie ${lineName(cl)}: Jeder Abschnitt der Linie in einem Block hat dieselbe Summe (${seg.length} Abschnitte)`,
        partial: v => ok(v, false), check: v => ok(v, true),
      }));
    }
  }
  // Quadrupel und Außen-Sudoku auf nicht vollen Zeilen: verlangte Ziffern in Zellgruppen
  const containsEx = (cells, digits, label, desc, level, extra) => {
    const need = new Array(N + 1).fill(0);
    for (const d of digits) need[d]++;
    const ok = (v, full) => {
      const have = new Array(N + 1).fill(0); let open = 0;
      for (const x of v) if (x) have[x]++; else open++;
      let miss = 0;
      for (let d = 1; d <= N; d++) if (need[d] > have[d]) miss += need[d] - have[d];
      return full ? miss === 0 : miss <= open;
    };
    add(Object.assign({ kind: 'contains', type: 'dfs', cells, label, desc, level, digits, partial: v => ok(v, false), check: v => ok(v, true) }, extra || {}));
  };
  for (const q of def.quads) {
    const r = p.row(q.cell), c = p.col(q.cell);
    const cells = [p.cellAt(r, c), p.cellAt(r, c + 1), p.cellAt(r + 1, c), p.cellAt(r + 1, c + 1)];
    if (cells.some(x => x < 0)) { p.warnings.push(`Quadrupel bei ${cn(q.cell)} liegt nicht ganz im Gitter – ignoriert.`); continue; }
    containsEx(cells, q.digits, 'Quadrupel', `Quadrupel ${q.digits.join('')} an ${cells.map(cn).join(', ')}: Diese Ziffern kommen in den vier Zellen vor`, 1, { quad: q });
  }
  // Doppelgänger: Für jede 0 fehlen in Zeile, Spalte und Block drei verschiedene Ziffern
  if (def.layout === 'doppelganger') {
    const Z = 10;
    for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) {
      const cell = r * W + c, b = ((r / 3) | 0) * 3 + ((c / 3) | 0);
      const cells = [cell, r * W + 10, 10 * W + c, (10 + ((b / 3) | 0)) * W + 10 + (b % 3)];
      const ok = v => {
        if (!v[0] || v[0] !== Z) return true;
        const a = v[1], x = v[2], y = v[3];
        return !((a && x && a === x) || (a && y && a === y) || (x && y && x === y));
      };
      add({
        kind: 'doppel', label: 'Doppelgänger-Regel', level: 2, type: 'dfs', cells,
        desc: `Doppelgänger-Regel für ${cn(cell)}: Ist dort die 0, fehlen in Zeile ${r + 1}, Spalte ${c + 1} und Block ${b + 1} drei verschiedene Ziffern`,
        partial: ok, check: ok,
      });
    }
  }
  void dutchDiff;
}

Object.assign(SE, {
  bit, pop, digitsOf, lowDigit, joinDe, parseCell, parseRC, normalizeDef, exportDef, compile, DEFAULT_BOX, LAYOUTS,
  LINE_TYPES, LINE_KEYS, OUTSIDE_TYPES, DIRS, activeMask, outsideCells, littleKillerCells,
});
})();
