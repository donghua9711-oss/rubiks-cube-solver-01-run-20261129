// cube.mjs — a 3x3x3 cube in cubie form, written for this solver.
//
// A cube is four small arrays: cp/co for the 8 corners (which corner sits in
// each corner position, and how it is twisted) and ep/eo for the 12 edges.
// Corner positions are numbered URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB and
// edge positions UR, UF, UL, UB, DR, DF, DL, DB, FR, FL, BL, BR — the order
// Kociemba's facelet string implies. The facelet string lists the faces
// U, R, F, D, L, B, nine facelets each, row by row as seen from outside.
//
// Moves are numbered 0..17: face = move / 3 in the order U, R, F, D, L, B,
// power = move % 3 (0 = clockwise quarter, 1 = half, 2 = counter-clockwise).

export const FACE_NAMES = 'URFDLB';

// Where each corner's three facelets live in the 54-letter string, and the
// colours a corner carries when home (its U/D colour first).
const CORNER_FACELETS = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const CORNER_HOME = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
// Same for the edges: facelet positions, and home colours (U/D colour first
// for the eight U/D edges, F/B colour first for the four slice edges).
const EDGE_FACELETS = [
  [5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25],
  [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14],
];
const EDGE_HOME = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

// The six clockwise quarter turns as cubie permutations with orientation
// deltas, in the position order above. new.cp[i] = old.cp[TURN.cp[i]] and
// new.co[i] = (old.co[TURN.cp[i]] + TURN.co[i]) mod 3 (edges likewise, mod 2).
const TURNS = [
  // U: the four U corners and U edges cycle, nothing twists or flips.
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // R: URF->UBR->DRB->DFR cycle, corners twist, the FR/BR edges swap in.
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2],
    ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // F: URF->UFL->DLF->DFR cycle, corners twist, U/D edges flip with slice edges.
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0],
    ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  // D: the four D corners and D edges cycle.
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // L: UFL->ULB->DBL->DLF cycle, corners twist, the FL/BL edges swap in.
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0],
    ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // B: ULB->UBR->DRB->DBL cycle, corners twist, U/D edges flip with slice edges.
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1],
    ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

// MOVES[m] is the cubie turn for move m (0..17), precomputed by applying the
// quarter turn 1, 2 or 3 times.
export const MOVES = (() => {
  const out = [];
  for (let face = 0; face < 6; face++) {
    let cur = null;
    for (let power = 0; power < 3; power++) {
      cur = cur === null ? TURNS[face] : multiply(cur, TURNS[face]);
      out.push(cur);
    }
  }
  return out;
})();

// a followed by b, as cubie turns in the {cp, co, ep, eo} shape.
export function multiply(a, b) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) {
    cp[i] = a.cp[b.cp[i]];
    co[i] = (a.co[b.cp[i]] + b.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    ep[i] = a.ep[b.ep[i]];
    eo[i] = (a.eo[b.ep[i]] + b.eo[i]) % 2;
  }
  return { cp, co, ep, eo };
}

export class Cube {
  constructor(cp, co, ep, eo) {
    this.cp = cp || [0, 1, 2, 3, 4, 5, 6, 7];
    this.co = co || [0, 0, 0, 0, 0, 0, 0, 0];
    this.ep = ep || [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    this.eo = eo || [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  }

  clone() {
    return new Cube(this.cp.slice(), this.co.slice(), this.ep.slice(), this.eo.slice());
  }

  // Apply move m (0..17) in place.
  applyMove(m) {
    const t = MOVES[m];
    const { cp, co, ep, eo } = this;
    const ncp = new Array(8), nco = new Array(8), nep = new Array(12), neo = new Array(12);
    for (let i = 0; i < 8; i++) { ncp[i] = cp[t.cp[i]]; nco[i] = (co[t.cp[i]] + t.co[i]) % 3; }
    for (let i = 0; i < 12; i++) { nep[i] = ep[t.ep[i]]; neo[i] = (eo[t.ep[i]] + t.eo[i]) % 2; }
    this.cp = ncp; this.co = nco; this.ep = nep; this.eo = neo;
    return this;
  }

  applyMoves(moves) {
    for (const m of moves) this.applyMove(m);
    return this;
  }

  isSolved() {
    for (let i = 0; i < 8; i++) if (this.cp[i] !== i || this.co[i] !== 0) return false;
    for (let i = 0; i < 12; i++) if (this.ep[i] !== i || this.eo[i] !== 0) return false;
    return true;
  }

  // The inverse cube: applying it after this cube solves this cube.
  inverse() {
    const inv = new Cube();
    for (let i = 0; i < 8; i++) inv.cp[this.cp[i]] = i;
    for (let i = 0; i < 8; i++) inv.co[i] = (3 - this.co[inv.cp[i]]) % 3;
    for (let i = 0; i < 12; i++) inv.ep[this.ep[i]] = i;
    for (let i = 0; i < 12; i++) inv.eo[i] = this.eo[inv.ep[i]];
    return inv;
  }

  toFacelets() {
    const out = new Array(54);
    // Centres never move.
    for (let f = 0; f < 6; f++) out[f * 9 + 4] = FACE_NAMES[f];
    for (let i = 0; i < 8; i++) {
      const home = CORNER_HOME[this.cp[i]];
      for (let k = 0; k < 3; k++) {
        out[CORNER_FACELETS[i][(k + this.co[i]) % 3]] = home[k];
      }
    }
    for (let i = 0; i < 12; i++) {
      const home = EDGE_HOME[this.ep[i]];
      for (let k = 0; k < 2; k++) {
        out[EDGE_FACELETS[i][(k + this.eo[i]) % 2]] = home[k];
      }
    }
    return out.join('');
  }

  // Parse a 54-letter facelet string. Throws on a string that names no cube.
  static fromFacelets(s) {
    if (typeof s !== 'string' || s.length !== 54) throw new Error('facelet string must have 54 letters');
    const cube = new Cube();
    const usedC = new Set(), usedE = new Set();
    for (let i = 0; i < 8; i++) {
      // The corner's U/D-coloured facelet decides its orientation: the slot
      // (0, 1 or 2) where a U or D letter sits is the twist.
      let twist = -1;
      const letters = CORNER_FACELETS[i].map((p) => s[p]);
      for (let k = 0; k < 3; k++) if (letters[k] === 'U' || letters[k] === 'D') twist = k;
      if (twist < 0) throw new Error('corner without a U/D facelet');
      const name = [0, 1, 2].map((k) => letters[(k + twist) % 3]).join('');
      const id = CORNER_HOME.indexOf(name);
      if (id < 0 || usedC.has(id)) throw new Error('unknown or repeated corner ' + name);
      usedC.add(id);
      cube.cp[i] = id;
      cube.co[i] = twist;
    }
    for (let i = 0; i < 12; i++) {
      const letters = EDGE_FACELETS[i].map((p) => s[p]);
      let id = EDGE_HOME.indexOf(letters.join(''));
      let flip = 0;
      if (id < 0) { id = EDGE_HOME.indexOf(letters[1] + letters[0]); flip = 1; }
      if (id < 0 || usedE.has(id)) throw new Error('unknown or repeated edge ' + letters.join(''));
      usedE.add(id);
      cube.ep[i] = id;
      cube.eo[i] = flip;
    }
    return cube;
  }
}

// Move numbers to the contest's text form, e.g. [0, 4, 17] -> "U R2 B'".
export function movesToString(moves) {
  return moves.map((m) => {
    const face = FACE_NAMES[(m / 3) | 0];
    const power = m % 3;
    return power === 0 ? face : power === 1 ? face + '2' : face + "'";
  }).join(' ');
}

// The inverse of a move sequence: reverse it and flip each quarter turn.
export function invertMoves(moves) {
  const out = [];
  for (let i = moves.length - 1; i >= 0; i--) {
    const m = moves[i];
    const power = m % 3;
    out.push(m - power + (power === 1 ? 1 : power === 0 ? 2 : 0));
  }
  return out;
}

// Merge neighbouring turns of one face (the seam between the two phases can
// produce them): F followed by F2 is F', two half turns cancel, and so on.
export function mergeMoves(moves) {
  const QUARTERS = [1, 2, 3];
  const stack = [];
  for (const m of moves) {
    const face = (m / 3) | 0;
    const top = stack[stack.length - 1];
    if (top !== undefined && ((top / 3) | 0) === face) {
      const q = (QUARTERS[top % 3] + QUARTERS[m % 3]) % 4;
      stack.pop();
      if (q !== 0) stack.push(face * 3 + (q === 1 ? 0 : q === 2 ? 1 : 2));
    } else {
      stack.push(m);
    }
  }
  return stack;
}
