# Sudoku-Löser

Spielen und lösen in einem: eine Oberfläche zum Selberlösen (Notizen, Farben, intelligente
Hervorhebungen, Tipps) und ein Löser, der Schritt für Schritt **wie ein Mensch** vorgeht und
jeden Schritt auf Deutsch erklärt – vom Nackten Einer bis zum Phistomefel-Ring. Über 60
Varianten, von Killer über Linien-Sudokus bis Samurai, Doppelgänger und Schrödinger.
Reines JavaScript, keine Abhängigkeiten.

## Starten

**Im Browser:** `index.html` öffnen. Am besten über einen kleinen Webserver
(z. B. `python3 -m http.server` im Ordner `sudoku-loeser`), dann rechnen Löser und Generator in
einem eigenen Hintergrund-Thread. Ein Doppelklick auf die Datei geht auch – dann rechnet alles
im Hauptthread.

**Ohne Internet / als eine Datei:** Im Ordner `offline/` liegt dieselbe Seite fertig gebündelt.

- `offline/sudoku_werkstatt.py` mit Python 3.7 oder neuer starten (`python sudoku_werkstatt.py`).
  Das Skript enthält die ganze Seite, startet einen kleinen Webserver nur für diesen Rechner
  (`http://127.0.0.1:8000/`) und öffnet den Browser. Beenden mit Strg+C. Mit `--speichern` schreibt
  es stattdessen `sudoku-werkstatt.html` neben sich.
- `offline/sudoku-werkstatt.html` läuft auch einfach per Doppelklick; dann rechnet der Löser im
  Hauptthread statt im Hintergrund.
- Ohne die Claude-Ansicht fehlen nur „Mit Claude lesen“ und freie Fragen an Claude; Bilderkennung,
  Bot-Knöpfe und Vorspielen laufen vollständig im Browser. Neu bauen mit
  `node tools/build-offline.js`.

### Spielen

- **Rätsel wählen** öffnet die Bibliothek: ein Beispiel pro Variante (alle eindeutig und ohne
  Raten lösbar), sortiert nach Gruppen. **Neu** erzeugt ein frisches Zufallsrätsel derselben
  Variante; der Generator ergänzt so lange Vorgaben, bis es ohne Raten lösbar ist.
- **Eingabe** wie bei SudokuPad: Zelle antippen oder ziehen (mehrere Zellen), Ziffern über
  Tastatur oder Tastenfeld. Vier Modi: **Ziffer** (Z), **Ecke** (X, oder Shift+Ziffer),
  **Mitte** (C, oder Strg+Ziffer), **Farbe** (V) mit neun Farben – mehrere Farben teilen eine
  Zelle in Tortenstücke. Doppelklick wählt alle Zellen mit derselben Ziffer bzw. Farbe.
  Leertaste wechselt den Modus, Pfeiltasten bewegen, Strg+Z/Strg+Y für Rückgängig/Wiederholen.
- **Hervorhebungen:** gleiche Ziffern (auch in Notizen), Zellen, die die gewählte Zelle sieht
  (inklusive Springer, König usw.), Regelverstöße in Rot – auch bei Käfigen, Pfeilen,
  Sandwich-Summen, Linien und allen anderen Regeln. Optional: automatische Kandidaten und
  sofortige Fehleranzeige. Ohne Auswahl hebt ein Druck auf eine Ziffer diese überall hervor.
  **Kandidaten notieren** schreibt alle noch möglichen Ziffern als Mittel-Notizen in die leeren
  Zellen (rückgängig machbar).
- **Tipp** sucht mit dem menschlichen Löser den nächsten Schritt ab dem eigenen Spielstand,
  nennt erst nur die Technik, zeigt sie auf Wunsch auf dem Gitter (mit Kandidaten, Streichungen
  und Ketten) und trägt die gefundene Ziffer ein. **Prüfen** vergleicht mit der Lösung.
- **Regeln** erklärt alle Regeln des geladenen Rätsels in Sätzen.
- **Lösungsweg** zeigt den kompletten Weg mit Schwierigkeit und Technik-Statistik. Jeder Schritt
  lässt sich auf dem Gitter ansehen; „Bis hier übernehmen“ trägt den Stand ein.
- Der Spielstand (inklusive Notizen, Farben und Zeit) bleibt im Browser gespeichert.
  Hell/Dunkel folgt dem System.

### Aus einem Bild

**Aus Bild** (oder ein Bild einfach auf die Seite ziehen bzw. mit Strg+V einfügen) liest ein
Sudoku aus einem Foto oder Screenshot:

- Die Seite sucht das Gitter selbst und zeigt die vier Ecken an. Sitzen sie nicht genau, zieht
  man sie mit Finger oder Maus an die richtige Stelle; die Vorschau der Gitterlinien zeigt
  sofort, ob es passt. Die Größe (4×4 bis 16×16) wird erkannt oder lässt sich wählen.
- **Ziffern erkennen** liest die Ziffern direkt im Browser (ohne Internet). Ergibt das gelesene
  Rätsel keine Lösung, probiert die Seite bei unsicheren Zellen die zweitbeste Lesart, bis es
  eindeutig lösbar ist.
- Danach öffnet sich der Editor: Das Bild liegt zum Vergleich blass unter dem Gitter, unsichere
  oder korrigierte Zellen sind markiert. Fehler überschreibt man einfach, **Stimmt so – spielen**
  startet das Rätsel.
- **Mit Claude lesen** (nur in der Claude-Ansicht der Seite) liest zusätzlich Varianten-Elemente
  wie Käfige, Thermometer, Pfeile, Linien, Kropki-Punkte und Außenhinweise. Ungültige Teile der
  Antwort werden verworfen und im Hinweis genannt.

Im Editor nimmt **Als Text importieren** außerdem einfache Ziffernfolgen (z. B. 81 Zeichen für 9×9, `.`/`0`/`-`
für leer, Leerzeichen und Rahmen werden ignoriert) oder JSON an.

### Löse-Bot

Der Reiter **Bot** ist ein Chat mit dem Löser:

- Knöpfe für die häufigsten Fragen: **Nächster Schritt** (ab dem eigenen Spielstand, mit
  „Auf dem Gitter zeigen“, „Was heißt das?“ und „eintragen“), **Erklär das genauer**, **Was passt in
  die gewählte Zelle?**, **Hab ich Fehler?**, **Wie schwer ist es?**
- **Löse es Schritt für Schritt vor** spielt den ganzen Lösungsweg auf dem Gitter ab – langsam,
  mittel oder schnell, mit Pause, Einzelschritt und „Bis zum Ende“. Ein Tipp aufs Gitter hält an.
- Freie Fragen („Was ist ein X-Wing?“, „Was passt in Z3S4?“, „Welche Regeln gelten?“) beantwortet
  der Bot selbst. In der Claude-Ansicht antwortet Claude auf beliebige Fragen und benutzt dabei
  die Werkzeuge der Seite (nächster Schritt, Kandidaten, Prüfen, Hervorheben, Eintragen,
  Vorspielen). Ohne Claude funktioniert alles andere genauso.

### Eigene Rätsel bauen

**Bearbeiten** öffnet den Editor mit dem aktuellen Rätsel (oder **Leer anlegen** für eine neue
Form – 4×4 bis 16×16 oder eine der Mehrgitter-Formen). Werkzeuge: Vorgaben, Käfig, Thermometer,
Pfeil, Summenlinie, alle Linienarten, Kropki weiß/schwarz, X/V, Differenz, Verhältnis,
Größer/Kleiner, Quadrupel, Gerade/Ungerade, Festung, Extra-Region, Regionen (Jigsaw),
Außenhinweise (Sandwich, Hochhaus, Nummerierte Räume, Außen-Sudoku), Little Killer,
Magisches Quadrat, Indizierung und Radierer. Globale Regeln (Diagonalen, Windoku, Anti-Springer,
Anti-König, Anti-Dame, Non-Consecutive, Disjunkte Gruppen, Torus, Asterisk, Girandola,
Center Dot, Argyle, Nebel, negative Kropki/XV) sind Schalter. **Eindeutigkeit prüfen** zählt die
Lösungen und bewertet die Schwierigkeit; JSON lässt sich exportieren und importieren. Ein Rätsel
aus der Zeitung oder vom Bildschirm holt man am schnellsten mit **Aus Bild**.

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
eindeutigen Lösung passen (keine falsche Streichung, kein falsches Setzen). Mit
`node test/run-tests.js 1 alle` laufen alle über 60 Varianten (dauert einige Minuten).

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

| Gruppe | Varianten |
|---|---|
| Grundformen | Klassisch (4×4 bis 16×16), Chaos/Jigsaw, Toroidal (Wrap-Around, Regionen laufen über den Rand) |
| Zusatzregionen | X-Sudoku (Diagonalen), Windoku/Hypersudoku, Asterisk, Girandola, Center Dot, Argyle, Disjoint Groups, Extra Regions |
| Verbote | Anti-Springer, Anti-König, No-Touch, Anti-Dame, Non-Consecutive |
| Summen | Killer (auch Samurai-Killer), Pfeil, Little Killer, Sandwich, Skyscraper (Hochhaus), Numbered Rooms, Outside |
| Linien | Thermo, German Whispers, Dutch Whispers, Renban, Palindrom, Region Sum Lines, Nabner, Zipper, Entropic, Modular, Ten Lines, Between, Lockout, Parity |
| Markierungen | Kropki, Consecutive Pairs, XV, Difference, Ratio, Größer/Kleiner, Quadrupel, Gerade/Ungerade, Fortress |
| Besondere Regeln | Magic Square, Spalten-/Zeilen-/Block-Indizierung, Fog of War, Doppelgänger, Würfel/3D (Sudo-Cube), Schrödinger |
| Mehrere Gitter | Samurai (Gattai-5), Gattai-8, Flower, Butterfly, Sohei, Zwilling/Gattai-3 (Overlapping), Clueless 1, Clueless Explosion |

Alle Regeln sind frei kombinierbar (z. B. Killer-X oder Thermo mit Anti-Springer).
Hinweise zu einzelnen Varianten:

- **Block-Indizierung** ist analog zu Spalten-/Zeilen-Indizierung definiert: Die Ziffer an Position
  *p* eines markierten Blocks *b* gibt an, an welcher Position von Block *b* die Ziffer *p* steht.
- **Gattai-8** verwendet eine feste Anordnung aus acht Gittern (oben drei, Mitte zwei, unten drei,
  jeweils über 3×3-Ecken verbunden).
- **3D/Cube** ist als Sudo-Cube (3×3×3-Würfel, drei Schichten) umgesetzt.
- **Schrödinger** (Ziffern 0–9, je Haus eine Zelle mit zwei Ziffern) hat ein eigenes Modell; der
  Löser prüft und löst es per Backtracking, zeigt aber keinen menschlichen Lösungsweg.
- **Fog of War** ist eine Spielmechanik: Sichtbar sind die Umgebung der Vorgaben und richtig
  eingetragener Ziffern. Der Löser selbst sieht das ganze Gitter.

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
`layout` (`samurai`, `gattai8`, `flower`, `butterfly`, `sohei`, `twin`, `triple`, `clueless`,
`explosion`, `doppelganger`, `cube`, `schroedinger`), `windoku`, `antiKnight`, `antiKing`,
`antiQueen` (Liste der Ziffern), `nonConsecutive`, `disjointGroups`, `torus`, `asterisk`,
`girandola`, `centerDot`, `argyle`, `fog`, `killerDistinct` (Standard `true`),
`cageLayout` + `cageSums`, `sums` (Summenlinien, `{ "sum": 20, "cells": [...] }`),
`lines` (`{ "type": "renban", "cells": [...] }`, Typen: `whisper`, `dutch`, `renban`,
`palindrome`, `regionSum`, `nabner`, `zipper`, `entropic`, `modular`, `ten`, `between`,
`lockout`, `parity`), `littleKillers` (`{ "at": "Z0S1", "dir": "dr", "sum": 25 }`),
`outside` (`{ "type": "sandwich", "side": "T", "index": 3, "value": 12 }`, Typen `sandwich`,
`skyscraper`, `room`, `outside`), `differences`, `ratios`, `quads`, `fortress`, `magic`,
`indexColumns`/`indexRows`/`indexBoxes`, `extraRegions`. Bei Mehrgitter-Formen ist `givens`
eine Liste mit einer Zeichenkette pro Gitter. Am einfachsten baut man ein Rätsel im Editor und
exportiert es.
Für ein klassisches Rätsel genügt die Ziffernfolge (0 oder `.` für leer).

## Grenzen

Die allerschwersten klassischen Rätsel (z. B. „Inkala“ oder „Easter Monster“) und manche
minimalen Nicht-benachbart- oder Anti-Springer-Rätsel brauchen trotz Ketten noch einen oder
mehrere Rateschritte. Diese werden als „Raten (Ausprobieren)“ ausgewiesen. Die Lösung wird
immer per Backtracking geprüft.

Einige Generatoren brauchen länger (Little Killer, Nummerierte Räume, Sandwich, Gattai-8,
Clueless), weil sie Hinweise so lange ergänzen, bis das Rätsel eindeutig und ohne Raten lösbar
ist. Das Erzeugen lässt sich in der Oberfläche jederzeit abbrechen.

Deconstruction-Sudoku ist noch nicht enthalten: Dafür gibt es keine einheitliche Regel.

Die Bilderkennung im Browser liest Ziffern in gedruckten oder digitalen Gittern gut; bei
Handschrift, starkem Schatten oder stark gewölbtem Papier lohnt der Blick auf das unterlegte
Bild. Varianten-Elemente (Käfige, Linien, Punkte …) liest nur „Mit Claude lesen“.

## Aufbau

| Datei | Inhalt |
|---|---|
| `js/core.js` | Bit-Hilfen, Einlesen und Kompilieren der Regeln (Häuser, Sichtbarkeit, Relationen, Summen) |
| `js/state.js` | Spielstand mit Kandidaten als Bitmasken |
| `js/analysis.js` | Käfig- und Summen-Analyse, Relationen, Prüfung einer fertigen Lösung |
| `js/techniques.js` | Die menschlichen Techniken mit Erklärtexten und Hervorhebungen |
| `js/chains.js` | X-/XY-Ketten, AIC und Forcing-Ketten |
| `js/solver.js` | Lösungsschleife, Backtracking, Bewertung |
| `js/generator.js` | Zufallsrätsel für alle Varianten (Katalog `VARIANT_LIST`) |
| `js/schroedinger.js` | Schrödinger-Sudoku und die gemeinsamen Rechenaufgaben (`runTask`) |
| `js/rules.js` | Regeltexte für jedes Rätsel |
| `js/examples.js` | Beispielrätsel (erzeugt mit `tools/make-examples.js`) |
| `js/board.js` | Zeichnet das Gitter mit allen Varianten-Elementen als SVG |
| `js/ocr.js` | Bilderkennung: Gitter finden, entzerren, Größe und Ziffern lesen |
| `js/import.js` | Dialog „Aus Bild“, Reparatur über den Löser, Lesen mit Claude |
| `js/bot.js` | Löse-Bot: Chat, Erklärungen, Vorspielen, Claude mit Seiten-Werkzeugen |
| `js/app.js`, `index.html`, `style.css` | Oberfläche: Spielen, Tipps, Lösungsweg, Bibliothek, Editor |
| `js/worker.js` | Hintergrund-Thread für Löser und Generator |
| `cli.js` | Kommandozeile |
| `tools/build-offline.js` | Baut `offline/sudoku-werkstatt.html` und den Python-Starter `offline/sudoku_werkstatt.py` |
