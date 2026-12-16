/* Beispielrätsel – erzeugt mit tools/make-examples.js (alle eindeutig und ohne Raten lösbar). */
(function () {
const EXAMPLES = [
 {
  "id": "klassisch-leicht",
  "name": "Klassisch · leicht",
  "desc": "Nur Einer – zum Kennenlernen.",
  "def": {
   "size": 9,
   "givens": "....45..1...3...5..75...4.3......52...92.81...43......6.2...98..8...6...9..81....",
   "title": "Klassisch · leicht"
  }
 },
 {
  "id": "klassisch-mittel",
  "name": "Klassisch · mittel",
  "desc": "Braucht eingesperrte Kandidaten oder Paare.",
  "def": {
   "size": 9,
   "givens": ".97..4.6.83.7......41.3.9...8.......67..1..23.......1...8.4.79......8.35.2.3..68.",
   "title": "Klassisch · mittel"
  }
 },
 {
  "id": "klassisch-schwer",
  "name": "Klassisch · schwer",
  "desc": "X-Wing, Skyscraper oder XY-Wing.",
  "def": {
   "size": 9,
   "givens": "..9.2.3...2......75....68..9..5...3..5.243.6..7...9..8..86....27......1...2.3.4..",
   "title": "Klassisch · schwer"
  }
 },
 {
  "id": "klassisch-sehr-schwer",
  "name": "Klassisch · sehr schwer",
  "desc": "Fische, Ketten oder Eindeutigkeit.",
  "def": {
   "size": 9,
   "givens": "........41..9486....72..1.....8.1..6.3.....7.6..3.9.....9..65....5132..87........",
   "title": "Klassisch · sehr schwer"
  }
 },
 {
  "id": "phistomefel",
  "name": "Klassisch · Phistomefel-Ring",
  "desc": "Ecken und Ring enthalten dieselben Ziffern.",
  "def": {
   "size": 9,
   "givens": "....5..7..5....4.1..2..4..974...9...2..3..7.....2....6....1.5.8...43......96.5.3.",
   "title": "Klassisch · Phistomefel-Ring"
  }
 },
 {
  "id": "killer",
  "name": "Killer",
  "desc": "Käfig-Summen statt Vorgaben – mit 45-Regel.",
  "def": {
   "size": 9,
   "givens": "................................................................................7",
   "cages": [
    {
     "sum": 19,
     "cells": [
      "Z1S8",
      "Z1S9",
      "Z2S9",
      "Z2S8"
     ]
    },
    {
     "sum": 13,
     "cells": [
      "Z4S6",
      "Z5S6"
     ]
    },
    {
     "sum": 16,
     "cells": [
      "Z4S7",
      "Z4S8",
      "Z5S7"
     ]
    },
    {
     "sum": 17,
     "cells": [
      "Z4S5",
      "Z4S4",
      "Z3S4"
     ]
    },
    {
     "sum": 13,
     "cells": [
      "Z8S1",
      "Z9S1",
      "Z7S1",
      "Z7S2"
     ]
    },
    {
     "sum": 25,
     "cells": [
      "Z7S8",
      "Z7S9",
      "Z6S8",
      "Z7S7",
      "Z6S7"
     ]
    },
    {
     "sum": 4,
     "cells": [
      "Z3S3",
      "Z3S2"
     ]
    },
    {
     "sum": 19,
     "cells": [
      "Z1S4",
      "Z1S3",
      "Z2S3",
      "Z1S5"
     ]
    },
    {
     "sum": 10,
     "cells": [
      "Z6S6",
      "Z7S6"
     ]
    },
    {
     "sum": 16,
     "cells": [
      "Z3S1",
      "Z4S1",
      "Z2S1",
      "Z5S1"
     ]
    },
    {
     "sum": 22,
     "cells": [
      "Z8S8",
      "Z9S8",
      "Z9S9",
      "Z8S9"
     ]
    },
    {
     "sum": 15,
     "cells": [
      "Z7S5",
      "Z6S5"
     ]
    },
    {
     "sum": 19,
     "cells": [
      "Z1S6",
      "Z1S7",
      "Z2S7",
      "Z2S6"
     ]
    },
    {
     "sum": 13,
     "cells": [
      "Z5S3",
      "Z6S3",
      "Z4S3"
     ]
    },
    {
     "sum": 20,
     "cells": [
      "Z3S8",
      "Z3S9",
      "Z3S7"
     ]
    },
    {
     "sum": 10,
     "cells": [
      "Z9S2",
      "Z8S2"
     ]
    },
    {
     "sum": 7,
     "cells": [
      "Z2S4",
      "Z2S5"
     ]
    },
    {
     "sum": 9,
     "cells": [
      "Z5S5",
      "Z5S4",
      "Z6S4"
     ]
    },
    {
     "sum": 27,
     "cells": [
      "Z9S3",
      "Z8S3",
      "Z9S4",
      "Z8S4"
     ]
    },
    {
     "sum": 17,
     "cells": [
      "Z5S8",
      "Z5S9",
      "Z6S9",
      "Z4S9"
     ]
    },
    {
     "sum": 10,
     "cells": [
      "Z4S2",
      "Z5S2"
     ]
    },
    {
     "sum": 24,
     "cells": [
      "Z2S2",
      "Z1S2",
      "Z1S1"
     ]
    },
    {
     "sum": 10,
     "cells": [
      "Z9S7",
      "Z9S6"
     ]
    },
    {
     "sum": 12,
     "cells": [
      "Z7S3",
      "Z7S4"
     ]
    },
    {
     "sum": 14,
     "cells": [
      "Z6S2",
      "Z6S1"
     ]
    },
    {
     "sum": 6,
     "cells": [
      "Z9S5",
      "Z8S5"
     ]
    },
    {
     "sum": 11,
     "cells": [
      "Z3S6",
      "Z3S5"
     ]
    },
    {
     "sum": 7,
     "cells": [
      "Z8S6",
      "Z8S7"
     ]
    }
   ],
   "title": "Killer"
  }
 },
 {
  "id": "killer-gross",
  "name": "Killer · große Käfige",
  "desc": "Größere Käfige, mehr Kombinationen.",
  "def": {
   "size": 9,
   "givens": ".......2......9..........................2..8....................................",
   "cages": [
    {
     "sum": 18,
     "cells": [
      "Z7S1",
      "Z6S1",
      "Z5S1",
      "Z4S1"
     ]
    },
    {
     "sum": 15,
     "cells": [
      "Z3S1",
      "Z3S2",
      "Z3S3",
      "Z4S3"
     ]
    },
    {
     "sum": 14,
     "cells": [
      "Z3S8",
      "Z3S9"
     ]
    },
    {
     "sum": 28,
     "cells": [
      "Z4S7",
      "Z4S6",
      "Z4S8",
      "Z5S7",
      "Z3S7"
     ]
    },
    {
     "sum": 12,
     "cells": [
      "Z8S2",
      "Z8S1"
     ]
    },
    {
     "sum": 21,
     "cells": [
      "Z5S5",
      "Z5S6",
      "Z6S5",
      "Z6S6",
      "Z7S6",
      "Z7S5"
     ]
    },
    {
     "sum": 18,
     "cells": [
      "Z7S4",
      "Z8S4",
      "Z9S4",
      "Z8S5"
     ]
    },
    {
     "sum": 15,
     "cells": [
      "Z7S3",
      "Z8S3",
      "Z6S3"
     ]
    },
    {
     "sum": 25,
     "cells": [
      "Z1S7",
      "Z1S6",
      "Z2S6",
      "Z1S5"
     ]
    },
    {
     "sum": 17,
     "cells": [
      "Z4S4",
      "Z4S5",
      "Z3S4"
     ]
    },
    {
     "sum": 8,
     "cells": [
      "Z9S8",
      "Z8S8",
      "Z8S7"
     ]
    },
    {
     "sum": 23,
     "cells": [
      "Z4S9",
      "Z5S9",
      "Z5S8",
      "Z6S8",
      "Z6S9"
     ]
    },
    {
     "sum": 26,
     "cells": [
      "Z6S2",
      "Z7S2",
      "Z5S2",
      "Z4S2",
      "Z5S3"
     ]
    },
    {
     "sum": 22,
     "cells": [
      "Z1S8",
      "Z2S8",
      "Z2S9",
      "Z1S9",
      "Z2S7"
     ]
    },
    {
     "sum": 27,
     "cells": [
      "Z9S5",
      "Z9S6",
      "Z9S7",
      "Z8S6"
     ]
    },
    {
     "sum": 17,
     "cells": [
      "Z7S9",
      "Z8S9",
      "Z9S9"
     ]
    },
    {
     "sum": 13,
     "cells": [
      "Z5S4",
      "Z6S4"
     ]
    },
    {
     "sum": 26,
     "cells": [
      "Z2S1",
      "Z1S1",
      "Z2S2",
      "Z1S2"
     ]
    },
    {
     "sum": 12,
     "cells": [
      "Z3S6",
      "Z3S5",
      "Z2S5",
      "Z2S4"
     ]
    },
    {
     "sum": 22,
     "cells": [
      "Z7S8",
      "Z7S7",
      "Z6S7"
     ]
    },
    {
     "sum": 11,
     "cells": [
      "Z2S3",
      "Z1S3",
      "Z1S4"
     ]
    },
    {
     "sum": 15,
     "cells": [
      "Z9S2",
      "Z9S3",
      "Z9S1"
     ]
    }
   ],
   "title": "Killer · große Käfige"
  }
 },
 {
  "id": "killer-x",
  "name": "Killer-X",
  "desc": "Killer plus beide Diagonalen.",
  "def": {
   "size": 9,
   "givens": "..............................................................................3..",
   "diagonal": "both",
   "cages": [
    {
     "sum": 14,
     "cells": [
      "Z1S9",
      "Z2S9",
      "Z2S8",
      "Z3S9"
     ]
    },
    {
     "sum": 13,
     "cells": [
      "Z7S7",
      "Z7S8",
      "Z8S8"
     ]
    },
    {
     "sum": 12,
     "cells": [
      "Z6S2",
      "Z5S2",
      "Z5S3"
     ]
    },
    {
     "sum": 12,
     "cells": [
      "Z1S2",
      "Z2S2"
     ]
    },
    {
     "sum": 27,
     "cells": [
      "Z4S6",
      "Z4S7",
      "Z3S7",
      "Z5S7"
     ]
    },
    {
     "sum": 10,
     "cells": [
      "Z7S6",
      "Z8S6"
     ]
    },
    {
     "sum": 13,
     "cells": [
      "Z4S5",
      "Z5S5"
     ]
    },
    {
     "sum": 22,
     "cells": [
      "Z6S1",
      "Z5S1",
      "Z4S1",
      "Z3S1"
     ]
    },
    {
     "sum": 18,
     "cells": [
      "Z1S6",
      "Z2S6",
      "Z1S5",
      "Z2S5"
     ]
    },
    {
     "sum": 10,
     "cells": [
      "Z6S5",
      "Z7S5"
     ]
    },
    {
     "sum": 11,
     "cells": [
      "Z6S9",
      "Z7S9"
     ]
    },
    {
     "sum": 17,
     "cells": [
      "Z2S7",
      "Z1S7",
      "Z1S8"
     ]
    },
    {
     "sum": 23,
     "cells": [
      "Z6S8",
      "Z5S8",
      "Z6S7",
      "Z5S9"
     ]
    },
    {
     "sum": 7,
     "cells": [
      "Z1S1",
      "Z2S1"
     ]
    },
    {
     "sum": 23,
     "cells": [
      "Z9S8",
      "Z9S9",
      "Z9S7",
      "Z8S7",
      "Z8S9"
     ]
    },
    {
     "sum": 18,
     "cells": [
      "Z8S1",
      "Z9S1",
      "Z8S2"
     ]
    },
    {
     "sum": 21,
     "cells": [
      "Z1S3",
      "Z2S3",
      "Z3S3",
      "Z1S4"
     ]
    },
    {
     "sum": 13,
     "cells": [
      "Z3S8",
      "Z4S8",
      "Z4S9"
     ]
    },
    {
     "sum": 9,
     "cells": [
      "Z6S3",
      "Z6S4"
     ]
    },
    {
     "sum": 26,
     "cells": [
      "Z3S6",
      "Z3S5",
      "Z3S4",
      "Z2S4"
     ]
    },
    {
     "sum": 21,
     "cells": [
      "Z8S5",
      "Z9S5",
      "Z9S6",
      "Z8S4"
     ]
    },
    {
     "sum": 6,
     "cells": [
      "Z5S6",
      "Z6S6"
     ]
    },
    {
     "sum": 10,
     "cells": [
      "Z5S4",
      "Z4S4"
     ]
    },
    {
     "sum": 22,
     "cells": [
      "Z9S3",
      "Z9S2",
      "Z8S3",
      "Z9S4"
     ]
    },
    {
     "sum": 11,
     "cells": [
      "Z4S2",
      "Z3S2",
      "Z4S3"
     ]
    },
    {
     "sum": 16,
     "cells": [
      "Z7S1",
      "Z7S2",
      "Z7S3",
      "Z7S4"
     ]
    }
   ],
   "title": "Killer-X"
  }
 },
 {
  "id": "x-sudoku",
  "name": "X-Sudoku (Diagonalen)",
  "desc": "Auch die Diagonalen enthalten 1–9.",
  "def": {
   "size": 9,
   "givens": "..3....9.......3.....8........1......9..7........26........3.4...54..9..4...8..12",
   "diagonal": "both",
   "title": "X-Sudoku (Diagonalen)"
  }
 },
 {
  "id": "windoku",
  "name": "Windoku (Hyper)",
  "desc": "Vier zusätzliche 3×3-Fenster.",
  "def": {
   "size": 9,
   "givens": "2....6..1...9........7...4...85...3.3...9.................2....6....71.88........",
   "windoku": true,
   "title": "Windoku (Hyper)"
  }
 },
 {
  "id": "jigsaw",
  "name": "Jigsaw (Puzzle-Regionen)",
  "desc": "Unregelmäßige Regionen statt Blöcken.",
  "def": {
   "size": 9,
   "givens": ".9....35.93.17................8.......7.4.1......8..4..5..3.........6...........2",
   "regions": "111222334511122334511226334551226334566666344557766884557778844777999888799999988",
   "title": "Jigsaw (Puzzle-Regionen)"
  }
 },
 {
  "id": "anti-springer",
  "name": "Anti-Springer",
  "desc": "Gleiche Ziffern dürfen keinen Springerzug entfernt sein.",
  "def": {
   "size": 9,
   "givens": "............4...12..1.......6.93..........76...8.............5..4...........4....",
   "antiKnight": true,
   "title": "Anti-Springer"
  }
 },
 {
  "id": "anti-koenig",
  "name": "Anti-König",
  "desc": "Gleiche Ziffern berühren sich nicht diagonal.",
  "def": {
   "size": 9,
   "givens": "...3.....1.....6.....6.5...6...213....5..9...........9....96....4..8....8.7...5..",
   "antiKing": true,
   "title": "Anti-König"
  }
 },
 {
  "id": "nicht-benachbart",
  "name": "Nicht-benachbart",
  "desc": "Nachbarzellen enthalten keine aufeinanderfolgenden Ziffern.",
  "def": {
   "size": 9,
   "givens": ".3......2..46...5....2...........3...29..3......1.......6..8....1................",
   "nonConsecutive": true,
   "title": "Nicht-benachbart"
  }
 },
 {
  "id": "thermo",
  "name": "Thermometer",
  "desc": "Ziffern steigen vom Kolben aus an.",
  "def": {
   "size": 9,
   "givens": ".4.5.......2...6......74......6....3.....1.8...9.......5....24...6.....5....2..1.",
   "thermos": [
    [
     "Z2S5",
     "Z3S6",
     "Z2S6",
     "Z1S6"
    ],
    [
     "Z9S4",
     "Z9S3",
     "Z9S2"
    ],
    [
     "Z2S2",
     "Z3S2",
     "Z2S1"
    ],
    [
     "Z1S3",
     "Z1S4",
     "Z1S5"
    ],
    [
     "Z2S9",
     "Z2S8",
     "Z1S7"
    ],
    [
     "Z7S6",
     "Z8S5",
     "Z7S4"
    ],
    [
     "Z6S9",
     "Z5S8",
     "Z4S7"
    ]
   ],
   "title": "Thermometer"
  }
 },
 {
  "id": "pfeil",
  "name": "Pfeil",
  "desc": "Kreis = Summe der Pfeilzellen.",
  "def": {
   "size": 9,
   "givens": ".......63....79.5..4.........9........8.......5....9...........8.........2.4.....",
   "arrows": [
    {
     "circle": "Z9S5",
     "path": [
      "Z9S4",
      "Z8S5",
      "Z7S6"
     ]
    },
    {
     "circle": "Z2S9",
     "path": [
      "Z3S9",
      "Z4S8"
     ]
    },
    {
     "circle": "Z5S4",
     "path": [
      "Z4S5",
      "Z5S6"
     ]
    },
    {
     "circle": "Z6S1",
     "path": [
      "Z5S1",
      "Z4S2",
      "Z3S2"
     ]
    },
    {
     "circle": "Z7S3",
     "path": [
      "Z8S3",
      "Z8S2"
     ]
    },
    {
     "circle": "Z8S7",
     "path": [
      "Z7S7",
      "Z6S6"
     ]
    },
    {
     "circle": "Z8S8",
     "path": [
      "Z7S9",
      "Z7S8",
      "Z6S9"
     ]
    }
   ],
   "title": "Pfeil"
  }
 },
 {
  "id": "kropki",
  "name": "Kropki (alle Punkte)",
  "desc": "Weiß: aufeinanderfolgend, schwarz: doppelt.",
  "def": {
   "size": 9,
   "givens": ".................................................................................",
   "kropki": {
    "white": [
     [
      "Z1S1",
      "Z2S1"
     ],
     [
      "Z1S8",
      "Z1S9"
     ],
     [
      "Z2S2",
      "Z3S2"
     ],
     [
      "Z2S3",
      "Z2S4"
     ],
     [
      "Z2S4",
      "Z3S4"
     ],
     [
      "Z2S6",
      "Z3S6"
     ],
     [
      "Z2S7",
      "Z3S7"
     ],
     [
      "Z2S9",
      "Z3S9"
     ],
     [
      "Z3S1",
      "Z4S1"
     ],
     [
      "Z3S6",
      "Z4S6"
     ],
     [
      "Z3S7",
      "Z3S8"
     ],
     [
      "Z4S2",
      "Z4S3"
     ],
     [
      "Z4S2",
      "Z5S2"
     ],
     [
      "Z4S7",
      "Z4S8"
     ],
     [
      "Z4S9",
      "Z5S9"
     ],
     [
      "Z5S5",
      "Z6S5"
     ],
     [
      "Z5S6",
      "Z6S6"
     ],
     [
      "Z5S7",
      "Z5S8"
     ],
     [
      "Z5S7",
      "Z6S7"
     ],
     [
      "Z6S1",
      "Z6S2"
     ],
     [
      "Z6S3",
      "Z6S4"
     ],
     [
      "Z6S5",
      "Z6S6"
     ],
     [
      "Z6S6",
      "Z7S6"
     ],
     [
      "Z6S8",
      "Z6S9"
     ],
     [
      "Z7S2",
      "Z8S2"
     ],
     [
      "Z7S6",
      "Z7S7"
     ],
     [
      "Z8S1",
      "Z8S2"
     ],
     [
      "Z8S4",
      "Z8S5"
     ],
     [
      "Z8S5",
      "Z8S6"
     ],
     [
      "Z8S7",
      "Z8S8"
     ],
     [
      "Z9S2",
      "Z9S3"
     ],
     [
      "Z9S5",
      "Z9S6"
     ],
     [
      "Z9S8",
      "Z9S9"
     ]
    ],
    "black": [
     [
      "Z1S3",
      "Z2S3"
     ],
     [
      "Z1S5",
      "Z1S6"
     ],
     [
      "Z3S4",
      "Z4S4"
     ],
     [
      "Z3S7",
      "Z4S7"
     ],
     [
      "Z4S5",
      "Z4S6"
     ],
     [
      "Z4S6",
      "Z4S7"
     ],
     [
      "Z4S7",
      "Z5S7"
     ],
     [
      "Z5S1",
      "Z6S1"
     ],
     [
      "Z5S8",
      "Z5S9"
     ],
     [
      "Z6S5",
      "Z7S5"
     ],
     [
      "Z7S5",
      "Z7S6"
     ],
     [
      "Z7S8",
      "Z7S9"
     ],
     [
      "Z8S2",
      "Z8S3"
     ],
     [
      "Z8S5",
      "Z9S5"
     ],
     [
      "Z9S4",
      "Z9S5"
     ]
    ],
    "negative": true
   },
   "title": "Kropki (alle Punkte)"
  }
 },
 {
  "id": "xv",
  "name": "XV (alle Zeichen)",
  "desc": "X: Summe 10, V: Summe 5.",
  "def": {
   "size": 9,
   "givens": "......................6.7........................................................",
   "xv": {
    "x": [
     [
      "Z1S4",
      "Z2S4"
     ],
     [
      "Z1S5",
      "Z2S5"
     ],
     [
      "Z1S6",
      "Z2S6"
     ],
     [
      "Z1S7",
      "Z1S8"
     ],
     [
      "Z2S1",
      "Z2S2"
     ],
     [
      "Z2S3",
      "Z2S4"
     ],
     [
      "Z2S6",
      "Z2S7"
     ],
     [
      "Z2S7",
      "Z3S7"
     ],
     [
      "Z3S1",
      "Z4S1"
     ],
     [
      "Z3S4",
      "Z3S5"
     ],
     [
      "Z3S5",
      "Z4S5"
     ],
     [
      "Z4S1",
      "Z4S2"
     ],
     [
      "Z5S6",
      "Z5S7"
     ],
     [
      "Z5S9",
      "Z6S9"
     ],
     [
      "Z6S2",
      "Z6S3"
     ],
     [
      "Z6S6",
      "Z7S6"
     ],
     [
      "Z7S8",
      "Z7S9"
     ],
     [
      "Z8S8",
      "Z9S8"
     ],
     [
      "Z9S1",
      "Z9S2"
     ]
    ],
    "v": [
     [
      "Z1S5",
      "Z1S6"
     ],
     [
      "Z1S8",
      "Z1S9"
     ],
     [
      "Z2S4",
      "Z3S4"
     ],
     [
      "Z8S6",
      "Z9S6"
     ],
     [
      "Z9S6",
      "Z9S7"
     ]
    ],
    "negative": true
   },
   "title": "XV (alle Zeichen)"
  }
 },
 {
  "id": "groesser",
  "name": "Größer/Kleiner",
  "desc": "Pfeile zeigen auf die kleinere Ziffer.",
  "def": {
   "size": 9,
   "givens": "6............................8.....2.4.........3.............6.3.....5.....4.....",
   "greater": [
    [
     "Z1S2",
     "Z1S1"
    ],
    [
     "Z2S1",
     "Z1S1"
    ],
    [
     "Z1S2",
     "Z2S2"
    ],
    [
     "Z1S4",
     "Z1S3"
    ],
    [
     "Z1S5",
     "Z1S6"
    ],
    [
     "Z2S8",
     "Z1S8"
    ],
    [
     "Z2S1",
     "Z2S2"
    ],
    [
     "Z2S1",
     "Z3S1"
    ],
    [
     "Z2S2",
     "Z2S3"
    ],
    [
     "Z2S2",
     "Z3S2"
    ],
    [
     "Z2S4",
     "Z2S3"
    ],
    [
     "Z2S5",
     "Z3S5"
    ],
    [
     "Z3S6",
     "Z2S6"
    ],
    [
     "Z3S7",
     "Z2S7"
    ],
    [
     "Z2S8",
     "Z3S8"
    ],
    [
     "Z3S9",
     "Z2S9"
    ],
    [
     "Z3S3",
     "Z3S2"
    ],
    [
     "Z4S2",
     "Z3S2"
    ],
    [
     "Z3S5",
     "Z3S4"
    ],
    [
     "Z3S6",
     "Z3S5"
    ],
    [
     "Z3S6",
     "Z4S6"
    ],
    [
     "Z5S1",
     "Z4S1"
    ],
    [
     "Z4S3",
     "Z4S4"
    ],
    [
     "Z4S3",
     "Z5S3"
    ],
    [
     "Z4S5",
     "Z5S5"
    ],
    [
     "Z5S7",
     "Z4S7"
    ],
    [
     "Z4S9",
     "Z4S8"
    ],
    [
     "Z5S1",
     "Z6S1"
    ],
    [
     "Z5S2",
     "Z6S2"
    ],
    [
     "Z5S3",
     "Z5S4"
    ],
    [
     "Z5S3",
     "Z6S3"
    ],
    [
     "Z5S6",
     "Z5S5"
    ],
    [
     "Z6S5",
     "Z5S5"
    ],
    [
     "Z5S9",
     "Z5S8"
    ],
    [
     "Z5S8",
     "Z6S8"
    ],
    [
     "Z5S9",
     "Z6S9"
    ],
    [
     "Z6S2",
     "Z6S1"
    ],
    [
     "Z7S1",
     "Z6S1"
    ],
    [
     "Z6S9",
     "Z6S8"
    ],
    [
     "Z6S9",
     "Z7S9"
    ],
    [
     "Z7S2",
     "Z7S1"
    ],
    [
     "Z7S2",
     "Z7S3"
    ],
    [
     "Z7S4",
     "Z7S3"
    ],
    [
     "Z7S5",
     "Z7S4"
    ],
    [
     "Z7S5",
     "Z8S5"
    ],
    [
     "Z7S7",
     "Z7S6"
    ],
    [
     "Z8S9",
     "Z7S9"
    ],
    [
     "Z8S2",
     "Z8S1"
    ],
    [
     "Z9S2",
     "Z8S2"
    ],
    [
     "Z9S3",
     "Z8S3"
    ],
    [
     "Z8S6",
     "Z8S7"
    ],
    [
     "Z9S6",
     "Z8S6"
    ],
    [
     "Z8S8",
     "Z9S8"
    ],
    [
     "Z9S2",
     "Z9S3"
    ],
    [
     "Z9S3",
     "Z9S4"
    ],
    [
     "Z9S5",
     "Z9S4"
    ],
    [
     "Z9S6",
     "Z9S5"
    ]
   ],
   "title": "Größer/Kleiner"
  }
 },
 {
  "id": "gerade-ungerade",
  "name": "Gerade/Ungerade",
  "desc": "Quadrat: gerade, Kreis: ungerade.",
  "def": {
   "size": 9,
   "givens": "....8.9.......1....69..5....2.5..8...3.2........7..41...2......5.........7..4....",
   "even": [
    "Z8S4",
    "Z4S1",
    "Z4S9",
    "Z9S8",
    "Z6S7",
    "Z9S5",
    "Z8S3",
    "Z1S2",
    "Z7S8",
    "Z9S3",
    "Z7S9",
    "Z3S1"
   ],
   "odd": [
    "Z5S8",
    "Z7S5",
    "Z3S6",
    "Z3S4",
    "Z3S5",
    "Z5S2",
    "Z6S2",
    "Z7S6",
    "Z5S1",
    "Z1S8",
    "Z4S3",
    "Z6S4"
   ],
   "title": "Gerade/Ungerade"
  }
 },
 {
  "id": "fluesterlinie",
  "name": "Deutsche Flüsterlinien",
  "desc": "Nachbarn auf der Linie unterscheiden sich um mind. 5.",
  "def": {
   "size": 9,
   "givens": ".2.....8.........5..8..9...........2.7......................6.........4...7......",
   "whispers": [
    [
     "Z5S2",
     "Z6S3",
     "Z7S4",
     "Z8S5",
     "Z7S6"
    ],
    [
     "Z1S4",
     "Z2S4",
     "Z2S5",
     "Z3S6",
     "Z2S7"
    ],
    [
     "Z4S5",
     "Z5S4",
     "Z5S5",
     "Z4S4"
    ],
    [
     "Z7S5",
     "Z6S5",
     "Z6S6",
     "Z5S6"
    ],
    [
     "Z3S5",
     "Z2S6",
     "Z1S7",
     "Z1S8"
    ],
    [
     "Z7S1",
     "Z8S2",
     "Z9S2",
     "Z8S3",
     "Z7S2",
     "Z8S1"
    ]
   ],
   "title": "Deutsche Flüsterlinien"
  }
 },
 {
  "id": "mini-6x6",
  "name": "6×6 Killer",
  "desc": "Kleines Killer-Sudoku mit 2×3-Blöcken.",
  "def": {
   "size": 6,
   "givens": ".............3......5...............",
   "cages": [
    {
     "sum": 5,
     "cells": [
      "Z3S2",
      "Z3S1"
     ]
    },
    {
     "sum": 8,
     "cells": [
      "Z3S6",
      "Z2S6"
     ]
    },
    {
     "sum": 7,
     "cells": [
      "Z4S4",
      "Z3S4"
     ]
    },
    {
     "sum": 10,
     "cells": [
      "Z4S2",
      "Z4S3",
      "Z3S3"
     ]
    },
    {
     "sum": 15,
     "cells": [
      "Z5S6",
      "Z4S6",
      "Z6S6",
      "Z4S5"
     ]
    },
    {
     "sum": 6,
     "cells": [
      "Z1S2",
      "Z2S2",
      "Z1S3"
     ]
    },
    {
     "sum": 9,
     "cells": [
      "Z3S5",
      "Z2S5"
     ]
    },
    {
     "sum": 6,
     "cells": [
      "Z6S5",
      "Z5S5",
      "Z5S4"
     ]
    },
    {
     "sum": 11,
     "cells": [
      "Z1S6",
      "Z1S5",
      "Z1S4"
     ]
    },
    {
     "sum": 16,
     "cells": [
      "Z5S3",
      "Z5S2",
      "Z5S1",
      "Z4S1"
     ]
    },
    {
     "sum": 16,
     "cells": [
      "Z6S3",
      "Z6S4",
      "Z6S2",
      "Z6S1"
     ]
    },
    {
     "sum": 9,
     "cells": [
      "Z2S1",
      "Z1S1"
     ]
    },
    {
     "sum": 8,
     "cells": [
      "Z2S3",
      "Z2S4"
     ]
    }
   ],
   "title": "6×6 Killer"
  }
 }
];
if (typeof module !== 'undefined' && module.exports) module.exports = EXAMPLES;
else globalThis.SudokuExamples = EXAMPLES;
})();
