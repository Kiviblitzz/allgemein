/*
 * Sudoku-Löser · Oberfläche
 * Editor (Ziffern, Käfige, Linien, Markierungen, Regionen) und
 * Schritt-für-Schritt-Ansicht des Lösungswegs.
 */
{
'use strict';
const SE = globalThis.SudokuEngine;
const EXAMPLES = globalThis.SudokuExamples || [];
const $ = id => document.getElementById(id);
const svg = $('board');
const CS = 60, M = 10;
const STORE = 'sudoku-loeser:v1';

const TOOLS = [
  { id: 'digit', label: 'Ziffern', hint: 'Zelle antippen, dann Ziffer tippen (Tastatur oder Ziffernfeld). Pfeiltasten bewegen die Auswahl, Entf löscht.' },
  { id: 'cage', label: 'Käfig', hint: 'Zellen antippen oder darüberziehen, Summe eingeben und „Käfig anlegen“ (oder Enter).' },
  { id: 'thermo', label: 'Thermometer', hint: 'Vom Kolben aus Zelle für Zelle antippen oder ziehen, dann „Übernehmen“.' },
  { id: 'arrow', label: 'Pfeil', hint: 'Zuerst die Kreiszelle, dann die Pfeilzellen der Reihe nach, dann „Übernehmen“.' },
  { id: 'kw', label: 'Weißer Punkt', hint: 'Nahe der Kante zwischen zwei Zellen antippen. Erneutes Antippen entfernt den Punkt.' },
  { id: 'kb', label: 'Schwarzer Punkt', hint: 'Nahe der Kante zwischen zwei Zellen antippen. Erneutes Antippen entfernt den Punkt.' },
  { id: 'x', label: 'X', hint: 'X an eine Kante setzen: Die beiden Zellen ergeben zusammen 10.' },
  { id: 'v', label: 'V', hint: 'V an eine Kante setzen: Die beiden Zellen ergeben zusammen 5.' },
  { id: 'gt', label: 'Größer', hint: 'An eine Kante tippen: Die angetippte Zelle ist die größere. Nochmals tippen dreht um, ein drittes Mal entfernt.' },
  { id: 'even', label: 'Gerade', hint: 'Zellen antippen: Sie müssen eine gerade Ziffer enthalten (Quadrat).' },
  { id: 'odd', label: 'Ungerade', hint: 'Zellen antippen: Sie müssen eine ungerade Ziffer enthalten (Kreis).' },
  { id: 'whisper', label: 'Flüsterlinie', hint: 'Linie Zelle für Zelle zeichnen, dann „Übernehmen“. Nachbarn auf der Linie unterscheiden sich um mindestens 5.' },
  { id: 'palin', label: 'Palindrom', hint: 'Linie zeichnen, dann „Übernehmen“. Sie liest sich vorwärts wie rückwärts.' },
  { id: 'sum', label: 'Summenlinie', hint: 'Zellen der Reihe nach wählen, Summe eingeben, „Übernehmen“. Ziffern dürfen sich wiederholen, wenn sich die Zellen nicht sehen.' },
  { id: 'region', label: 'Regionen', hint: 'Regionsnummer wählen und Zellen bemalen (Jigsaw). Jede Region braucht genau so viele Zellen, wie das Gitter breit ist.' },
  { id: 'erase', label: 'Löschen', hint: 'Zelle antippen: entfernt Vorgabe, Käfig, Linien und Markierungen dieser Zelle.' },
];
const PATH_TOOLS = ['thermo', 'arrow', 'whisper', 'palin', 'sum'];
const FLAGS = [
  { key: 'diagonal', label: 'Diagonalen (X-Sudoku)' },
  { key: 'windoku', label: 'Windoku (4 Fenster)' },
  { key: 'antiKnight', label: 'Anti-Springer' },
  { key: 'antiKing', label: 'Anti-König' },
  { key: 'nonConsecutive', label: 'Nicht-benachbart' },
  { key: 'disjointGroups', label: 'Disjunkte Gruppen' },
  { key: 'kropkiNegative', label: 'Kropki: alle Punkte gegeben' },
  { key: 'xvNegative', label: 'XV: alle Zeichen gegeben' },
  { key: 'killerDistinct', label: 'Killer: keine Wiederholung im Käfig' },
];

let def = null;          // normierte Rätsel-Definition (Zellindizes)
let undoStack = [];
let tool = 'digit';
let sel = -1;            // gewählte Zelle (Ziffern-Werkzeug)
let multi = [];          // Auswahl für Käfig/Linien (Reihenfolge zählt)
let brush = 1;           // Regionsnummer
let mode = 'edit';
let result = null;       // Ergebnis von SE.solve
let view = 0;            // angezeigter Schritt
let drag = null;         // laufendes Ziehen
let listFor = null;      // für welches Ergebnis die Schrittliste gebaut ist

const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const n = () => def.size;
const X = c => M + (c % def.size) * CS;
const Y = c => M + Math.floor(c / def.size) * CS;
const CX = c => X(c) + CS / 2;
const CY = c => Y(c) + CS / 2;
const cn = c => 'Z' + (Math.floor(c / def.size) + 1) + 'S' + (c % def.size + 1);

function boxOf() {
  const N = def.size;
  if (def.regions) return def.regions;
  const [bh, bw] = def.box;
  return Array.from({ length: N * N }, (_, c) => Math.floor(Math.floor(c / N) / bh) * (N / bw) + Math.floor((c % N) / bw));
}

/* ---------- Speichern, Rückgängig ---------- */
function save() { try { localStorage.setItem(STORE, JSON.stringify(SE.exportDef(def))); } catch (e) { /* ohne Speicher weiter */ } }
function loadStored() {
  try { const s = localStorage.getItem(STORE); return s ? SE.normalizeDef(JSON.parse(s)) : null; } catch (e) { return null; }
}
function changed() { result = null; save(); renderAll(); }
function commit(fn) {
  undoStack.push(JSON.stringify(def));
  if (undoStack.length > 300) undoStack.shift();
  fn();
  changed();
}
function undo() {
  if (!undoStack.length) return;
  def = JSON.parse(undoStack.pop());
  multi = [];
  changed();
}
function setDef(d) { def = d; sel = -1; multi = []; }

function msg(text, err) { const el = $('edit-msg'); el.textContent = text || ''; el.classList.toggle('err', !!err); }

/* ---------- Spielfeld zeichnen ---------- */
function windowCells() {
  const N = def.size, b = def.box && def.box[0] === def.box[1] ? def.box[0] : 0, out = [];
  if (!b) return out;
  for (let r0 = 1; r0 + b <= N; r0 += b + 1) for (let c0 = 1; c0 + b <= N; c0 += b + 1)
    for (let r = r0; r < r0 + b; r++) for (let c = c0; c < c0 + b; c++) out.push(r * N + c);
  return out;
}

function polyline(cells, cls, width) {
  const pts = cells.map(c => `${CX(c)},${CY(c)}`).join(' ');
  return `<polyline class="${cls}" points="${pts}" stroke-width="${width}"/>`;
}

let labelCells = new Set(); // Zellen mit Käfig-Summe oben links
function candPos(c, d) {
  const N = def.size, k = Math.ceil(Math.sqrt(N)), rows = Math.ceil(N / k);
  const caged = def.cages.length > 0, side = caged ? 7 : 3, top = labelCells.has(c) ? 14 : side, bottom = caged ? 6 : 3;
  return [X(c) + side + ((d - 1) % k + 0.5) * (CS - 2 * side) / k, Y(c) + top + (Math.floor((d - 1) / k) + 0.5) * (CS - top - bottom) / rows];
}

function drawBoard() {
  const N = def.size, W = N * CS + 2 * M, box = boxOf();
  const P = [];
  const rect = (c, cls, pad = 0) => `<rect class="${cls}" x="${X(c) + pad}" y="${Y(c) + pad}" width="${CS - 2 * pad}" height="${CS - 2 * pad}"/>`;
  svg.setAttribute('viewBox', `0 0 ${W} ${W}`);
  P.push(`<rect class="paper" x="0" y="0" width="${W}" height="${W}" rx="6"/>`);
  if (def.regions) for (let c = 0; c < N * N; c++) if (box[c] % 2) P.push(rect(c, 'reg-b'));
  if (def.windoku) for (const c of windowCells()) P.push(rect(c, 'shade'));

  // Hervorhebungen des aktuellen Schritts
  const step = mode === 'solve' && result && view < result.steps.length ? result.steps[view] : null;
  const hl = step ? step.hl || {} : {};
  if (step) {
    const pz = result.puzzle;
    for (const h of hl.houses || []) for (const c of pz.houses[h].cells) P.push(rect(c, 'h-house'));
    for (const ci of hl.cages || []) for (const c of pz.cages[ci].cells) P.push(rect(c, 'h-house'));
    for (const c of hl.region || []) P.push(rect(c, 'h-house'));
    for (const o of hl.cells || []) P.push(rect(o.c, 'h-' + o.cls));
  }
  // Auswahl im Editor
  if (mode === 'edit') for (const c of multi) P.push(rect(c, 'sel-bg'));

  // Gerade / ungerade
  for (const c of def.even) P.push(`<rect class="eo" x="${CX(c) - CS * 0.31}" y="${CY(c) - CS * 0.31}" width="${CS * 0.62}" height="${CS * 0.62}" rx="4"/>`);
  for (const c of def.odd) P.push(`<circle class="eo" cx="${CX(c)}" cy="${CY(c)}" r="${CS * 0.33}"/>`);
  // Diagonalen
  const L = M + N * CS;
  if (def.diagonal === 'both' || def.diagonal === 'main') P.push(`<line class="diag" x1="${M}" y1="${M}" x2="${L}" y2="${L}"/>`);
  if (def.diagonal === 'both' || def.diagonal === 'anti') P.push(`<line class="diag" x1="${L}" y1="${M}" x2="${M}" y2="${L}"/>`);
  // Linien
  for (const t of def.thermos) {
    P.push(`<circle class="thermo" cx="${CX(t[0])}" cy="${CY(t[0])}" r="${CS * 0.3}"/>`);
    if (t.length > 1) P.push(polyline(t, 'thermo" fill="none" stroke-linecap="round" stroke-linejoin="round', CS * 0.26));
  }
  for (const l of def.whispers) P.push(polyline(l, 'whisper', CS * 0.16));
  for (const l of def.palindromes) P.push(polyline(l, 'palin', CS * 0.16));
  for (const s of def.sums) {
    P.push(polyline(s.cells, 'sumline', 3));
    const c = s.cells[0];
    P.push(`<text class="sumlabel" x="${X(c) + CS - 4}" y="${Y(c) + 14}" text-anchor="end">${esc(s.sum)}</text>`);
  }
  for (const a of def.arrows) {
    const r = CS * 0.36;
    P.push(`<circle class="arrow-c" cx="${CX(a.circle)}" cy="${CY(a.circle)}" r="${r}"/>`);
    if (!a.path.length) continue;
    const f = a.path[0], dx = CX(f) - CX(a.circle), dy = CY(f) - CY(a.circle), len = Math.hypot(dx, dy) || 1;
    const pts = [[CX(a.circle) + dx / len * r, CY(a.circle) + dy / len * r], ...a.path.map(c => [CX(c), CY(c)])];
    P.push(`<polyline class="arrow" points="${pts.map(p => p.join(',')).join(' ')}"/>`);
    const [x2, y2] = pts[pts.length - 1], [x1, y1] = pts[pts.length - 2];
    const ang = Math.atan2(y2 - y1, x2 - x1), h = 11;
    const a1 = ang + Math.PI * 0.82, a2 = ang - Math.PI * 0.82;
    P.push(`<polyline class="arrow" points="${x2 + Math.cos(a1) * h},${y2 + Math.sin(a1) * h} ${x2},${y2} ${x2 + Math.cos(a2) * h},${y2 + Math.sin(a2) * h}"/>`);
  }

  // Gitter
  for (let i = 1; i < N; i++) {
    P.push(`<line class="g-thin" x1="${M + i * CS}" y1="${M}" x2="${M + i * CS}" y2="${L}"/>`);
    P.push(`<line class="g-thin" x1="${M}" y1="${M + i * CS}" x2="${L}" y2="${M + i * CS}"/>`);
  }
  for (let c = 0; c < N * N; c++) {
    if (c % N < N - 1 && box[c] !== box[c + 1]) P.push(`<line class="g-thick" x1="${X(c) + CS}" y1="${Y(c)}" x2="${X(c) + CS}" y2="${Y(c) + CS}"/>`);
    if (c + N < N * N && box[c] !== box[c + N]) P.push(`<line class="g-thick" x1="${X(c)}" y1="${Y(c) + CS}" x2="${X(c) + CS}" y2="${Y(c) + CS}"/>`);
  }
  P.push(`<rect class="frame" x="${M}" y="${M}" width="${N * CS}" height="${N * CS}"/>`);

  // Käfige
  const cageOf = new Int16Array(N * N).fill(-1);
  def.cages.forEach((cg, i) => cg.cells.forEach(c => { cageOf[c] = i; }));
  const same = (c, dr, dc) => {
    const r = Math.floor(c / N) + dr, k = (c % N) + dc;
    return r >= 0 && r < N && k >= 0 && k < N && cageOf[r * N + k] === cageOf[c];
  };
  const ins = 4;
  labelCells = new Set(def.cages.map(cg => Math.min(...cg.cells)));
  for (let c = 0; c < N * N; c++) {
    if (cageOf[c] < 0) continue;
    const x0 = X(c), y0 = Y(c), x1 = x0 + CS, y1 = y0 + CS;
    const end = (along, diag, edge, dir) => (along ? (diag ? edge + dir * ins : edge) : edge - dir * ins);
    if (!same(c, -1, 0)) P.push(`<line class="cage" x1="${end(same(c, 0, -1), same(c, -1, -1), x0, -1)}" y1="${y0 + ins}" x2="${end(same(c, 0, 1), same(c, -1, 1), x1, 1)}" y2="${y0 + ins}"/>`);
    if (!same(c, 1, 0)) P.push(`<line class="cage" x1="${end(same(c, 0, -1), same(c, 1, -1), x0, -1)}" y1="${y1 - ins}" x2="${end(same(c, 0, 1), same(c, 1, 1), x1, 1)}" y2="${y1 - ins}"/>`);
    if (!same(c, 0, -1)) P.push(`<line class="cage" x1="${x0 + ins}" y1="${end(same(c, -1, 0), same(c, -1, -1), y0, -1)}" x2="${x0 + ins}" y2="${end(same(c, 1, 0), same(c, 1, -1), y1, 1)}"/>`);
    if (!same(c, 0, 1)) P.push(`<line class="cage" x1="${x1 - ins}" y1="${end(same(c, -1, 0), same(c, -1, 1), y0, -1)}" x2="${x1 - ins}" y2="${end(same(c, 1, 0), same(c, 1, 1), y1, 1)}"/>`);
  }
  for (const cg of def.cages) {
    const a = Math.min(...cg.cells), t = String(cg.sum);
    P.push(`<rect class="cage-bg" x="${X(a) + 2}" y="${Y(a) + 2}" width="${t.length * 6.6 + 4}" height="12.5"/>`);
    P.push(`<text class="cage-sum" x="${X(a) + 4}" y="${Y(a) + 12}">${esc(t)}</text>`);
  }

  // Markierungen auf Kanten
  const mid = (a, b) => [(CX(a) + CX(b)) / 2, (CY(a) + CY(b)) / 2];
  for (const [a, b] of def.kropkiWhite) { const [x, y] = mid(a, b); P.push(`<circle class="dot-w" cx="${x}" cy="${y}" r="7"/>`); }
  for (const [a, b] of def.kropkiBlack) { const [x, y] = mid(a, b); P.push(`<circle class="dot-b" cx="${x}" cy="${y}" r="7"/>`); }
  for (const [list, ch] of [[def.xvX, 'X'], [def.xvV, 'V']]) for (const [a, b] of list) {
    const [x, y] = mid(a, b);
    P.push(`<rect class="xv-bg" x="${x - 8}" y="${y - 10}" width="16" height="20" rx="3"/><text class="xv" x="${x}" y="${y + 1}" text-anchor="middle" dominant-baseline="central">${ch}</text>`);
  }
  for (const [big, small] of def.greater) {
    const [x, y] = mid(big, small);
    const ux = Math.sign(CX(small) - CX(big)), uy = Math.sign(CY(small) - CY(big));
    const vx = -uy, vy = ux;
    P.push(`<polyline class="gt" points="${x - ux * 5 + vx * 7},${y - uy * 5 + vy * 7} ${x + ux * 5},${y + uy * 5} ${x - ux * 5 - vx * 7},${y - uy * 5 - vy * 7}"/>`);
  }

  // Pfad-Vorschau und Auswahl
  if (mode === 'edit') {
    if (PATH_TOOLS.includes(tool) && multi.length) P.push(polyline(multi, 'path', 4));
    if (tool === 'digit' && sel >= 0) P.push(rect(sel, 'sel', 3));
    if (tool === 'region') for (let c = 0; c < N * N; c++) P.push(`<text class="rnum" x="${X(c) + CS - 5}" y="${Y(c) + CS - 6}" text-anchor="end">${box[c] + 1}</text>`);
  }

  // Ziffern und Kandidaten
  const snap = mode === 'solve' && result ? (view < result.steps.length ? result.steps[view].before : result.final || result.initial) : null;
  const showC = $('show-cands').checked;
  const candHl = new Map();
  for (const o of hl.cands || []) candHl.set(o.c * 32 + o.d, o.cls);
  for (let c = 0; c < N * N; c++) {
    const v = snap ? snap.values[c] : def.givens[c];
    if (v) {
      const cls = def.givens[c] ? 'given' : 'solved';
      P.push(`<text class="${cls}" x="${CX(c)}" y="${CY(c) + 2}" text-anchor="middle" dominant-baseline="central">${v}</text>`);
      continue;
    }
    if (!snap || !showC) continue;
    const m = snap.cands[c];
    for (let d = 1; d <= N; d++) {
      if (!(m & (1 << (d - 1)))) continue;
      const [x, y] = candPos(c, d);
      const h = candHl.get(c * 32 + d);
      if (h) P.push(`<circle class="h-${h}" cx="${x}" cy="${y}" r="${CS * 0.125}"/>`);
      const cls = h === 'elim' ? 'cand elim' : h ? 'cand strong' : 'cand';
      P.push(`<text class="${cls}" x="${x}" y="${y + 1}" text-anchor="middle" dominant-baseline="central">${d}</text>`);
    }
  }
  // Verbindungen einer Kette
  if (showC) for (const l of hl.links || []) {
    const [x1, y1] = candPos(l.c1, l.d1), [x2, y2] = candPos(l.c2, l.d2);
    const len = Math.hypot(x2 - x1, y2 - y1) || 1, r = CS * 0.125;
    const ux = (x2 - x1) / len, uy = (y2 - y1) / len;
    P.push(`<line class="link${l.strong ? '' : ' weak'}" x1="${x1 + ux * r}" y1="${y1 + uy * r}" x2="${x2 - ux * r}" y2="${y2 - uy * r}"/>`);
  }
  svg.innerHTML = P.join('');
}

/* ---------- Regeln (Etiketten über dem Feld) ---------- */
function drawRules() {
  const N = def.size, t = [`${N}×${N}${def.regions ? ' Jigsaw' : ''}`];
  if (def.diagonal) t.push('Diagonalen');
  if (def.windoku) t.push('Windoku');
  if (def.antiKnight) t.push('Anti-Springer');
  if (def.antiKing) t.push('Anti-König');
  if (def.nonConsecutive) t.push('Nicht-benachbart');
  if (def.disjointGroups) t.push('Disjunkte Gruppen');
  const cnt = (k, one, many) => { if (k) t.push(k === 1 ? `1 ${one}` : `${k} ${many}`); };
  cnt(def.cages.length, 'Käfig', 'Käfige');
  cnt(def.thermos.length, 'Thermometer', 'Thermometer');
  cnt(def.arrows.length, 'Pfeil', 'Pfeile');
  const kp = def.kropkiWhite.length + def.kropkiBlack.length;
  if (kp || def.kropkiNegative) t.push(`Kropki${def.kropkiNegative ? ' (alle Punkte)' : ''}`);
  if (def.xvX.length + def.xvV.length || def.xvNegative) t.push(`XV${def.xvNegative ? ' (alle Zeichen)' : ''}`);
  cnt(def.greater.length, 'Größer-Zeichen', 'Größer-Zeichen');
  if (def.even.length || def.odd.length) t.push('Gerade/Ungerade');
  cnt(def.whispers.length, 'Flüsterlinie', 'Flüsterlinien');
  cnt(def.palindromes.length, 'Palindrom', 'Palindrome');
  cnt(def.sums.length, 'Summenlinie', 'Summenlinien');
  $('rules').innerHTML = t.map(s => `<span>${esc(s)}</span>`).join('');
}

/* ---------- Editor-Bedienelemente ---------- */
function buildTools() {
  $('tools').innerHTML = TOOLS.map(t => `<button role="radio" data-tool="${t.id}" aria-checked="${t.id === tool}">${esc(t.label)}</button>`).join('');
  $('tool-hint').textContent = TOOLS.find(t => t.id === tool).hint;
  const o = $('tool-opts');
  if (tool === 'cage' || tool === 'sum') {
    o.innerHTML = `<label>Summe <input type="number" id="opt-sum" min="1" max="999" inputmode="numeric"></label>
      <button id="opt-apply" class="primary">${tool === 'cage' ? 'Käfig anlegen' : 'Übernehmen'}</button>
      <button id="opt-cancel">Auswahl leeren</button>`;
  } else if (PATH_TOOLS.includes(tool)) {
    o.innerHTML = `<button id="opt-apply" class="primary">Übernehmen</button><button id="opt-cancel">Verwerfen</button>`;
  } else if (tool === 'region') {
    const opts = Array.from({ length: def.size }, (_, i) => `<option value="${i + 1}"${i + 1 === brush ? ' selected' : ''}>${i + 1}</option>`).join('');
    o.innerHTML = `<label>Region <select id="opt-brush">${opts}</select></label><button id="opt-reset">Normale Blöcke</button>`;
  } else o.innerHTML = '';
}

function buildFlags() {
  $('flags').innerHTML = FLAGS.map(f => `<label class="check"><input type="checkbox" data-flag="${f.key}"${def[f.key] ? ' checked' : ''}> ${esc(f.label)}</label>`).join('');
}

function buildPad() {
  const N = def.size;
  let h = '';
  for (let d = 1; d <= N; d++) h += `<button data-d="${d}">${d}</button>`;
  h += '<button data-d="0" aria-label="Ziffer löschen">⌫</button>';
  $('pad').innerHTML = h;
  $('pad').hidden = tool !== 'digit';
}

function setTool(id) {
  tool = id; multi = [];
  if (id === 'region' && !def.regions) commit(() => { def.regions = Array.from(boxOf()); });
  buildTools(); buildPad(); drawBoard();
}

function applyTool() {
  if (tool === 'cage' || tool === 'sum') {
    const s = +$('opt-sum').value;
    if (!multi.length) return msg('Bitte zuerst Zellen auswählen.', true);
    if (!(s > 0)) return msg('Bitte eine Summe eingeben.', true);
    if (tool === 'sum' && multi.length < 2) return msg('Eine Summenlinie braucht mindestens zwei Zellen.', true);
    const cells = multi.slice();
    commit(() => {
      if (tool === 'cage') {
        def.cages = def.cages.filter(cg => !cg.cells.some(c => cells.includes(c)));
        def.cages.push({ sum: s, cells: cells.sort((a, b) => a - b) });
      } else def.sums.push({ sum: s, cells });
    });
    multi = []; $('opt-sum').value = ''; msg('');
    drawBoard();
    return;
  }
  if (!PATH_TOOLS.includes(tool)) return;
  if (multi.length < 2) return msg('Bitte mindestens zwei Zellen wählen.', true);
  const cells = multi.slice();
  commit(() => {
    if (tool === 'thermo') def.thermos.push(cells);
    if (tool === 'whisper') def.whispers.push(cells);
    if (tool === 'palin') def.palindromes.push(cells);
    if (tool === 'arrow') def.arrows.push({ circle: cells[0], path: cells.slice(1) });
  });
  multi = []; msg('');
  drawBoard();
}

function eraseCell(c) {
  def.givens[c] = 0;
  def.cages = def.cages.filter(cg => !cg.cells.includes(c));
  for (const k of ['thermos', 'whispers', 'palindromes', 'extraRegions']) def[k] = def[k].filter(l => !l.includes(c));
  def.arrows = def.arrows.filter(a => a.circle !== c && !a.path.includes(c));
  def.sums = def.sums.filter(s => !s.cells.includes(c));
  for (const k of ['kropkiWhite', 'kropkiBlack', 'xvX', 'xvV', 'greater']) def[k] = def[k].filter(pr => !pr.includes(c));
  def.even = def.even.filter(x => x !== c);
  def.odd = def.odd.filter(x => x !== c);
}

function toggleMarker(a, b) {
  const find = list => list.findIndex(pr => (pr[0] === a && pr[1] === b) || (pr[0] === b && pr[1] === a));
  commit(() => {
    if (tool === 'gt') {
      const i = find(def.greater);
      if (i < 0) def.greater.push([a, b]);
      else if (def.greater[i][0] === a) def.greater[i] = [b, a];
      else def.greater.splice(i, 1);
      return;
    }
    const key = { kw: 'kropkiWhite', kb: 'kropkiBlack', x: 'xvX', v: 'xvV' }[tool];
    const other = { kw: 'kropkiBlack', kb: 'kropkiWhite', x: 'xvV', v: 'xvX' }[tool];
    const i = find(def[key]);
    if (i >= 0) { def[key].splice(i, 1); return; }
    const j = find(def[other]);
    if (j >= 0) def[other].splice(j, 1);
    def[key].push([Math.min(a, b), Math.max(a, b)]);
  });
}

function setGiven(c, d) {
  if (c < 0) return msg('Bitte zuerst eine Zelle antippen.', true);
  if (def.givens[c] === d) return;
  commit(() => { def.givens[c] = d; });
}

function hit(e) {
  const pt = svg.createSVGPoint();
  pt.x = e.clientX; pt.y = e.clientY;
  const q = pt.matrixTransform(svg.getScreenCTM().inverse());
  const N = def.size;
  const col = Math.floor((q.x - M) / CS), row = Math.floor((q.y - M) / CS);
  if (col < 0 || row < 0 || col >= N || row >= N) return null;
  return { c: row * N + col, fx: (q.x - M) / CS - col, fy: (q.y - M) / CS - row };
}

function edgeNeighbor(h) {
  const N = def.size, dx = h.fx - 0.5, dy = h.fy - 0.5, r = Math.floor(h.c / N), k = h.c % N;
  if (Math.abs(dx) > Math.abs(dy)) {
    if (dx > 0 && k < N - 1) return h.c + 1;
    if (dx < 0 && k > 0) return h.c - 1;
  } else {
    if (dy > 0 && r < N - 1) return h.c + N;
    if (dy < 0 && r > 0) return h.c - N;
  }
  return -1;
}

function onDown(h) {
  const c = h.c;
  msg('');
  switch (tool) {
    case 'digit': sel = c; drawBoard(); break;
    case 'cage':
      drag = { add: !multi.includes(c) };
      onDrag(h);
      break;
    case 'even': case 'odd': {
      const key = tool, other = tool === 'even' ? 'odd' : 'even';
      const add = !def[key].includes(c);
      undoStack.push(JSON.stringify(def));
      drag = { paint: x => { def[key] = def[key].filter(y => y !== x); def[other] = def[other].filter(y => y !== x); if (add) def[key].push(x); } };
      drag.paint(c); changed();
      break;
    }
    case 'region':
      undoStack.push(JSON.stringify(def));
      drag = { paint: x => { def.regions[x] = brush - 1; } };
      drag.paint(c); changed();
      break;
    case 'erase':
      undoStack.push(JSON.stringify(def));
      drag = { paint: eraseCell };
      drag.paint(c); changed();
      break;
    case 'kw': case 'kb': case 'x': case 'v': case 'gt': {
      const b = edgeNeighbor(h);
      if (b >= 0) toggleMarker(c, b);
      break;
    }
    default:
      if (PATH_TOOLS.includes(tool)) {
        drag = { path: true };
        onDrag(h);
      }
  }
}

function onDrag(h) {
  if (!drag) return;
  const c = h.c;
  if (tool === 'cage') {
    const has = multi.includes(c);
    if (drag.add && !has) multi.push(c);
    if (!drag.add && has) multi = multi.filter(x => x !== c);
    drawBoard();
  } else if (drag.path) {
    if (multi[multi.length - 1] !== c && !multi.includes(c)) { multi.push(c); drawBoard(); }
  } else if (drag.paint) {
    if (drag.last === c) return;
    drag.last = c;
    drag.paint(c); changed();
  }
}

/* ---------- Lösen und Lösungsweg ---------- */
function solveNow(startView = 0) {
  msg('Rechne …');
  $('solve-btn').disabled = true;
  setTimeout(() => {
    let r;
    try { r = SE.solve(JSON.parse(JSON.stringify(def)), { allowGuess: $('allow-guess').checked }); }
    catch (e) { r = { ok: false, error: e.message, steps: [] }; }
    $('solve-btn').disabled = false;
    if (!r.puzzle || (!r.steps.length && r.error)) { msg(r.error || 'Unbekannter Fehler.', true); return; }
    msg('');
    result = r;
    view = Math.min(startView, r.steps.length);
    setMode('solve');
  }, 30);
}

function setMode(m) {
  mode = m;
  $('tab-edit').setAttribute('aria-selected', m === 'edit');
  $('tab-solve').setAttribute('aria-selected', m === 'solve');
  $('pane-edit').hidden = m !== 'edit';
  $('pane-solve').hidden = m !== 'solve';
  $('under-edit').hidden = m !== 'edit';
  $('under-solve').hidden = m !== 'solve';
  renderAll();
}

function resultLine(s) {
  const p = result.puzzle, parts = [];
  if (s.place.length) parts.push(s.place.map(x => `${p.cn(x.cell)} = ${x.digit}`).join(', '));
  if (s.elim.length) {
    const by = new Map();
    for (const e of s.elim) by.set(e.digit, (by.get(e.digit) || []).concat(p.cn(e.cell)));
    parts.push([...by].map(([d, cs]) => `${cs.join(', ')} ≠ ${d}`).join('; '));
  }
  return parts.join(' · ');
}

function renderSolve() {
  const sum = $('summary'), cur = $('current');
  if (!result) {
    sum.innerHTML = '<div><div class="big">Noch nicht gelöst</div></div><div class="sub">Im Tab „Rätsel“ auf „Lösen“ drücken.</div>';
    cur.textContent = '';
    $('steps').innerHTML = ''; $('stats').innerHTML = ''; $('pos').textContent = '';
    listFor = null;
    return;
  }
  const r = result, total = r.steps.length;
  if (listFor !== r) {
    listFor = r;
    const head = r.solved ? `Gelöst in ${total} Schritten` : r.stuck ? 'Hier geht es logisch nicht weiter' : 'Nicht gelöst';
    const uniq = r.solutionCount === 1 ? 'eindeutig lösbar' : r.solutionCount > 1 ? 'mehrere Lösungen!' : 'Eindeutigkeit nicht geprüft';
    const sub = [r.rating.hardest ? `Schwierigste Technik: ${r.rating.hardest}` : '', uniq, `${r.ms} ms`].filter(Boolean).join(' · ');
    const warn = [...(r.warnings || []), r.error || ''].filter(Boolean).map(w => `<div class="sub" style="color:var(--elim-ink)">${esc(w)}</div>`).join('');
    sum.innerHTML = `<div class="big">${esc(head)}</div>${r.rating.level ? `<span class="tag lv${r.rating.level}">${esc(r.rating.name)}</span>` : ''}<div class="sub">${esc(sub)}</div>${warn}`;
    $('steps').innerHTML = r.steps.map((s, i) => `<li><button data-i="${i}"><span class="num">${i + 1}</span><span class="tag lv${s.level}">${esc(s.name)}</span><span class="txt">${esc(s.text)}</span></button></li>`).join('');
    const max = Math.max(1, ...r.stats.map(s => s.count));
    $('stats').innerHTML = r.stats.map(s => `<div class="stat"><span>${esc(s.name)}</span><div><div class="bar lv${s.level}" style="width:${(s.count / max * 100).toFixed(1)}%"></div></div><span class="n">${s.count}×</span></div>`).join('');
  }
  $('pos').textContent = view < total ? `Schritt ${view + 1} von ${total}` : `Ende (${total} Schritte)`;
  $('first').disabled = $('prev').disabled = view === 0;
  $('next').disabled = $('last').disabled = view >= total;
  cur.innerHTML = '';
  if (view < total) {
    const s = r.steps[view];
    const tag = document.createElement('span'); tag.className = `tag lv${s.level}`; tag.textContent = `${s.name} · ${SE.LEVEL_NAMES[s.level]}`;
    const p1 = document.createElement('p'); p1.textContent = s.text;
    const p2 = document.createElement('p'); p2.className = 'res'; p2.textContent = 'Ergebnis: ' + resultLine(s);
    cur.append(tag, p1, p2);
  } else {
    const p1 = document.createElement('p');
    p1.textContent = r.solved ? 'Fertig – das Rätsel ist gelöst.' : r.stuck ? 'Keine weitere Technik greift. Mit „Raten als letzten Ausweg erlauben“ wird das Rätsel trotzdem beendet.' : (r.error || 'Nicht gelöst.');
    cur.append(p1);
  }
  const lis = $('steps').children;
  for (let i = 0; i < lis.length; i++) lis[i].classList.toggle('on', i === view);
  if (lis[view]) {
    const box = $('steps'), li = lis[view];
    if (li.offsetTop < box.scrollTop || li.offsetTop + li.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = li.offsetTop - box.clientHeight / 3;
  }
}

function go(i) {
  if (!result) return;
  view = Math.max(0, Math.min(result.steps.length, i));
  renderSolve(); drawBoard();
}

/* ---------- Gesamtdarstellung ---------- */
function renderAll() {
  drawRules();
  if (mode === 'edit') {
    buildTools(); buildFlags(); buildPad();
    $('undo').disabled = !undoStack.length;
  } else renderSolve();
  drawBoard();
}

function exportText() {
  const o = SE.exportDef(def);
  return '{\n' + Object.entries(o).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n') + '\n}';
}

/* ---------- Ereignisse ---------- */
function bind() {
  $('tab-edit').onclick = () => setMode('edit');
  $('tab-solve').onclick = () => setMode('solve');
  $('back-edit').onclick = () => setMode('edit');
  $('tools').onclick = e => { const b = e.target.closest('button[data-tool]'); if (b) setTool(b.dataset.tool); };
  $('tool-opts').onclick = e => {
    const id = e.target.id;
    if (id === 'opt-apply') applyTool();
    if (id === 'opt-cancel') { multi = []; drawBoard(); }
    if (id === 'opt-reset') commit(() => { def.regions = null; });
  };
  $('tool-opts').onchange = e => { if (e.target.id === 'opt-brush') brush = +e.target.value; };
  $('tool-opts').onkeydown = e => { if (e.key === 'Enter' && e.target.id === 'opt-sum') { e.preventDefault(); applyTool(); } };
  $('flags').onchange = e => {
    const k = e.target.dataset.flag;
    if (!k) return;
    const on = e.target.checked;
    commit(() => { def[k] = k === 'diagonal' ? (on ? 'both' : false) : on; });
  };
  $('pad').onclick = e => {
    const b = e.target.closest('button[data-d]');
    if (b) setGiven(sel, +b.dataset.d);
  };
  $('undo').onclick = undo;
  $('clear').onclick = () => commit(() => { const N = def.size; def = SE.normalizeDef({ size: N }); });
  $('ex-select').innerHTML = EXAMPLES.map((e, i) => `<option value="${i}">${esc(e.name)} – ${esc(e.desc)}</option>`).join('');
  $('ex-load').onclick = () => {
    const ex = EXAMPLES[+$('ex-select').value];
    if (!ex) return;
    commit(() => setDef(SE.normalizeDef(ex.def)));
    msg(`„${ex.name}“ geladen.`);
  };
  $('new-btn').onclick = () => commit(() => setDef(SE.normalizeDef({ size: +$('new-size').value })));
  $('rand-btn').onclick = () => {
    msg('Erzeuge Rätsel …');
    $('rand-btn').disabled = true;
    setTimeout(() => {
      const type = $('rand-type').value, size = +$('new-size').value;
      const opts = { size };
      if (type === 'nonconsec') opts.keep = size === 9 ? 14 : 0;
      let g = null;
      try { g = SE.gen.generate(type, (Date.now() ^ (Math.random() * 1e9)) >>> 0, opts); } catch (e) { g = null; }
      $('rand-btn').disabled = false;
      if (!g) return msg('Das hat nicht geklappt – bitte nochmal versuchen (oder eine andere Größe wählen).', true);
      const label = $('rand-type').selectedOptions[0].textContent;
      g.def.title = `Zufall: ${label}`;
      commit(() => setDef(SE.normalizeDef(SE.exportDef(g.def))));
      msg(`Neues Zufallsrätsel (${label}) erzeugt.`);
    }, 30);
  };
  $('export').onclick = () => { $('io').value = exportText(); };
  $('copy').onclick = async () => {
    if (!$('io').value) $('io').value = exportText();
    try { await navigator.clipboard.writeText($('io').value); msg('In die Zwischenablage kopiert.'); }
    catch (e) { $('io').select(); msg('Kopieren nicht erlaubt – Text ist markiert, bitte selbst kopieren.'); }
  };
  $('import').onclick = () => {
    try {
      const d = SE.normalizeDef($('io').value.trim());
      SE.compile(d);
      commit(() => setDef(d));
      msg('Importiert.');
    } catch (e) { msg('Import fehlgeschlagen: ' + e.message, true); }
  };
  $('solve-btn').onclick = () => solveNow(0);
  $('show-cands').onchange = drawBoard;
  $('first').onclick = () => go(0);
  $('prev').onclick = () => go(view - 1);
  $('next').onclick = () => go(view + 1);
  $('last').onclick = () => go(result ? result.steps.length : 0);
  $('steps').onclick = e => { const b = e.target.closest('button[data-i]'); if (b) go(+b.dataset.i); };

  svg.addEventListener('pointerdown', e => {
    if (mode !== 'edit') return;
    const h = hit(e);
    if (!h) return;
    e.preventDefault();
    try { svg.setPointerCapture(e.pointerId); } catch (err) { /* egal */ }
    onDown(h);
  });
  svg.addEventListener('pointermove', e => { if (drag) { const h = hit(e); if (h) onDrag(h); } });
  const up = () => { if (drag) { drag = null; save(); } };
  svg.addEventListener('pointerup', up);
  svg.addEventListener('pointercancel', up);

  document.addEventListener('keydown', e => {
    const tag = e.target.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    if (mode === 'solve') {
      if (e.key === 'ArrowRight') { go(view + 1); e.preventDefault(); }
      if (e.key === 'ArrowLeft') { go(view - 1); e.preventDefault(); }
      if (e.key === 'Home') go(0);
      if (e.key === 'End') go(result ? result.steps.length : 0);
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { undo(); e.preventDefault(); return; }
    const N = def.size;
    if (tool === 'digit' && sel >= 0) {
      const d = parseInt(e.key, 10);
      if (d >= 1 && d <= N) { setGiven(sel, d); e.preventDefault(); return; }
      if (['Backspace', 'Delete', '0', '.'].includes(e.key)) { setGiven(sel, 0); e.preventDefault(); return; }
      const mv = { ArrowUp: -N, ArrowDown: N, ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (mv) {
        const r = Math.floor(sel / N), k = sel % N;
        if (mv === -1) sel = r * N + (k + N - 1) % N;
        else if (mv === 1) sel = r * N + (k + 1) % N;
        else sel = ((r + (mv > 0 ? 1 : N - 1)) % N) * N + k;
        drawBoard(); e.preventDefault();
      }
      return;
    }
    if (tool === 'cage' || tool === 'sum') {
      if (/^[0-9]$/.test(e.key) && $('opt-sum')) { $('opt-sum').focus(); $('opt-sum').value += e.key; e.preventDefault(); return; }
    }
    if (tool === 'cage' || PATH_TOOLS.includes(tool)) {
      if (e.key === 'Enter') { applyTool(); e.preventDefault(); }
      if (e.key === 'Escape') { multi = []; drawBoard(); }
    }
  });
}

/* ---------- Start ---------- */
function start(data) {
  data = data || {};
  bind();
  let d = null, fresh = false;
  if (data.def) try { d = SE.normalizeDef(data.def); } catch (e) { d = null; }
  if (!d) d = loadStored();
  if (!d) {
    const ex = EXAMPLES.find(e => e.id === 'killer') || EXAMPLES[0];
    d = ex ? SE.normalizeDef(ex.def) : SE.normalizeDef({ size: 9 });
    fresh = true;
    const i = EXAMPLES.indexOf(ex);
    if (i >= 0) $('ex-select').value = String(i);
  }
  def = d;
  renderAll();
  if (fresh || data.mode === 'solve') solveNow(data.view || 0);
  window.claude?.hot?.snapshot?.(() => ({ def: SE.exportDef(def), mode, view }));
}
if (window.claude?.hot?.ready) window.claude.hot.ready(start);
else start(window.claude?.hot?.data ?? {});
}
