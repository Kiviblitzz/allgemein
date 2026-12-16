/*
 * Sudoku-Werkstatt · Bilderkennung
 * Findet ein Sudoku-Gitter in einem Foto oder Bildschirmfoto, entzerrt es und liest die Ziffern.
 * Alles läuft im Browser: adaptive Schwelle, Zusammenhangskomponenten, perspektivische Entzerrung
 * und ein Vorlagenvergleich mit Ziffern, die aus den Systemschriften gezeichnet werden. Ein zweiter
 * Durchgang lernt die Schrift des Bildes aus den sicher erkannten Ziffern.
 */
(function () {
'use strict';
const SE = (globalThis.SudokuEngine = globalThis.SudokuEngine || {});

const WARP = 576;                 // Kantenlänge des entzerrten Gitters (teilbar durch 4, 6, 8, 9, 12, 16)
const FEAT = 20;                  // Merkmalsraster je Ziffer
const SIZES = [4, 6, 8, 9, 12, 16];
const SYMBOLS = '123456789ABCDEFG';
const FONTS = ['Arial', 'Helvetica', 'Verdana', 'Tahoma', 'Trebuchet MS', 'Segoe UI', 'Roboto', 'Open Sans', 'DejaVu Sans',
  'Liberation Sans', 'Figtree', 'Times New Roman', 'Georgia', 'DejaVu Serif', 'Courier New', 'sans-serif', 'serif', 'monospace'];

/* ---------- Bild laden ---------- */
async function load(blob, maxSide = 1100) {
  let src, w, h;
  try {
    src = await createImageBitmap(blob);
    w = src.width; h = src.height;
  } catch (e) {
    src = await new Promise((res, rej) => {
      const im = new Image(), u = URL.createObjectURL(blob);
      im.onload = () => { URL.revokeObjectURL(u); res(im); };
      im.onerror = () => { URL.revokeObjectURL(u); rej(new Error('Das Bild ließ sich nicht öffnen.')); };
      im.src = u;
    });
    w = src.naturalWidth; h = src.naturalHeight;
  }
  if (!w || !h) throw new Error('Das Bild ist leer.');
  const k = Math.min(1, maxSide / Math.max(w, h));
  const cw = Math.max(1, Math.round(w * k)), ch = Math.max(1, Math.round(h * k));
  const canvas = document.createElement('canvas');
  canvas.width = cw; canvas.height = ch;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#fff'; g.fillRect(0, 0, cw, ch);   // transparente Bilder auf Weiß
  g.drawImage(src, 0, 0, cw, ch);
  if (src.close) src.close();
  const rgba = g.getImageData(0, 0, cw, ch).data;
  const gray = new Float32Array(cw * ch);
  const hist = new Uint32Array(256);
  for (let i = 0, j = 0; i < gray.length; i++, j += 4) {
    const v = 0.299 * rgba[j] + 0.587 * rgba[j + 1] + 0.114 * rgba[j + 2];
    gray[i] = v; hist[v | 0]++;
  }
  // Heller Grund mit dunkler Schrift ist der Normalfall; dunkle Bildschirmfotos werden umgekehrt.
  const pct = q => { let acc = 0; const lim = gray.length * q; for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= lim) return v; } return 255; };
  const lo = pct(0.01), hi = pct(0.99), med = pct(0.5);
  const dark = hi - lo > 30 && med < (lo + hi) / 2;
  if (dark) for (let i = 0; i < gray.length; i++) gray[i] = 255 - gray[i];
  return { canvas, w: cw, h: ch, gray, rgba, dark };
}

/* ---------- Grundbausteine ---------- */
function adaptive(gray, w, h, r, C) {
  const W1 = w + 1;
  const ii = new Float64Array(W1 * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) { row += gray[y * w + x]; ii[(y + 1) * W1 + x + 1] = ii[y * W1 + x + 1] + row; }
  }
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
      const s = ii[y1 * W1 + x1] - ii[y0 * W1 + x1] - ii[y1 * W1 + x0] + ii[y0 * W1 + x0];
      out[y * w + x] = gray[y * w + x] < s / ((x1 - x0) * (y1 - y0)) - C ? 1 : 0;
    }
  }
  return out;
}

/** Weichzeichnen mit [1 2 1] in beide Richtungen – dämpft Bildrauschen. */
function blur(gray, w, h) {
  const t = new Float32Array(w * h), o = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    t[i] = (gray[i - (x > 0 ? 1 : 0)] + 2 * gray[i] + gray[i + (x < w - 1 ? 1 : 0)]) / 4;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    o[i] = (t[i - (y > 0 ? w : 0)] + 2 * t[i] + t[i + (y < h - 1 ? w : 0)]) / 4;
  }
  return o;
}

function dilate(bin, w, h) {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!bin[y * w + x]) continue;
    for (let dy = -1; dy <= 1; dy++) {
      const yy = y + dy;
      if (yy < 0 || yy >= h) continue;
      for (let dx = -1; dx <= 1; dx++) { const xx = x + dx; if (xx >= 0 && xx < w) out[yy * w + xx] = 1; }
    }
  }
  return out;
}

/** Zusammenhangskomponenten (8er-Nachbarschaft) mit Größe und Umriss. */
function components(bin, w, h) {
  const lab = new Int32Array(w * h), stack = new Int32Array(w * h), comps = [];
  let id = 0;
  for (let i = 0; i < bin.length; i++) {
    if (!bin[i] || lab[i]) continue;
    id++;
    let sp = 0, n = 0, x0 = w, y0 = h, x1 = 0, y1 = 0;
    stack[sp++] = i; lab[i] = id;
    while (sp) {
      const p = stack[--sp], x = p % w, y = (p / w) | 0;
      n++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          const q = yy * w + xx;
          if (bin[q] && !lab[q]) { lab[q] = id; stack[sp++] = q; }
        }
      }
    }
    comps.push({ id, n, x0, y0, x1, y1, w: x1 - x0 + 1, h: y1 - y0 + 1 });
  }
  return { lab, comps };
}

/* ---------- Perspektive ---------- */
function solve8(A, b) {
  const n = b.length, M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    [M[col], M[piv]] = [M[piv], M[col]];
    if (Math.abs(M[col][col]) < 1e-12) throw new Error('Die Ecken liegen auf einer Linie.');
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = M[r][col] / M[col][col];
      for (let k = col; k <= n; k++) M[r][k] -= f * M[col][k];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}
/** Homographie, die Zielpunkte (Quadrat) auf Bildpunkte abbildet. */
function homography(src, dst) {
  const A = [], b = [];
  for (let i = 0; i < 4; i++) {
    const [u, v] = dst[i], [x, y] = src[i];
    A.push([u, v, 1, 0, 0, 0, -u * x, -v * x]); b.push(x);
    A.push([0, 0, 0, u, v, 1, -u * y, -v * y]); b.push(y);
  }
  return [...solve8(A, b), 1];
}
function warpGray(img, corners, S) {
  const Hm = homography(corners, [[0, 0], [S, 0], [S, S], [0, S]]);
  const out = new Float32Array(S * S), { w, h, gray } = img;
  for (let v = 0; v < S; v++) for (let u = 0; u < S; u++) {
    const uu = u + 0.5, vv = v + 0.5;
    const den = Hm[6] * uu + Hm[7] * vv + 1;
    const x = (Hm[0] * uu + Hm[1] * vv + Hm[2]) / den - 0.5, y = (Hm[3] * uu + Hm[4] * vv + Hm[5]) / den - 0.5;
    const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
    const at = (xx, yy) => gray[Math.min(h - 1, Math.max(0, yy)) * w + Math.min(w - 1, Math.max(0, xx))];
    out[v * S + u] = (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy;
  }
  return out;
}
/** Entzerrtes Farbbild (für die Vorlage im Editor und für Claude). */
function warpCanvas(img, corners, S) {
  const Hm = homography(corners, [[0, 0], [S, 0], [S, S], [0, S]]);
  const cv = document.createElement('canvas');
  cv.width = S; cv.height = S;
  const g = cv.getContext('2d');
  const id = g.createImageData(S, S), o = id.data, { w, h, rgba } = img;
  for (let v = 0; v < S; v++) for (let u = 0; u < S; u++) {
    const uu = u + 0.5, vv = v + 0.5;
    const den = Hm[6] * uu + Hm[7] * vv + 1;
    const x = Math.round((Hm[0] * uu + Hm[1] * vv + Hm[2]) / den - 0.5), y = Math.round((Hm[3] * uu + Hm[4] * vv + Hm[5]) / den - 0.5);
    const j = (v * S + u) * 4;
    if (x < 0 || y < 0 || x >= w || y >= h) { o[j] = o[j + 1] = o[j + 2] = 255; o[j + 3] = 255; continue; }
    const k = (y * w + x) * 4;
    o[j] = rgba[k]; o[j + 1] = rgba[k + 1]; o[j + 2] = rgba[k + 2]; o[j + 3] = 255;
  }
  g.putImageData(id, 0, 0);
  return cv;
}

/* ---------- Gittergröße ---------- */
function lineScores(bin, S) {
  const col = new Float32Array(S), row = new Float32Array(S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if (bin[y * S + x]) { col[x]++; row[y]++; }
  for (let i = 0; i < S; i++) { col[i] /= S; row[i] /= S; }
  const peak = (pr, x, rad) => { let m = 0; for (let k = -rad; k <= rad; k++) { const i = Math.round(x) + k; if (i >= 0 && i < S) m = Math.max(m, pr[i]); } return m; };
  const mean = (pr, x, rad) => { let s = 0, n = 0; for (let k = -rad; k <= rad; k++) { const i = Math.round(x) + k; if (i >= 0 && i < S) { s += pr[i]; n++; } } return n ? s / n : 0; };
  const rad = Math.max(2, Math.round(S / 190));
  const scores = {};
  for (const N of SIZES) {
    let on = 0, off = 0;
    for (let k = 1; k < N; k++) on += peak(col, k * S / N, rad) + peak(row, k * S / N, rad);
    for (let k = 0; k < N; k++) off += mean(col, (k + 0.5) * S / N, rad) + mean(row, (k + 0.5) * S / N, rad);
    scores[N] = on / (2 * (N - 1)) - off / (2 * N);
  }
  return scores;
}
function pickSize(scores) {
  const max = Math.max(...Object.values(scores));
  let best = 9;
  for (const N of SIZES) if (scores[N] >= 0.82 * max) best = N;
  return { N: best, quality: max };
}

/* ---------- Gitter finden ---------- */
function cornersOf(lab, id, c, w) {
  let tl, tr, br, bl, sMin = Infinity, sMax = -Infinity, dMin = Infinity, dMax = -Infinity;
  for (let y = c.y0; y <= c.y1; y++) for (let x = c.x0; x <= c.x1; x++) {
    if (lab[y * w + x] !== id) continue;
    const s = x + y, d = x - y;
    if (s < sMin) { sMin = s; tl = [x, y]; }
    if (s > sMax) { sMax = s; br = [x + 1, y + 1]; }
    if (d > dMax) { dMax = d; tr = [x + 1, y]; }
    if (d < dMin) { dMin = d; bl = [x, y + 1]; }
  }
  return [tl, tr, br, bl];
}
const quadArea = q => Math.abs(q.reduce((a, p, i) => { const n = q[(i + 1) % 4]; return a + p[0] * n[1] - n[0] * p[1]; }, 0)) / 2;

function findGrid(img) {
  const { w, h } = img, gray = blur(img.gray, w, h);
  const bin = dilate(adaptive(gray, w, h, Math.max(6, Math.round(Math.min(w, h) / 32)), 9), w, h);
  const { lab, comps } = components(bin, w, h);
  const cands = comps.filter(c => c.w >= w * 0.2 && c.h >= h * 0.2 && c.w / c.h < 2.2 && c.h / c.w < 2.2 && c.n / (c.w * c.h) < 0.55)
    .sort((a, b) => b.w * b.h - a.w * a.h).slice(0, 4);
  let best = null;
  for (const c of cands) {
    const q = cornersOf(lab, c.id, c, w);
    if (q.some(p => !p) || quadArea(q) < w * h * 0.04) continue;
    let score = 0;
    try {
      const S = 288, wg = blur(warpGray(img, q, S), S, S);
      score = pickSize(lineScores(adaptive(wg, S, S, 10, 8), S)).quality;
    } catch (e) { continue; }
    const area = quadArea(q) / (w * h);
    const total = score + area * 0.05;
    if (!best || total > best.total) best = { corners: q, total, score };
  }
  if (best && best.score > 0.12) return { corners: best.corners, found: true };
  const ix = w * 0.03, iy = h * 0.03;
  return { corners: [[ix, iy], [w - ix, iy], [w - ix, h - iy], [ix, h - iy]], found: false };
}

/* ---------- Merkmale ---------- */
function featureFromMask(mask, mw, mh) {
  const f = new Float32Array(FEAT * FEAT);
  const box = FEAT - 4, scale = box / Math.max(mw, mh);
  const ox = (FEAT - mw * scale) / 2, oy = (FEAT - mh * scale) / 2;
  for (let ty = 0; ty < FEAT; ty++) for (let tx = 0; tx < FEAT; tx++) {
    let hit = 0;
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      const sx = Math.floor((tx + (i + 0.5) / 3 - ox) / scale), sy = Math.floor((ty + (j + 0.5) / 3 - oy) / scale);
      if (sx >= 0 && sy >= 0 && sx < mw && sy < mh && mask[sy * mw + sx]) hit++;
    }
    f[ty * FEAT + tx] = hit / 9;
  }
  // leicht weichzeichnen, damit kleine Verschiebungen nicht zählen
  const g = new Float32Array(FEAT * FEAT);
  for (let y = 0; y < FEAT; y++) for (let x = 0; x < FEAT; x++) {
    let s = 0, n = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx >= 0 && yy >= 0 && xx < FEAT && yy < FEAT) { s += f[yy * FEAT + xx] * (dx || dy ? 1 : 2); n += dx || dy ? 1 : 2; }
    }
    g[y * FEAT + x] = s / n;
  }
  return unit(g);
}
function unit(v) {
  let m = 0;
  for (const x of v) m += x;
  m /= v.length;
  let n = 0;
  for (let i = 0; i < v.length; i++) { v[i] -= m; n += v[i] * v[i]; }
  n = Math.sqrt(n) || 1;
  for (let i = 0; i < v.length; i++) v[i] /= n;
  return v;
}
const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

let TPL = null;
function templates() {
  if (TPL) return TPL;
  TPL = [];
  const cv = document.createElement('canvas'), Z = 96;
  cv.width = Z; cv.height = Z;
  const g = cv.getContext('2d', { willReadFrequently: true });
  for (const font of FONTS) for (const wgt of ['400', '700']) for (let i = 0; i < SYMBOLS.length; i++) {
    g.clearRect(0, 0, Z, Z);
    g.fillStyle = '#000';
    g.font = `${wgt} 64px "${font}"`;
    if (font === 'sans-serif' || font === 'serif' || font === 'monospace') g.font = `${wgt} 64px ${font}`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(SYMBOLS[i], Z / 2, Z / 2);
    const a = g.getImageData(0, 0, Z, Z).data;
    let x0 = Z, y0 = Z, x1 = -1, y1 = -1;
    for (let y = 0; y < Z; y++) for (let x = 0; x < Z; x++) if (a[(y * Z + x) * 4 + 3] > 110) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < 0) continue;
    const mw = x1 - x0 + 1, mh = y1 - y0 + 1, mask = new Uint8Array(mw * mh);
    for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) mask[y * mw + x] = a[((y + y0) * Z + x + x0) * 4 + 3] > 110 ? 1 : 0;
    TPL.push({ d: i + 1, f: featureFromMask(mask, mw, mh), aspect: mw / mh });
  }
  return TPL;
}

/* ---------- Zellen lesen ---------- */
function cellGlyph(bin, S, N, r, c) {
  const CS = S / N, m = Math.round(CS * 0.09);
  const X0 = Math.round(c * CS) + m, Y0 = Math.round(r * CS) + m;
  const ww = Math.round((c + 1) * CS) - m - X0, hh = Math.round((r + 1) * CS) - m - Y0;
  const sub = new Uint8Array(ww * hh);
  for (let y = 0; y < hh; y++) for (let x = 0; x < ww; x++) sub[y * ww + x] = bin[(Y0 + y) * S + X0 + x];
  const { lab, comps } = components(sub, ww, hh);
  const isLine = k => (k.y0 <= 0 && k.y1 >= hh - 1) || (k.x0 <= 0 && k.x1 >= ww - 1) || k.w > ww * 0.85 || k.h > hh * 0.95;
  let main = null;
  for (const k of comps) {
    if (isLine(k) || k.h < CS * 0.3 || k.n < CS * CS * 0.012) continue;
    const cx = (k.x0 + k.x1) / 2 - ww / 2, cy = (k.y0 + k.y1) / 2 - hh / 2;
    if (Math.abs(cx) > CS * 0.26 || Math.abs(cy) > CS * 0.28) continue;
    if (!main || k.n > main.n) main = k;
  }
  if (!main) return null;
  // abgerissene Teile derselben Ziffer dazunehmen
  const pad = CS * 0.12, parts = [main];
  for (const k of comps) {
    if (k === main || isLine(k) || k.n < 4) continue;
    if (k.x1 >= main.x0 - pad && k.x0 <= main.x1 + pad && k.y1 >= main.y0 - pad && k.y0 <= main.y1 + pad) parts.push(k);
  }
  const x0 = Math.min(...parts.map(k => k.x0)), x1 = Math.max(...parts.map(k => k.x1));
  const y0 = Math.min(...parts.map(k => k.y0)), y1 = Math.max(...parts.map(k => k.y1));
  const ids = new Set(parts.map(k => k.id));
  const mw = x1 - x0 + 1, mh = y1 - y0 + 1, mask = new Uint8Array(mw * mh);
  for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) mask[y * mw + x] = ids.has(lab[(y + y0) * ww + x + x0]) ? 1 : 0;
  return { f: featureFromMask(mask, mw, mh), aspect: mw / mh, height: mh / CS };
}

function rank(gl, tpls, N) {
  const best = new Float32Array(N + 1).fill(-1);
  for (const t of tpls) {
    if (t.d > N) continue;
    let s = dot(gl.f, t.f);
    // sehr schmale Zeichen (die 1) gegen breite absichern und umgekehrt
    const ar = Math.max(gl.aspect, t.aspect) / Math.max(0.05, Math.min(gl.aspect, t.aspect));
    if (ar > 1.8) s -= 0.08 * (ar - 1.8);
    if (s > best[t.d]) best[t.d] = s;
  }
  const out = [];
  for (let d = 1; d <= N; d++) out.push({ d, s: best[d] });
  return out.sort((a, b) => b.s - a.s);
}

/**
 * Liest das Gitter innerhalb der vier Ecken.
 * @returns {{N, digits:Int8Array, conf:Float32Array, ranks:Array, warp:HTMLCanvasElement, quality:number, sizeScores:Object}}
 */
function read(img, corners, size = 0) {
  const S = WARP;
  const wg = blur(warpGray(img, corners, S), S, S);
  const bin = adaptive(wg, S, S, 14, 9);
  const sizeScores = lineScores(bin, S);
  const picked = pickSize(sizeScores);
  const N = size || picked.N;
  const binCells = adaptive(wg, S, S, Math.max(6, Math.round(S / N / 3)), 10);
  const tpls = templates();
  const glyphs = [];
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) glyphs.push(cellGlyph(binCells, S, N, r, c));
  let ranks = glyphs.map(gl => (gl ? rank(gl, tpls, N) : null));
  // zweiter Durchgang: die Schrift des Bildes aus sicheren Ziffern lernen
  const learn = new Map();
  ranks.forEach((rk, i) => {
    if (!rk || rk[0].s < 0.62 || rk[0].s - rk[1].s < 0.07) return;
    if (!learn.has(rk[0].d)) learn.set(rk[0].d, []);
    learn.get(rk[0].d).push(glyphs[i]);
  });
  if (learn.size >= 3) {
    const own = [];
    for (const [d, list] of learn) {
      const f = new Float32Array(FEAT * FEAT);
      for (const gl of list) for (let i = 0; i < f.length; i++) f[i] += gl.f[i];
      own.push({ d, f: unit(f), aspect: list.reduce((a, gl) => a + gl.aspect, 0) / list.length });
    }
    const all = tpls.concat(own);
    ranks = glyphs.map(gl => (gl ? rank(gl, all, N) : null));
  }
  const digits = new Int8Array(N * N), conf = new Float32Array(N * N);
  ranks.forEach((rk, i) => {
    if (!rk) { conf[i] = 1; return; }
    digits[i] = rk[0].d;
    conf[i] = Math.max(0, Math.min(1, (rk[0].s - rk[1].s) * 4 + (rk[0].s - 0.5)));
  });
  return { N, digits, conf, ranks, warp: warpCanvas(img, corners, S), quality: picked.quality, sizeScores };
}

SE.ocr = { load, findGrid, read, homography, _internals: { adaptive, components, lineScores, pickSize, templates, featureFromMask, rank } };
})();
