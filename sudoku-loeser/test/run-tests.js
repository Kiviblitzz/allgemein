/*
 * Tests: erzeugt Zufallsrätsel aller Varianten, löst sie wie ein Mensch und
 * prüft jeden einzelnen Schritt gegen die (eindeutige) Lösung.
 * Aufruf: node test/run-tests.js [anzahl-pro-typ] [typ,typ,… | alle]
 */
const SE = require('../js/engine-node.js');
const EX = require('../js/examples.js');

const per = +(process.argv[2] || 6);
const ALL = SE.gen.VARIANT_LIST.map(v => v.id);
const QUICK = ['classic', 'killer', 'x', 'windoku', 'antiknight', 'antiking', 'nonconsec', 'jigsaw', 'thermo', 'arrow', 'kropki', 'xv', 'greater', 'evenodd', 'whisper'];
const only = process.argv[3] && process.argv[3] !== 'alle' ? process.argv[3].split(',') : null;
const TYPES = process.argv[3] ? ALL : QUICK;

let failures = 0;
function checkSchro(label, def, solution) {
  const t0 = Date.now();
  const S = SE.schroedinger;
  const res = S.search(S.parseGivens(def.givens), 2, { maxNodes: 2000000 });
  const problems = [];
  if (res.count !== 1) problems.push('Lösungen: ' + res.count);
  if (res.solution && !S.check(res.solution)) problems.push('Lösung verletzt die Regeln');
  if (solution && res.solution && res.solution.some((m, i) => m !== solution[i])) problems.push('Lösung weicht ab');
  if (problems.length) { failures++; console.log(`  ✗ ${label}:\n    ` + problems.join('\n    ')); }
  return { ok: !problems.length, solved: !problems.length, steps: [], ms: Date.now() - t0, rating: { name: 'Backtracking', hardest: '–' } };
}

function check(label, def, solution) {
  if (def.layout === 'schroedinger') return checkSchro(label, def, solution);
  const r = SE.solve(def);
  const sol = solution || r.solution;
  const problems = [];
  if (!r.ok) problems.push('Fehler: ' + r.error);
  if (!r.solved) problems.push('nicht gelöst');
  if (r.solutionCount !== 1) problems.push('Lösungen: ' + r.solutionCount);
  if (sol) r.steps.forEach((s, i) => {
    for (const e of s.elim) if (sol[e.cell] === e.digit) problems.push(`Schritt ${i + 1} (${s.name}) entfernt richtige ${e.digit} aus ${r.puzzle.cn(e.cell)}: ${s.text}`);
    for (const e of s.place) if (sol[e.cell] !== e.digit) problems.push(`Schritt ${i + 1} (${s.name}) setzt falsch ${r.puzzle.cn(e.cell)}=${e.digit}: ${s.text}`);
  });
  if (r.final && sol && r.solved) for (let c = 0; c < sol.length; c++) if (r.final.values[c] !== sol[c]) { problems.push('Endergebnis weicht ab'); break; }
  if (problems.length) { failures++; console.log(`  ✗ ${label}:\n    ` + problems.slice(0, 4).join('\n    ')); }
  return r;
}

console.log('Beispiele');
for (const ex of EX) {
  const r = check(ex.name, ex.def);
  const guesses = r.steps.filter(s => s.tech === 'guess').length;
  console.log(`  ${r.ok && r.solved ? '✓' : '✗'} ${ex.name.padEnd(28)} ${String(r.steps.length).padStart(4)} Schritte  ${r.rating.name.padEnd(13)} (${r.rating.hardest})${guesses ? '  Raten×' + guesses : ''}  ${r.ms} ms`);
}

console.log(`\nZufallsrätsel (${per} pro Typ)`);
for (const type of TYPES) {
  if (only && !only.includes(type)) continue;
  let steps = 0, ms = 0, guesses = 0, maxLevel = {}, genMs = 0;
  for (let i = 1; i <= per; i++) {
    const t0 = Date.now();
    const g = SE.gen.generate(type, 1000 * TYPES.indexOf(type) + i);
    genMs += Date.now() - t0;
    if (!g) { console.log(`  ✗ ${type} #${i}: Generator lieferte nichts`); failures++; continue; }
    const r = check(`${type} #${i}`, g.def, g.solution);
    steps += r.steps.length; ms += r.ms || 0;
    guesses += r.steps.filter(s => s.tech === 'guess').length;
    const ln = r.rating ? r.rating.name : '?';
    maxLevel[ln] = (maxLevel[ln] || 0) + 1;
  }
  console.log(`  ${type.padEnd(13)} Ø ${(steps / per).toFixed(0).padStart(3)} Schritte, Ø ${(ms / per).toFixed(0).padStart(4)} ms lösen, Ø ${(genMs / per).toFixed(0).padStart(5)} ms erzeugen, Raten gesamt ${guesses}, ${Object.entries(maxLevel).map(([k, v]) => k + '×' + v).join(' ')}`);
}
console.log(failures ? `\n${failures} Fehler` : '\nAlle Tests bestanden.');
process.exit(failures ? 1 : 0);
