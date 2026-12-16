/*
 * Sudoku-Werkstatt · Rätsel aus einem Bild
 * Foto oder Bildschirmfoto wählen, ziehen oder einfügen; die Seite findet das Gitter, liest die Ziffern
 * und prüft sie mit dem Löser. Mit Claude lassen sich auch Varianten-Elemente lesen (Käfige, Linien …).
 * Das Ergebnis öffnet sich im Editor, mit dem Bild als Vorlage darunter.
 */
(function () {
'use strict';
const SE = globalThis.SudokuEngine;
const A = SE.app;
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const SIZES = [4, 6, 8, 9, 12, 16];

let img = null, file = null, corners = null, drag = -1, ctl = null, tick = 0, lastUrl = null;

function imsg(text, cls) { const m = $('imp-msg'); m.textContent = text; m.className = 'msg' + (cls ? ' ' + cls : ''); }

function open(blob) {
  $('imp').hidden = false;
  if (blob) take(blob);
  else { $('imp-drop').hidden = false; $('imp-work').hidden = true; imsg(''); }
  setTimeout(() => (blob ? $('imp-local') : $('imp-pick')).focus(), 0);
}
function close() {
  if (ctl) ctl.abort();
  $('imp').hidden = true;
}

async function take(blob) {
  if (!blob || !/^image\//.test(blob.type || '')) { imsg('Das ist kein Bild. Bitte ein Foto oder Bildschirmfoto wählen (JPG, PNG, WebP).', 'err'); return; }
  imsg('Lade das Bild …');
  try { img = await SE.ocr.load(blob); } catch (e) { imsg(e.message || 'Das Bild ließ sich nicht öffnen.', 'err'); return; }
  file = blob;
  const fg = SE.ocr.findGrid(img);
  corners = fg.corners.map(p => p.slice());
  $('imp-drop').hidden = true;
  $('imp-work').hidden = false;
  const cv = $('imp-cv');
  cv.width = img.w; cv.height = img.h;
  cv.getContext('2d').drawImage(img.canvas, 0, 0);
  $('imp-quad').setAttribute('viewBox', `0 0 ${img.w} ${img.h}`);
  drawQuad();
  imsg(fg.found ? 'Gitter gefunden. Sitzen die vier Ecken auf den Außenkanten? Sonst einfach ziehen.' : 'Kein Gitter gefunden – zieh die vier Ecken auf die Außenkanten des Gitters.', fg.found ? 'ok' : 'err');
}

/* ---------- Ecken ---------- */
function drawQuad() {
  if (!img) return;
  const r = Math.max(img.w, img.h) / 45;
  const N = +$('imp-size').value || 9;
  let Hm = null;
  try { Hm = SE.ocr.homography(corners, [[0, 0], [1, 0], [1, 1], [0, 1]]); } catch (e) { /* entartet */ }
  const map = (u, v) => { const d = Hm[6] * u + Hm[7] * v + 1; return [(Hm[0] * u + Hm[1] * v + Hm[2]) / d, (Hm[3] * u + Hm[4] * v + Hm[5]) / d]; };
  const L = [];
  if (Hm) for (let k = 1; k < N; k++) {
    const t = k / N;
    const a = map(t, 0), b = map(t, 1), c = map(0, t), d = map(1, t);
    L.push(`M${a[0].toFixed(1)} ${a[1].toFixed(1)}L${b[0].toFixed(1)} ${b[1].toFixed(1)}M${c[0].toFixed(1)} ${c[1].toFixed(1)}L${d[0].toFixed(1)} ${d[1].toFixed(1)}`);
  }
  $('imp-quad').innerHTML = `<path class="qi" d="${L.join('')}" style="stroke-width:${(r / 7).toFixed(1)}"/>`
    + `<polygon class="q" points="${corners.map(p => p.map(x => x.toFixed(1)).join(',')).join(' ')}" style="stroke-width:${(r / 4).toFixed(1)}"/>`
    + corners.map((p, i) => `<circle class="h" cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="${r.toFixed(1)}" data-i="${i}"/>`).join('');
}
function svgPoint(e) {
  const svg = $('imp-quad'), pt = svg.createSVGPoint();
  pt.x = e.clientX; pt.y = e.clientY;
  const q = pt.matrixTransform(svg.getScreenCTM().inverse());
  return [Math.max(0, Math.min(img.w, q.x)), Math.max(0, Math.min(img.h, q.y))];
}
function onDown(e) {
  if (!img) return;
  const p = svgPoint(e);
  let best = 0, bd = Infinity;
  corners.forEach((c, i) => { const d = Math.hypot(c[0] - p[0], c[1] - p[1]); if (d < bd) { bd = d; best = i; } });
  drag = best;
  corners[drag] = p;
  $('imp-quad').setPointerCapture(e.pointerId);
  drawQuad();
  e.preventDefault();
}
function onMove(e) { if (drag < 0) return; corners[drag] = svgPoint(e); drawQuad(); }
function onUp() { drag = -1; }

/* ---------- Lokal lesen ---------- */
function countSolutions(def, maxNodes) {
  try {
    const p = SE.compile(SE.normalizeDef(def));
    const st = SE.State.initial(p);
    if (st.contradiction()) return 0;
    const r = SE.bruteForce(p, st, 2, { maxNodes });
    return r.aborted ? -1 : r.count;
  } catch (e) { return 0; }
}
/** Nutzt die Lösbarkeit, um einzelne Lesefehler zu finden: probiert bei verdächtigen Zellen die nächstbesten Ziffern. */
function repair(res) {
  const N = res.N;
  let g = Array.from(res.digits);
  const budget = N > 9 ? 15000 : 60000;
  const mk = arr => ({ size: N, givens: arr });
  const fixes = new Map();
  let k = countSolutions(mk(g), budget);
  const t0 = performance.now();
  for (let round = 0; round < 3 && k === 0 && performance.now() - t0 < 4000; round++) {
    const P0 = SE.compile(SE.normalizeDef({ size: N }));
    const clash = new Set();
    for (let c = 0; c < N * N; c++) if (g[c]) for (const q of P0.peers[c]) if (g[q] === g[c]) clash.add(c);
    const filled = [];
    for (let c = 0; c < N * N; c++) if (g[c]) filled.push(c);
    filled.sort((a, b) => (clash.has(b) - clash.has(a)) || (res.conf[a] - res.conf[b]));
    const suspects = filled.slice(0, N > 9 ? 8 : 14);
    let best = null;
    outer: for (const c of suspects) {
      const alts = (res.ranks[c] || []).slice(1, 3).map(o => o.d).concat(0);
      for (const alt of alts) {
        if (alt && P0.peers[c].some(q => g[q] === alt)) continue;
        const g2 = g.slice(); g2[c] = alt;
        const k2 = countSolutions(mk(g2), budget);
        if (k2 === 1) { best = { c, alt, k: 1 }; break outer; }
        if (k2 !== 0 && !best) best = { c, alt, k: k2 };
      }
    }
    if (!best) break;
    fixes.set(best.c, { from: g[best.c], to: best.alt });
    g[best.c] = best.alt;
    k = best.k;
  }
  return { givens: g, fixes, count: k };
}
function canvasUrl(cv) {
  return new Promise(res => cv.toBlob(b => {
    if (!b) { res(null); return; }
    if (lastUrl) URL.revokeObjectURL(lastUrl);
    lastUrl = URL.createObjectURL(b);
    res(lastUrl);
  }, 'image/jpeg', 0.88));
}

async function recognize() {
  if (!img) return;
  imsg('Lese die Ziffern …');
  await new Promise(r => setTimeout(r, 30));
  let res;
  try { res = SE.ocr.read(img, corners, +$('imp-size').value || 0); } catch (e) { imsg('Das ging schief: ' + e.message, 'err'); return; }
  const rep = repair(res);
  const N = res.N, giv = rep.givens;
  const marks = new Map();
  let unsure = 0;
  giv.forEach((d, i) => {
    if (rep.fixes.has(i)) { marks.set(i, { cls: 'a', d }); return; }
    if (d && res.conf[i] < 0.35) { marks.set(i, { cls: 'b', d }); unsure++; }
  });
  const removed = [...rep.fixes.values()].filter(f => !f.to).length;
  const count = giv.filter(Boolean).length;
  const parts = [`${N}×${N}-Gitter, ${count} Ziffern erkannt`];
  if (rep.fixes.size) parts.push(`${rep.fixes.size} vom Löser korrigiert${removed ? ' oder entfernt' : ''} (grün)`);
  if (unsure) parts.push(`${unsure} unsicher (orange)`);
  if (rep.count === 1) parts.push('eindeutig lösbar ✓');
  else if (rep.count === 0) parts.push('so noch ohne Lösung – bitte mit dem Bild vergleichen');
  else if (rep.count > 1) parts.push('noch mehrere Lösungen: fehlt eine Ziffer, oder ist es eine Variante mit Käfigen, Linien usw.? Dann „Mit Claude lesen“ oder im Editor ergänzen');
  else parts.push('Eindeutigkeit noch offen – „Eindeutigkeit prüfen“ klärt das');
  const underlay = await canvasUrl(res.warp);
  const err = A.openInEditor({ size: N, givens: giv, title: 'Aus Bild' }, {
    marks, underlay, note: parts.join(' · ') + '. Das Bild liegt zum Vergleich unter dem Gitter; Fehler einfach überschreiben.',
    cls: rep.count === 1 ? 'ok' : 'err',
  });
  if (err) { imsg(err, 'err'); return; }
  close();
}

/* ---------- Mit Claude lesen ---------- */
const KEYS = ['diagonal', 'windoku', 'antiKnight', 'antiKing', 'nonConsecutive', 'disjointGroups', 'torus', 'asterisk', 'girandola', 'centerDot', 'argyle',
  'cages', 'thermos', 'arrows', 'kropkiWhite', 'kropkiBlack', 'xvX', 'xvV', 'greater', 'even', 'odd', 'fortress', 'lines', 'sandwiches', 'skyscrapers',
  'outsideClues', 'rooms', 'quads', 'extraRegions', 'differences', 'ratios', 'indexColumns', 'indexRows', 'antiQueen', 'title', 'rulesText', 'regions'];
const LAYOUT_IDS = ['samurai', 'gattai8', 'flower', 'butterfly', 'sohei', 'twin', 'triple'];

function prompt(draft, twoImages) {
  const lines = [
    'You are reading a sudoku puzzle from an image so that a solver program can load it.',
    'Image 1 is the photo or screenshot as the user uploaded it.' + (twoImages ? ' Image 2 is the grid area, cropped and straightened by the page.' : ''),
  ];
  if (draft) {
    const N = draft.N, sym = '123456789ABCDEFG', rows = [];
    for (let r = 0; r < N; r++) rows.push(Array.from(draft.digits.slice(r * N, r * N + N)).map(d => (d ? sym[d - 1] : '.')).join(''));
    lines.push(`A simple local digit reader produced this draft of the large given digits (${N}×${N}, one row per line, '.' = empty). It is often right for printed digits but can be wrong; check every cell against the image:`, rows.join('\n'));
  }
  lines.push(`Reply with ONLY one JSON object. Use these fields and leave out every field that does not apply (the comments only explain the fields):
{
  "size": 9,                      // grid size N: 4, 6, 8, 9, 12 or 16
  "layout": "samurai",            // only for multi-grid puzzles: ${LAYOUT_IDS.join(', ')} (then omit size)
  "givens": ["53..7....", "..."], // N strings of N characters, top row first: the large given digit or '.' for an empty cell. Ignore pencil marks, small cage sums and clues outside the grid. For a layout: one string of 81 characters per sub-grid
  "regions": ["111222333", "..."],// only if the boxes are irregular (jigsaw): N strings, the same character for cells of the same region
  "diagonal": "both",             // "both", "main" or "anti" when diagonals are marked
  "windoku": true,                // four extra shaded 3x3 windows
  "cages": [{"sum": 15, "cells": ["r1c1", "r1c2"]}],      // killer cages: dashed outlines with a small sum
  "thermos": [["r1c1", "r1c2", "r1c3"]],                  // each thermometer from the bulb to the tip
  "arrows": [{"circle": "r5c5", "path": ["r4c4", "r3c3"]}],
  "kropkiWhite": [["r1c1", "r1c2"]], "kropkiBlack": [["r2c1", "r3c1"]],
  "xvX": [["r1c1", "r1c2"]], "xvV": [["r1c3", "r1c4"]],
  "greater": [["r1c1", "r1c2"]],  // inequality sign between two cells: the first cell is the larger one
  "even": ["r1c1"], "odd": ["r2c2"],                       // grey squares = even, grey circles = odd
  "lines": [{"type": "whisper", "cells": ["r1c1", "r2c2"]}], // type: whisper (green line), dutch (orange whisper), renban (purple or pink), palindrome (grey), regionSum (blue), nabner, zipper, entropic, modular, ten, between (line joining two circles), lockout, parity
  "littleKillers": [{"sum": 23, "cells": ["r1c2", "r2c3", "r3c4"]}], // clue outside the grid with a small diagonal arrow; the cells along the arrow in order
  "sandwiches": [{"side": "T", "index": 3, "value": 12}],  // clue outside the grid: side T (above), B (below), L (left) or R (right); index = column for T/B or row for L/R, from 1
  "skyscrapers": [{"side": "L", "index": 2, "value": 4}],
  "outsideClues": [{"side": "T", "index": 1, "digits": "123"}],
  "quads": [{"cell": "r1c1", "digits": "1234"}],         // circle on the corner point to the lower right of the cell, with the digits in it
  "antiKnight": true, "antiKing": true, "nonConsecutive": true,   // only if the printed rules say so
  "title": "...", "rulesText": "...",                     // a printed title or rules text, if any
  "notes": "..."                                          // one short sentence in German about anything you are unsure of
}
Cells are written rXcY: row X from the top, column Y from the left, both starting at 1. For a layout, rows and columns count over the whole drawing.
Read carefully: for every element, check its exact cells against the grid lines.`);
  return lines.join('\n\n');
}

function rowStr(x) { return String(x).toUpperCase().replace(/[^0-9A-G.]/g, '').replace(/0/g, '.'); }
function lkConvert(lk) {
  if (!lk || !Array.isArray(lk.cells) || lk.cells.length < 1 || !Number.isFinite(+lk.sum)) return null;
  const rc = String(lk.cells[0]).match(/(\d+)\D+(\d+)/), rc2 = lk.cells[1] ? String(lk.cells[1]).match(/(\d+)\D+(\d+)/) : null;
  if (!rc) return null;
  const r = +rc[1], c = +rc[2];
  let dr = 1, dc = 1;
  if (rc2) { dr = Math.sign(+rc2[1] - r) || 1; dc = Math.sign(+rc2[2] - c) || 1; }
  return { at: `r${r - dr}c${c - dc}`, dir: (dr > 0 ? 'd' : 'u') + (dc > 0 ? 'r' : 'l'), sum: +lk.sum };
}
/** Übernimmt Claudes Antwort Element für Element; was nicht passt, wird weggelassen und gemeldet. */
function sanitize(o) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) throw new Error('Claude hat kein Rätsel erkannt.');
  const base = {};
  if (o.layout && SE.LAYOUTS[o.layout]) base.layout = o.layout;
  else base.size = SIZES.includes(+o.size) ? +o.size : 9;
  const N = base.size || 9;
  if (base.layout) {
    if (Array.isArray(o.givens)) base.givens = o.givens.map(g => (Array.isArray(g) ? g.map(rowStr).join('') : rowStr(g)));
  } else {
    let g = Array.isArray(o.givens) ? o.givens.map(x => (Array.isArray(x) ? x.map(rowStr).join('') : rowStr(x))).join('') : typeof o.givens === 'string' ? rowStr(o.givens) : '';
    if (g.length < N * N) g = g.padEnd(N * N, '.');
    base.givens = g.slice(0, N * N);
  }
  const dropped = [];
  try { SE.normalizeDef(base); } catch (e) {
    dropped.push('Ziffern');
    if (base.layout) delete base.givens; else base.givens = '.'.repeat(N * N);
  }
  const def = Object.assign({}, base);
  const test = extra => { try { SE.compile(SE.normalizeDef(Object.assign({}, base, extra))); return true; } catch (e) { return false; } };
  const src = Object.assign({}, o);
  if (Array.isArray(o.littleKillers)) src.littleKillers = o.littleKillers.map(lkConvert).filter(Boolean);
  if (Array.isArray(o.regions)) src.regions = o.regions.map(rowStr).join('');
  for (const k of KEYS.concat('littleKillers')) {
    const v = src[k];
    if (v == null || v === false) continue;
    if (Array.isArray(v) && k !== 'antiQueen' && k !== 'indexColumns' && k !== 'indexRows') {
      const ok = v.filter(el => test({ [k]: [el] }));
      if (ok.length) def[k] = ok;
      if (ok.length < v.length) dropped.push(`${v.length - ok.length}× ${k}`);
    } else if (test({ [k]: v })) def[k] = v;
    else dropped.push(k);
  }
  try { SE.compile(SE.normalizeDef(def)); } catch (e) {
    for (const k of Object.keys(def)) if (!(k in base)) delete def[k];
    dropped.push('Zusammenspiel der Elemente');
  }
  return { def, dropped };
}
function describe(def) {
  const names = { cages: 'Käfige', thermos: 'Thermometer', arrows: 'Pfeile', kropkiWhite: 'weiße Punkte', kropkiBlack: 'schwarze Punkte', xvX: 'X', xvV: 'V',
    greater: 'Größer-Zeichen', even: 'gerade Felder', odd: 'ungerade Felder', lines: 'Linien', littleKillers: 'Little-Killer-Hinweise', sandwiches: 'Sandwich-Hinweise',
    skyscrapers: 'Hochhaus-Hinweise', outsideClues: 'Außenhinweise', quads: 'Quadrupel', regions: 'unregelmäßige Regionen', fortress: 'Festungsfelder' };
  const out = [];
  for (const [k, n] of Object.entries(names)) if (def[k] && (Array.isArray(def[k]) ? def[k].length : true)) out.push(Array.isArray(def[k]) && k !== 'regions' ? `${def[k].length} ${n}` : n);
  for (const [k, n] of [['diagonal', 'Diagonalen'], ['windoku', 'Windoku-Fenster'], ['antiKnight', 'Anti-Springer'], ['antiKing', 'Anti-König'], ['nonConsecutive', 'Nachbarverbot']]) if (def[k]) out.push(n);
  return out;
}
function errText(e) {
  const m = {
    not_granted: 'Claude wurde für diese Seite nicht erlaubt.', sampling_disabled: 'Claude ist für dieses Konto nicht verfügbar.',
    rate_limited: 'Gerade zu viele Anfragen oder das Nutzungslimit ist erreicht – bitte später noch einmal.', session_expired: 'Bitte bei Claude neu anmelden.',
    image_rejected: 'Das Bild wurde nicht angenommen (Format oder Größe). Ein Bildschirmfoto als PNG oder JPG geht immer.',
    images_unavailable: 'In dieser Ansicht können keine Bilder an Claude gehen.', invalid_json: 'Claude hat keine lesbare Antwort geliefert – bitte noch einmal versuchen.',
    refused: 'Claude wollte dieses Bild nicht lesen.', empty_completion: 'Claude hat nichts geantwortet – bitte noch einmal versuchen.',
  };
  return m[e && e.code] || 'Das hat nicht geklappt' + (e && e.message ? ': ' + e.message : '.');
}
function setRunning(on) {
  for (const id of ['imp-local', 'imp-ai', 'imp-other', 'imp-size']) $(id).disabled = on;
  $('imp-stop').hidden = !on;
  clearInterval(tick);
  if (on) {
    const t0 = Date.now();
    const upd = () => imsg(`Claude liest das Bild … ${Math.round((Date.now() - t0) / 1000)} s (das kann eine Minute dauern)`);
    upd(); tick = setInterval(upd, 1000);
  }
}
async function readWithClaude() {
  if (!img) return;
  const sample = await A.claude();
  if (!sample) { imsg('Claude ist hier nicht verfügbar – das geht nur in der Ansicht auf claude.ai.', 'err'); return; }
  let lim = null;
  try { lim = await sample.limits(); } catch (e) { /* keine Grenzen bekannt */ }
  if (!lim || !lim.images) { imsg('In dieser Ansicht können keine Bilder an Claude gehen.', 'err'); return; }
  let draft = null, warpBlob = null;
  try {
    draft = SE.ocr.read(img, corners, +$('imp-size').value || 0);
    warpBlob = await new Promise(r => draft.warp.toBlob(r, 'image/png'));
  } catch (e) { draft = null; }
  let main = file;
  if (!lim.images.mediaTypes.includes(main.type) || main.size > lim.images.maxInputBytes) main = await new Promise(r => img.canvas.toBlob(r, 'image/png'));
  const images = [main];
  if (warpBlob && lim.images.maxCount >= 2) images.push(warpBlob);
  ctl = new AbortController();
  setRunning(true);
  try {
    const obj = await sample.json(prompt(draft, images.length > 1), { images, modelTier: 'complex', signal: ctl.signal });
    const { def, dropped } = sanitize(obj);
    def.title = def.title || 'Aus Bild';
    let count = null;
    try {
      const r = await A.runTask('brute', { def: SE.exportDef(SE.normalizeDef(def)) });
      count = r.aborted ? null : r.count;
    } catch (e) { count = null; }
    const els = describe(def);
    const N = def.size || 9;
    const parts = [`Claude hat ${def.layout ? SE.LAYOUTS[def.layout].label : N + '×' + N} gelesen${els.length ? ' mit ' + els.join(', ') : ''}`];
    if (typeof obj.notes === 'string' && obj.notes.trim()) parts.push(obj.notes.trim().slice(0, 300));
    if (dropped.length) parts.push('Nicht übernommen: ' + dropped.join(', '));
    parts.push(count === 1 ? 'eindeutig lösbar ✓' : count === 0 ? 'so noch ohne Lösung – bitte mit dem Bild vergleichen' : count > 1 ? 'noch mehrere Lösungen – bitte ergänzen' : 'Eindeutigkeit noch offen');
    const underlay = !def.layout && draft && draft.N === N && !(def.sandwiches || def.skyscrapers || def.outsideClues || def.littleKillers) ? await canvasUrl(draft.warp) : null;
    const err = A.openInEditor(def, { underlay, note: parts.join(' · ') + '.', cls: count === 1 ? 'ok' : 'err' });
    if (err) { imsg('Das Ergebnis ließ sich nicht laden: ' + err, 'err'); return; }
    close();
  } catch (e) {
    if (e && e.code === 'cancelled') imsg('Abgebrochen.');
    else imsg(e && e.code ? errText(e) : 'Das ging schief: ' + (e && e.message ? e.message : e), 'err');
  } finally {
    setRunning(false);
    ctl = null;
  }
}

/* ---------- Verdrahtung ---------- */
function imageFrom(dt) {
  if (!dt) return null;
  for (const f of dt.files || []) if (/^image\//.test(f.type)) return f;
  for (const it of dt.items || []) if (it.kind === 'file' && /^image\//.test(it.type)) return it.getAsFile();
  return null;
}
function wire() {
  $('b-img').onclick = () => open();
  $('imp-close').onclick = close;
  $('imp').addEventListener('click', e => { if (e.target === $('imp')) close(); });
  $('imp-file').addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; if (f) take(f); });
  $('imp-pick').onclick = () => $('imp-file').click();
  $('imp-other').onclick = () => $('imp-file').click();
  $('imp-local').onclick = recognize;
  $('imp-ai').onclick = readWithClaude;
  $('imp-stop').onclick = () => { if (ctl) ctl.abort(); };
  $('imp-size').addEventListener('change', drawQuad);
  const q = $('imp-quad');
  q.addEventListener('pointerdown', onDown);
  q.addEventListener('pointermove', onMove);
  q.addEventListener('pointerup', onUp);
  q.addEventListener('pointercancel', onUp);
  // Ziehen und Einfügen überall auf der Seite
  document.addEventListener('dragover', e => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); document.body.classList.add('dropping'); } });
  document.addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('dropping'); });
  document.addEventListener('drop', e => {
    document.body.classList.remove('dropping');
    const f = imageFrom(e.dataTransfer);
    if (!f) return;
    e.preventDefault();
    open(f);
  });
  document.addEventListener('paste', e => {
    const f = imageFrom(e.clipboardData);
    if (!f) return;
    e.preventDefault();
    open(f);
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('imp').hidden) { e.stopPropagation(); close(); } }, true);
  // Claude-Knopf nur zeigen, wenn Claude Bilder lesen kann
  A.claude().then(async s => {
    if (!s) return;
    try { const lim = await s.limits(); if (lim && lim.images) { $('imp-ai').hidden = false; $('imp-ai-note').hidden = false; } } catch (e) { /* nicht verfügbar */ }
  });
}

SE.importer = { open, sanitize, repair, prompt };
wire();
})();
