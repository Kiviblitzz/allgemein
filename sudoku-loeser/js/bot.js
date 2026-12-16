/*
 * Sudoku-Werkstatt · Löse-Bot
 * Ein Chat neben dem Gitter: Der Bot findet den nächsten Schritt, erklärt Techniken, prüft auf Fehler,
 * sagt, was in eine Zelle passt, und löst das Rätsel auf Wunsch Schritt für Schritt vor.
 * Die Logik kommt immer vom menschlichen Löser der Seite. Wo Claude verfügbar ist, beantwortet es
 * freie Fragen und benutzt dabei dieselben Werkzeuge.
 */
(function () {
'use strict';
const SE = globalThis.SudokuEngine;
const A = SE.app;
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

const TECH_INFO = {
  fullHouse: 'In einer Zeile, Spalte oder Region ist nur noch ein Feld frei – dort gehört die fehlende Ziffer hin.',
  nakedSingle: 'In einem Feld ist nur noch ein einziger Kandidat übrig; alle anderen Ziffern sieht das Feld schon.',
  hiddenSingle: 'Eine Ziffer passt in einer Zeile, Spalte oder Region nur noch an eine Stelle – auch wenn in dem Feld noch andere Kandidaten stehen.',
  relations: 'Eine Zusatzregel zwischen zwei Feldern (Punkt, X/V, Größer-Zeichen, Springer, König …) schließt Kandidaten aus.',
  cageCombos: 'Für die Summe eines Käfigs kommen nur bestimmte Ziffern-Kombinationen in Frage; Ziffern, die in keiner passenden Kombination vorkommen, fallen weg.',
  sums: 'Eine Summe (Pfeil, Linie, Außenhinweis …) lässt nur bestimmte Ziffern zu; alles, was die Summe unmöglich macht, fällt weg.',
  variantRules: 'Die Regel eines ganzen Elements (Thermometer, Flüsterlinie, Renban, Sandwich …) wird mit allen Kandidaten durchgerechnet.',
  lockedCandidates: 'Liegt eine Ziffer in einem Block nur in einer Zeile oder Spalte (Pointing), kann sie im Rest dieser Zeile oder Spalte nicht stehen – und umgekehrt (Claiming).',
  innies: '45-Regel: Jede Zeile, Spalte und jeder Block ergibt zusammen 45. Ragen Käfige hinein oder heraus, ergibt sich daraus die Summe der übrigen Felder.',
  relChains: 'Mehrere Zusatzregeln hintereinander bilden eine Kette, die einen Kandidaten ausschließt.',
  nakedPair: 'Zwei Felder einer Einheit haben genau dieselben zwei Kandidaten. Diese beiden Ziffern verteilen sich auf die zwei Felder und fallen sonst überall in der Einheit weg.',
  hiddenPair: 'Zwei Ziffern kommen in einer Einheit nur in denselben zwei Feldern vor. Dann stehen dort genau diese beiden, alle anderen Kandidaten der zwei Felder fallen weg.',
  nakedTriple: 'Drei Felder einer Einheit enthalten zusammen nur drei Kandidaten. Diese drei Ziffern fallen in den übrigen Feldern der Einheit weg.',
  hiddenTriple: 'Drei Ziffern kommen in einer Einheit nur in denselben drei Feldern vor; dort fallen alle anderen Kandidaten weg.',
  nakedQuad: 'Vier Felder einer Einheit enthalten zusammen nur vier Kandidaten; diese fallen im Rest der Einheit weg.',
  hiddenQuad: 'Vier Ziffern kommen in einer Einheit nur in denselben vier Feldern vor; dort fallen alle anderen Kandidaten weg.',
  phistomefel: 'Phistomefel-Ring: Die 16 Felder rund um den mittleren Block enthalten dieselben Ziffern wie die 16 Eckfelder der vier Eckblöcke (je 2×2). Das schließt Kandidaten aus.',
  xWing: 'Eine Ziffer steht in zwei Zeilen jeweils nur in denselben zwei Spalten. Dann belegt sie diese Spalten schon – in den anderen Feldern dieser Spalten fällt sie weg (oder umgekehrt mit Zeilen und Spalten).',
  turbot: 'Turbot-Fisch (Skyscraper, 2-String-Kite …): zwei starke Verbindungen einer Ziffer, die über ein gemeinsames Haus verknüpft sind. Ein Ende muss die Ziffer tragen, also fällt sie dort weg, wo beide Enden gesehen werden.',
  xyWing: 'XY-Wing: Ein Feld mit den Kandidaten XY sieht zwei Felder mit XZ und YZ. Egal was im Mittelfeld steht – Z landet in einem der Flügel; Felder, die beide Flügel sehen, verlieren Z.',
  xyzWing: 'XYZ-Wing: wie der XY-Wing, aber das Mittelfeld hat XYZ. Z fällt in Feldern weg, die alle drei Felder sehen.',
  wWing: 'W-Wing: Zwei gleiche Paarfelder XY werden über eine starke Verbindung der Ziffer X verknüpft. Dann steht Y in einem der beiden Felder.',
  swordfish: 'Swordfish: wie der X-Wing, aber mit drei Zeilen und drei Spalten.',
  jellyfish: 'Jellyfish: wie der X-Wing, aber mit vier Zeilen und vier Spalten.',
  finnedXWing: 'Finned X-Wing: ein X-Wing mit einer zusätzlichen „Flosse“. Ausgeschlossen wird nur dort, wo die Flosse auch hinsieht.',
  finnedSwordfish: 'Finned Swordfish: ein Swordfish mit Flosse – ausgeschlossen wird nur, was auch die Flosse sieht.',
  finnedJellyfish: 'Finned Jellyfish: ein Jellyfish mit Flosse.',
  emptyRect: 'Empty Rectangle: In einem Block liegt eine Ziffer nur auf einem Kreuz aus Zeile und Spalte. Zusammen mit einer starken Verbindung außerhalb fällt die Ziffer an einer Stelle weg.',
  uniqueRect: 'Eindeutiges Rechteck: Vier Felder in zwei Zeilen, zwei Spalten und zwei Blöcken dürfen nicht dasselbe Paar tragen, sonst hätte das Rätsel zwei Lösungen. Das schließt Kandidaten aus.',
  bug: 'BUG+1: Hätten alle offenen Felder genau zwei Kandidaten, gäbe es mehrere Lösungen. Im einzigen Feld mit drei Kandidaten muss deshalb die Ziffer stehen, die sonst dreimal vorkäme.',
  wxyzWing: 'WXYZ-Wing: vier Felder mit zusammen vier Kandidaten, von denen nur einer nicht eingesperrt ist. Er fällt in Feldern weg, die alle Felder mit ihm sehen.',
  xChain: 'X-Kette: eine Kette aus starken und schwachen Verbindungen einer einzigen Ziffer. An einem der beiden Enden steht sie sicher.',
  xyChain: 'XY-Kette: eine Kette aus Paarfeldern. Eine der beiden Endziffern ist sicher wahr, also fällt sie in Feldern weg, die beide Enden sehen.',
  aic: 'Alternierende Kette (AIC): Verbindungen über verschiedene Ziffern und Felder, abwechselnd stark und schwach. Ein Ende ist sicher wahr.',
  forcing: 'Forcing-Kette: Man probiert die Kandidaten eines Feldes gedanklich durch. Führen alle zum selben Ergebnis, ist es sicher.',
  guess: 'Raten: Hier kommt der Löser mit Logik nicht weiter und probiert eine Ziffer aus.',
};

let busyBot = false, lastSteps = null, auto = null, ctl = null, turns = [], claudeOk = false, toolActs = [];

/* ---------- Chat ---------- */
function bubble(who, html, acts = []) {
  const div = document.createElement('div');
  div.className = 'bub ' + who;
  div.innerHTML = html + (acts.length ? `<div class="bacts">${acts.map(a => `<button class="btn sm${a.primary ? ' primary' : ''}" data-a="${esc(a.a)}"${a.arg != null ? ` data-arg="${esc(a.arg)}"` : ''}>${esc(a.label)}</button>`).join('')}</div>` : '');
  $('chat').appendChild(div);
  $('chat').scrollTop = $('chat').scrollHeight;
  return div;
}
const me = text => bubble('me', `<p>${esc(text)}</p>`);
const bot = (html, acts) => bubble('bot', html, acts);
function thinking(text = 'Denke nach …') { return bubble('bot wait', `<p><span class="spin sm"></span> ${esc(text)}</p>`); }

const P = () => A.P;
const cn = c => P().cn(c);
const sym = d => P().sym(d);
function placedList() {
  const out = [], p = P();
  for (let c = 0; c < p.n; c++) if (p.active[c] && A.G.v[c] && !A.GV[c]) out.push([c, A.G.v[c]]);
  return out;
}
function parseCell(text) {
  const m = /\b[zr]\s*(\d{1,2})\s*[sc]\s*(\d{1,2})\b/i.exec(text);
  if (!m) return -1;
  const p = P(), r = +m[1] - 1, c = +m[2] - 1;
  if (r < 0 || c < 0 || r >= p.H || c >= p.W) return -1;
  const i = r * p.W + c;
  return p.active[i] ? i : -1;
}
function ready() {
  if (!P()) return 'Es ist noch kein Rätsel geladen.';
  if (A.editing) return 'Im Editor kann ich nicht helfen – erst auf „Fertig – spielen“.';
  if (A.schro) return 'Bei Schrödinger-Sudokus kann ich nur über „Tipp“ einzelne Zellen aufdecken; menschliche Lösungsschritte gibt es dort nicht.';
  return null;
}

/* ---------- Fähigkeiten (auch Werkzeuge für Claude) ---------- */
async function nextStep() {
  const no = ready();
  if (no) return { error: no };
  const w = A.wrongSet();
  if (w && w.size) return { wrong: [...w].map(cn) };
  const conf = A.conflicts();
  if (conf.size) return { conflicts: [...conf].map(cn) };
  if (A.done) return { solved: true };
  const r = await A.runTask('hint', { def: A.exported(), placed: placedList() });
  if (r.error) return { error: r.error };
  lastSteps = r.steps.length ? r.steps : null;
  if (!r.steps.length) return { solved: r.solved, stuck: !r.solved };
  return {
    steps: r.steps.map(s => ({ technique: s.name, explanation: s.text })),
    place: (r.steps[r.steps.length - 1].place || []).map(o => ({ cell: cn(o.cell), digit: sym(o.digit) })),
  };
}
function candidatesOf(c) {
  const v = A.val(c);
  if (v) return { cell: cn(c), value: sym(v), given: !!A.GV[c] };
  const m = A.autoCands()[c], ds = [];
  for (let d = 1; d <= P().N; d++) if (m & (1 << (d - 1))) ds.push(sym(d));
  return { cell: cn(c), candidates: ds };
}
function progress() {
  const p = P();
  let empty = 0, total = 0;
  for (let c = 0; c < p.n; c++) if (p.active[c]) { total++; if (!A.val(c)) empty++; }
  const w = A.wrongSet(), conf = A.conflicts();
  return { cells: total, empty, wrongDigits: w ? [...w].map(cn) : null, ruleConflicts: [...conf].map(cn), solutionKnown: !!A.SOL };
}
async function rating() {
  const r = await A.runTask('solve', { def: A.exported() });
  if (!r.ok && r.error) return { error: r.error };
  const stats = (r.stats || []).slice().sort((a, b) => b.count - a.count);
  return { level: r.rating.name, hardest: r.rating.hardest, steps: (r.steps || []).length, techniques: stats.slice(0, 8).map(s => `${s.name} ×${s.count}`) };
}
function rulesList() {
  try { return SE.describeRules(P()).map(r => (typeof r === 'string' ? r : r.text || r.desc || '')).filter(Boolean); } catch (e) { return []; }
}

/* ---------- Antworten ---------- */
async function doStep() {
  const w = thinking('Suche den nächsten Schritt …');
  let r;
  try { r = await nextStep(); } catch (e) { w.remove(); if (e.message !== 'abgebrochen') bot(`<p>Fehler: ${esc(e.message)}</p>`); return; }
  w.remove();
  if (r.error) { bot(`<p>${esc(r.error)}</p>`); return; }
  if (r.wrong) { bot(`<p>Bevor es weitergeht: ${r.wrong.length === 1 ? 'Eine Ziffer ist' : r.wrong.length + ' Ziffern sind'} falsch (${esc(r.wrong.join(', '))}).</p>`, [{ a: 'showwrong', label: 'Zeigen' }, { a: 'delwrong', label: 'Falsche löschen', primary: true }]); return; }
  if (r.conflicts) { bot(`<p>Da verletzen Ziffern eine Regel: ${esc(r.conflicts.join(', '))}. Löse das zuerst.</p>`); return; }
  if (r.solved) { bot('<p>Alles ausgefüllt – das Rätsel ist gelöst.</p>'); return; }
  if (r.stuck) { bot('<p>Hier finde ich mit Logik keinen weiteren Schritt.</p>', A.SOL ? [{ a: 'reveal1', label: 'Eine Ziffer verraten' }] : []); return; }
  const s = lastSteps[0], n = lastSteps.length;
  const target = r.place.map(o => `${o.cell} = ${o.digit}`).join(', ');
  let html = `<p class="tech">${esc(s.name)}</p><p>${esc(s.text)}</p>`;
  if (n > 1) html += `<p class="sm">Danach noch ${n - 1} ${n === 2 ? 'Schritt' : 'Schritte'} bis zur nächsten Ziffer${n <= 6 ? ': ' + esc(lastSteps.slice(1).map(x => x.name).join(' → ')) : ''}.</p>`;
  bot(html, [{ a: 'show', label: 'Auf dem Gitter zeigen' }, { a: 'explain', label: 'Was heißt das?' }].concat(target ? [{ a: 'place', label: `${target} eintragen`, primary: true }] : []));
}
function doExplain() {
  if (!lastSteps) { bot('<p>Frag mich zuerst nach dem nächsten Schritt – dann erkläre ich ihn.</p>', [{ a: 'step', label: 'Nächster Schritt', primary: true }]); return; }
  const seen = new Set(), parts = [];
  for (const s of lastSteps) {
    if (seen.has(s.tech)) continue;
    seen.add(s.tech);
    const info = TECH_INFO[s.tech];
    if (info) parts.push(`<p><b>${esc(s.name)}:</b> ${esc(info)}</p>`);
  }
  parts.push(`<p class="sm">Konkret hier: ${esc(lastSteps.map(s => s.text).join(' '))}</p>`);
  bot(parts.join(''), [{ a: 'show', label: 'Auf dem Gitter zeigen' }]);
}
function doCell(c) {
  if (c < 0) {
    const s = A.sel;
    if (s.size !== 1) { bot('<p>Wähle erst eine Zelle auf dem Gitter aus (oder schreib z. B. „Was passt in Z3S4?“).</p>'); return; }
    c = [...s][0];
  }
  const r = candidatesOf(c);
  A.select([c]);
  if (r.value) { bot(`<p>In ${esc(r.cell)} steht schon die ${esc(r.value)}${r.given ? ' (Vorgabe)' : ''}.</p>`); return; }
  if (!r.candidates.length) { bot(`<p>In ${esc(r.cell)} passt gar nichts mehr – irgendwo steckt ein Fehler.</p>`, [{ a: 'check', label: 'Fehler suchen', primary: true }]); return; }
  bot(`<p>In ${esc(r.cell)} ${r.candidates.length === 1 ? 'passt nur noch die' : 'passen noch'} <b>${esc(r.candidates.join(', '))}</b>.</p><p class="sm">Das berücksichtigt die Regeln direkt, aber noch keine fortgeschrittenen Techniken.</p>`,
    A.SOL ? [{ a: 'revealcell', arg: c, label: 'Verrat mir die Ziffer' }] : []);
}
function doCheck() {
  const no = ready();
  if (no) { bot(`<p>${esc(no)}</p>`); return; }
  const r = progress();
  if (r.ruleConflicts.length) { bot(`<p>Regelverstoß bei ${esc(r.ruleConflicts.join(', '))}.</p>`); return; }
  if (!r.solutionKnown) { bot('<p>Die Lösung wird noch berechnet – gleich noch einmal fragen.</p>'); return; }
  if (r.wrongDigits.length) { bot(`<p>${r.wrongDigits.length === 1 ? 'Eine Ziffer ist' : r.wrongDigits.length + ' Ziffern sind'} falsch.</p>`, [{ a: 'showwrong', label: 'Zeigen' }, { a: 'delwrong', label: 'Falsche löschen', primary: true }]); return; }
  bot(r.empty ? `<p>Alles richtig bisher. Noch ${r.empty} ${r.empty === 1 ? 'Feld' : 'Felder'} offen.</p>` : '<p>Alles richtig und vollständig!</p>');
}
async function doRate() {
  const no = ready();
  if (no) { bot(`<p>${esc(no)}</p>`); return; }
  const w = thinking('Löse das Rätsel einmal komplett durch …');
  let r;
  try { r = await rating(); } catch (e) { w.remove(); if (e.message !== 'abgebrochen') bot(`<p>Fehler: ${esc(e.message)}</p>`); return; }
  w.remove();
  if (r.error) { bot(`<p>${esc(r.error)}</p>`); return; }
  bot(`<p>Schwierigkeit: <b>${esc(r.level)}</b>${r.hardest ? ` – die schwerste nötige Technik ist ${esc(r.hardest)}` : ''}. Insgesamt ${r.steps} Schritte.</p><p class="sm">${esc(r.techniques.join(' · '))}</p>`);
}
function doRules() {
  const rs = rulesList();
  bot(rs.length ? `<ul>${rs.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : '<p>Es gelten die normalen Sudoku-Regeln.</p>');
}
function doHelp() {
  bot(`<p>Ich kann:</p><ul><li>den nächsten Schritt finden und erklären,</li><li>sagen, was in eine Zelle passt („Was passt in Z3S4?“),</li><li>deine Ziffern prüfen,</li><li>das Rätsel Schritt für Schritt vorlösen,</li><li>die Schwierigkeit bestimmen und Techniken erklären („Was ist ein X-Wing?“).</li></ul>${claudeOk ? '<p class="sm">Freie Fragen beantwortet Claude – mit denselben Werkzeugen.</p>' : ''}`,
    [{ a: 'step', label: 'Nächster Schritt', primary: true }, { a: 'auto', label: 'Vorlösen' }]);
}
function techLookup(text) {
  const t = text.toLowerCase();
  let best = null;
  for (const id of Object.keys(TECH_INFO)) {
    const name = ((SE.T[id] && SE.T[id].name) || id).toLowerCase();
    const keys = [name, id.toLowerCase(), name.replace(/[()]/g, '')];
    if (id === 'turbot') keys.push('skyscraper', 'kite', 'drachen');
    if (id === 'lockedCandidates') keys.push('pointing', 'claiming', 'zeigende');
    if (id === 'uniqueRect') keys.push('unique rectangle', 'rechteck');
    if (id === 'innies') keys.push('45', 'innies', 'outies');
    for (const k of keys) if (k.length > 2 && t.includes(k) && (!best || k.length > best.k.length)) best = { id, k };
  }
  return best ? best.id : null;
}

/* ---------- Vorlösen ---------- */
const SPEEDS = { slow: 2400, mid: 1100, fast: 350 };
async function doAuto() {
  const no = ready();
  if (no) { bot(`<p>${esc(no)}</p>`); return; }
  if (auto) { bot('<p>Ich bin schon dabei.</p>'); return; }
  const w = A.wrongSet();
  if (w && w.size) { bot('<p>Erst müssen die falschen Ziffern weg.</p>', [{ a: 'delwrong', label: 'Falsche löschen', primary: true }]); return; }
  if (A.conflicts().size) { bot('<p>Erst den Regelverstoß lösen.</p>'); return; }
  const wt = thinking('Rechne den Lösungsweg ab deinem Stand aus …');
  let r;
  try { r = await A.runTask('hint', { def: A.exported(), placed: placedList(), all: true }); } catch (e) { wt.remove(); if (e.message !== 'abgebrochen') bot(`<p>Fehler: ${esc(e.message)}</p>`); return; }
  wt.remove();
  if (r.error) { bot(`<p>${esc(r.error)}</p>`); return; }
  if (!r.steps.length) { bot(r.solved ? '<p>Da gibt es nichts mehr zu lösen.</p>' : '<p>Ich finde von hier aus keinen logischen Schritt.</p>'); return; }
  const live = bot('<p class="tech">Ich löse vor …</p><p class="sm"></p>');
  auto = { steps: r.steps, i: 0, paused: false, timer: 0, live, solved: r.solved, placed: 0 };
  $('bot-play').hidden = false;
  $('bot-pause').textContent = 'Pause';
  A.startPreview(auto.steps, 0, 'bot', { locked: true, onStop: () => endAuto(true) });
  showAutoStep();
}
function showAutoStep() {
  if (!auto) return;
  const s = auto.steps[auto.i];
  const pv = A.preview;
  if (pv && pv.src === 'bot') { pv.idx = auto.i; }
  A.render();
  const pvText = $('pv-text');
  if (pvText) pvText.textContent = `Bot · Schritt ${auto.i + 1} von ${auto.steps.length}: ${s.name}`;
  auto.live.querySelector('.tech').textContent = `Schritt ${auto.i + 1} von ${auto.steps.length}: ${s.name}`;
  auto.live.querySelector('.sm').textContent = s.text;
  $('chat').scrollTop = $('chat').scrollHeight;
  schedule();
}
function schedule() {
  clearTimeout(auto.timer);
  if (auto.paused) return;
  auto.timer = setTimeout(advance, SPEEDS[$('bot-speed').value] || 1100);
}
function advance() {
  if (!auto) return;
  const s = auto.steps[auto.i];
  if (s.place && s.place.length) {
    // Ziffern eintragen, ohne die Vorschau zu beenden
    const pv = A.preview, hook = pv && pv.onStop;
    if (pv) pv.onStop = null;
    A.place(s.place.map(o => ({ cell: o.cell, digit: o.digit })));
    if (pv) pv.onStop = hook;
    auto.placed += s.place.length;
  }
  auto.i++;
  if (auto.i >= auto.steps.length) { finishAuto(); return; }
  showAutoStep();
}
function finishAuto() {
  const a = auto;
  auto = null;
  $('bot-play').hidden = true;
  const pv = A.preview;
  if (pv && pv.src === 'bot') { pv.onStop = null; A.stopPreview(); }
  const hardest = a.steps.reduce((m, s) => (s.level > m.level ? s : m), a.steps[0]);
  a.live.querySelector('.tech').textContent = a.solved ? 'Fertig gelöst!' : 'Weiter komme ich mit Logik nicht.';
  a.live.querySelector('.sm').textContent = `${a.steps.length} Schritte, ${a.placed} Ziffern eingetragen. Die schwerste Technik war ${hardest.name}. Mit „Rückgängig“ kannst du Schritt für Schritt zurück.`;
}
function endAuto(fromPreview) {
  if (!auto) return;
  clearTimeout(auto.timer);
  const a = auto;
  auto = null;
  $('bot-play').hidden = true;
  if (!fromPreview) { const pv = A.preview; if (pv && pv.src === 'bot') { pv.onStop = null; A.stopPreview(); } }
  a.live.querySelector('.tech').textContent = 'Angehalten.';
  a.live.querySelector('.sm').textContent = `${a.i} von ${a.steps.length} Schritten gezeigt, ${a.placed} Ziffern eingetragen.`;
}
function togglePause() {
  if (!auto) return;
  auto.paused = !auto.paused;
  $('bot-pause').textContent = auto.paused ? 'Weiter' : 'Pause';
  if (!auto.paused) schedule(); else clearTimeout(auto.timer);
}
function stepOnce() {
  if (!auto) return;
  auto.paused = true;
  $('bot-pause').textContent = 'Weiter';
  clearTimeout(auto.timer);
  advance();
  if (auto) clearTimeout(auto.timer);
}

/* ---------- Aktionen aus den Blasen ---------- */
function onAction(a, arg) {
  if (a === 'step') { me('Nächster Schritt'); doStep(); }
  else if (a === 'explain') { me('Was heißt das?'); doExplain(); }
  else if (a === 'auto') { me('Löse es vor'); doAuto(); }
  else if (a === 'check') { me('Hab ich Fehler?'); doCheck(); }
  else if (a === 'show' && lastSteps) A.startPreview(lastSteps, 0, 'bot');
  else if (a === 'place' && lastSteps) {
    const pl = lastSteps[lastSteps.length - 1].place || [];
    A.stopPreview();
    A.place(pl.map(o => ({ cell: o.cell, digit: o.digit })));
    A.select(pl.map(o => o.cell));
    lastSteps = null;
    bot('<p>Eingetragen.</p>', [{ a: 'step', label: 'Nächster Schritt', primary: true }]);
  } else if (a === 'showwrong') { const w = A.wrongSet(); if (w) A.showWrong(w); }
  else if (a === 'delwrong') { const w = A.wrongSet(); if (w && w.size) { A.clearCells([...w]); bot('<p>Gelöscht.</p>', [{ a: 'step', label: 'Nächster Schritt', primary: true }]); } }
  else if (a === 'revealcell' && A.SOL) { const c = +arg; if (!A.val(c)) { A.place([{ cell: c, digit: A.SOL[c] }]); A.select([c]); bot(`<p>In ${esc(cn(c))} gehört die ${esc(sym(A.SOL[c]))}.</p>`); } }
  else if (a === 'reveal1' && A.SOL) {
    const p = P();
    for (let c = 0; c < p.n; c++) if (p.active[c] && !A.val(c)) { A.place([{ cell: c, digit: A.SOL[c] }]); A.select([c]); bot(`<p>Verraten: ${esc(cn(c))} = ${esc(sym(A.SOL[c]))}.</p>`, [{ a: 'step', label: 'Weiter', primary: true }]); break; }
  }
}

/* ---------- Freier Text ---------- */
function localAnswer(text) {
  const t = text.toLowerCase();
  const c = parseCell(text);
  const tech = /was (ist|sind|bedeutet|heißt)|erklär|wie geht|wie funktioniert/.test(t) ? techLookup(t) : null;
  if (tech) { bot(`<p><b>${esc((SE.T[tech] && SE.T[tech].name) || tech)}:</b> ${esc(TECH_INFO[tech])}</p>`); return true; }
  if (c >= 0 && /pass|geht|kommt|kandidat|möglich|was|welche|steht/.test(t)) { doCell(c); return true; }
  if (/vorlös|lös.*(vor|komplett|ganz|alles|automatisch)|auflös|spiel.*vor|zeig.*(lösung|weg)/.test(t)) { doAuto(); return true; }
  if (/fehler|falsch|prüf|richtig|kontroll|stimmt/.test(t)) { doCheck(); return true; }
  if (/schwer|leicht|schwierig|bewert|level|niveau/.test(t)) { doRate(); return true; }
  if (/regel/.test(t)) { doRules(); return true; }
  if (/erklär|warum|wieso|weshalb|versteh|genauer/.test(t)) { doExplain(); return true; }
  if (/tipp|hinweis|nächst|weiter|hilf|steck|schritt/.test(t)) { doStep(); return true; }
  if (/zelle|feld/.test(t) && A.sel.size === 1) { doCell(-1); return true; }
  if (/^(hallo|hi|hey|moin|servus|guten)/.test(t)) { bot('<p>Hallo! Wobei soll ich helfen?</p>', [{ a: 'step', label: 'Nächster Schritt', primary: true }, { a: 'auto', label: 'Vorlösen' }]); return true; }
  return false;
}

function gridText() {
  const p = P(), rows = [];
  for (let r = 0; r < p.H; r++) {
    let s = '';
    for (let c = 0; c < p.W; c++) { const i = r * p.W + c; s += !p.active[i] ? ' ' : A.val(i) ? sym(A.val(i)) : '.'; }
    rows.push(s);
  }
  return rows.join('\n');
}
function context() {
  const p = P();
  const rules = rulesList();
  const sel = A.sel.size === 1 ? cn([...A.sel][0]) : 'keine';
  const prog = progress();
  return `Du bist der Löse-Bot der Sudoku-Werkstatt, einer Web-App zum Spielen und Lösen von Sudokus. Antworte auf Deutsch, freundlich und knapp (meist 1–4 Sätze), ohne Markdown-Überschriften.
Verlass dich für jede Sudoku-Logik auf die Werkzeuge: next_step liefert den nächsten Schritt des menschlichen Lösers mit Erklärung, cell_candidates die Kandidaten einer Zelle, check_progress prüft die Ziffern des Spielers. Erfinde keine Schritte und rate keine Ziffern. Verrate keine Lösungsziffer, wenn der Spieler nur einen Hinweis will. Trage nur auf ausdrücklichen Wunsch Ziffern ein (place_digit) und starte das Vorlösen nur auf Wunsch (start_autosolve).
Zellen heißen Z<Zeile>S<Spalte>, z. B. Z3S7 (Zeile 3 von oben, Spalte 7 von links).

Aktuelles Rätsel: ${A.variantName() || 'Sudoku'} (${p.W}×${p.H}${p.def.layout ? ', mehrere Gitter' : ''}).
Regeln:
${rules.map(r => '- ' + r).join('\n') || '- normale Sudoku-Regeln'}
Gitter jetzt (Vorgaben und Ziffern des Spielers, '.' = leer):
${gridText()}
Offene Felder: ${prog.empty} von ${prog.cells}. Ausgewählte Zelle: ${sel}.`;
}
const TOOLS = () => [
  { name: 'next_step', description: 'Findet mit dem menschlichen Löser den nächsten logischen Schritt ab dem aktuellen Spielstand. Gibt die Schritte bis zur nächsten Ziffer zurück (Technik und Erklärung) und welche Ziffer dadurch feststeht. Meldet stattdessen falsche Ziffern oder Regelverstöße.',
    execute: async () => { const r = await nextStep(); if (r.steps) toolActs = ['show', 'place']; else if (r.wrong) toolActs = ['delwrong']; return r; } },
  { name: 'cell_candidates', description: 'Gibt die Ziffer oder die noch möglichen Kandidaten einer Zelle zurück (nach den direkten Regeln).', inputSchema: { type: 'object', properties: { cell: { type: 'string', description: 'Zelle wie Z3S7' } }, required: ['cell'] },
    execute: input => { const c = parseCell(String(input.cell || '')); if (c < 0) throw new Error('Unbekannte Zelle'); A.select([c]); return candidatesOf(c); } },
  { name: 'check_progress', description: 'Prüft den Spielstand: offene Felder, falsche Ziffern (verglichen mit der Lösung) und Regelverstöße.', execute: () => progress() },
  { name: 'rate_difficulty', description: 'Löst das Rätsel einmal komplett und gibt Schwierigkeit, schwerste Technik und Technik-Statistik zurück.', execute: () => rating() },
  { name: 'highlight_cells', description: 'Hebt Zellen auf dem Gitter farbig hervor, um dem Spieler etwas zu zeigen.', inputSchema: { type: 'object', properties: { cells: { type: 'array', items: { type: 'string' } } }, required: ['cells'] },
    execute: input => { const cs = (input.cells || []).map(x => parseCell(String(x))).filter(c => c >= 0); A.flash({ cells: cs.map(c => ({ c, cls: 'b' })) }); return { highlighted: cs.map(cn) }; } },
  { name: 'place_digit', description: 'Trägt auf ausdrücklichen Wunsch des Spielers eine Ziffer in eine leere Zelle ein.', inputSchema: { type: 'object', properties: { cell: { type: 'string' }, digit: { type: 'string' } }, required: ['cell', 'digit'] },
    execute: input => {
      const c = parseCell(String(input.cell || ''));
      if (c < 0) throw new Error('Unbekannte Zelle');
      if (A.GV[c]) throw new Error('Das ist eine Vorgabe.');
      const d = P().symbols.indexOf(String(input.digit).toUpperCase()) + 1;
      if (d < 1) throw new Error('Ungültige Ziffer');
      A.place([{ cell: c, digit: d }]); A.select([c]);
      return { placed: cn(c) + '=' + sym(d) };
    } },
  { name: 'start_autosolve', description: 'Startet auf Wunsch das Vorlösen: Der Bot löst das Rätsel ab dem aktuellen Stand Schritt für Schritt sichtbar auf dem Gitter.', execute: () => { setTimeout(doAuto, 50); return { started: true }; } },
];
async function askClaude(text) {
  const sample = await A.claude();
  if (!sample) return false;
  turns.push({ role: 'user', content: text });
  if (turns.length > 12) turns = turns.slice(-12);
  while (turns.length && turns[0].role !== 'user') turns.shift();
  const b = thinking('Claude denkt nach …');
  const out = b.querySelector('p');
  ctl = new AbortController();
  toolActs = [];
  $('bot-stop').hidden = false;
  busyBot = true;
  try {
    const opts = { signal: ctl.signal, cache: false, onText: ({ text: t }) => { out.textContent = t; $('chat').scrollTop = $('chat').scrollHeight; }, modelTier: $('bot-tier').value === 'deep' ? 'default' : 'quick' };
    let lim = null;
    try { lim = await sample.limits(); } catch (e) { /* egal */ }
    if (lim && lim.tools) opts.tools = TOOLS();
    // Anweisungen und aktueller Stand stehen in der ersten Nutzer-Nachricht (keine zwei Nutzer-Nachrichten hintereinander).
    const msgs = turns.map(t => ({ role: t.role, content: t.content }));
    msgs[0].content = context() + '\n\n--- Gespräch ---\n' + msgs[0].content;
    const r = await sample(msgs, opts);
    turns.push({ role: 'assistant', content: r.text });
    b.className = 'bub bot';
    out.textContent = r.text;
    const acts = [];
    if (toolActs.includes('show') && lastSteps) acts.push({ a: 'show', label: 'Auf dem Gitter zeigen' });
    if (toolActs.includes('place') && lastSteps && (lastSteps[lastSteps.length - 1].place || []).length) acts.push({ a: 'place', label: 'Eintragen', primary: true });
    if (toolActs.includes('delwrong')) acts.push({ a: 'delwrong', label: 'Falsche löschen' });
    if (acts.length) b.insertAdjacentHTML('beforeend', `<div class="bacts">${acts.map(x => `<button class="btn sm${x.primary ? ' primary' : ''}" data-a="${x.a}">${esc(x.label)}</button>`).join('')}</div>`);
    if (r.truncated) b.insertAdjacentHTML('beforeend', '<p class="sm">(Antwort gekürzt)</p>');
  } catch (e) {
    turns.pop();
    b.className = 'bub bot';
    if (e && e.code === 'cancelled') out.textContent = e.text ? e.text + ' …' : 'Abgebrochen.';
    else if (e && (e.code === 'not_granted' || e.code === 'sampling_disabled' || e.code === 'not_declared' || e.code === 'capability_disabled')) {
      claudeOk = false; renderNote();
      out.textContent = 'Claude ist hier nicht freigegeben – ich antworte ab jetzt selbst.';
      if (!localAnswer(text)) doHelp();
    } else if (e && e.code === 'rate_limited') out.textContent = 'Gerade zu viele Anfragen an Claude – bitte später noch einmal. Die Knöpfe unten funktionieren weiter.';
    else { out.textContent = 'Claude hat gerade nicht geantwortet. Die Knöpfe unten funktionieren weiter.'; }
  } finally {
    ctl = null; busyBot = false;
    $('bot-stop').hidden = true;
  }
  return true;
}
async function onSend(e) {
  e.preventDefault();
  const inp = $('bot-in');
  const text = inp.value.trim();
  if (!text || busyBot) return;
  inp.value = '';
  me(text);
  if (claudeOk) {
    const no = ready();
    if (no) { bot(`<p>${esc(no)}</p>`); return; }
    await askClaude(text);
    return;
  }
  if (!localAnswer(text)) doHelp();
}
function renderNote() {
  $('bot-note').textContent = claudeOk
    ? 'Freie Fragen beantwortet Claude mit den Werkzeugen dieser Seite; die Knöpfe rechnen sofort und kostenlos im Browser.'
    : 'Der Bot rechnet mit dem menschlichen Löser dieser Seite – direkt im Browser.';
  $('bot-tierl').hidden = !claudeOk;
}

/* ---------- Start ---------- */
function wire() {
  $('chat').addEventListener('click', e => { const b = e.target.closest('button[data-a]'); if (b) onAction(b.dataset.a, b.dataset.arg); });
  $('bot-chips').addEventListener('click', e => {
    const b = e.target.closest('button[data-q]');
    if (!b || busyBot) return;
    const q = b.dataset.q;
    me(b.textContent);
    if (q === 'step') doStep(); else if (q === 'explain') doExplain(); else if (q === 'cell') doCell(-1);
    else if (q === 'check') doCheck(); else if (q === 'auto') doAuto(); else if (q === 'rate') doRate();
  });
  $('bot-form').addEventListener('submit', onSend);
  $('bot-pause').onclick = togglePause;
  $('bot-next').onclick = stepOnce;
  $('bot-end').onclick = () => endAuto(false);
  $('bot-stop').onclick = () => { if (ctl) ctl.abort(); };
  // Eingriffe auf dem Gitter halten das Vorlösen an
  $('board').addEventListener('pointerdown', () => { if (auto && !auto.paused) togglePause(); });
  bot('<p>Hallo, ich bin der Löse-Bot. Ich finde den nächsten Schritt, erkläre ihn, prüfe deine Ziffern oder löse das Rätsel Schritt für Schritt vor.</p>');
  renderNote();
  A.claude().then(s => { if (s) { claudeOk = true; renderNote(); } });
}

SE.bot = { TECH_INFO, localAnswer, nextStep };
wire();
})();
