/*
 * Sudoku-Löser · Zustand
 * Werte und Kandidaten (Bitmasken) eines Rätsels während des Lösens.
 */
(function () {
'use strict';
const SE = globalThis.SudokuEngine;
const { bit, digitsOf } = SE;

class State {
  constructor(p) {
    this.p = p;
    this.values = new Int8Array(p.n);
    this.cands = new Int32Array(p.n);
    this.virtual = [];      // zusätzliche Summen aus der 45-Regel
    this.vkeys = new Set();
    this.broken = null;     // Text, falls ein direkter Widerspruch entstanden ist
  }

  /** Ausgangszustand: alle Kandidaten, dann die Vorgaben eintragen. */
  static initial(p) {
    const s = new State(p);
    s.cands.set(p.initMask);
    for (let c = 0; c < p.n; c++) if (!p.active[c]) s.values[c] = -1; // kein Feld
    for (let c = 0; c < p.n; c++) {
      const g = p.givens[c];
      if (!g) continue;
      if (!(s.cands[c] & bit(g)) && !s.values[c]) {
        s.broken = s.broken || `Die Vorgabe ${g} in ${p.cn(c)} verletzt eine Regel.`;
      }
      s.place(c, g);
    }
    return s;
  }

  clone() {
    const s = Object.create(State.prototype);
    s.p = this.p;
    s.values = this.values.slice();
    s.cands = this.cands.slice();
    s.virtual = this.virtual.slice();
    s.vkeys = new Set(this.vkeys);
    s.broken = this.broken;
    return s;
  }

  /** Kandidatenmaske einer Zelle; gelöste Zellen liefern ihre Ziffer. */
  mask(c) { const v = this.values[c]; return v > 0 ? bit(v) : v < 0 ? 0 : this.cands[c]; }

  /** Ziffer setzen und direkte Folgen eintragen (Peers, Nachbar-Beziehungen). */
  place(c, d) {
    const p = this.p;
    if (this.values[c]) {
      if (this.values[c] !== d) this.broken = this.broken || `${p.cn(c)} müsste zugleich ${this.values[c]} und ${d} sein.`;
      return;
    }
    this.values[c] = d;
    this.cands[c] = 0;
    const b = bit(d);
    for (const q of p.peers[c]) {
      if (this.values[q] === d) this.broken = this.broken || `${p.cn(q)} und ${p.cn(c)} sehen sich und hätten beide die ${d}.`;
      this.cands[q] &= ~b;
    }
    for (const r of p.relsOf[c]) {
      const other = r.a === c ? r.b : r.a;
      const allowed = r.a === c ? r.fwd[d] : r.bwd[d];
      if (this.values[other]) {
        if (!(allowed & bit(this.values[other]))) this.broken = this.broken || `${p.cn(c)} = ${d} verträgt sich nicht mit ${p.cn(other)} = ${this.values[other]}.`;
      } else this.cands[other] &= allowed;
    }
  }

  elim(c, d) { this.cands[c] &= ~bit(d); }

  apply(step) {
    for (const { cell, digit } of step.place || []) this.place(cell, digit);
    for (const { cell, digit } of step.elim || []) if (!this.values[cell]) this.elim(cell, digit);
    if (step.addVirtual) this.addVirtual(step.addVirtual);
  }

  addVirtual(v) {
    if (this.vkeys.has(v.key)) return;
    this.vkeys.add(v.key);
    this.virtual.push(v);
  }

  solvedCount() { let k = 0; for (const v of this.values) if (v) k++; return k; }
  isSolved() { return this.solvedCount() === this.p.n; } // inaktive Felder zählen als gelöst

  /** Liefert eine Beschreibung des ersten offensichtlichen Widerspruchs oder null. */
  contradiction() {
    if (this.broken) return this.broken;
    const p = this.p;
    for (let c = 0; c < p.n; c++) if (!this.values[c] && !this.cands[c]) return `${p.cn(c)} hat keine Kandidaten mehr.`;
    for (const h of p.fullHouses) {
      let have = 0;
      for (const c of h.cells) have |= this.mask(c);
      if ((have & h.need) !== h.need) {
        const d = digitsOf(h.need & ~have)[0];
        return `In ${h.name} ist kein Platz mehr für die ${d}.`;
      }
    }
    return null;
  }

  snapshot() { return { values: Array.from(this.values), cands: Array.from(this.cands) }; }
}

SE.State = State;
})();
