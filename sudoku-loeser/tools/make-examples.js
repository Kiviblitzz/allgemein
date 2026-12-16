/*
 * Erzeugt die Beispielrätsel (js/examples.js): je Variante ein Zufallsrätsel, das eindeutig und
 * ohne Raten (und ohne Forcing-Ketten) lösbar ist. Fehlende Logik wird durch zusätzliche Vorgaben
 * ausgeglichen (siehe gen.humanize).
 * Aufruf: node tools/make-examples.js [variante,variante,…]
 */
const fs = require('fs');
const path = require('path');
const SE = require('../js/engine-node.js');

const only = process.argv[2] ? process.argv[2].split(',') : null;
const FILE = path.join(__dirname, '..', 'js', 'examples.js');

// Klassische Schwierigkeitsstufen und ein paar besondere Beispiele
const EXTRA = [
  { id: 'klassisch-leicht', name: 'Klassisch · leicht', type: 'classic', cat: 'Grundformen', levels: [1] },
  { id: 'klassisch-mittel', name: 'Klassisch · mittel', type: 'classic', cat: 'Grundformen', levels: [2] },
  { id: 'klassisch-schwer', name: 'Klassisch · schwer', type: 'classic', cat: 'Grundformen', levels: [3] },
  { id: 'klassisch-sehr-schwer', name: 'Klassisch · sehr schwer', type: 'classic', cat: 'Grundformen', levels: [4], plain: true },
  { id: 'phistomefel', name: 'Klassisch · Phistomefel-Ring', type: 'classic', cat: 'Grundformen', levels: [3, 4], seeds: [7691], requires: 'phistomefel', plain: true },
  { id: 'killer-x', name: 'Killer-X', type: 'killer', cat: 'Summen', levels: [2, 3, 4], opts: { base: { diagonal: 'both' } } },
  { id: 'mini-6x6', name: '6×6 Killer', type: 'killer', cat: 'Summen', levels: [1, 2, 3], opts: { size: 6, maxCage: 3 } },
];

let old = [];
try { old = require(FILE); } catch (e) { /* noch keine Datei */ }
const keep = new Map(old.map(e => [e.id, e]));

const specs = [
  ...EXTRA,
  ...SE.gen.VARIANT_LIST.map(v => ({ id: v.id, name: v.name, type: v.id, cat: v.cat, levels: [1, 2, 3, 4, 5] })),
];
const out = [];
for (const spec of specs) {
  if (only && !only.includes(spec.id)) { if (keep.has(spec.id)) out.push(keep.get(spec.id)); continue; }
  const t0 = Date.now();
  const typeSeed = [...spec.id].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7) % 100000;
  const seeds = [...(spec.seeds || []), ...Array.from({ length: 60 }, (_, i) => typeSeed + i)];
  let found = null;
  for (const seed of seeds) {
    if (Date.now() - t0 > 240000) break;
    let g;
    if (spec.type === 'schroedinger') {
      g = SE.gen.generate('schroedinger', seed);
      if (g) found = { def: g.def, seed, rating: null };
      break;
    }
    // „plain“: ohne Hilfsvorgaben – das Rätsel muss mit den Vorgaben allein ohne Raten lösbar sein
    g = SE.gen.generate(spec.type, seed, Object.assign({ humanize: !spec.plain }, spec.opts || {}));
    if (!g) continue;
    const r = g.result || SE.solve(g.def, { allowGuess: false, disabled: ['forcing'] });
    if (!r.ok || !r.solved || r.solutionCount !== 1) continue;
    if (!spec.levels.includes(r.rating.level)) continue;
    if (spec.requires && !r.steps.some(s => s.tech === spec.requires)) continue;
    found = { def: SE.exportDef(Object.assign({}, g.def, { title: spec.name })), seed, rating: r.rating };
  }
  if (!found) { console.log('✗', spec.id, 'nichts gefunden'); if (keep.has(spec.id)) out.push(keep.get(spec.id)); continue; }
  out.push({ id: spec.id, name: spec.name, cat: spec.cat, def: found.def, rating: found.rating ? found.rating.name : '' });
  console.log('✓', spec.id.padEnd(22), 'seed', found.seed, found.rating ? found.rating.name + ' (' + found.rating.hardest + ')' : '', (Date.now() - t0) + 'ms');
}

const js = `/* Beispielrätsel – erzeugt mit tools/make-examples.js (alle eindeutig und ohne Raten lösbar). */
(function () {
const EXAMPLES = ${JSON.stringify(out)};
if (typeof module !== 'undefined') module.exports = EXAMPLES;
if (typeof globalThis !== 'undefined') (globalThis.SudokuEngine = globalThis.SudokuEngine || {}).EXAMPLES = EXAMPLES;
})();
`;
fs.writeFileSync(FILE, js);
console.log(`${out.length} Beispiele geschrieben.`);
