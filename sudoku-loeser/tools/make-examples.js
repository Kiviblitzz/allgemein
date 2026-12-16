/*
 * Erzeugt die Beispielrätsel (js/examples.js): sucht für jede Variante ein
 * Zufallsrätsel mit passender Schwierigkeit, das ohne Raten lösbar ist.
 * Aufruf: node tools/make-examples.js
 */
const fs = require('fs');
const path = require('path');
const SE = require('../js/engine-node.js');

const SPECS = [
  { id: 'klassisch-leicht', name: 'Klassisch · leicht', type: 'classic', levels: [1], opts: { symmetric: true }, desc: 'Nur Einer – zum Kennenlernen.' },
  { id: 'klassisch-mittel', name: 'Klassisch · mittel', type: 'classic', levels: [2], opts: { symmetric: true }, minSteps: 0, desc: 'Braucht eingesperrte Kandidaten oder Paare.' },
  { id: 'klassisch-schwer', name: 'Klassisch · schwer', type: 'classic', levels: [3], opts: { symmetric: true }, desc: 'X-Wing, Skyscraper oder XY-Wing.' },
  { id: 'klassisch-sehr-schwer', name: 'Klassisch · sehr schwer', type: 'classic', levels: [4], opts: { symmetric: true }, desc: 'Fische, Ketten oder Eindeutigkeit.' },
  { id: 'phistomefel', name: 'Klassisch · Phistomefel-Ring', type: 'classic', levels: [3, 4], opts: {}, seeds: [7691], requires: 'phistomefel', desc: 'Ecken und Ring enthalten dieselben Ziffern.' },
  { id: 'killer', name: 'Killer', type: 'killer', levels: [2, 3], opts: { maxCage: 4 }, desc: 'Käfig-Summen statt Vorgaben – mit 45-Regel.' },
  { id: 'killer-gross', name: 'Killer · große Käfige', type: 'killer', levels: [2, 3, 4], opts: { maxCage: 5 }, desc: 'Größere Käfige, mehr Kombinationen.' },
  { id: 'killer-x', name: 'Killer-X', type: 'killer', levels: [2, 3, 4], opts: { maxCage: 4, base: { diagonal: 'both' } }, desc: 'Killer plus beide Diagonalen.' },
  { id: 'x-sudoku', name: 'X-Sudoku (Diagonalen)', type: 'x', levels: [1, 2, 3], opts: {}, desc: 'Auch die Diagonalen enthalten 1–9.' },
  { id: 'windoku', name: 'Windoku (Hyper)', type: 'windoku', levels: [1, 2, 3], opts: {}, desc: 'Vier zusätzliche 3×3-Fenster.' },
  { id: 'jigsaw', name: 'Jigsaw (Puzzle-Regionen)', type: 'jigsaw', levels: [1, 2, 3], opts: {}, desc: 'Unregelmäßige Regionen statt Blöcken.' },
  { id: 'anti-springer', name: 'Anti-Springer', type: 'antiknight', levels: [1, 2, 3], opts: {}, desc: 'Gleiche Ziffern dürfen keinen Springerzug entfernt sein.' },
  { id: 'anti-koenig', name: 'Anti-König', type: 'antiking', levels: [1, 2, 3], opts: {}, desc: 'Gleiche Ziffern berühren sich nicht diagonal.' },
  { id: 'nicht-benachbart', name: 'Nicht-benachbart', type: 'nonconsec', levels: [1, 2, 3, 4], opts: { keep: 14 }, desc: 'Nachbarzellen enthalten keine aufeinanderfolgenden Ziffern.' },
  { id: 'thermo', name: 'Thermometer', type: 'thermo', levels: [1, 2, 3], opts: {}, desc: 'Ziffern steigen vom Kolben aus an.' },
  { id: 'pfeil', name: 'Pfeil', type: 'arrow', levels: [1, 2, 3], opts: {}, desc: 'Kreis = Summe der Pfeilzellen.' },
  { id: 'kropki', name: 'Kropki (alle Punkte)', type: 'kropki', levels: [1, 2, 3], opts: {}, desc: 'Weiß: aufeinanderfolgend, schwarz: doppelt.' },
  { id: 'xv', name: 'XV (alle Zeichen)', type: 'xv', levels: [1, 2, 3], opts: {}, desc: 'X: Summe 10, V: Summe 5.' },
  { id: 'groesser', name: 'Größer/Kleiner', type: 'greater', levels: [1, 2, 3], opts: { frac: 0.45 }, desc: 'Pfeile zeigen auf die kleinere Ziffer.' },
  { id: 'gerade-ungerade', name: 'Gerade/Ungerade', type: 'evenodd', levels: [1, 2, 3], opts: {}, desc: 'Quadrat: gerade, Kreis: ungerade.' },
  { id: 'fluesterlinie', name: 'Deutsche Flüsterlinien', type: 'whisper', levels: [1, 2, 3], opts: {}, desc: 'Nachbarn auf der Linie unterscheiden sich um mind. 5.' },
  { id: 'mini-6x6', name: '6×6 Killer', type: 'killer', levels: [1, 2, 3], opts: { size: 6, maxCage: 3 }, desc: 'Kleines Killer-Sudoku mit 2×3-Blöcken.' },
];

const out = [];
for (const spec of SPECS) {
  let found = null;
  const typeSeed = [...spec.id].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);
  const seeds = [...(spec.seeds || []), ...Array.from({ length: 300 }, (_, i) => typeSeed + i)];
  for (const seed of seeds) {
    if (found) break;
    const g = SE.gen.generate(spec.type, seed, spec.opts);
    if (!g) continue;
    const r = SE.solve(g.def, { allowGuess: false });
    if (!r.ok || !r.solved || r.solutionCount !== 1) continue;
    if (!spec.levels.includes(r.rating.level)) continue;
    if (r.ms > 1500) continue;
    if (spec.requires && !r.steps.some(s => s.tech === spec.requires)) continue;
    found = { g, r, seed };
  }
  if (!found) { console.log('✗', spec.id, 'nichts gefunden'); continue; }
  const def = SE.exportDef(found.g.def);
  def.title = spec.name;
  out.push({ id: spec.id, name: spec.name, desc: spec.desc, def });
  console.log('✓', spec.id.padEnd(22), 'seed', found.seed, found.r.rating.name, '(' + found.r.rating.hardest + ')', found.r.steps.length, 'Schritte', found.r.ms + 'ms');
}

const js = `/* Beispielrätsel – erzeugt mit tools/make-examples.js (alle eindeutig und ohne Raten lösbar). */
(function () {
const EXAMPLES = ${JSON.stringify(out, null, 1)};
if (typeof module !== 'undefined' && module.exports) module.exports = EXAMPLES;
else globalThis.SudokuExamples = EXAMPLES;
})();
`;
fs.writeFileSync(path.join(__dirname, '..', 'js', 'examples.js'), js);
console.log('geschrieben:', out.length, 'Beispiele');
