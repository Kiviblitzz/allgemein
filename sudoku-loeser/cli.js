#!/usr/bin/env node
/*
 * Sudoku-Löser · Kommandozeile
 *
 *   node cli.js 530070000600195000098000060800060003400803001700020006060000280000419005000080079
 *   node cli.js raetsel.json
 *   node cli.js --beispiel killer
 *   node cli.js --liste
 *
 * Optionen:  --kein-raten   nur logische Techniken, notfalls stehen bleiben
 *            --kurz         nur Ergebnis und Statistik, keine Einzelschritte
 *            --zufall TYP   Zufallsrätsel erzeugen (classic, killer, x, jigsaw, thermo, …)
 */
const fs = require('fs');
const SE = require('./js/engine-node.js');
const EXAMPLES = require('./js/examples.js');

const args = process.argv.slice(2);
const flag = f => { const i = args.indexOf(f); if (i < 0) return false; args.splice(i, 1); return true; };
const opt = f => { const i = args.indexOf(f); if (i < 0) return null; const v = args[i + 1]; args.splice(i, 2); return v; };

const noGuess = flag('--kein-raten');
const short = flag('--kurz');
const list = flag('--liste');
const example = opt('--beispiel');
const random = opt('--zufall');

if (list) {
  console.log('Beispiele:');
  for (const e of EXAMPLES) console.log(`  ${e.id.padEnd(24)} ${e.name}${e.rating ? ' – ' + e.rating : e.desc ? ' – ' + e.desc : ''}`);
  process.exit(0);
}

let input;
if (example) {
  const e = EXAMPLES.find(x => x.id === example);
  if (!e) { console.error(`Unbekanntes Beispiel „${example}“. Liste mit --liste.`); process.exit(1); }
  input = e.def;
} else if (random) {
  const g = SE.gen.generate(random, Date.now());
  if (!g) { console.error('Konnte kein Rätsel erzeugen.'); process.exit(1); }
  input = g.def;
} else if (args[0]) {
  input = fs.existsSync(args[0]) ? fs.readFileSync(args[0], 'utf8') : args[0];
} else {
  console.log(fs.readFileSync(__filename, 'utf8').split('\n').slice(2, 15).map(l => l.replace(/^ \* ?/, '')).join('\n'));
  process.exit(0);
}

function gridText(p, values) {
  const W = p.W, H = p.H, box = p.isStdGrid && !p.def.regions ? p.def.box : null;
  const ch = c => (!p.active[c] ? ' ' : values[c] > 0 ? p.sym(values[c]) : '·');
  const lines = [];
  const sep = () => {
    const parts = [];
    for (let b = 0; b < W / box[1]; b++) parts.push('-'.repeat(box[1] * 2 + 1));
    return '+' + parts.join('+') + '+';
  };
  if (box) lines.push(sep());
  for (let r = 0; r < H; r++) {
    let line = box ? '|' : '';
    for (let c = 0; c < W; c++) {
      line += ' ' + ch(r * W + c);
      if (box && (c + 1) % box[1] === 0) line += ' |';
    }
    lines.push(line.replace(/\s+$/, ''));
    if (box && (r + 1) % box[0] === 0) lines.push(sep());
  }
  return lines.join('\n');
}

// Schrödinger-Sudokus haben ein eigenes Modell (zwei Ziffern in einer Zelle)
if (input && (typeof input === 'object' ? input : (() => { try { return JSON.parse(input); } catch (e) { return {}; } })()).layout === 'schroedinger') {
  const def = typeof input === 'object' ? input : JSON.parse(input);
  const S = SE.schroedinger;
  const show = vals => { const out = []; for (let r = 0; r < 9; r++) out.push(vals.slice(r * 9, r * 9 + 9).map(m => (m ? S.formatCell(m) : '·').padEnd(4)).join(' ')); return out.join('\n'); };
  const g = S.parseGivens(def.givens);
  console.log((def.title || 'Schrödinger-Sudoku') + '\n\nAusgangslage:\n' + show(g));
  const res = S.search(g, 2, { maxNodes: 2000000 });
  if (!res.count) { console.log('\nDas Rätsel hat keine Lösung.'); process.exit(1); }
  if (res.count > 1) console.log('\nAchtung: Das Rätsel hat mehr als eine Lösung.');
  console.log('\nLösung (per Backtracking, ohne menschliche Schritte):\n' + show(res.solution));
  process.exit(0);
}

const r = SE.solve(input, { allowGuess: !noGuess });
if (!r.puzzle) { console.error('Fehler: ' + r.error); process.exit(1); }
const p = r.puzzle;
if (p.def.title) console.log(p.def.title + '\n');
console.log('Ausgangslage:');
console.log(gridText(p, r.initial.values));
for (const w of r.warnings || []) console.log('Hinweis: ' + w);
if (r.solutionCount === 0) { console.log('\nDas Rätsel hat keine Lösung.'); process.exit(1); }
if (r.solutionCount > 1) console.log('\nAchtung: Das Rätsel hat mehr als eine Lösung.');
if (!short) {
  console.log('\nLösungsweg:');
  r.steps.forEach((s, i) => console.log(`${String(i + 1).padStart(4)}. [${s.name}] ${s.text}`));
}
console.log('\nErgebnis:');
console.log(gridText(p, r.final ? r.final.values : r.initial.values));
if (r.error) console.log('\nFehler: ' + r.error);
if (r.stuck) console.log('\nKeine weitere logische Technik gefunden – hier bleibt der Löser stehen.');
console.log(`\n${r.solved ? 'Gelöst' : 'Nicht vollständig gelöst'} in ${r.steps.length} Schritten (${r.ms} ms). Schwierigkeit: ${r.rating.name}${r.rating.hardest ? ' – schwierigste Technik: ' + r.rating.hardest : ''}`);
console.log('Verwendete Techniken:');
for (const s of r.stats) console.log(`  ${s.name.padEnd(40)} ${String(s.count).padStart(4)}×   (${SE.LEVEL_NAMES[s.level]})`);
process.exit(r.solved ? 0 : 2);
