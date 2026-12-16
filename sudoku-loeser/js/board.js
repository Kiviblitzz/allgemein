/*
 * Sudoku-Löser · Spielfeld
 * Zeichnet ein Rätsel als SVG: Gitter, alle Varianten-Elemente, Farben, Hervorhebungen,
 * Ziffern und Notizen. Statische Teile werden nur bei einem neuen Rätsel neu gebaut.
 */
(function () {
'use strict';
const SE = globalThis.SudokuEngine;
const S = 64; // Einheiten je Zelle
const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const f = x => Math.round(x * 10) / 10;

const LINE_COLORS = {
  whisper: 'var(--l-whisper)', dutch: 'var(--l-dutch)', renban: 'var(--l-renban)', palindrome: 'var(--l-pal)',
  regionSum: 'var(--l-region)', nabner: 'var(--l-nabner)', zipper: 'var(--l-zipper)', entropic: 'var(--l-entropic)',
  modular: 'var(--l-modular)', ten: 'var(--l-ten)', between: 'var(--l-between)', lockout: 'var(--l-lockout)', parity: 'var(--l-parity)',
};

function createBoard(svg) {
  let p = null, d = null, M = 0.35, W = 9, H = 9;
  const layer = {};
  const X = c => (M + (c % W)) * S, Y = c => (M + ((c / W) | 0)) * S;
  const CX = c => X(c) + S / 2, CY = c => Y(c) + S / 2;
  const rc = c => [(c / W) | 0, c % W];

  function setup() {
    const L = ['bg', 'img', 'col', 'hl', 'under', 'grid', 'over', 'fog', 'dig', 'sel'];
    svg.innerHTML = L.map(k => `<g class="b-${k}"></g>`).join('');
    for (const k of L) layer[k] = svg.querySelector('.b-' + k);
  }

  /** Umriss einer Zellmenge, nach innen versetzt (Käfige, Auswahl). */
  function outline(cells, ins, cls) {
    const set = new Set(cells), out = [];
    const has = (c, dr, dc) => { const [r, k] = rc(c); const r2 = r + dr, k2 = k + dc; return r2 >= 0 && r2 < H && k2 >= 0 && k2 < W && set.has(r2 * W + k2); };
    const end = (along, diag, edge, dir) => (along ? (diag ? edge + dir * ins : edge) : edge - dir * ins);
    for (const c of set) {
      const x0 = X(c), y0 = Y(c), x1 = x0 + S, y1 = y0 + S;
      if (!has(c, -1, 0)) out.push(`M${f(end(has(c, 0, -1), has(c, -1, -1), x0, -1))} ${f(y0 + ins)}H${f(end(has(c, 0, 1), has(c, -1, 1), x1, 1))}`);
      if (!has(c, 1, 0)) out.push(`M${f(end(has(c, 0, -1), has(c, 1, -1), x0, -1))} ${f(y1 - ins)}H${f(end(has(c, 0, 1), has(c, 1, 1), x1, 1))}`);
      if (!has(c, 0, -1)) out.push(`M${f(x0 + ins)} ${f(end(has(c, -1, 0), has(c, -1, -1), y0, -1))}V${f(end(has(c, 1, 0), has(c, 1, -1), y1, 1))}`);
      if (!has(c, 0, 1)) out.push(`M${f(x1 - ins)} ${f(end(has(c, -1, 0), has(c, -1, 1), y0, -1))}V${f(end(has(c, 1, 0), has(c, 1, 1), y1, 1))}`);
    }
    return `<path class="${cls}" d="${out.join('')}"/>`;
  }
  const pts = cells => cells.map(c => `${f(CX(c))},${f(CY(c))}`).join(' ');
  const mid = (a, b) => [(CX(a) + CX(b)) / 2, (CY(a) + CY(b)) / 2];
  const adjacent = (a, b) => { const [r1, c1] = rc(a), [r2, c2] = rc(b); return Math.abs(r1 - r2) + Math.abs(c1 - c2) === 1; };

  function buildStatic() {
    const B = [], U = [], Gd = [], O = [];
    const n = p.n;
    // Zellen
    for (let c = 0; c < n; c++) if (p.active[c]) B.push(`<rect class="cell" x="${X(c)}" y="${Y(c)}" width="${S}" height="${S}"/>`);
    const shade = (c, cls) => B.push(`<rect class="${cls}" x="${X(c)}" y="${Y(c)}" width="${S}" height="${S}"/>`);
    const shadedCells = new Set();
    for (const h of p.houses) if (h.kind === 'window') for (const c of h.cells) shadedCells.add(c);
    for (const c of shadedCells) shade(c, 'shade');
    // Extra-Regionen: jede in eigener Tönung, damit benachbarte Regionen unterscheidbar bleiben
    let xi = 0;
    for (const h of p.houses) if (h.kind === 'extra') { for (const c of h.cells) shade(c, 'xr' + (xi % 4)); xi++; }
    if (p.tenth) for (const c of p.tenth) shade(c, 'shade2');
    for (const tl of d.magic) for (let i = 0; i < 9; i++) shade(tl + ((i / 3) | 0) * W + (i % 3), 'shade2');
    for (const c of d.fortress) shade(c, 'fort');
    for (const ix of d.indexing) shade(ix.cell, 'ixmark');
    // Gerade/Ungerade
    for (const c of d.even) U.push(`<rect class="even" x="${f(X(c) + S * 0.17)}" y="${f(Y(c) + S * 0.17)}" width="${f(S * 0.66)}" height="${f(S * 0.66)}" rx="3"/>`);
    for (const c of d.odd) U.push(`<circle class="odd" cx="${CX(c)}" cy="${CY(c)}" r="${f(S * 0.34)}"/>`);
    // Diagonalen (X und Argyle)
    for (const h of p.houses) if (h.kind === 'diag' || h.kind === 'argyle') {
      const a = h.cells[0], b = h.cells[h.cells.length - 1];
      const dx = Math.sign(CX(b) - CX(a)), dy = Math.sign(CY(b) - CY(a));
      U.push(`<line class="diag" x1="${CX(a) - dx * S / 2}" y1="${CY(a) - dy * S / 2}" x2="${CX(b) + dx * S / 2}" y2="${CY(b) + dy * S / 2}"/>`);
    }
    // Thermometer
    for (const t of d.thermos) {
      U.push(`<circle class="thermo-b" cx="${CX(t[0])}" cy="${CY(t[0])}" r="${f(S * 0.36)}"/>`);
      if (t.length > 1) U.push(`<polyline class="thermo" points="${pts(t)}" style="stroke-width:${f(S * 0.24)}"/>`);
    }
    // Linien
    for (const l of d.lines) {
      const col = LINE_COLORS[l.type] || 'var(--ink2)';
      const w = l.type === 'palindrome' || l.type === 'between' || l.type === 'lockout' ? 0.14 : 0.18;
      U.push(`<polyline class="vline" points="${pts(l.cells)}" style="stroke:${col};stroke-width:${f(S * w)}"/>`);
      if (l.type === 'between') for (const c of [l.cells[0], l.cells[l.cells.length - 1]]) U.push(`<circle class="endc" cx="${CX(c)}" cy="${CY(c)}" r="${f(S * 0.38)}"/>`);
      if (l.type === 'lockout') for (const c of [l.cells[0], l.cells[l.cells.length - 1]]) {
        const r = S * 0.4;
        U.push(`<polygon class="endc" points="${CX(c)},${f(CY(c) - r)} ${f(CX(c) + r)},${CY(c)} ${CX(c)},${f(CY(c) + r)} ${f(CX(c) - r)},${CY(c)}"/>`);
      }
    }
    // Summenlinien
    for (const s of d.sums) {
      U.push(`<polyline class="vline" points="${pts(s.cells)}" style="stroke:var(--l-sum);stroke-width:${f(S * 0.1)}"/>`);
      O.push(label(X(s.cells[0]) + 3, Y(s.cells[0]) + 3, String(s.sum)));
    }
    // Pfeile
    for (const a of d.arrows) {
      U.push(`<circle class="arrow-c" cx="${CX(a.circle)}" cy="${CY(a.circle)}" r="${f(S * 0.38)}"/>`);
      if (!a.path.length) continue;
      const cells = [a.circle, ...a.path];
      const [x0, y0] = [CX(cells[0]), CY(cells[0])], [x1, y1] = [CX(cells[1]), CY(cells[1])];
      const len = Math.hypot(x1 - x0, y1 - y0) || 1;
      const sx = x0 + (x1 - x0) / len * S * 0.38, sy = y0 + (y1 - y0) / len * S * 0.38;
      const last = cells[cells.length - 1], prev = cells[cells.length - 2];
      const ex = CX(last), ey = CY(last), ux = (ex - CX(prev)), uy = (ey - CY(prev)), ul = Math.hypot(ux, uy) || 1;
      const hx = ux / ul, hy = uy / ul, k = S * 0.18;
      U.push(`<polyline class="arrow" points="${f(sx)},${f(sy)} ${pts(a.path)}"/>`);
      U.push(`<polyline class="arrow" points="${f(ex - hx * k - hy * k)},${f(ey - hy * k + hx * k)} ${f(ex)},${f(ey)} ${f(ex - hx * k + hy * k)},${f(ey - hy * k - hx * k)}"/>`);
    }
    // Gitterlinien: dünn innen, dick an Block-/Regionsgrenzen und am Rand
    const thin = [], thick = [];
    const act = c => c >= 0 && p.active[c];
    for (let c = 0; c < n; c++) {
      if (!p.active[c]) continue;
      const [r, k] = rc(c);
      const right = k + 1 < W ? c + 1 : -1, down = r + 1 < H ? c + W : -1, left = k > 0 ? c - 1 : -1, up = r > 0 ? c - W : -1;
      const x0 = X(c), y0 = Y(c);
      if (act(right)) (p.boxOf[right] !== p.boxOf[c] ? thick : thin).push(`M${x0 + S} ${y0}v${S}`);
      else thick.push(`M${x0 + S} ${y0}v${S}`);
      if (act(down)) (p.boxOf[down] !== p.boxOf[c] ? thick : thin).push(`M${x0} ${y0 + S}h${S}`);
      else thick.push(`M${x0} ${y0 + S}h${S}`);
      if (!act(left)) thick.push(`M${x0} ${y0}v${S}`);
      if (!act(up)) thick.push(`M${x0} ${y0}h${S}`);
    }
    Gd.push(`<path class="thin" d="${thin.join('')}"/><path class="thick" d="${thick.join('')}"/>`);
    // Käfige
    for (const cg of d.cages) {
      O.push(outline(cg.cells, S * 0.07, 'cage'));
      const a = Math.min(...cg.cells);
      O.push(label(X(a) + 2, Y(a) + 2, String(cg.sum)));
    }
    // Markierungen zwischen Zellen
    const dot = (a, b, cls) => { if (!adjacent(a, b)) return; const [x, y] = mid(a, b); O.push(`<circle class="${cls}" cx="${f(x)}" cy="${f(y)}" r="${f(S * 0.11)}"/>`); };
    for (const [a, b] of d.kropkiWhite) dot(a, b, 'dot-w');
    for (const [a, b] of d.kropkiBlack) dot(a, b, 'dot-b');
    const badge = (a, b, t) => {
      if (!adjacent(a, b)) return;
      const [x, y] = mid(a, b), r = S * 0.16;
      O.push(`<circle class="badge" cx="${f(x)}" cy="${f(y)}" r="${f(r)}"/><text class="badge-t" x="${f(x)}" y="${f(y + 1)}">${esc(t)}</text>`);
    };
    for (const o of d.diffs) badge(o.cells[0], o.cells[1], o.value);
    for (const o of d.ratios) badge(o.cells[0], o.cells[1], o.value);
    for (const [list, ch] of [[d.xvX, 'X'], [d.xvV, 'V']]) for (const [a, b] of list) {
      if (!adjacent(a, b)) continue;
      const [x, y] = mid(a, b);
      O.push(`<rect class="xv-bg" x="${f(x - S * 0.13)}" y="${f(y - S * 0.15)}" width="${f(S * 0.26)}" height="${f(S * 0.3)}" rx="3"/><text class="xv" x="${f(x)}" y="${f(y + 1)}">${ch}</text>`);
    }
    for (const [big, small] of d.greater) {
      if (!adjacent(big, small)) continue;
      const [x, y] = mid(big, small);
      const ux = Math.sign(CX(small) - CX(big)), uy = Math.sign(CY(small) - CY(big)), vx = -uy, vy = ux, a = S * 0.08, b = S * 0.12;
      O.push(`<polyline class="gt" points="${f(x - ux * a + vx * b)},${f(y - uy * a + vy * b)} ${f(x + ux * a)},${f(y + uy * a)} ${f(x - ux * a - vx * b)},${f(y - uy * a - vy * b)}"/>`);
    }
    for (const q of d.quads) {
      const x = X(q.cell) + S, y = Y(q.cell) + S, r = S * 0.24;
      O.push(`<circle class="quad" cx="${x}" cy="${y}" r="${f(r)}"/>`);
      const ds = q.digits.map(v => p.sym(v));
      const pos = ds.length === 1 ? [[0, 0]] : ds.length === 2 ? [[-0.4, 0], [0.4, 0]] : [[-0.4, -0.42], [0.4, -0.42], [-0.4, 0.42], [0.4, 0.42]];
      ds.forEach((t, i) => O.push(`<text class="quad-t" x="${f(x + pos[i][0] * r)}" y="${f(y + pos[i][1] * r + 1)}">${esc(t)}</text>`));
    }
    // Außenhinweise
    for (const o of d.outside) {
      const k = o.index - 1;
      let x, y;
      if (o.side === 'T') { x = (M + k + 0.5) * S; y = (M - 0.5) * S; }
      if (o.side === 'B') { x = (M + k + 0.5) * S; y = (M + H + 0.5) * S; }
      if (o.side === 'L') { x = (M - 0.5) * S; y = (M + k + 0.5) * S; }
      if (o.side === 'R') { x = (M + W + 0.5) * S; y = (M + k + 0.5) * S; }
      const t = o.type === 'outside' ? o.digits.map(v => p.sym(v)).join('') : String(o.value);
      O.push(`<text class="outside${t.length > 2 ? ' small' : ''}${o.type === 'skyscraper' ? ' sky' : ''}" x="${f(x)}" y="${f(y + 1)}">${esc(t)}</text>`);
    }
    for (const lk of d.littleKillers) {
      const x = (M + lk.c + 0.5) * S, y = (M + lk.r + 0.5) * S;
      O.push(`<text class="lk" x="${f(x - lk.dc * S * 0.08)}" y="${f(y - lk.dr * S * 0.08 + 1)}">${esc(lk.sum)}</text>`);
      const ax = x + lk.dc * S * 0.3, ay = y + lk.dr * S * 0.3, k = S * 0.08;
      O.push(`<polyline class="lk-a" points="${f(ax - lk.dc * k)},${f(ay)} ${f(ax)},${f(ay)} ${f(ax)},${f(ay - lk.dr * k)}"/>`);
    }
    // Rand-Beschriftung der Gitter mehrerer Rätsel
    if (d.layout === 'cube') for (let z = 0; z < 3; z++) O.push(`<text class="glabel" x="${(M + 3 * z + 1.5) * S}" y="${(M + 3 * z) * S - 8}">Schicht ${z + 1}</text>`);
    layer.bg.innerHTML = B.join('');
    layer.under.innerHTML = U.join('');
    layer.grid.innerHTML = Gd.join('');
    layer.over.innerHTML = O.join('');
  }
  function label(x, y, t) {
    const w = t.length * S * 0.13 + 4;
    return `<rect class="lbl-bg" x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(S * 0.24)}"/><text class="lbl" x="${f(x + 2)}" y="${f(y + S * 0.2)}">${esc(t)}</text>`;
  }

  function setPuzzle(puzzle, o = {}) {
    p = puzzle; d = p.def; W = p.W; H = p.H;
    const outer = d.outside.length || d.littleKillers.length || o.wide;
    M = outer ? 1 : d.layout === 'cube' ? 0.6 : 0.3;
    const vw = (W + 2 * M) * S, vh = (H + 2 * M) * S;
    svg.setAttribute('viewBox', `0 0 ${vw} ${vh}`);
    svg.style.setProperty('--ar', `${vw} / ${vh}`);
    setup();
    buildStatic();
    drawUnderlay();
  }

  /* ---------- Bildvorlage (Bild-Import) ---------- */
  let ul = null;
  function drawUnderlay() {
    if (!layer.img) return;
    layer.img.innerHTML = ul && p ? `<image href="${esc(ul)}" x="${X(0)}" y="${Y(0)}" width="${W * S}" height="${H * S}" preserveAspectRatio="none" class="ulimg"/>` : '';
  }
  function setUnderlay(url) { ul = url || null; drawUnderlay(); }

  /* ---------- dynamische Teile ---------- */
  const COLORS = 9;
  function wedge(c, i, k) {
    const cx = CX(c), cy = CY(c), h = S / 2;
    const a0 = -Math.PI * 3 / 4 + (i / k) * Math.PI * 2, a1 = -Math.PI * 3 / 4 + ((i + 1) / k) * Math.PI * 2;
    const per = a => { const co = Math.cos(a), si = Math.sin(a), t = h / Math.max(Math.abs(co), Math.abs(si)); return [cx + co * t, cy + si * t]; };
    const P = [[cx, cy], per(a0)];
    for (let q = -3; q < 8; q += 2) { const a = q * Math.PI / 4; if (a > a0 && a < a1) P.push(per(a)); }
    P.push(per(a1));
    return P.map(([x, y]) => `${f(x)},${f(y)}`).join(' ');
  }

  /**
   * v: { value(c) → Ziffer oder Maske, given(c), corner, center, colors, auto, sel, cursor,
   *      same, seen, conflicts, wrong, hl, fog (Set sichtbarer Zellen oder null), schro, preview, pathPreview }
   */
  function render(v) {
    if (!p) return;
    const n = p.n;
    // Farben
    const C = [];
    for (let c = 0; c < n; c++) {
      const m = v.colors ? v.colors[c] : 0;
      if (!m || !p.active[c]) continue;
      const list = [];
      for (let i = 0; i < COLORS; i++) if (m & (1 << i)) list.push(i);
      if (list.length === 1) C.push(`<rect class="uc" style="fill:var(--c${list[0] + 1})" x="${X(c)}" y="${Y(c)}" width="${S}" height="${S}"/>`);
      else list.forEach((ci, i) => C.push(`<polygon class="uc" style="fill:var(--c${ci + 1})" points="${wedge(c, i, list.length)}"/>`));
    }
    layer.col.innerHTML = C.join('');
    // Hervorhebungen
    const Hh = [];
    const tint = (c, cls) => Hh.push(`<rect class="${cls}" x="${X(c)}" y="${Y(c)}" width="${S}" height="${S}"/>`);
    if (v.seen) for (const c of v.seen) tint(c, 'h-seen');
    if (v.same) for (const c of v.same) tint(c, 'h-same');
    const hl = v.hl || {};
    for (const hid of hl.houses || []) for (const c of p.houses[hid].cells) tint(c, 'h-house');
    for (const ci of hl.cages || []) if (p.cages[ci]) for (const c of p.cages[ci].cells) tint(c, 'h-house');
    for (const o of hl.cells || []) tint(o.c, 'h-' + o.cls);
    if (v.conflicts) for (const c of v.conflicts) tint(c, 'h-conf');
    if (v.sel) for (const c of v.sel) tint(c, 'h-sel');
    layer.hl.innerHTML = Hh.join('');
    // Nebel
    const F = [];
    if (v.fog) for (let c = 0; c < n; c++) if (p.active[c] && !v.fog.has(c)) F.push(`<rect class="fog" x="${X(c) - 0.5}" y="${Y(c) - 0.5}" width="${S + 1}" height="${S + 1}"/>`);
    layer.fog.innerHTML = F.join('');
    // Ziffern und Notizen
    const Dg = [];
    const candHl = new Map();
    for (const o of hl.cands || []) candHl.set(o.c * 32 + o.d, o.cls);
    const N = p.N, cols = N <= 4 ? 2 : N <= 9 ? 3 : 4, rows = Math.ceil(N / cols);
    const gridPos = (c, dd) => {
      const i = dd - 1, gx = i % cols, gy = (i / cols) | 0;
      return [X(c) + S * (0.5 + (gx - (cols - 1) / 2) * (0.82 / cols)), Y(c) + S * (0.5 + (gy - (rows - 1) / 2) * (0.82 / rows))];
    };
    const focusDigit = v.focusDigit ?? 0;
    for (let c = 0; c < n; c++) {
      if (!p.active[c]) continue;
      if (v.fog && !v.fog.has(c) && !v.given(c)) {
        const val = v.value(c);
        if (!val) continue;
      }
      const val = v.value(c);
      if (val) {
        const giv = v.given(c);
        let cls = giv ? 'dg given' : 'dg user';
        if (v.wrong && v.wrong.has(c)) cls += ' wrong';
        if (v.conflicts && v.conflicts.has(c)) cls += ' bad';
        if (v.schro) {
          const ds = SE.schroedinger.digits(val);
          if (ds.length === 1) Dg.push(`<text class="${cls}" x="${CX(c)}" y="${CY(c) + 2}">${ds[0]}</text>`);
          else Dg.push(`<text class="${cls} two" x="${CX(c)}" y="${CY(c) + 2}">${ds.join('')}</text>`);
        } else Dg.push(`<text class="${cls}" x="${CX(c)}" y="${CY(c) + 2}">${esc(p.sym(val))}</text>`);
        continue;
      }
      // automatische Kandidaten / Vorschau (Raster) oder eigene Notizen (Ecke/Mitte)
      const gm = v.auto ? v.auto[c] : 0;
      if (gm) {
        for (let dd = 1; dd <= N; dd++) {
          if (!(gm & (1 << (dd - 1)))) continue;
          const [x, y] = gridPos(c, dd);
          const h = candHl.get(c * 32 + dd);
          if (h) Dg.push(`<circle class="ch-${h}" cx="${f(x)}" cy="${f(y)}" r="${f(S * 0.125)}"/>`);
          Dg.push(`<text class="cand${h === 'elim' ? ' elim' : h ? ' strong' : ''}${dd === focusDigit ? ' fd' : ''}" x="${f(x)}" y="${f(y + 1)}">${esc(p.sym(dd))}</text>`);
        }
        continue;
      }
      const cm = v.corner ? v.corner[c] : 0, mm = v.center ? v.center[c] : 0;
      if (cm) {
        const P = [[0.2, 0.2], [0.8, 0.2], [0.2, 0.8], [0.8, 0.8], [0.5, 0.2], [0.5, 0.8], [0.2, 0.5], [0.8, 0.5], [0.5, 0.5]];
        const ds = v.schro ? SE.schroedinger.digits(cm) : SE.digitsOf(cm);
        ds.forEach((dd, i) => {
          const [px, py] = P[Math.min(i, 8)];
          Dg.push(`<text class="corner${dd === focusDigit ? ' fd' : ''}" x="${f(X(c) + px * S)}" y="${f(Y(c) + py * S + 1)}">${esc(v.schro ? dd : p.sym(dd))}</text>`);
        });
      }
      if (mm) {
        const ds = v.schro ? SE.schroedinger.digits(mm).join('') : SE.digitsOf(mm).map(p.sym).join('');
        const size = ds.length <= 4 ? 0.26 : ds.length <= 6 ? 0.2 : 0.16;
        Dg.push(`<text class="center${focusDigit && ds.includes(v.schro ? String(focusDigit) : p.sym(focusDigit)) ? ' fd' : ''}" style="font-size:${f(S * size)}px" x="${CX(c)}" y="${CY(c) + 1}">${esc(ds)}</text>`);
      }
    }
    for (const l of hl.links || []) {
      const [x1, y1] = gridPos(l.c1, l.d1), [x2, y2] = gridPos(l.c2, l.d2);
      const len = Math.hypot(x2 - x1, y2 - y1) || 1, r = S * 0.125, ux = (x2 - x1) / len, uy = (y2 - y1) / len;
      Dg.push(`<line class="link${l.strong ? '' : ' weak'}" x1="${f(x1 + ux * r)}" y1="${f(y1 + uy * r)}" x2="${f(x2 - ux * r)}" y2="${f(y2 - uy * r)}"/>`);
    }
    layer.dig.innerHTML = Dg.join('');
    // Auswahl-Umriss und Bearbeitungs-Vorschau
    const Sl = [];
    if (v.sel && v.sel.size) Sl.push(outline([...v.sel], S * 0.05, 'sel-o'));
    if (v.pathPreview && v.pathPreview.length) {
      Sl.push(`<polyline class="pathp" points="${pts(v.pathPreview)}"/>`);
      Sl.push(`<circle class="pathp-s" cx="${CX(v.pathPreview[0])}" cy="${CY(v.pathPreview[0])}" r="${f(S * 0.12)}"/>`);
    }
    if (v.regionNums) for (let c = 0; c < n; c++) if (p.active[c] && v.regionNums[c] >= 0) Sl.push(`<text class="rnum" x="${X(c) + S - 6}" y="${Y(c) + S - 7}">${v.regionNums[c] + 1}</text>`);
    if (v.cursor >= 0 && v.showCursor) Sl.push(`<rect class="cursor" x="${X(v.cursor) + 3}" y="${Y(v.cursor) + 3}" width="${S - 6}" height="${S - 6}" rx="4"/>`);
    layer.sel.innerHTML = Sl.join('');
  }

  /** Bildschirmposition → Zelle (auch außerhalb des Gitters, für Außenhinweise). */
  function hit(clientX, clientY) {
    if (!p) return null;
    const pt = svg.createSVGPoint();
    pt.x = clientX; pt.y = clientY;
    const ctm = svg.getScreenCTM();
    if (!ctm) return null;
    const q = pt.matrixTransform(ctm.inverse());
    const gx = q.x / S - M, gy = q.y / S - M;
    const col = Math.floor(gx), row = Math.floor(gy);
    const inside = col >= 0 && row >= 0 && col < W && row < H;
    const c = inside ? row * W + col : -1;
    return { c: c >= 0 && p.active[c] ? c : -1, row, col, fx: gx - col, fy: gy - row, inside };
  }

  return { setPuzzle, setUnderlay, render, hit, get puzzle() { return p; }, S };
}

SE.createBoard = createBoard;
})();
