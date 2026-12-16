/*
 * Sudoku-Werkstatt · Oberfläche
 * Spielen (Ziffern, Notizen, Farben, Hervorhebungen), Tipps, Lösungsweg, Bibliothek und Editor.
 */
(function () {
'use strict';
const SE = globalThis.SudokuEngine;
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const KEY = 'sudoku-werkstatt-v2';
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* Speicher nicht verfügbar */ } },
};
const LV = { 1: '#3fae49', 2: '#1aa39a', 3: '#3b82f6', 4: '#8b5cf6', 5: '#f08a24', 6: '#e5432a' };
const EXAMPLES = SE.EXAMPLES || globalThis.SudokuExamples || [];
const VLIST = (SE.gen && SE.gen.VARIANT_LIST) || [];
const VARIANTS = Object.fromEntries(VLIST.map(v => [v.id, v]));
const popc = m => { let k = 0; while (m) { m &= m - 1; k++; } return k; };
const fmtTime = ms => {
  const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0');
};

/* ---------- Rechen-Arbeiter (mit Rückfall auf den Hauptthread) ---------- */
const tasks = { worker: null, broken: false, seq: 0, pending: new Map() };
function runLocal(t) {
  setTimeout(() => { try { t.resolve(SE.runTask(t.cmd, t.args)); } catch (e) { t.reject(e); } }, 30);
}
function getWorker() {
  if (tasks.broken || typeof Worker === 'undefined') return null;
  if (tasks.worker) return tasks.worker;
  try {
    const w = new Worker(globalThis.SUDOKU_WORKER_URL || 'js/worker.js'); // Einzeldatei-Version setzt eine Blob-Adresse
    w.onmessage = e => {
      const t = tasks.pending.get(e.data.id);
      if (!t) return;
      tasks.pending.delete(e.data.id);
      if (e.data.ok) t.resolve(e.data.res); else t.reject(new Error(e.data.error));
    };
    w.onerror = e => {
      if (e && e.preventDefault) e.preventDefault();
      tasks.broken = true;
      try { w.terminate(); } catch (x) { /* egal */ }
      tasks.worker = null;
      const list = [...tasks.pending.values()];
      tasks.pending.clear();
      list.forEach(runLocal);
    };
    tasks.worker = w;
  } catch (e) { tasks.broken = true; return null; }
  return tasks.worker;
}
function runTask(cmd, args) {
  return new Promise((resolve, reject) => {
    const t = { cmd, args, resolve, reject };
    const w = getWorker();
    if (!w) { runLocal(t); return; }
    t.id = ++tasks.seq;
    tasks.pending.set(t.id, t);
    w.postMessage({ id: t.id, cmd, args });
  });
}
function cancelTasks() {
  if (tasks.worker) { tasks.worker.terminate(); tasks.worker = null; }
  const list = [...tasks.pending.values()];
  tasks.pending.clear();
  for (const t of list) t.reject(new Error('abgebrochen'));
}

/* ---------- Zustand ---------- */
let board;
let D = null, P = null, schro = false, EXP = null, meta = {};
let GV = null;                 // Vorgaben (Ziffer bzw. Maske bei Schrödinger)
let G = null;                  // Spielstand { v, corner, center, colors }
let SOL = null, solInfo = 'unknown', solCount = null;
let hist = [], fut = [];
let sel = new Set(), cursor = -1, kbdNav = false;
let mode = 'digit', padFocus = null;
let ver = 0, confCache = null, autoCache = null;
let flashWrong = null, flashHl = null;
let preview = null;            // { list, idx, src }
let path = null, pathIdx = -1;
let hintSteps = null;
let loadToken = 0;
let doneMsgShown = false;
const opts = Object.assign({ same: true, seen: true, conflicts: true, clean: true, auto: false, errors: false, fog: true }, store.get(KEY + '-opts') || {});

const clock = { acc: 0, start: 0, running: false, done: false };
const clockNow = () => clock.acc + (clock.running ? performance.now() - clock.start : 0);
function clockRun(on) {
  if (on && !clock.running && !clock.done) { clock.start = performance.now(); clock.running = true; }
  if (!on && clock.running) { clock.acc += performance.now() - clock.start; clock.running = false; }
}

const bitOf = d => (schro ? 1 << d : 1 << (d - 1));
const val = c => GV[c] || G.v[c];
const exported = () => EXP;

/* ---------- Laden ---------- */
function loadDef(def, m = {}, saved = null) {
  let nD, nP, nGV;
  const isS = def && def.layout === 'schroedinger';
  try {
    if (isS) {
      nD = Object.assign({}, def);
      nP = SE.compile({ size: 9 });
      nGV = Int16Array.from(SE.schroedinger.parseGivens(def.givens));
    } else {
      nD = SE.normalizeDef(def);
      nP = SE.compile(nD);
      nGV = Int16Array.from(nP.givens);
      for (let c = 0; c < nP.n; c++) if (!nP.active[c]) nGV[c] = 0;
    }
  } catch (e) {
    say('Das Rätsel ließ sich nicht laden: ' + e.message, 'err');
    return false;
  }
  if (editing) leaveEditor(false);
  stopPreview(); closeHint();
  loadToken++;
  D = nD; P = nP; GV = nGV; schro = isS;
  EXP = schro ? nD : SE.exportDef(nD);
  meta = Object.assign({}, m);
  if (!meta.variant) meta.variant = D.variant || '';
  const n = P.n;
  G = { v: new Int16Array(n), corner: new Int32Array(n), center: new Int32Array(n), colors: new Int16Array(n) };
  if (saved && saved.grid) for (const k of ['v', 'corner', 'center', 'colors']) {
    const a = saved.grid[k];
    if (Array.isArray(a) && a.length === n) G[k].set(a);
  }
  hist = []; fut = [];
  sel = new Set(); cursor = -1; padFocus = null;
  for (let c = 0; c < n; c++) if (P.active[c] && !GV[c]) { cursor = c; break; }
  ver++; flashWrong = null; flashHl = null; doneMsgShown = false;
  SOL = m.solution ? Array.from(m.solution) : null;
  solInfo = SOL ? (m.uniqueKnown === false ? 'unknown' : 'unique') : 'unknown';
  solCount = SOL && solInfo === 'unique' ? 1 : null;
  path = null; pathIdx = -1;
  clock.acc = saved && saved.time ? saved.time : 0; clock.running = false;
  clock.done = !!(saved && saved.done);
  clockRun(!document.hidden);
  board.setPuzzle(P);
  $('bframe').classList.remove('won');
  $('o-fog-l').hidden = !(D.fog);
  $('o-auto').closest('label').hidden = schro;
  $('b-edit').disabled = false;
  renderHeader(); renderRules(); resetPath(); buildPad(); render(); say('');
  if (!SOL) requestSolution();
  else if (solInfo !== 'unique') requestSolution();
  save();
  return true;
}

function requestSolution() {
  const token = loadToken;
  runTask('brute', { def: exported() }).then(r => {
    if (token !== loadToken) return;
    solCount = r.aborted ? null : r.count;
    if (r.count >= 1 && r.solution) SOL = Array.from(r.solution);
    solInfo = r.aborted ? 'aborted' : r.count === 0 ? 'none' : r.count === 1 ? 'unique' : 'multi';
    renderHeader(); renderRules(); buildPad(); render();
  }).catch(() => { /* abgebrochen */ });
}

function loadExample(ex) {
  const def = Object.assign({}, ex.def);
  if (!def.title) def.title = ex.name;
  return loadDef(def, { id: ex.id, rating: ex.rating || '', variant: def.variant || (VARIANTS[ex.id] ? ex.id : '') });
}

function variantName() {
  const v = VARIANTS[meta.variant || D.variant];
  return v ? v.name : '';
}

function renderHeader() {
  $('p-title').textContent = D.title || variantName() || 'Sudoku';
  const bits = [];
  const vn = variantName();
  if (vn && vn !== D.title) bits.push(vn);
  if (meta.rating) bits.push(meta.rating);
  if (solInfo === 'unique') bits.push('eindeutig');
  else if (solInfo === 'multi') bits.push('mehrere Lösungen');
  else if (solInfo === 'none') bits.push('keine Lösung');
  $('p-meta').textContent = bits.join(' · ');
}

/* ---------- Speichern ---------- */
let saveT = 0;
function save() {
  clearTimeout(saveT);
  saveT = setTimeout(saveNow, 300);
}
function saveNow() {
  if (!G || editing) return;
  store.set(KEY, {
    def: exported(), meta: { id: meta.id, rating: meta.rating, variant: meta.variant },
    grid: { v: Array.from(G.v), corner: Array.from(G.corner), center: Array.from(G.center), colors: Array.from(G.colors) },
    time: clockNow(), done: clock.done,
  });
}
function saveOpts() { store.set(KEY + '-opts', opts); }

/* ---------- Ansicht ---------- */
function conflicts() {
  if (confCache && confCache.ver === ver) return confCache.set;
  const set = new Set();
  const n = P.n;
  if (schro) {
    for (const h of SE.schroedinger.HOUSES) {
      let seen = 0, twice = 0, pairs = 0;
      for (const c of h) { const m = val(c); if (!m) continue; twice |= seen & m; seen |= m; if (popc(m) > 1) pairs++; }
      for (const c of h) { const m = val(c); if (m && ((m & twice) || (pairs > 1 && popc(m) > 1))) set.add(c); }
    }
    for (let c = 0; c < n; c++) if (G.v[c] && popc(G.v[c]) > 2) set.add(c);
  } else {
    for (let c = 0; c < n; c++) {
      const v = val(c);
      if (!v || !P.active[c]) continue;
      if (!GV[c] && !(P.initMask[c] & (1 << (v - 1)))) set.add(c);
      for (const q of P.peers[c]) if (q > c && val(q) === v) { set.add(c); set.add(q); }
    }
    for (const g of P.relGroups) for (const r of g.rels) {
      const a = val(r.a), b = val(r.b);
      if (a && b && !(r.fwd[a] & (1 << (b - 1)))) { set.add(r.a); set.add(r.b); }
    }
    const st = new SE.State(P);
    for (let c = 0; c < n; c++) {
      st.values[c] = P.active[c] ? val(c) : -1;
      st.cands[c] = st.values[c] ? 0 : P.initMask[c];
    }
    const userIn = cells => cells.some(c => G.v[c] && !GV[c]);
    const test = (cells, fn) => {
      if (!userIn(cells)) return;
      let ok = true;
      try { const r = fn(); ok = !r || r.ok !== false; } catch (e) { ok = true; }
      if (!ok) for (const c of cells) if (val(c)) set.add(c);
    };
    for (const sc of P.cages) test(sc.cells, () => (sc.distinct ? SE.cageAnalysis(st, sc) : SE.sumAnalysis(st, sc, 20000)));
    for (const sc of P.otherSums) test(sc.cells, () => SE.sumAnalysis(st, sc, 20000));
    for (const ex of P.exacts) test(ex.cells, () => SE.exactAnalysis(st, ex, 20000));
  }
  confCache = { ver, set };
  return set;
}

function autoCands() {
  if (autoCache && autoCache.ver === ver) return autoCache.cands;
  const st = SE.State.initial(P);
  for (let c = 0; c < P.n; c++) if (P.active[c] && G.v[c] && !GV[c] && !st.values[c]) st.place(c, G.v[c]);
  const out = new Int32Array(P.n);
  for (let c = 0; c < P.n; c++) out[c] = P.active[c] && !val(c) ? st.cands[c] : 0;
  autoCache = { ver, cands: out };
  return out;
}

function wrongSet() {
  if (!SOL) return null;
  const s = new Set();
  for (let c = 0; c < P.n; c++) if (P.active[c] && !GV[c] && G.v[c] && G.v[c] !== SOL[c]) s.add(c);
  return s;
}

function fogSet() {
  if (!D.fog || !opts.fog || schro) return null;
  const vis = new Set();
  const reveal = c => {
    const r = P.row(c), k = P.col(c);
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) { const q = P.cellAt(r + dr, k + dc); if (q >= 0) vis.add(q); }
  };
  for (let c = 0; c < P.n; c++) {
    if (!P.active[c]) continue;
    if (GV[c] || (G.v[c] && (!SOL || SOL[c] === G.v[c]))) reveal(c);
  }
  return vis;
}

function focus() {
  // Ziffer, die gerade im Mittelpunkt steht: Wert der gewählten Zelle oder per Tastenfeld gewählt
  if (padFocus != null) return padFocus;
  if (sel.size === 1) {
    const c = [...sel][0], v = val(c);
    if (v) {
      if (!schro) return v;
      const ds = SE.schroedinger.digits(v);
      if (ds.length === 1) return ds[0];
    }
  }
  return null;
}

function render() {
  if (!P) return;
  if (editing) { renderEditor(); return; }
  if (preview) {
    const s = preview.list[preview.idx];
    const snap = s.before;
    const auto = new Int32Array(P.n);
    for (let c = 0; c < P.n; c++) auto[c] = snap.values[c] ? 0 : snap.cands[c];
    board.render({
      value: c => (snap.values[c] > 0 ? snap.values[c] : 0), given: c => !!GV[c], auto, colors: G.colors,
      hl: s.hl, focusDigit: 0,
    });
    return;
  }
  const fd = focus();
  let same = null, seen = null;
  if (fd != null && opts.same) {
    same = new Set();
    for (let c = 0; c < P.n; c++) {
      const v = val(c);
      if (v && (schro ? v & (1 << fd) : v === fd)) same.add(c);
    }
  }
  if (opts.seen && sel.size === 1) seen = P.peers[[...sel][0]];
  let wrong = opts.errors ? wrongSet() : null;
  if (flashWrong) wrong = wrong ? new Set([...wrong, ...flashWrong]) : flashWrong;
  board.render({
    value: val, given: c => !!GV[c], corner: G.corner, center: G.center, colors: G.colors,
    auto: opts.auto && !schro ? autoCands() : null,
    sel, cursor, showCursor: kbdNav, same, seen,
    conflicts: opts.conflicts ? conflicts() : null, wrong, fog: fogSet(), schro,
    focusDigit: fd == null ? (schro ? -1 : 0) : fd,
    hl: flashHl,
  });
  renderStatus();
}

function renderStatus() {
  let filled = 0, total = 0;
  for (let c = 0; c < P.n; c++) if (P.active[c]) { total++; if (val(c)) filled++; }
  const k = opts.conflicts ? conflicts().size : 0;
  $('status').textContent = `${filled} / ${total} Felder` + (k ? ` · ${k} im Konflikt` : '');
}

function say(text, cls) {
  const m = $('msg');
  m.textContent = text;
  m.className = 'msg' + (cls ? ' ' + cls : '');
}

/* ---------- Tastenfeld ---------- */
function digitList() {
  if (schro) return [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
  return Array.from({ length: P.N }, (_, i) => i + 1);
}
function buildPad() {
  const pad = $('pad');
  pad.className = 'pad mode-' + mode;
  const out = [];
  if (mode === 'color') {
    for (let i = 1; i <= 9; i++) out.push(`<button class="key sw" data-d="${i}" aria-label="Farbe ${i}"><span style="background:var(--c${i})"></span></button>`);
    out.push('<button class="key wide" data-act="nocolor">Farben weg</button>');
    pad.style.setProperty('--cols', 3);
  } else {
    const ds = digitList();
    const count = new Map(), need = new Map();
    for (let c = 0; c < P.n; c++) {
      if (!P.active[c]) continue;
      const v = val(c);
      if (v && !schro) count.set(v, (count.get(v) || 0) + 1);
      if (SOL && !schro) need.set(SOL[c], (need.get(SOL[c]) || 0) + 1);
    }
    for (const d of ds) {
      const lab = schro ? String(d) : P.sym(d);
      const left = need.has(d) ? need.get(d) - (count.get(d) || 0) : null;
      const done = left === 0;
      out.push(`<button class="key${done ? ' done' : ''}" data-d="${d}" aria-label="${esc(lab)}">${esc(lab)}${left != null && left > 0 ? `<small>${left}</small>` : ''}</button>`);
    }
    const L = ds.length;
    pad.style.setProperty('--cols', L === 4 ? 4 : L === 6 ? 3 : L === 8 ? 4 : L === 10 ? 5 : L === 9 ? 3 : 4);
  }
  pad.innerHTML = out.join('');
}
function setMode(m) {
  mode = m;
  for (const b of document.querySelectorAll('#modes .mode')) b.classList.toggle('on', b.dataset.mode === m);
  buildPad();
}

/* ---------- Eingabe ---------- */
function snap() { return { v: G.v.slice(), corner: G.corner.slice(), center: G.center.slice(), colors: G.colors.slice() }; }
const sameArr = (a, b) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };
function change(fn) {
  const before = snap();
  if (fn() === false) return;
  if (['v', 'corner', 'center', 'colors'].every(k => sameArr(before[k], G[k]))) return;
  hist.push(before);
  if (hist.length > 600) hist.shift();
  fut = [];
  afterChange(!sameArr(before.v, G.v));
}
function afterChange(valuesChanged) {
  if (valuesChanged) { ver++; flashWrong = null; closeHint(); }
  flashHl = null;
  buildPad(); render(); checkDone(); save();
}
function restore(s) { G.v.set(s.v); G.corner.set(s.corner); G.center.set(s.center); G.colors.set(s.colors); }
function undo() {
  if (editing) { editUndo(); return; }
  if (!hist.length) return;
  fut.push(snap()); restore(hist.pop()); afterChange(true);
}
function redo() {
  if (editing || !fut.length) return;
  hist.push(snap()); restore(fut.pop()); afterChange(true);
}

function cleanNotes(cells, d) {
  const b = bitOf(d);
  for (const c of cells) for (const q of P.peers[c]) { G.corner[q] &= ~b; G.center[q] &= ~b; }
}

function enter(d, m = mode) {
  if (editing) { editDigit(d); return; }
  if (preview) stopPreview();
  const cells = [...sel].filter(c => P.active[c]);
  if (!cells.length || (m === 'color' && d === 0)) {
    if (m !== 'color') { padFocus = padFocus === d ? null : d; render(); }
    return;
  }
  padFocus = null;
  if (m === 'color') {
    const b = 1 << (d - 1);
    change(() => {
      const all = cells.every(c => G.colors[c] & b);
      for (const c of cells) G.colors[c] = all ? G.colors[c] & ~b : G.colors[c] | b;
    });
    return;
  }
  const free = cells.filter(c => !GV[c]);
  if (!free.length) { render(); return; }
  change(() => {
    if (m === 'digit') {
      if (schro) {
        const b = 1 << d;
        for (const c of free) {
          let x = G.v[c];
          if (x & b) x &= ~b; else if (popc(x) < 2) x |= b; else x = b;
          G.v[c] = x;
        }
        if (opts.clean) cleanNotes(free.filter(c => G.v[c] === b), d);
      } else {
        const all = free.every(c => G.v[c] === d);
        for (const c of free) G.v[c] = all ? 0 : d;
        if (!all && opts.clean) cleanNotes(free, d);
      }
      return true;
    }
    const arr = m === 'corner' ? G.corner : G.center;
    const target = free.filter(c => !G.v[c]);
    if (!target.length) return false;
    const b = bitOf(d);
    const all = target.every(c => arr[c] & b);
    for (const c of target) arr[c] = all ? arr[c] & ~b : arr[c] | b;
    return true;
  });
}

function clearCells() {
  if (editing) { editDigit(0); return; }
  const cells = [...sel].filter(c => P.active[c]);
  if (!cells.length) return;
  const free = cells.filter(c => !GV[c]);
  change(() => {
    if (mode === 'color' && cells.some(c => G.colors[c])) { cells.forEach(c => { G.colors[c] = 0; }); return; }
    if (free.some(c => G.v[c])) { free.forEach(c => { G.v[c] = 0; }); return; }
    if (mode === 'corner' && free.some(c => G.corner[c])) { free.forEach(c => { G.corner[c] = 0; }); return; }
    if (mode === 'center' && free.some(c => G.center[c])) { free.forEach(c => { G.center[c] = 0; }); return; }
    if (free.some(c => G.corner[c] || G.center[c])) { free.forEach(c => { G.corner[c] = 0; G.center[c] = 0; }); return; }
    if (cells.some(c => G.colors[c])) { cells.forEach(c => { G.colors[c] = 0; }); return; }
    return false;
  });
}

function selectSimilar(c) {
  const v = val(c);
  const out = new Set();
  if (v) { for (let q = 0; q < P.n; q++) if (P.active[q] && val(q) === v) out.add(q); }
  else if (G.colors[c]) { for (let q = 0; q < P.n; q++) if (G.colors[q] === G.colors[c]) out.add(q); }
  else out.add(c);
  sel = out;
  render();
}

function checkDone() {
  if (!P || clock.done) return;
  for (let c = 0; c < P.n; c++) if (P.active[c] && !val(c)) { doneMsgShown = false; return; }
  let ok;
  if (SOL) ok = [...Array(P.n).keys()].every(c => !P.active[c] || val(c) === SOL[c]);
  else if (schro) ok = SE.schroedinger.check(Array.from({ length: 81 }, (_, c) => val(c)));
  else ok = SE.verifyComplete(P, Int8Array.from({ length: P.n }, (_, c) => (P.active[c] ? val(c) : -1)));
  if (ok) {
    clockRun(false); clock.done = true;
    $('bframe').classList.add('won');
    say(`Gelöst! Deine Zeit: ${fmtTime(clockNow())}.`, 'ok');
    $('timer').textContent = fmtTime(clockNow());
    sel = new Set(); render(); save();
  } else if (!doneMsgShown) {
    doneMsgShown = true;
    say('Alle Felder sind gefüllt, aber noch nicht alles stimmt.', 'err');
  }
}

/* ---------- Zeiger und Tastatur ---------- */
let drag = null, lastTap = { c: -1, t: 0 };
function onPointerDown(e) {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  const h = board.hit(e.clientX, e.clientY);
  if (!h) return;
  // Fokus von Knöpfen und Schaltern lösen, damit die Tastatur wieder aufs Gitter wirkt
  const ae = document.activeElement;
  if (ae && ae !== document.body && ae.id !== 'e-val' && typeof ae.blur === 'function') ae.blur();
  if (editing) { editPointerDown(e, h); return; }
  if (preview) return;
  const add = e.shiftKey || e.ctrlKey || e.metaKey;
  if (h.c < 0) { if (!add) { sel = new Set(); padFocus = null; render(); } return; }
  e.preventDefault();
  try { $('board').setPointerCapture(e.pointerId); } catch (x) { /* egal */ }
  const now = performance.now();
  if (!add && lastTap.c === h.c && now - lastTap.t < 380) { lastTap = { c: -1, t: 0 }; drag = null; selectSimilar(h.c); return; }
  lastTap = { c: h.c, t: now };
  let removing = false;
  if (add) {
    if (sel.has(h.c) && (e.ctrlKey || e.metaKey)) { sel.delete(h.c); removing = true; } else sel.add(h.c);
  } else sel = new Set([h.c]);
  cursor = h.c; kbdNav = false; padFocus = null;
  drag = { removing };
  render();
}
function onPointerMove(e) {
  if (editing) { editPointerMove(e); return; }
  if (!drag) return;
  const h = board.hit(e.clientX, e.clientY);
  if (!h || h.c < 0) return;
  if (h.fx < 0.14 || h.fx > 0.86 || h.fy < 0.14 || h.fy > 0.86) return;
  if (drag.removing ? !sel.has(h.c) : sel.has(h.c)) return;
  if (drag.removing) sel.delete(h.c); else sel.add(h.c);
  cursor = h.c;
  render();
}
function onPointerUp(e) {
  if (editing) { editPointerUp(e); return; }
  drag = null;
}

function keyDigit(e) {
  let ch = e.key;
  const m = /^(?:Digit|Numpad)(\d)$/.exec(e.code || '');
  if (m) ch = m[1];
  if (!ch || ch.length !== 1) return null;
  if (schro) return /\d/.test(ch) ? +ch : null;
  const pp = editing ? EP : P;
  if (!pp) return null;
  const i = pp.symbols.indexOf(ch.toUpperCase());
  return i >= 0 ? i + 1 : null;
}

function moveCursor(dr, dc, extend) {
  const pp = editing ? EP : P;
  if (!pp) return;
  let c = cursor >= 0 && pp.active[cursor] ? cursor : pp.active.indexOf(1);
  let r = pp.row(c), k = pp.col(c);
  for (let i = 0; i < Math.max(pp.W, pp.H); i++) {
    r = (r + dr + pp.H) % pp.H; k = (k + dc + pp.W) % pp.W;
    const q = pp.cellAt(r, k);
    if (q >= 0) { c = q; break; }
  }
  cursor = c; kbdNav = true;
  const s = editing ? esel : sel;
  if (!extend) s.clear();
  s.add(c);
  if (editing) renderEditor(); else render();
}

function onKey(e) {
  const t = e.target;
  if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) {
    if (e.key === 'Enter' && t.id === 'e-val') { e.preventDefault(); applySelection(); }
    return;
  }
  if (!$('lib').hidden) { if (e.key === 'Escape') closeLib(); return; }
  if (!$('busy').hidden) return;
  if (t && t.tagName === 'BUTTON' && (e.key === ' ' || e.key === 'Enter')) return;
  const mod = e.ctrlKey || e.metaKey;
  const k = e.key;
  if (mod && (k === 'z' || k === 'Z')) { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
  if (mod && (k === 'y' || k === 'Y')) { e.preventDefault(); redo(); return; }
  if (mod && (k === 'a' || k === 'A')) {
    e.preventDefault();
    const pp = editing ? EP : P;
    const s = new Set();
    for (let c = 0; c < pp.n; c++) if (pp.active[c]) s.add(c);
    if (editing) { esel = s; renderEditor(); } else { sel = s; render(); }
    return;
  }
  if (k === 'Escape') {
    if (preview) stopPreview();
    else if (!$('hint').hidden) closeHint();
    else if (editing) { esel.clear(); epath = null; renderEditor(); }
    else { sel = new Set(); padFocus = null; render(); }
    return;
  }
  if (preview) {
    if (k === 'ArrowLeft' || k === 'ArrowUp') { e.preventDefault(); stepPreview(-1); }
    if (k === 'ArrowRight' || k === 'ArrowDown') { e.preventDefault(); stepPreview(1); }
    return;
  }
  const dirs = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
  if (dirs[k]) { e.preventDefault(); moveCursor(dirs[k][0], dirs[k][1], e.shiftKey || mod); return; }
  if (k === 'Backspace' || k === 'Delete') { e.preventDefault(); clearCells(); return; }
  if (editing && k === 'Enter') { e.preventDefault(); applySelection(); return; }
  if (editing && !mod && /^[0-9A-Ga-g]$/.test(k) && TOOLS.find(x => x.id === tool).val) { e.preventDefault(); $('e-val').value += k.toUpperCase(); return; }
  const d = keyDigit(e);
  if (d != null) {
    e.preventDefault();
    if (editing) { editDigit(d); return; }
    const m = e.shiftKey ? 'corner' : mod ? 'center' : e.altKey ? 'color' : mode;
    enter(d, m);
    return;
  }
  if (editing || mod || e.altKey) return;
  const modes = { z: 'digit', x: 'corner', c: 'center', v: 'color' };
  if (modes[k.toLowerCase()]) { setMode(modes[k.toLowerCase()]); return; }
  if (k === ' ') {
    e.preventDefault();
    const order = ['digit', 'corner', 'center', 'color'];
    setMode(order[(order.indexOf(mode) + 1) % 4]);
  }
}

/* ---------- Vorschau von Lösungsschritten ---------- */
function startPreview(list, idx, src, hooks = {}) {
  if (preview && preview.onStop && preview.src !== src) { const f = preview.onStop; preview.onStop = null; f(); }
  preview = Object.assign({ list, idx, src }, hooks);
  $('pv').hidden = false;
  showPreviewStep();
}
function showPreviewStep() {
  const s = preview.list[preview.idx];
  const lab = preview.src === 'hint' ? 'Tipp' : preview.src === 'bot' ? 'Bot · Schritt' : 'Schritt';
  $('pv-text').textContent = `${lab} ${preview.idx + 1} von ${preview.list.length}: ${s.name}`;
  $('pv-prev').disabled = preview.idx === 0 || !!preview.locked;
  $('pv-next').disabled = preview.idx === preview.list.length - 1 || !!preview.locked;
  if (preview.src === 'path') {
    pathIdx = preview.idx;
    for (const li of $('steps').children) li.classList.toggle('on', +li.dataset.i === pathIdx);
    const li = $('steps').querySelector(`li[data-i="${pathIdx}"]`);
    if (li) li.scrollIntoView({ block: 'nearest' });
    $('b-take').disabled = false;
  } else if (preview.src === 'hint') showHintStep();
  else if (preview.onShow) preview.onShow(preview.idx);
  render();
}
function stepPreview(dir) {
  if (!preview) return;
  const i = preview.idx + dir;
  if (i < 0 || i >= preview.list.length) return;
  preview.idx = i;
  showPreviewStep();
}
function stopPreview() {
  if (!preview) return;
  const stopHook = preview.onStop;
  preview = null;
  if (stopHook) stopHook();
  $('pv').hidden = true;
  for (const li of $('steps').children) li.classList.remove('on');
  render();
}

/* ---------- Tipp ---------- */
function closeHint() {
  hintSteps = null;
  $('hint').hidden = true;
  $('hint').innerHTML = '';
  if (preview && preview.src === 'hint') stopPreview();
}
function hintBox(html) {
  const h = $('hint');
  h.innerHTML = html;
  h.hidden = false;
}
async function hint() {
  if (editing) return;
  stopPreview(); closeHint(); say('');
  if (clock.done) { say('Das Rätsel ist schon gelöst.', 'ok'); return; }
  const w = wrongSet();
  if (w && w.size) {
    flashWrong = w; render();
    hintBox(`<h3>Erst ein Fehler</h3><p>${w.size === 1 ? 'Eine Ziffer ist' : w.size + ' Ziffern sind'} falsch – rot markiert. Lösche ${w.size === 1 ? 'sie' : 'sie'} und versuch es dann noch einmal.</p>
      <div class="row"><button class="btn" data-h="delwrong">Falsche Ziffern löschen</button><button class="btn" data-h="close">Schließen</button></div>`);
    return;
  }
  const conf = conflicts();
  if (conf.size) { hintBox(`<h3>Regelverstoß</h3><p>Einige Ziffern verletzen eine Regel (rot hinterlegt). Löse den Konflikt zuerst.</p><div class="row"><button class="btn" data-h="close">Schließen</button></div>`); return; }
  if (schro) { schroHint(); return; }
  const token = loadToken;
  busy('Suche den nächsten Schritt …', true);
  const placed = [];
  for (let c = 0; c < P.n; c++) if (P.active[c] && G.v[c] && !GV[c]) placed.push([c, G.v[c]]);
  let r;
  try { r = await runTask('hint', { def: exported(), placed }); } catch (e) { unbusy(); if (e.message !== 'abgebrochen') say('Fehler: ' + e.message, 'err'); return; }
  unbusy();
  if (token !== loadToken) return;
  if (r.error) { hintBox(`<h3>Hier stimmt etwas nicht</h3><p>${esc(r.error)}</p><div class="row"><button class="btn" data-h="close">Schließen</button></div>`); return; }
  if (!r.steps.length) { hintBox(`<h3>Kein Schritt gefunden</h3><p>${r.solved ? 'Alles ist schon eingetragen.' : 'Der Löser findet hier keinen weiteren Schritt.'}</p><div class="row"><button class="btn" data-h="close">Schließen</button></div>`); return; }
  hintSteps = r.steps;
  showHintStep(true);
}
function showHintStep(intro) {
  if (!hintSteps) return;
  const last = hintSteps[hintSteps.length - 1];
  const cur = preview && preview.src === 'hint' ? preview.idx : -1;
  const places = last.place || [];
  const target = places.map(o => `${P.cn(o.cell)} = ${P.sym(o.digit)}`).join(', ');
  let html;
  if (intro && cur < 0) {
    const first = hintSteps[0];
    html = `<h3>Tipp: ${esc(first.name)}</h3>
      <p>${hintSteps.length > 1 ? `Mit dieser Technik geht es weiter. Bis zur nächsten Ziffer braucht es ${hintSteps.length} Schritte.` : 'Mit dieser Technik findest du die nächste Ziffer.'}</p>`;
  } else {
    const s = hintSteps[cur >= 0 ? cur : 0];
    html = `<h3>${esc(s.name)}</h3><p>${esc(s.text)}</p>`;
  }
  if (hintSteps.length > 1 && hintSteps.length <= 8) html += `<ol>${hintSteps.map((s, i) => `<li${i === cur ? ' class="on"' : ''}><button class="lnk" data-hs="${i}">${esc(s.name)}</button></li>`).join('')}</ol>`;
  else if (hintSteps.length > 8) {
    const cnt = new Map();
    for (const s of hintSteps) cnt.set(s.name, (cnt.get(s.name) || 0) + 1);
    html += `<p class="hsum">${[...cnt].map(([k, v]) => `${esc(k)}${v > 1 ? ' ×' + v : ''}`).join(' · ')}</p>`;
    if (cur >= 0) html += `<p class="hsum">Schritt ${cur + 1} von ${hintSteps.length} – blättern mit ◀ ▶ unter dem Gitter.</p>`;
  }
  html += `<div class="row">${cur < 0 ? '<button class="btn" data-h="show">Auf dem Gitter zeigen</button>' : ''}${places.length ? `<button class="btn primary" data-h="place">${esc(target)} eintragen</button>` : ''}<button class="btn" data-h="close">Schließen</button></div>`;
  hintBox(html);
}
function schroHint() {
  if (!SOL) { hintBox('<h3>Einen Moment</h3><p>Die Lösung wird noch berechnet.</p><div class="row"><button class="btn" data-h="close">Schließen</button></div>'); return; }
  let best = -1, bk = -1;
  for (let c = 0; c < 81; c++) {
    if (val(c)) continue;
    let k = 0;
    for (const q of P.peers[c]) if (val(q)) k++;
    if (k > bk) { bk = k; best = c; }
  }
  if (best < 0) return;
  const ds = SE.schroedinger.digits(SOL[best]).join(' und ');
  flashHl = { cells: [{ c: best, cls: 'focus' }] };
  sel = new Set([best]); render();
  hintBox(`<h3>Tipp</h3><p>Schau auf ${P.cn(best)}: Dort gehört ${ds} hin.</p><div class="row"><button class="btn primary" data-h="schroplace" data-c="${best}">Eintragen</button><button class="btn" data-h="close">Schließen</button></div>`);
}
function onHintClick(e) {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.hs != null) {
    const i = +b.dataset.hs;
    if (preview && preview.src === 'hint') { preview.idx = i; showPreviewStep(); } else startPreview(hintSteps, i, 'hint');
    return;
  }
  const a = b.dataset.h;
  if (a === 'close') closeHint();
  if (a === 'show') startPreview(hintSteps, 0, 'hint');
  if (a === 'place') {
    const places = hintSteps[hintSteps.length - 1].place;
    stopPreview();
    change(() => { for (const o of places) { G.v[o.cell] = o.digit; if (opts.clean) cleanNotes([o.cell], o.digit); } });
    sel = new Set(places.map(o => o.cell)); closeHint(); render();
  }
  if (a === 'schroplace') {
    const c = +b.dataset.c;
    change(() => { G.v[c] = SOL[c]; });
    closeHint();
  }
  if (a === 'delwrong') {
    const w = wrongSet();
    change(() => { for (const c of w) G.v[c] = 0; });
    closeHint();
  }
}

function check() {
  stopPreview();
  if (!SOL) {
    if (solInfo === 'none') say('Das Rätsel hat keine Lösung.', 'err');
    else say('Die Lösung wird noch berechnet – gleich noch einmal versuchen.');
    return;
  }
  const w = wrongSet();
  let empty = 0;
  for (let c = 0; c < P.n; c++) if (P.active[c] && !val(c)) empty++;
  if (w.size) { flashWrong = w; render(); say(`${w.size} ${w.size === 1 ? 'Ziffer ist' : 'Ziffern sind'} falsch (rot markiert).`, 'err'); return; }
  say(empty ? `Bisher alles richtig. Noch ${empty} ${empty === 1 ? 'Feld' : 'Felder'} offen.` : 'Alles richtig!', 'ok');
}

/* ---------- Regeln ---------- */
function renderRules() {
  let rules = [];
  try { rules = SE.describeRules(schro ? D : EXP); } catch (e) { rules = ['Regeln konnten nicht beschrieben werden: ' + e.message]; }
  if (D.rulesText) rules.push(D.rulesText);
  $('rules').innerHTML = rules.map(t => `<li>${esc(t)}</li>`).join('');
  const info = [];
  if (solInfo === 'unique') info.push('Das Rätsel hat genau eine Lösung.');
  else if (solInfo === 'multi') info.push('Achtung: Das Rätsel hat mehr als eine Lösung.');
  else if (solInfo === 'none') info.push('Achtung: Das Rätsel hat keine Lösung.');
  else if (solInfo === 'aborted') info.push('Die Eindeutigkeit ließ sich nicht schnell prüfen.');
  else info.push('Eindeutigkeit wird geprüft …');
  if (meta.rating) info.push('Schwierigkeit: ' + meta.rating + '.');
  if (P.warnings && P.warnings.length && !schro) info.push(...P.warnings);
  $('rinfo').textContent = info.join(' ');
}

/* ---------- Lösungsweg ---------- */
function resetPath() {
  path = null; pathIdx = -1;
  $('psum').innerHTML = schro ? '<p class="pnote">Für Schrödinger-Sudokus zeigt der Löser keinen Schritt-für-Schritt-Weg; Tipp und Prüfen funktionieren trotzdem.</p>' : '';
  $('steps').innerHTML = '';
  $('b-path').disabled = schro;
  $('b-take').disabled = true;
}
async function computePath() {
  if (schro || editing) return;
  stopPreview();
  const token = loadToken;
  $('b-path').disabled = true;
  $('psum').innerHTML = '<p class="pnote"><span class="spin sm"></span> Der Löser arbeitet …</p>';
  let r;
  try { r = await runTask('solve', { def: exported() }); } catch (e) { $('b-path').disabled = false; $('psum').innerHTML = `<p class="msg err">${esc(e.message)}</p>`; return; }
  if (token !== loadToken) return;
  $('b-path').disabled = false;
  path = r;
  renderPath();
}
function renderPath() {
  const r = path;
  if (!r.steps.length) { $('psum').innerHTML = `<p class="msg err">${esc(r.error || 'Kein Schritt gefunden.')}</p>`; return; }
  const max = Math.max(...r.stats.map(s => s.count));
  const lvc = LV[r.rating.level] || '#999';
  let html = `<div class="big" style="color:${lvc}">${esc(r.rating.name)}</div>
    <div>${r.steps.length} Schritte · schwerste Technik: <b>${esc(r.rating.hardest || '–')}</b></div>`;
  if (r.unique === false) html += '<p class="msg err">Das Rätsel hat mehr als eine Lösung.</p>';
  if (r.error) html += `<p class="msg err">${esc(r.error)}</p>`;
  if (r.stuck) html += '<p class="msg err">Der Löser kam nicht weiter.</p>';
  html += '<div class="bars">' + r.stats.map(s => `<div class="bar"><div><i style="--lv:${LV[s.level]};width:${(s.count / max * 100).toFixed(1)}%"></i><span>${esc(s.name)}</span></div><b>${s.count}</b></div>`).join('') + '</div>';
  $('psum').innerHTML = html;
  $('steps').innerHTML = r.steps.map((s, i) => `<li data-i="${i}"><button><span class="nr">${i + 1}</span><span><span class="lv" style="--lv:${LV[s.level]}"></span><b>${esc(s.name)}</b><span class="tx">${esc(s.text)}</span></span></button></li>`).join('');
}
function takePath() {
  if (!path || pathIdx < 0) return;
  const next = path.steps[pathIdx + 1];
  const vals = next ? next.before.values : path.final.values;
  stopPreview();
  change(() => {
    for (let c = 0; c < P.n; c++) if (P.active[c] && !GV[c] && vals[c] > 0) G.v[c] = vals[c];
  });
  say(`Bis Schritt ${pathIdx + 1} übernommen.`, 'ok');
  setTab('play');
}

/* ---------- Bibliothek ---------- */
function libEntries() {
  const list = [];
  const seen = new Set();
  for (const ex of EXAMPLES) {
    seen.add(ex.id);
    const type = VARIANTS[ex.id] ? ex.id : null;
    list.push({ ex, name: ex.name, cat: ex.cat || (VARIANTS[ex.id] ? VARIANTS[ex.id].cat : 'Grundformen'), rating: ex.rating || '', type });
  }
  for (const v of VLIST) if (!seen.has(v.id)) list.push({ ex: null, name: v.name, cat: v.cat, rating: 'nur Zufall', type: v.id });
  return list;
}
function buildLib() {
  const q = $('lib-q').value.trim().toLowerCase();
  const cats = [];
  for (const v of VLIST) if (!cats.includes(v.cat)) cats.push(v.cat);
  const all = libEntries().filter(e => !q || (e.name + ' ' + e.cat + ' ' + (e.type ? (VARIANTS[e.type].name || '') : '')).toLowerCase().includes(q));
  for (const e of all) if (!cats.includes(e.cat)) cats.push(e.cat);
  const html = [];
  for (const cat of cats) {
    const items = all.filter(e => e.cat === cat);
    if (!items.length) continue;
    html.push(`<section class="libcat"><h3>${esc(cat)}</h3><div class="cards">` + items.map(e => `<div class="card">
      <button class="go" ${e.ex ? `data-ex="${esc(e.ex.id)}"` : `data-gen="${esc(e.type)}"`}><b>${esc(e.name)}</b><span>${esc(e.rating || '')}</span></button>
      ${e.type ? `<button class="rnd" data-gen="${esc(e.type)}" aria-label="Neues Zufallsrätsel: ${esc(e.name)}">Neu</button>` : ''}</div>`).join('') + '</div></section>');
  }
  if (!html.length) html.push('<p>Nichts gefunden.</p>');
  $('lib-list').innerHTML = html.join('');
}
function openLib() { buildLib(); $('lib').hidden = false; setTimeout(() => $('lib-q').focus(), 0); }
function closeLib() { $('lib').hidden = true; }
function onLibClick(e) {
  if (e.target === $('lib')) { closeLib(); return; }
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.ex) {
    const ex = EXAMPLES.find(x => x.id === b.dataset.ex);
    if (ex && loadExample(ex)) { closeLib(); setTab('play'); }
  } else if (b.dataset.gen) { closeLib(); generate(b.dataset.gen); }
}

const SLOW = new Set(['littlekiller', 'rooms', 'gattai8', 'doppelganger', 'nonconsec', 'zipper', 'argyle', 'clueless', 'explosion', 'samuraikiller', 'sandwich', 'skyscraper', 'outside']);
async function generate(type) {
  if (!type || !(VARIANTS[type] || type === 'classic')) type = 'classic';
  const v = VARIANTS[type];
  const name = v ? v.name : 'Sudoku';
  busy(`Erzeuge ein neues Rätsel: ${name} …${SLOW.has(type) || (v && v.big) ? ' Bei dieser Variante kann das eine Weile dauern.' : ''}`, true);
  const seed = (Math.random() * 2147483647) | 0;
  let r;
  try { r = await runTask('generate', { type, seed, opts: { humanize: true } }); } catch (e) { unbusy(); if (e.message !== 'abgebrochen') say('Erzeugen fehlgeschlagen: ' + e.message, 'err'); if (!SOL) requestSolution(); return; }
  unbusy();
  if (!r) { say('Diesmal kam kein Rätsel heraus – bitte noch einmal versuchen.', 'err'); return; }
  const def = Object.assign({}, r.def);
  if (!def.title) def.title = name;
  loadDef(def, { variant: type, solution: r.solution, rating: '' });
  setTab('play');
}

function busy(text, cancellable) {
  $('busy-t').textContent = text;
  $('busy-x').hidden = !cancellable;
  $('busy').hidden = false;
}
function unbusy() { $('busy').hidden = true; }

/* ---------- Reiter ---------- */
function setTab(t) {
  for (const b of document.querySelectorAll('.tab')) { const on = b.dataset.tab === t; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); }
  for (const id of ['play', 'bot', 'rules', 'path', 'edit']) $('t-' + id).hidden = id !== t;
  if (t !== 'path' && preview && preview.src === 'path') stopPreview();
}

/* =====================================================================
 *  Editor
 * ===================================================================== */
let editing = false, E = null, EP = null, tool = 'given', esel = new Set(), epath = null, ehist = [], epaint = null;
let emarks = null;   // Markierungen aus dem Bild-Import: Zelle → { cls, d }
let eunderlay = null;
const TOOLS = [
  { id: 'given', label: 'Vorgaben', help: 'Zellen wählen und Ziffern tippen. Entf löscht.' },
  { id: 'cage', label: 'Käfig', val: 'Summe', apply: true, help: 'Zellen ziehen, Summe eingeben, dann Enter oder „Auswahl übernehmen“.' },
  { id: 'thermo', label: 'Thermometer', path: true, help: 'Vom Kolben aus durch die Zellen ziehen.' },
  { id: 'arrow', label: 'Pfeil', path: true, help: 'Vom Kreis aus durch die Zellen ziehen.' },
  { id: 'sum', label: 'Summenlinie', path: true, val: 'Summe', help: 'Summe eingeben, dann die Linie ziehen.' },
  { id: 'line', label: 'Linie', path: true, line: true, help: 'Linienart wählen, dann ziehen.' },
  { id: 'kw', label: 'Kropki weiß', edge: true, help: 'Auf die Kante zwischen zwei Zellen klicken.' },
  { id: 'kb', label: 'Kropki schwarz', edge: true, help: 'Auf die Kante zwischen zwei Zellen klicken.' },
  { id: 'xv', label: 'X / V', edge: true, help: 'Kante anklicken: X, nochmal V, nochmal weg.' },
  { id: 'diff', label: 'Differenz', edge: true, val: 'Differenz', help: 'Wert eingeben, dann Kante anklicken.' },
  { id: 'ratio', label: 'Verhältnis', edge: true, val: 'Verhältnis', help: 'Wert eingeben, dann Kante anklicken.' },
  { id: 'gt', label: 'Größer/Kleiner', edge: true, help: 'In der größeren Zelle nahe der Kante klicken; nochmal dreht, dann weg.' },
  { id: 'quad', label: 'Quadrupel', val: 'Ziffern', help: 'Ziffern eingeben (bis 4), dann nahe einer Zellecke klicken.' },
  { id: 'even', label: 'Gerade', help: 'Zellen anklicken oder überstreichen.' },
  { id: 'odd', label: 'Ungerade', help: 'Zellen anklicken oder überstreichen.' },
  { id: 'fort', label: 'Festung', help: 'Graue Zellen: größer als jede orthogonale Nachbarzelle ohne Grau.' },
  { id: 'extra', label: 'Extra-Region', apply: true, help: 'Zellen ziehen, dann Enter oder „Auswahl übernehmen“.' },
  { id: 'region', label: 'Regionen', help: 'Regionsnummer wählen und Zellen übermalen (Chaos-/Jigsaw-Sudoku).' },
  { id: 'outside', label: 'Außenhinweis', val: 'Wert', help: 'Art wählen, Wert eingeben, dann ins Feld neben dem Gitter klicken.' },
  { id: 'lk', label: 'Little Killer', val: 'Summe', help: 'Richtung und Summe wählen, dann neben das Gitter klicken.' },
  { id: 'magic', label: 'Magisches Quadrat', help: 'Klick setzt das 3×3-Quadrat mit dieser Zelle oben links.' },
  { id: 'index', label: 'Indizierung', help: 'Art wählen, dann Zellen anklicken.' },
  { id: 'erase', label: 'Radierer', help: 'Alles an dieser Zelle entfernen (auch Außenhinweise).' },
];
const FLAGS = [
  ['windoku', 'Windoku'], ['antiKnight', 'Anti-Springer'], ['antiKing', 'Anti-König'], ['nonConsecutive', 'Non-Consecutive'],
  ['disjointGroups', 'Disjunkte Gruppen'], ['torus', 'Torus'], ['asterisk', 'Asterisk'], ['girandola', 'Girandola'],
  ['centerDot', 'Center Dot'], ['argyle', 'Argyle'], ['fog', 'Nebel'], ['kropkiNegative', 'Kropki: alle Punkte gegeben'],
  ['whiteNegative', 'Alle weißen Punkte gegeben'], ['xvNegative', 'XV: alle gegeben'], ['killerDistinct', 'Käfigziffern verschieden'],
];

function singleGrid() { return EP && !E.layout && E.grids.length === 1; }
function enterEditor() {
  stopPreview(); closeHint(); closeLib();
  try { E = SE.normalizeDef(schro ? { size: 9 } : SE.exportDef(D)); } catch (e) { E = SE.normalizeDef({ size: 9 }); }
  editing = true; ehist = []; esel = new Set(); epath = null;
  emarks = null; board.setUnderlay(null); $('e-ul').hidden = true; $('e-note').hidden = true;
  document.body.classList.add('editing');
  for (const b of document.querySelectorAll('.tab')) b.hidden = b.dataset.tab === 'play' || b.dataset.tab === 'path' || b.dataset.tab === 'bot';
  document.querySelector('.tab[data-tab="edit"]').hidden = false;
  $('b-edit').textContent = 'Spielen';
  setTab('edit');
  fillLayouts(); buildTools(); buildFlags();
  clockRun(false);
  $('p-title').textContent = 'Rätsel-Editor';
  $('p-meta').textContent = 'eigene Rätsel bauen';
  rebuild();
  emsg('');
}
function leaveEditor(load = true) {
  if (!editing) return;
  if (load) {
    try { SE.compile(SE.normalizeDef(SE.exportDef(E))); } catch (e) { emsg('Noch nicht spielbar: ' + e.message, 'err'); return; }
  }
  editing = false;
  emarks = null; board.setUnderlay(null); $('e-ul').hidden = true; $('e-note').hidden = true;
  document.body.classList.remove('editing');
  for (const b of document.querySelectorAll('.tab')) b.hidden = b.dataset.tab === 'edit';
  $('b-edit').textContent = 'Bearbeiten';
  setTab('play');
  if (load) {
    const def = SE.exportDef(E);
    def.title = def.title || 'Eigenes Rätsel';
    if (!loadDef(def, { variant: '' })) { board.setPuzzle(P); render(); }
  } else if (P) { board.setPuzzle(P); renderHeader(); clockRun(!clock.done); render(); }
}
/** Öffnet eine Definition im Editor (z. B. aus dem Bild-Import), mit Bildvorlage und Markierungen. */
function openInEditor(def, o = {}) {
  let nd;
  try { nd = SE.normalizeDef(def); SE.compile(nd); } catch (e) { return e.message; }
  if (!editing) enterEditor();
  pushEdit();
  E = nd;
  emarks = o.marks || null;
  eunderlay = o.underlay || null;
  board.setUnderlay(eunderlay);
  $('e-ul').hidden = !eunderlay;
  $('e-ulc').checked = !!eunderlay;
  fillLayouts(); buildFlags(); setTool('given');
  rebuild();
  $('e-note').hidden = !o.note;
  $('e-note-t').textContent = o.note || '';
  $('e-note-t').className = o.cls === 'err' ? 'warn' : '';
  return null;
}
function fillLayouts() {
  const s = $('e-layout');
  const opt = [];
  for (const k of [4, 6, 8, 9, 12, 16]) opt.push(`<option value="${k}">${k}×${k}</option>`);
  for (const [k, L] of Object.entries(SE.LAYOUTS)) opt.push(`<option value="${k}">${esc(L.label)}</option>`);
  s.innerHTML = opt.join('');
  s.value = E.layout || String(E.size);
}
function buildTools() {
  $('e-tools').innerHTML = TOOLS.map(t => `<button class="tool${t.id === tool ? ' on' : ''}" data-tool="${t.id}">${esc(t.label)}</button>`).join('');
  const ls = $('e-line');
  ls.innerHTML = Object.entries(SE.LINE_TYPES).map(([k, v]) => `<option value="${k}">${esc(typeof v === 'string' ? v : v.label || v.name || k)}</option>`).join('');
  setTool(tool);
}
function setTool(id) {
  tool = id;
  const t = TOOLS.find(x => x.id === id);
  for (const b of document.querySelectorAll('#e-tools .tool')) b.classList.toggle('on', b.dataset.tool === id);
  $('e-line').hidden = !t.line;
  $('e-otype').hidden = id !== 'outside';
  $('e-lkdir').hidden = id !== 'lk';
  $('e-ixtype').hidden = id !== 'index';
  $('e-brush').hidden = id !== 'region';
  $('e-val').hidden = !t.val;
  $('e-val').placeholder = t.val || 'Wert';
  $('e-apply').hidden = !t.apply;
  $('e-help').textContent = t.help || '';
  if (id === 'region') {
    $('e-brush').innerHTML = Array.from({ length: E.size }, (_, i) => `<option value="${i}">Region ${i + 1}</option>`).join('');
  }
  if (!t.apply && id !== 'given') esel.clear();
  epath = null;
  renderEditor();
}
function buildFlags() {
  const out = [];
  out.push(`<label>Diagonalen <select id="f-diagonal"><option value="">keine</option><option value="both">beide</option><option value="main">Hauptdiagonale</option><option value="anti">Gegendiagonale</option></select></label>`);
  for (const [k, lab] of FLAGS) out.push(`<label><input type="checkbox" data-flag="${k}"${E[k] ? ' checked' : ''}> ${esc(lab)}</label>`);
  out.push(`<label>Anti-Dame für <input id="f-queen" type="text" placeholder="z. B. 9" value="${E.antiQueen ? E.antiQueen.join('') : ''}" size="5"></label>`);
  $('e-flags').innerHTML = out.join('');
  $('f-diagonal').value = E.diagonal || '';
}
function onFlagChange(e) {
  const t = e.target;
  pushEdit();
  if (t.dataset.flag) E[t.dataset.flag] = t.checked;
  if (t.id === 'f-diagonal') E.diagonal = t.value || false;
  if (t.id === 'f-queen') { const ds = [...t.value].map(Number).filter(d => d >= 1 && d <= E.digits); E.antiQueen = ds.length ? ds : false; }
  rebuild();
}
function emsg(text, cls) { const m = $('e-msg'); m.textContent = text; m.className = 'msg' + (cls ? ' ' + cls : ''); }
function pushEdit() { ehist.push(JSON.stringify(E)); if (ehist.length > 200) ehist.shift(); }
function editUndo() {
  if (!ehist.length) return;
  E = JSON.parse(ehist.pop());
  buildFlags();
  rebuild();
}
function rebuild() {
  try {
    const def = SE.normalizeDef(SE.exportDef(E));
    const p2 = SE.compile(def);
    const firstTime = !EP || EP.W !== p2.W || EP.H !== p2.H || EP.def.outside.length !== p2.def.outside.length || EP.def.littleKillers.length !== p2.def.littleKillers.length || !editing;
    EP = p2;
    board.setPuzzle(EP, { wide: !E.layout && E.grids.length === 1 });
    void firstTime;
    emsg(EP.warnings.length ? EP.warnings.join(' ') : '');
  } catch (e) {
    emsg(e.message, 'err');
  }
  renderEditor();
}
function renderEditor() {
  if (!EP) return;
  const dup = new Set();
  for (let c = 0; c < EP.n; c++) {
    const v = E.givens[c];
    if (!v || c >= EP.n || !EP.active[c]) continue;
    for (const q of EP.peers[c]) if (q > c && E.givens[q] === v) { dup.add(c); dup.add(q); }
  }
  let hl = null;
  if (emarks) {
    const cells = [];
    for (const [c, m] of emarks) if (c < EP.n && (E.givens[c] || 0) === m.d) cells.push({ c, cls: m.cls });
    hl = { cells };
  }
  board.render({
    value: c => (EP.active[c] ? E.givens[c] || 0 : 0), given: () => true,
    sel: esel, cursor, showCursor: kbdNav, conflicts: dup, pathPreview: epath, hl,
    regionNums: tool === 'region' ? (E.regions || EP.boxOf) : null,
  });
  $('status').textContent = 'Editor';
}

function edgePair(h) {
  const d = [[h.fy, -1, 0], [1 - h.fy, 1, 0], [h.fx, 0, -1], [1 - h.fx, 0, 1]].sort((a, b) => a[0] - b[0])[0];
  const q = EP.cellAt(h.row + d[1], h.col + d[2]);
  return q >= 0 && h.c >= 0 ? [h.c, q] : null;
}
const samePair = (p, a, b) => (p[0] === a && p[1] === b) || (p[0] === b && p[1] === a);
function dropEdge(a, b) {
  const f = arr => arr.filter(p => !samePair(p, a, b));
  E.kropkiWhite = f(E.kropkiWhite); E.kropkiBlack = f(E.kropkiBlack); E.xvX = f(E.xvX); E.xvV = f(E.xvV); E.greater = f(E.greater);
  E.diffs = E.diffs.filter(o => !samePair(o.cells, a, b)); E.ratios = E.ratios.filter(o => !samePair(o.cells, a, b));
}
function edgeTool(a, b) {
  const has = (arr) => arr.some(p => samePair(p, a, b));
  pushEdit();
  if (tool === 'kw' || tool === 'kb') {
    const key = tool === 'kw' ? 'kropkiWhite' : 'kropkiBlack';
    const there = has(E[key]);
    dropEdge(a, b);
    if (!there) E[key].push([a, b]);
  } else if (tool === 'xv') {
    const x = has(E.xvX), v = has(E.xvV);
    dropEdge(a, b);
    if (!x && !v) E.xvX.push([a, b]); else if (x) E.xvV.push([a, b]);
  } else if (tool === 'gt') {
    const fw = E.greater.some(p => p[0] === a && p[1] === b), bw = E.greater.some(p => p[0] === b && p[1] === a);
    dropEdge(a, b);
    if (!fw && !bw) E.greater.push([a, b]); else if (fw) E.greater.push([b, a]);
  } else if (tool === 'diff' || tool === 'ratio') {
    const list = tool === 'diff' ? E.diffs : E.ratios;
    const there = list.some(o => samePair(o.cells, a, b));
    dropEdge(a, b);
    if (!there) {
      const v = parseInt($('e-val').value, 10) || (tool === 'diff' ? 1 : 2);
      (tool === 'diff' ? E.diffs : E.ratios).push({ cells: [a, b], value: v });
    }
  }
  rebuild();
}
function toggleIn(arr, c) { const i = arr.indexOf(c); if (i >= 0) arr.splice(i, 1); else arr.push(c); return i < 0; }
function paintCell(c, on) {
  if (c < 0) return;
  const key = { even: 'even', odd: 'odd', fort: 'fortress' }[tool];
  const arr = E[key];
  const i = arr.indexOf(c);
  if (on && i < 0) { arr.push(c); if (key === 'even') E.odd = E.odd.filter(x => x !== c); if (key === 'odd') E.even = E.even.filter(x => x !== c); }
  if (!on && i >= 0) arr.splice(i, 1);
}
function eraseAt(h) {
  const c = h.c;
  pushEdit();
  if (c < 0) {
    const side = h.row < 0 ? 'T' : h.row >= EP.H ? 'B' : h.col < 0 ? 'L' : h.col >= EP.W ? 'R' : null;
    const index = side === 'T' || side === 'B' ? h.col + 1 : h.row + 1;
    if (side) E.outside = E.outside.filter(o => !(o.side === side && o.index === index));
    E.littleKillers = E.littleKillers.filter(lk => !(lk.r === h.row && lk.c === h.col));
    rebuild();
    return;
  }
  const W = EP.W;
  E.givens[c] = 0;
  E.cages = E.cages.filter(g => !g.cells.includes(c));
  E.thermos = E.thermos.filter(t => !t.includes(c));
  E.arrows = E.arrows.filter(a => a.circle !== c && !a.path.includes(c));
  E.sums = E.sums.filter(s => !s.cells.includes(c));
  E.lines = E.lines.filter(l => !l.cells.includes(c));
  E.extraRegions = E.extraRegions.filter(r => !r.includes(c));
  E.even = E.even.filter(x => x !== c); E.odd = E.odd.filter(x => x !== c); E.fortress = E.fortress.filter(x => x !== c);
  E.indexing = E.indexing.filter(ix => ix.cell !== c);
  E.magic = E.magic.filter(tl => { const dr = ((c / W) | 0) - ((tl / W) | 0), dc = (c % W) - (tl % W); return !(dr >= 0 && dr < 3 && dc >= 0 && dc < 3); });
  E.quads = E.quads.filter(q => { const dr = ((c / W) | 0) - ((q.cell / W) | 0), dc = (c % W) - (q.cell % W); return !(dr >= 0 && dr < 2 && dc >= 0 && dc < 2); });
  const touches = p => p[0] === c || p[1] === c;
  E.kropkiWhite = E.kropkiWhite.filter(p => !touches(p)); E.kropkiBlack = E.kropkiBlack.filter(p => !touches(p));
  E.xvX = E.xvX.filter(p => !touches(p)); E.xvV = E.xvV.filter(p => !touches(p)); E.greater = E.greater.filter(p => !touches(p));
  E.diffs = E.diffs.filter(o => !touches(o.cells)); E.ratios = E.ratios.filter(o => !touches(o.cells));
  rebuild();
}

function editPointerDown(e, h) {
  e.preventDefault();
  try { $('board').setPointerCapture(e.pointerId); } catch (x) { /* egal */ }
  const t = TOOLS.find(x => x.id === tool);
  kbdNav = false;
  if (tool === 'erase') { eraseAt(h); epaint = { erase: true, last: h.c }; return; }
  if (tool === 'outside') { outsideAt(h); return; }
  if (tool === 'lk') { lkAt(h); return; }
  if (h.c < 0) { if (!e.shiftKey && !e.ctrlKey && !e.metaKey) { esel.clear(); renderEditor(); } return; }
  cursor = h.c;
  if (t.path) { epath = [h.c]; renderEditor(); return; }
  if (t.edge) { const pr = edgePair(h); if (pr) edgeTool(pr[0], pr[1]); return; }
  if (tool === 'quad') { quadAt(h); return; }
  if (tool === 'even' || tool === 'odd' || tool === 'fort') {
    pushEdit();
    const key = { even: 'even', odd: 'odd', fort: 'fortress' }[tool];
    const on = !E[key].includes(h.c);
    paintCell(h.c, on);
    epaint = { on };
    rebuild();
    return;
  }
  if (tool === 'region') {
    if (!singleGrid()) { emsg('Regionen lassen sich nur bei einem einzelnen Gitter umgestalten.', 'err'); return; }
    pushEdit();
    if (!E.regions) E.regions = Array.from(EP.boxOf);
    E.regions[h.c] = +$('e-brush').value;
    epaint = { region: true };
    rebuild();
    return;
  }
  if (tool === 'magic') {
    pushEdit();
    if (!toggleIn(E.magic, h.c)) { /* entfernt */ }
    rebuild();
    return;
  }
  if (tool === 'index') {
    pushEdit();
    const type = $('e-ixtype').value;
    const i = E.indexing.findIndex(ix => ix.cell === h.c);
    if (i >= 0) E.indexing.splice(i, 1); else E.indexing.push({ type, cell: h.c });
    rebuild();
    return;
  }
  // Auswahl (Vorgaben, Käfig, Extra-Region)
  const add = e.shiftKey || e.ctrlKey || e.metaKey || t.apply;
  if (add) { if (esel.has(h.c) && (e.ctrlKey || e.metaKey || t.apply)) { esel.delete(h.c); epaint = { sel: true, removing: true }; } else { esel.add(h.c); epaint = { sel: true }; } }
  else { esel = new Set([h.c]); epaint = { sel: true }; }
  renderEditor();
}
function editPointerMove(e) {
  if (!epath && !epaint) return;
  const h = board.hit(e.clientX, e.clientY);
  if (!h || h.c < 0) return;
  const inner = !(h.fx < 0.18 || h.fx > 0.82 || h.fy < 0.18 || h.fy > 0.82);
  if (epath) {
    if (!inner) return;
    const last = epath[epath.length - 1];
    if (h.c === last) return;
    if (epath.length > 1 && h.c === epath[epath.length - 2]) { epath.pop(); renderEditor(); return; }
    const dr = Math.abs(EP.row(h.c) - EP.row(last)), dc = Math.abs(EP.col(h.c) - EP.col(last));
    if (dr <= 1 && dc <= 1 && !epath.includes(h.c)) { epath.push(h.c); renderEditor(); }
    return;
  }
  if (epaint.erase) { if (h.c !== epaint.last) { epaint.last = h.c; eraseAt(h); } return; }
  if (!inner) return;
  if (epaint.sel) {
    if (epaint.removing ? !esel.has(h.c) : esel.has(h.c)) return;
    if (epaint.removing) esel.delete(h.c); else esel.add(h.c);
    renderEditor();
    return;
  }
  if (epaint.region) {
    const r = +$('e-brush').value;
    if (E.regions[h.c] === r) return;
    E.regions[h.c] = r; rebuild();
    return;
  }
  if (epaint.on != null) { paintCell(h.c, epaint.on); rebuild(); }
}
function editPointerUp() {
  if (epath) {
    const cells = epath;
    epath = null;
    if (cells.length >= 2 || (tool === 'thermo' && cells.length >= 1 && false)) commitPath(cells);
    else renderEditor();
  }
  epaint = null;
}
function commitPath(cells) {
  pushEdit();
  if (tool === 'thermo') E.thermos.push(cells);
  if (tool === 'arrow') E.arrows.push({ circle: cells[0], path: cells.slice(1) });
  if (tool === 'line') E.lines.push({ type: $('e-line').value, cells });
  if (tool === 'sum') {
    const s = parseInt($('e-val').value, 10);
    if (!Number.isFinite(s)) { ehist.pop(); emsg('Bitte zuerst die Summe eingeben.', 'err'); renderEditor(); return; }
    E.sums.push({ sum: s, cells });
  }
  rebuild();
}
function quadAt(h) {
  const r0 = h.row + (h.fy < 0.5 ? -1 : 0), c0 = h.col + (h.fx < 0.5 ? -1 : 0);
  const cells = [EP.cellAt(r0, c0), EP.cellAt(r0, c0 + 1), EP.cellAt(r0 + 1, c0), EP.cellAt(r0 + 1, c0 + 1)];
  if (cells.some(x => x < 0)) return;
  pushEdit();
  const i = E.quads.findIndex(q => q.cell === cells[0]);
  const ds = [...$('e-val').value].map(ch => E.symbols.indexOf(ch.toUpperCase()) + 1).filter(d => d > 0).slice(0, 4);
  if (i >= 0) E.quads.splice(i, 1);
  else if (ds.length) E.quads.push({ cell: cells[0], digits: ds });
  else { ehist.pop(); emsg('Bitte zuerst die Ziffern des Quadrupels eingeben.', 'err'); return; }
  rebuild();
}
function outsideAt(h) {
  if (!singleGrid()) { emsg('Außenhinweise gibt es nur bei einem einzelnen Gitter.', 'err'); return; }
  const W = EP.W, H = EP.H;
  let side = null, index = 0;
  if (h.row < 0 && h.col >= 0 && h.col < W) { side = 'T'; index = h.col + 1; }
  else if (h.row >= H && h.col >= 0 && h.col < W) { side = 'B'; index = h.col + 1; }
  else if (h.col < 0 && h.row >= 0 && h.row < H) { side = 'L'; index = h.row + 1; }
  else if (h.col >= W && h.row >= 0 && h.row < H) { side = 'R'; index = h.row + 1; }
  if (!side) { emsg('Neben das Gitter klicken.', 'err'); return; }
  const type = $('e-otype').value, raw = $('e-val').value.trim();
  pushEdit();
  const i = E.outside.findIndex(o => o.side === side && o.index === index);
  if (i >= 0) E.outside.splice(i, 1);
  if (raw) {
    if (type === 'outside') E.outside.push({ type, side, index, digits: [...raw].map(ch => E.symbols.indexOf(ch.toUpperCase()) + 1).filter(d => d > 0) });
    else if (Number.isFinite(+raw)) E.outside.push({ type, side, index, value: +raw });
  } else if (i < 0) { ehist.pop(); emsg('Bitte zuerst einen Wert eingeben.', 'err'); return; }
  rebuild();
}
function lkAt(h) {
  if (!singleGrid()) { emsg('Little Killer gibt es nur bei einem einzelnen Gitter.', 'err'); return; }
  const dir = $('e-lkdir').value;
  const dr = dir[0] === 'd' ? 1 : -1, dc = dir[1] === 'r' ? 1 : -1;
  const s = parseInt($('e-val').value, 10);
  pushEdit();
  const i = E.littleKillers.findIndex(lk => lk.r === h.row && lk.c === h.col);
  if (i >= 0) { E.littleKillers.splice(i, 1); rebuild(); return; }
  if (!Number.isFinite(s)) { ehist.pop(); emsg('Bitte zuerst die Summe eingeben.', 'err'); return; }
  E.littleKillers.push({ r: h.row, c: h.col, dr, dc, sum: s });
  rebuild();
}
function editDigit(d) {
  const t = TOOLS.find(x => x.id === tool);
  if (t.val) {
    // Bei Werkzeugen mit Wert (Käfigsumme, Quadrupel …) landen getippte Ziffern im Wertfeld
    const inp = $('e-val');
    if (!d) inp.value = inp.value.slice(0, -1);
    return;
  }
  if (tool !== 'given') setTool('given');
  const cells = [...esel].filter(c => EP.active[c]);
  if (!cells.length) return;
  pushEdit();
  const all = cells.every(c => E.givens[c] === d);
  for (const c of cells) E.givens[c] = all ? 0 : d;
  rebuild();
}
function applySelection() {
  if (!editing) return;
  const cells = [...esel].sort((a, b) => a - b);
  if (!cells.length) { emsg('Erst Zellen auswählen.', 'err'); return; }
  if (tool === 'cage') {
    const s = parseInt($('e-val').value, 10);
    if (!Number.isFinite(s)) { emsg('Bitte die Käfigsumme eingeben.', 'err'); $('e-val').focus(); return; }
    pushEdit();
    E.cages.push({ sum: s, cells });
  } else if (tool === 'extra') {
    pushEdit();
    E.extraRegions.push(cells);
  } else return;
  esel = new Set();
  $('e-val').value = '';
  rebuild();
}
function newGrid() {
  const v = $('e-layout').value;
  pushEdit();
  E = SE.normalizeDef(SE.LAYOUTS[v] ? { layout: v } : { size: +v });
  buildFlags(); setTool(tool);
  rebuild();
}
async function editorCheck() {
  let def;
  try { def = SE.exportDef(SE.normalizeDef(SE.exportDef(E))); SE.compile(def); } catch (e) { emsg(e.message, 'err'); return; }
  emsg('Prüfe …');
  busy('Prüfe das Rätsel …', true);
  try {
    const r = await runTask('brute', { def });
    if (r.aborted) { unbusy(); emsg('Zu viele Möglichkeiten – vermutlich noch nicht eindeutig.', 'err'); return; }
    if (r.count === 0) { unbusy(); emsg('Keine Lösung! Irgendeine Angabe widerspricht sich.', 'err'); return; }
    if (r.count > 1) { unbusy(); emsg('Noch mehrere Lösungen – es fehlen Angaben.', 'err'); return; }
    const s = await runTask('solve', { def });
    unbusy();
    emsg(`Eindeutig lösbar ✓ · Schwierigkeit: ${s.rating.name}${s.rating.hardest ? ' (' + s.rating.hardest + ')' : ''}`, 'ok');
  } catch (e) { unbusy(); if (e.message !== 'abgebrochen') emsg(e.message, 'err'); }
}

/* ---------- Start ---------- */
function wire() {
  const svg = $('board');
  svg.addEventListener('pointerdown', onPointerDown);
  svg.addEventListener('pointermove', onPointerMove);
  svg.addEventListener('pointerup', onPointerUp);
  svg.addEventListener('pointercancel', onPointerUp);
  svg.addEventListener('contextmenu', e => e.preventDefault());
  document.addEventListener('keydown', onKey);
  $('modes').addEventListener('click', e => { const b = e.target.closest('.mode'); if (b) setMode(b.dataset.mode); });
  $('pad').addEventListener('click', e => {
    const b = e.target.closest('.key');
    if (!b) return;
    if (b.dataset.act === 'nocolor') {
      const cells = [...sel];
      change(() => { cells.forEach(c => { G.colors[c] = 0; }); });
      return;
    }
    enter(+b.dataset.d);
  });
  $('b-undo').onclick = undo;
  $('b-redo').onclick = redo;
  $('b-clear').onclick = clearCells;
  $('b-hint').onclick = hint;
  $('b-check').onclick = check;
  $('hint').addEventListener('click', onHintClick);
  for (const [id, k] of [['o-same', 'same'], ['o-seen', 'seen'], ['o-conflicts', 'conflicts'], ['o-clean', 'clean'], ['o-auto', 'auto'], ['o-errors', 'errors'], ['o-fog', 'fog']]) {
    $(id).checked = !!opts[k];
    $(id).addEventListener('change', () => { opts[k] = $(id).checked; saveOpts(); render(); });
  }
  let restartArmed = 0;
  $('b-restart').onclick = () => {
    if (Date.now() - restartArmed > 3000) { restartArmed = Date.now(); $('b-restart').textContent = 'Wirklich? Nochmal klicken'; $('b-restart').classList.add('warn'); setTimeout(() => { $('b-restart').textContent = 'Neu beginnen'; $('b-restart').classList.remove('warn'); }, 3000); return; }
    restartArmed = 0;
    $('b-restart').textContent = 'Neu beginnen'; $('b-restart').classList.remove('warn');
    change(() => { G.v.fill(0); G.corner.fill(0); G.center.fill(0); G.colors.fill(0); });
    clock.acc = 0; clock.done = false; clock.running = false; clockRun(true);
    $('bframe').classList.remove('won');
    say('Neu begonnen. „Rückgängig“ holt den alten Stand zurück.');
  };
  $('b-fill').onclick = () => {
    if (schro) { say('Bei Schrödinger-Sudokus gibt es keine automatischen Kandidaten.'); return; }
    const auto = autoCands();
    change(() => { for (let c = 0; c < P.n; c++) if (P.active[c] && !val(c)) { G.center[c] = auto[c]; G.corner[c] = 0; } });
    say('Alle möglichen Kandidaten stehen jetzt als Mittelnotizen in den leeren Feldern.');
  };
  $('b-reveal').onclick = () => {
    if (!SOL) { say('Die Lösung ist noch nicht berechnet.', 'err'); return; }
    change(() => { for (let c = 0; c < P.n; c++) if (P.active[c] && !GV[c]) G.v[c] = SOL[c]; });
  };
  for (const b of document.querySelectorAll('.tab')) b.addEventListener('click', () => setTab(b.dataset.tab));
  $('b-path').onclick = computePath;
  $('b-take').onclick = takePath;
  $('steps').addEventListener('click', e => {
    const li = e.target.closest('li');
    if (!li || !path) return;
    const i = +li.dataset.i;
    if (preview && preview.src === 'path') { preview.idx = i; showPreviewStep(); } else startPreview(path.steps, i, 'path');
  });
  $('pv-prev').onclick = () => stepPreview(-1);
  $('pv-next').onclick = () => stepPreview(1);
  $('pv-close').onclick = stopPreview;
  $('b-lib').onclick = openLib;
  $('lib-close').onclick = closeLib;
  $('lib').addEventListener('click', onLibClick);
  $('lib-q').addEventListener('input', buildLib);
  $('b-new').onclick = () => { if (editing) leaveEditor(false); generate(meta.variant || D.variant || (schro ? 'schroedinger' : 'classic')); };
  $('b-edit').onclick = () => { if (editing) leaveEditor(true); else enterEditor(); };
  $('busy-x').onclick = () => { cancelTasks(); unbusy(); say('Abgebrochen.'); if (P && !SOL) requestSolution(); };
  // Editor
  $('e-tools').addEventListener('click', e => { const b = e.target.closest('.tool'); if (b) setTool(b.dataset.tool); });
  $('e-flags').addEventListener('change', onFlagChange);
  $('e-newgrid').onclick = newGrid;
  $('e-apply').onclick = applySelection;
  $('e-check').onclick = editorCheck;
  $('e-play').onclick = () => leaveEditor(true);
  $('e-play2').onclick = () => leaveEditor(true);
  $('e-ulc').addEventListener('change', () => { board.setUnderlay($('e-ulc').checked ? eunderlay : null); });
  $('e-unmark').onclick = () => { emarks = null; renderEditor(); };
  $('e-export').onclick = () => { $('e-json').value = JSON.stringify(SE.exportDef(E)); };
  $('e-copy').onclick = async () => {
    const text = JSON.stringify(SE.exportDef(E));
    $('e-json').value = text;
    try { await navigator.clipboard.writeText(text); emsg('In die Zwischenablage kopiert.', 'ok'); } catch (e) { $('e-json').select(); emsg('Kopieren nicht erlaubt – der Text ist markiert.', 'err'); }
  };
  $('e-import').onclick = () => {
    let obj;
    const txt = $('e-json').value.trim();
    if (!txt) { emsg('Erst Text einfügen: JSON oder eine Ziffernfolge wie 53..7....', 'err'); return; }
    if (txt.startsWith('{')) { try { obj = JSON.parse(txt); } catch (e) { emsg('Kein gültiges JSON: ' + e.message, 'err'); return; } }
    else obj = { givens: txt.replace(/-{3,}/g, '').replace(/[\s|+,]/g, '').replace(/[-0]/g, '.') };
    if (obj && obj.layout === 'schroedinger') { leaveEditor(false); loadDef(obj, {}); return; }
    try { const nd = SE.normalizeDef(obj); SE.compile(nd); pushEdit(); E = nd; fillLayouts(); buildFlags(); setTool(tool); rebuild(); emsg('Importiert.', 'ok'); } catch (e) { emsg(e.message, 'err'); }
  };
  document.addEventListener('visibilitychange', () => { clockRun(!document.hidden && !editing); if (document.hidden) saveNow(); });
  window.addEventListener('pagehide', saveNow);
  setInterval(() => { if (P && !editing) $('timer').textContent = fmtTime(clockNow()); }, 500);
}

/* ---------- Schnittstelle für Bild-Import und Bot ---------- */
let claudeP = null;
function claudeSample() {
  if (!claudeP) {
    const c = globalThis.claude;
    claudeP = c && typeof c.use === 'function' ? Promise.resolve().then(() => c.use('sample')).catch(() => null) : Promise.resolve(null);
  }
  return claudeP;
}
SE.app = {
  get P() { return P; }, get G() { return G; }, get GV() { return GV; }, get SOL() { return SOL; },
  get solInfo() { return solInfo; }, get schro() { return schro; }, get D() { return D; }, get meta() { return meta; },
  get editing() { return editing; }, get sel() { return sel; }, get done() { return clock.done; }, get preview() { return preview; },
  get opts() { return opts; },
  exported, val, loadDef, runTask, cancelTasks, change, render, say, autoCands, wrongSet, conflicts, variantName,
  startPreview, stopPreview, setTab, busy, unbusy, closeHint, openInEditor, leaveEditor,
  claude: claudeSample,
  flash(hl) { flashHl = hl; render(); },
  showWrong(set) { flashWrong = set; render(); },
  select(cells) { sel = new Set(cells); if (cells.length) cursor = cells[0]; padFocus = null; render(); },
  place(list) { change(() => { for (const o of list) { G.v[o.cell] = o.digit; if (opts.clean) cleanNotes([o.cell], o.digit); } }); },
  clearCells(cells) { change(() => { for (const c of cells) G.v[c] = 0; }); },
};

function boot() {
  board = SE.createBoard($('board'));
  wire();
  const saved = store.get(KEY);
  if (saved && saved.def && loadDef(saved.def, saved.meta || {}, saved)) {
    if (clock.done) { $('bframe').classList.add('won'); say('Dieses Rätsel hast du schon gelöst. Wähle ein neues!', 'ok'); }
    return;
  }
  const first = EXAMPLES.find(e => e.id === 'killer') || EXAMPLES[0];
  if (first) loadExample(first);
  else loadDef({ size: 9, givens: '53..7....6..195....98....6.8...6...34..8.3..17...2...6.6....28....419..5....8..79' });
}

boot();
})();
