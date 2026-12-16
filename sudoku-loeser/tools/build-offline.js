#!/usr/bin/env node
/* Baut die Offline-Fassung der Sudoku-Werkstatt:
 *   offline/sudoku-werkstatt.html  – eine einzige Datei, läuft per Doppelklick ohne Internet
 *   offline/sudoku_werkstatt.py    – Python-Starter: enthält dieselbe Seite und öffnet sie über
 *                                    einen kleinen Webserver auf diesem Rechner (127.0.0.1)
 * Aufruf: node tools/build-offline.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'offline');
const ENGINE = ['core', 'state', 'analysis', 'techniques', 'chains', 'solver', 'generator', 'schroedinger'];

const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const safe = (code, name) => {
  if (/<\/script|<!--/i.test(code)) throw new Error(name + ' enthält </script oder <!-- und kann nicht eingebettet werden');
  return code;
};

let html = read('index.html');
// Ohne Internet würde das Laden der Google-Schrift die Seite ausbremsen: Systemschrift nehmen.
html = html.replace(/<link rel="preconnect"[^>]*>\n?/g, '').replace(/<link href="https:\/\/fonts\.googleapis\.com[^>]*>\n?/g, '');
if (/fonts\.googleapis/.test(html)) throw new Error('Schrift-Links nicht entfernt');

const css = read('style.css');
html = html.replace('<link rel="stylesheet" href="style.css">', () => `<style>\n${css}\n</style>`);

// Rechen-Arbeiter aus den eingebetteten Motor-Skripten zusammensetzen (Blob-Adressen).
const workerBody = read('js/worker.js').replace(/^importScripts\([^)]*\);\s*$/m, '');
if (/importScripts/.test(workerBody)) throw new Error('importScripts in worker.js nicht gefunden');
const boot = `
/* Einzeldatei: Der Rechen-Arbeiter lädt dieselben Motor-Skripte wie die Seite. */
(function () {
  try {
    const urls = Array.from(document.querySelectorAll('script[data-eng]'), s =>
      URL.createObjectURL(new Blob([s.textContent], { type: 'text/javascript' })));
    const main = 'importScripts(' + urls.map(u => JSON.stringify(u)).join(',') + ');\\n' + ${JSON.stringify(workerBody)};
    globalThis.SUDOKU_WORKER_URL = URL.createObjectURL(new Blob([main], { type: 'text/javascript' }));
  } catch (e) { globalThis.SUDOKU_WORKER_URL = null; }
})();
`;

let replaced = 0;
html = html.replace(/<script src="js\/([a-z-]+)\.js"><\/script>/g, (m, name) => {
  replaced++;
  const code = safe(read(`js/${name}.js`), name);
  const eng = ENGINE.includes(name) ? ' data-eng' : '';
  const pre = name === 'app' ? `<script>${boot}</script>\n` : '';
  return `${pre}<script${eng}>\n${code}\n</script>`;
});
if (replaced < ENGINE.length + 5) throw new Error('zu wenige Skripte ersetzt: ' + replaced);
if (/src="js\//.test(html)) throw new Error('nicht alle Skripte eingebettet');
html = html.replace('<title>', '<!-- Sudoku-Werkstatt, Einzeldatei – erzeugt mit tools/build-offline.js -->\n<title>');

fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'sudoku-werkstatt.html'), html);

// Python-Starter: Seite komprimiert und als Base64 eingebettet, damit die Datei klein bleibt.
const packed = zlib.deflateSync(Buffer.from(html, 'utf8'), { level: 9 }).toString('base64').replace(/.{1,100}/g, '$&\n');
const py = `#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Sudoku-Werkstatt ohne Internet.

Starten:  python sudoku_werkstatt.py
Dann öffnet sich die Seite im Browser (http://127.0.0.1:8000/).
Beenden:  Strg+C in diesem Fenster.

Weitere Möglichkeiten:
  python sudoku_werkstatt.py 8123        anderer Port
  python sudoku_werkstatt.py --speichern schreibt sudoku-werkstatt.html neben dieses Skript
                                         (die Datei läuft auch per Doppelklick)

Der Server lauscht nur auf diesem Rechner (127.0.0.1) und liefert nur diese eine Seite aus.
Unten steht die Seite selbst, mit zlib gepackt und Base64-kodiert. Lesbar liegt sie als
offline/sudoku-werkstatt.html im Repository. Benötigt nur Python 3.7 oder neuer.
"""
import base64
import http.server
import os
import sys
import threading
import webbrowser
import zlib


def seite():
    return zlib.decompress(base64.b64decode(DATEN))


class Handler(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path.split("?")[0] not in ("/", "/index.html"):
            self.send_error(404)
            return
        body = SEITE
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


def main():
    global SEITE
    SEITE = seite()
    args = sys.argv[1:]
    if "--speichern" in args:
        ziel = os.path.join(os.path.dirname(os.path.abspath(__file__)), "sudoku-werkstatt.html")
        with open(ziel, "wb") as f:
            f.write(SEITE)
        print("Gespeichert:", ziel)
        return
    port = int(next((a for a in args if a.isdigit()), "8000"))
    try:
        server = http.server.ThreadingHTTPServer(("127.0.0.1", port), Handler)
    except OSError:
        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    url = "http://127.0.0.1:%d/" % server.server_address[1]
    print("Sudoku-Werkstatt läuft unter", url)
    print("Beenden mit Strg+C.")
    threading.Timer(0.6, webbrowser.open, (url,)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\\nBeendet.")
    finally:
        server.server_close()


DATEN = """
${packed}"""

if __name__ == "__main__":
    main()
`;
fs.writeFileSync(path.join(OUT, 'sudoku_werkstatt.py'), py);
const kb = f => (fs.statSync(path.join(OUT, f)).size / 1024).toFixed(0) + ' KB';
console.log('offline/sudoku-werkstatt.html', kb('sudoku-werkstatt.html'));
console.log('offline/sudoku_werkstatt.py  ', kb('sudoku_werkstatt.py'));
