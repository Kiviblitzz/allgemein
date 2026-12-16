/* Lädt die Engine in Node (die Dateien hängen sich an globalThis.SudokuEngine). */
for (const f of ['core', 'state', 'analysis', 'techniques', 'chains', 'solver', 'generator', 'schroedinger']) require('./' + f + '.js');
module.exports = globalThis.SudokuEngine;
