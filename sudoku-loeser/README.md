# Sudoku-Löser

Löst Sudokus Schritt für Schritt **wie ein Mensch** und erklärt jeden Schritt auf Deutsch – vom
Nackten Einer bis zum Phistomefel-Ring. Neben klassischen Sudokus versteht er viele Varianten,
allen voran **Killer-Sudokus**. Reines JavaScript, keine Abhängigkeiten.

## Starten

**Im Browser:** `index.html` öffnen (ein Doppelklick reicht, es braucht keinen Server).

- Tab **Rätsel**: Beispiel laden, Zufallsrätsel erzeugen oder selbst eingeben. Mit den Werkzeugen
  setzt man Ziffern, Käfige, Thermometer, Pfeile, Kropki-Punkte, X/V, Größer-Zeichen,
  Gerade/Ungerade, Flüsterlinien, Palindrome, Summenlinien und eigene Regionen (Jigsaw).
  Regeln wie Diagonalen, Windoku, Anti-Springer, Anti-König oder Nicht-benachbart sind Schalter.
- **Lösen** öffnet den Tab **Lösungsweg**: Mit Weiter/Zurück (oder ←/→) geht man durch die
  Schritte. Das Gitter zeigt die Kandidaten, die beteiligten Zellen und was gestrichen oder
  gesetzt wird.
- Unter *Importieren / Exportieren* lässt sich jedes Rätsel als JSON speichern und laden.

**Auf der Kommandozeile** (Node.js ≥ 16):

```bash
node cli.js 800000000003600000070090200050007000000045700000100030001000068008500010090000400
```

```bash
node cli.js --liste
```

```bash
node cli.js --beispiel killer
```

```bash
node cli.js --zufall thermo --kurz
```

```bash
node cli.js mein-raetsel.json --kein-raten
```

**Tests:**

```bash
node test/run-tests.js 8
```

Die Tests prüfen alle Beispiele und 8 Zufallsrätsel pro Variante: Jeder Schritt muss zur
eindeutigen Lösung passen (keine falsche Streichung, kein falsches Setzen).

## Techniken

Der Löser probiert die Techniken immer von leicht nach schwer. Die schwerste benutzte
Technik bestimmt die Bewertung (Leicht · Mittel · Schwer · Sehr schwer · Extrem · Nur mit Raten).

| Stufe | Techniken |
|---|---|
| Leicht | Letzte freie Zelle, Nackter Einer, Versteckter Einer, Varianten-Regeln (Thermo, Kropki, XV, …), Käfig-Kombinationen |
| Mittel | Summen (Pfeile, Summenlinien), Zeigende Kandidaten (Pointing), Box-Linien-Reduktion (Claiming), Käfig-Zeiger, 45-Regel (Innies/Outies), Varianten-Ketten, Nackte und versteckte Paare |
| Schwer | Nackte und versteckte Tripel, **Phistomefel-Ring**, X-Wing, Skyscraper, 2-String-Kite, Turbot-Fisch, XY-Wing |
| Sehr schwer | Nackte und versteckte Quadrupel, XYZ-Wing, W-Wing, Swordfish, Jellyfish, Finned/Sashimi X-Wing, Empty Rectangle, Eindeutige Rechtecke (Typ 1–5, verstecktes Rechteck), BUG+1, **WXYZ-Wing**, Finned/Sashimi Swordfish, X-Kette |
| Extrem | Finned/Sashimi Jellyfish, XY-Kette, Alternierende Ketten (AIC), Forcing-Ketten |
| Nur mit Raten | Ausprobieren – nur, wenn nichts anderes mehr greift; solche Schritte sind markiert |

Nackte und versteckte Gruppen (Paar, Tripel, Quadrupel) werden in Zeilen, Spalten, Blöcken und
weiteren Häusern gesucht (Diagonalen, Fenster, Regionen), nackte Gruppen auch in Killer-Käfigen.

Der **Phistomefel-Ring** gilt in jedem 9×9-Sudoku mit Standardblöcken: Die 16 Eckfelder
(Zeilen 1, 2, 8, 9 × Spalten 1, 2, 8, 9) enthalten dieselben Ziffern wie der Ring aus 16 Feldern
um die Mitte (Rand von Z3–7/S3–7). Der Löser zählt für jede Ziffer, wie oft sie auf beiden Seiten
noch vorkommen kann, und streicht oder setzt, was nicht dazu passt.

Eindeutigkeits-Techniken (Rechtecke, BUG+1) werden nur bei klassischen Rätseln benutzt, die
nachweislich genau eine Lösung haben.

## Varianten

Klassisch (4×4 bis 16×16), Killer (auch mit Wiederholung im Käfig), Killer-X, X-Sudoku
(Diagonalen), Windoku/Hyper, Jigsaw (eigene Regionen), Anti-Springer, Anti-König,
Nicht-benachbart, Disjunkte Gruppen, Thermometer, Pfeil, Kropki (weiß/schwarz, auch „alle Punkte
gegeben“), XV (auch „alle Zeichen gegeben“), Größer/Kleiner, Gerade/Ungerade, Deutsche
Flüsterlinien, Palindrome, Summenlinien/Little Killer und zusätzliche Regionen – beliebig
kombinierbar.

## JSON-Format

Zellen schreibt man als `"Z3S7"` (Zeile 3, Spalte 7), `"r3c7"` oder `[3, 7]`.

```json
{
  "title": "Mein Killer",
  "givens": "000000000000000000000000000000000000000000000000000000000000000000000000000000000",
  "cages": [
    { "sum": 15, "cells": ["Z1S1", "Z1S2"] },
    { "sum": 7, "cells": ["Z2S1", "Z3S1"] }
  ],
  "diagonal": false,
  "thermos": [["Z5S1", "Z5S2", "Z5S3"]],
  "arrows": [{ "circle": "Z9S9", "path": ["Z8S8", "Z7S7"] }],
  "kropki": { "white": [["Z1S5", "Z1S6"]], "black": [], "negative": false },
  "xv": { "x": [], "v": [], "negative": false },
  "greater": [["Z4S4", "Z4S5"]],
  "even": ["Z6S6"],
  "odd": ["Z6S7"],
  "whispers": [["Z7S1", "Z8S2", "Z9S3"]]
}
```

Weitere Felder: `size`, `box` (z. B. `[2, 3]`), `regions` (81 Zeichen, eine Kennung pro Region),
`windoku`, `antiKnight`, `antiKing`, `nonConsecutive`, `disjointGroups`,
`killerDistinct` (Standard `true`), `cageLayout` + `cageSums`, `sums` (Summenlinien,
`{ "sum": 20, "cells": [...] }`), `palindromes`, `extraRegions`.
Für ein klassisches Rätsel genügt die Ziffernfolge (0 oder `.` für leer).

## Grenzen

Die allerschwersten klassischen Rätsel (z. B. „Inkala“ oder „Easter Monster“) und manche
minimalen Nicht-benachbart- oder Anti-Springer-Rätsel brauchen trotz Ketten noch einen oder
mehrere Rateschritte. Diese werden als „Raten (Ausprobieren)“ ausgewiesen. Die Lösung wird
immer per Backtracking geprüft.

## Aufbau

| Datei | Inhalt |
|---|---|
| `js/core.js` | Bit-Hilfen, Einlesen und Kompilieren der Regeln (Häuser, Sichtbarkeit, Relationen, Summen) |
| `js/state.js` | Spielstand mit Kandidaten als Bitmasken |
| `js/analysis.js` | Käfig- und Summen-Analyse, Relationen, Prüfung einer fertigen Lösung |
| `js/techniques.js` | Die menschlichen Techniken mit Erklärtexten und Hervorhebungen |
| `js/chains.js` | X-/XY-Ketten, AIC und Forcing-Ketten |
| `js/solver.js` | Lösungsschleife, Backtracking, Bewertung |
| `js/generator.js` | Zufallsrätsel für alle Varianten |
| `js/examples.js` | Beispielrätsel (erzeugt mit `tools/make-examples.js`) |
| `js/ui.js`, `index.html`, `style.css` | Oberfläche |
| `cli.js` | Kommandozeile |
