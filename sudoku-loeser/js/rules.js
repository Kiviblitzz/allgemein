/*
 * Sudoku-Löser · Regeltexte
 * Beschreibt die Regeln einer (normierten) Rätsel-Definition in kurzen deutschen Sätzen.
 */
(function () {
'use strict';
const SE = globalThis.SudokuEngine;

const LINE_RULES = {
  whisper: N => `Deutsche Flüsterlinie (grün): Benachbarte Ziffern auf der Linie unterscheiden sich um mindestens ${Math.ceil(N / 2)}.`,
  dutch: N => `Holländische Flüsterlinie (orange): Benachbarte Ziffern auf der Linie unterscheiden sich um mindestens ${Math.floor(N / 2)}.`,
  renban: () => 'Renban-Linie (lila): Die Ziffern auf der Linie sind verschieden und bilden eine lückenlose Folge, in beliebiger Reihenfolge.',
  palindrome: () => 'Palindrom (grau): Die Linie liest sich von beiden Enden gleich.',
  regionSum: () => 'Regionensummen-Linie (blau): Jeder Abschnitt der Linie innerhalb eines Blocks hat dieselbe Summe.',
  nabner: () => 'Nabner-Linie (gelb): Die Ziffern auf der Linie sind verschieden, und keine zwei davon sind aufeinanderfolgend.',
  zipper: () => 'Reißverschluss-Linie (lavendel): Gleich weit von der Mitte entfernte Ziffern ergeben dieselbe Summe; bei ungerader Länge ist das die Ziffer in der Mitte.',
  entropic: () => 'Entropie-Linie (braun): Je drei aufeinanderfolgende Zellen enthalten eine kleine (1–3), eine mittlere (4–6) und eine große (7–9) Ziffer.',
  modular: () => 'Modular-Linie (türkis): Je drei aufeinanderfolgende Zellen haben verschiedene Reste beim Teilen durch 3.',
  ten: N => `Zehner-Linie (rot): Die Linie lässt sich in Abschnitte teilen, die jeweils zusammen ${N + 1} ergeben.`,
  between: () => 'Zwischen-Linie (Kreise an den Enden): Die Ziffern auf der Linie liegen echt zwischen den Ziffern in den beiden Kreisen.',
  lockout: N => `Lockout-Linie (Rauten an den Enden): Die Rauten unterscheiden sich um mindestens ${Math.max(1, Math.round(N * 4 / 9))}; die Ziffern auf der Linie liegen nicht zwischen ihnen und sind auch nicht gleich.`,
  parity: () => 'Paritätslinie (rosa): Auf der Linie wechseln sich gerade und ungerade Ziffern ab.',
};

function describeRules(input) {
  if (input && input.layout === 'schroedinger') {
    return [
      'Trage die Ziffern 0–9 ein: Jede Zeile, jede Spalte und jeder 3×3-Block enthält jede der zehn Ziffern genau einmal.',
      'Weil es nur neun Zellen sind, enthält in jeder Zeile, jeder Spalte und jedem Block genau eine Zelle zwei Ziffern (Schrödinger-Zelle).',
    ];
  }
  const d = SE.normalizeDef(input);
  const N = d.digits, G = d.size, R = [];
  const range = N === 10 ? '0–9' : N <= 9 ? `1–${N}` : `1–9 und A–${d.symbols[N - 1]}`;
  const L = d.layout && SE.LAYOUTS[d.layout];
  if (d.layout === 'doppelganger') {
    R.push('Trage die Ziffern 0–9 ein. Jede Zeile, jede Spalte und jeder Block enthält genau eine 0 und acht verschiedene Ziffern von 1–9.');
    R.push('In jeder Zeile, Spalte und jedem Block fehlt also eine Ziffer von 1–9 – sie gehört in das Feld des Randstreifens rechts (Zeilen), unten (Spalten) bzw. unten rechts (Blöcke). Jeder Streifen enthält 1–9 genau einmal.');
    R.push('Für jede 0 gilt: Die Ziffern, die in ihrer Zeile, ihrer Spalte und ihrem Block fehlen, sind drei verschiedene Ziffern.');
  } else if (d.layout === 'cube') {
    R.push('Ein Würfel aus 3×3×3 Zellen, gezeigt als drei Schichten (Blöcke). Jede Schicht enthält 1–9 genau einmal.');
    R.push('Dieselbe Zeile in allen drei Schichten (eine waagrechte Ebene) und dieselbe Spalte in allen drei Schichten (eine senkrechte Ebene) enthalten ebenfalls 1–9 genau einmal.');
  } else if (L) {
    R.push(`${L.grids.length} überlappende 9×9-Sudokus: In jedem Gitter enthält jede Zeile, jede Spalte und jeder 3×3-Block die Ziffern 1–9 genau einmal. Zellen in einer Überlappung gehören zu beiden Gittern.`);
    if (L.tenth === 'boxes') R.push('Die mittleren Blöcke der neun Gitter bilden zusammen ein zehntes Sudoku.');
    if (L.tenth === 'centers') R.push('Die Mittelzellen aller Blöcke bilden zusammen ein zehntes Sudoku (je Gitter ein 3×3-Block davon).');
  } else if (d.grids.length > 1) {
    R.push(`${d.grids.length} überlappende Gitter: In jedem Gitter enthält jede Zeile, Spalte und Region die Ziffern ${range} genau einmal.`);
  } else if (d.regions) {
    R.push(`Trage die Ziffern ${range} so ein, dass jede Zeile, jede Spalte und jede dick umrandete Region jede Ziffer genau einmal enthält.`);
  } else {
    R.push(`Trage die Ziffern ${range} so ein, dass jede Zeile, jede Spalte und jeder ${d.box[0]}×${d.box[1]}-Block jede Ziffer genau einmal enthält.`);
  }
  if (d.torus) R.push('Toroidal: Das Gitter ist an den Rändern verbunden – oben grenzt an unten, links an rechts. Regionen dürfen über den Rand weiterlaufen; Nachbarschaftsregeln gelten über den Rand hinweg.');
  if (d.diagonal === 'both') R.push('Auch die beiden Hauptdiagonalen enthalten jede Ziffer genau einmal.');
  if (d.diagonal === 'main') R.push('Auch die Diagonale von links oben nach rechts unten enthält jede Ziffer genau einmal.');
  if (d.diagonal === 'anti') R.push('Auch die Diagonale von rechts oben nach links unten enthält jede Ziffer genau einmal.');
  if (d.windoku) R.push('Windoku/Hyper: Die grau hinterlegten Fenster enthalten ebenfalls jede Ziffer genau einmal.');
  if (d.asterisk) R.push('Asterisk: Die neun grau markierten Zellen (Sternform) enthalten 1–9 genau einmal.');
  if (d.girandola) R.push('Girandola: Die neun grau markierten Zellen (Windrad) enthalten 1–9 genau einmal.');
  if (d.centerDot) R.push('Center Dot: Die Mittelzellen der neun Blöcke enthalten 1–9 genau einmal.');
  if (d.argyle) R.push('Argyle: Auf den eingezeichneten Diagonalen wiederholt sich keine Ziffer.');
  if (d.disjointGroups) R.push('Disjunkte Gruppen: Zellen an derselben Position in ihren Blöcken (z. B. alle Blockmitten) enthalten jede Ziffer genau einmal.');
  if (d.extraRegions.length) R.push('Zusatzregionen: In den grau hinterlegten Bereichen wiederholt sich keine Ziffer.');
  if (d.antiKnight) R.push('Anti-Springer: Zellen, die einen Springerzug voneinander entfernt sind, enthalten nicht dieselbe Ziffer.');
  if (d.antiKing) R.push(`${/no-touch/i.test(d.title) ? 'No-Touch' : 'Anti-König'}: Diagonal benachbarte Zellen enthalten nicht dieselbe Ziffer.`);
  if (d.antiQueen && d.antiQueen.length) R.push(d.antiQueen.length === N ? 'Anti-Dame: Gleiche Ziffern stehen nie auf einer gemeinsamen Diagonale.' : `Anti-Dame: Die ${SE.joinDe(d.antiQueen.map(String))} steht nie zweimal auf einer gemeinsamen Diagonale.`);
  if (d.nonConsecutive) R.push('Nicht-benachbart: Waagrecht oder senkrecht benachbarte Zellen enthalten keine aufeinanderfolgenden Ziffern.');
  if (d.cages.length) R.push(d.killerDistinct ? 'Killer-Käfige: Die Ziffern in einem gestrichelten Käfig ergeben die kleine Zahl in der Ecke und wiederholen sich im Käfig nicht.' : 'Käfige: Die Ziffern in einem gestrichelten Käfig ergeben die kleine Zahl in der Ecke (Wiederholungen erlaubt).');
  if (d.thermos.length) R.push('Thermometer: Vom Kolben aus steigen die Ziffern entlang des Thermometers streng an.');
  if (d.arrows.length) R.push('Pfeile: Die Ziffer im Kreis ist die Summe der Ziffern auf dem Pfeil (Ziffern dürfen sich auf dem Pfeil wiederholen, wenn die Regeln es erlauben).');
  if (d.sums.length) R.push('Summenlinien: Die Ziffern auf der Linie ergeben die angegebene Summe.');
  if (d.littleKillers.length) R.push('Little Killer: Die Zahl außen gibt die Summe der Ziffern auf der Diagonale in Pfeilrichtung an (Wiederholungen erlaubt).');
  if (d.kropkiWhite.length || d.whiteNegative) R.push(d.kropkiBlack.length || d.kropkiNegative ? 'Kropki, weißer Punkt: Die beiden Ziffern sind aufeinanderfolgend.' : 'Weißer Punkt: Die beiden Ziffern sind aufeinanderfolgend.');
  if (d.kropkiBlack.length) R.push('Kropki, schwarzer Punkt: Eine der beiden Ziffern ist das Doppelte der anderen.');
  if (d.kropkiNegative) R.push('Negative Regel: Wo kein Punkt ist, sind die Ziffern weder aufeinanderfolgend noch im Verhältnis 1:2. (Zwischen 1 und 2 kann jeder der beiden Punkte stehen.)');
  else if (d.whiteNegative) R.push('Negative Regel: Wo kein Punkt ist, sind die beiden Ziffern nicht aufeinanderfolgend.');
  if (d.diffs.length) R.push('Differenz: Die Zahl zwischen zwei Zellen ist der Unterschied ihrer Ziffern.');
  if (d.ratios.length) R.push('Verhältnis: Die Zahl zwischen zwei Zellen gibt an, das Wievielfache die größere Ziffer von der kleineren ist.');
  if (d.xvX.length || d.xvV.length) R.push('XV: Bei X ergeben die beiden Ziffern zusammen 10, bei V zusammen 5.');
  if (d.xvNegative) R.push('Negative Regel: Wo kein X oder V steht, ist die Summe weder 5 noch 10.');
  if (d.greater.length) R.push('Größer/Kleiner: Das Zeichen zwischen zwei Zellen zeigt auf die kleinere Ziffer.');
  if (d.even.length || d.odd.length) R.push('Gerade/Ungerade: In einem grauen Quadrat steht eine gerade, in einem grauen Kreis eine ungerade Ziffer.');
  if (d.fortress.length) R.push('Festung: Jede graue Zelle enthält eine größere Ziffer als ihre waagrecht und senkrecht benachbarten weißen Zellen.');
  const outsideTypes = new Set(d.outside.map(o => o.type));
  if (outsideTypes.has('sandwich')) R.push(`Sandwich: Die Zahl am Rand ist die Summe der Ziffern zwischen der 1 und der ${N} in dieser Zeile bzw. Spalte.`);
  if (outsideTypes.has('skyscraper')) R.push('Hochhaus: Jede Ziffer ist ein Hochhaus dieser Höhe. Die Zahl am Rand gibt an, wie viele Häuser man von dort aus sieht – höhere verdecken niedrigere.');
  if (outsideTypes.has('room')) R.push('Nummerierte Räume: Steht in der ersten Zelle (vom Hinweis aus) die Ziffer X, so steht die Hinweiszahl in der X-ten Zelle dieser Zeile bzw. Spalte.');
  if (outsideTypes.has('outside')) R.push('Außen-Sudoku: Die Ziffern am Rand stehen in den ersten drei Zellen der Zeile bzw. Spalte, von dieser Seite aus gesehen.');
  for (const t of new Set(d.lines.map(l => l.type))) if (LINE_RULES[t]) R.push(LINE_RULES[t](N));
  if (d.quads.length) R.push('Quadrupel: Die Ziffern in einem Kreis an einer Kreuzung kommen in den vier angrenzenden Zellen vor (mehrfach genannte auch mehrfach).');
  if (d.magic.length) R.push('Magisches Quadrat: Im markierten 3×3-Bereich ergibt jede Zeile, jede Spalte und jede Diagonale die Summe 15.');
  const ix = new Set(d.indexing.map(x => x.type));
  if (ix.has('col')) R.push('Spalten-Indizierung: Steht in einer markierten Zelle der Spalte k die Ziffer X, so steht in derselben Zeile in Spalte X die Ziffer k.');
  if (ix.has('row')) R.push('Zeilen-Indizierung: Steht in einer markierten Zelle der Zeile k die Ziffer X, so steht in derselben Spalte in Zeile X die Ziffer k.');
  if (ix.has('box')) R.push('Block-Indizierung: Steht an der markierten Position k eines Blocks die Ziffer X, so steht an Position X desselben Blocks die Ziffer k (Positionen von links oben zeilenweise 1–9).');
  if (d.fog) R.push('Nebel: Das Gitter liegt im Nebel. Sichtbar sind nur die Umgebungen der Vorgaben; jede richtig eingetragene Ziffer lichtet den Nebel um ihre Zelle.');
  return R;
}

SE.describeRules = describeRules;
})();
