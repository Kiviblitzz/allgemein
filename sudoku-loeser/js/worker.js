/* Rechen-Arbeiter: Lösen, Lösungsweg und Erzeugen laufen hier, damit die Oberfläche flüssig bleibt. */
importScripts('core.js', 'state.js', 'analysis.js', 'techniques.js', 'chains.js', 'solver.js', 'generator.js', 'schroedinger.js');
const SE = self.SudokuEngine;
self.onmessage = e => {
  const { id, cmd, args } = e.data;
  try {
    postMessage({ id, ok: true, res: SE.runTask(cmd, args) });
  } catch (err) {
    postMessage({ id, ok: false, error: err.message });
  }
};
