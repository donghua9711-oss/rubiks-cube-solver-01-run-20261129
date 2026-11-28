// coords.mjs — the two-phase coordinates, their move tables, and the pruning
// tables, all built from cube.mjs at startup.
//
// Phase 1 squeezes a cube into the subgroup G1 (edges oriented, corners
// oriented, the four slice edges in the middle layer) using three
// coordinates: twist (0..2186), flip (0..2047) and slice (0..494, which of
// the 12 edge positions hold the slice edges). Phase 2 finishes a G1 cube
// with corner permutation (0..40319), U/D edge permutation (0..40319) and
// slice permutation (0..23). A pruning table gives, for a pair of
// coordinates, the exact minimum moves the pair still needs — the strongest
// cheap guide an IDA* search can follow. Phase 1 uses all three pairings
// of its coordinates (twist×slice, flip×slice, twist×flip); the third
// pairing is what keeps the deep phase-1 trees small.

import { Cube, MOVES } from './cube.mjs';

export const N_TWIST = 2187, N_FLIP = 2048, N_SLICE = 495;
export const N_PERM = 40320, N_SLICEPERM = 24;
export const SLICE_GOAL = 494; // slice edges on positions 8, 9, 10, 11
// The ten moves that keep a cube inside G1.
export const G1_MOVES = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];

const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320, 362880, 3628800, 39916800, 479001600];
const Cnk = (n, k) => (k < 0 || n < k ? 0 : FACT[n] / (FACT[k] * FACT[n - k]));

export function twistOf(c) {
  let v = 0;
  for (let i = 0; i < 7; i++) v = v * 3 + c.co[i];
  return v;
}
export function flipOf(c) {
  let v = 0;
  for (let i = 0; i < 11; i++) v = v * 2 + c.eo[i];
  return v;
}
export function sliceOf(c) {
  let v = 0, seen = 0;
  for (let i = 0; i < 12; i++) {
    if (c.ep[i] >= 8) { seen++; v += Cnk(i, seen); }
  }
  return v;
}
// Factorial rank of a permutation of 0..n-1 held in arr[0..n-1].
function permRank(arr, n) {
  let v = 0;
  for (let i = 0; i < n - 1; i++) {
    let smaller = 0;
    for (let j = i + 1; j < n; j++) if (arr[j] < arr[i]) smaller++;
    v += smaller * FACT[n - 1 - i];
  }
  return v;
}
export function cornerPermOf(c) { return permRank(c.cp, 8); }
export function edgePermOf(c) { return permRank(c.ep, 8); } // reads ep[0..7]; valid in G1
export function slicePermOf(c) {
  const s = [c.ep[8] - 8, c.ep[9] - 8, c.ep[10] - 8, c.ep[11] - 8];
  return permRank(s, 4);
}

// A cube realising a bare coordinate, so a move's effect on the coordinate
// can be read off by applying the move and re-extracting.
function twistCube(v) {
  const c = new Cube(); let sum = 0;
  for (let i = 6; i >= 0; i--) { c.co[i] = v % 3; sum += c.co[i]; v = (v / 3) | 0; }
  c.co[7] = (3 - (sum % 3)) % 3;
  return c;
}
function flipCube(v) {
  const c = new Cube(); let sum = 0;
  for (let i = 10; i >= 0; i--) { c.eo[i] = v % 2; sum += c.eo[i]; v = (v / 2) | 0; }
  c.eo[11] = sum % 2;
  return c;
}
function sliceCube(v) {
  // Invert sliceOf: choose the 4 positions whose rank is v.
  const pos = [];
  let rest = v;
  for (let k = 4; k >= 1; k--) {
    let p = k - 1;
    while (Cnk(p + 1, k) <= rest) p++;
    pos.push(p);
    rest -= Cnk(p, k);
  }
  pos.reverse();
  const c = new Cube();
  const isSlicePos = new Set(pos);
  let ud = 0, sl = 8;
  for (let i = 0; i < 12; i++) c.ep[i] = isSlicePos.has(i) ? sl++ : ud++;
  return c;
}
function permCube(v, n, set) {
  const digits = new Array(n).fill(0);
  for (let i = 1; i < n; i++) { digits[n - 1 - i] = v % (i + 1); v = ((v - digits[n - 1 - i]) / (i + 1)) | 0; }
  const free = Array.from({ length: n }, (_, i) => i);
  const perm = new Array(n);
  for (let i = 0; i < n; i++) { perm[i] = free.splice(digits[i], 1)[0]; }
  const c = new Cube();
  set(c, perm);
  return c;
}

function buildMoveTable(size, makeCube, extract) {
  const table = new Int32Array(size * 18);
  for (let v = 0; v < size; v++) {
    const c = makeCube(v);
    for (let m = 0; m < 18; m++) {
      table[v * 18 + m] = extract(c.clone().applyMove(m));
    }
  }
  return table;
}

// Breadth-first distances from the goal over a pair of coordinates.
function buildPrune(sizeA, moveA, sizeB, moveB, goalB, moves) {
  const dist = new Int8Array(sizeA * sizeB).fill(-1);
  const start = 0 * sizeB + goalB;
  dist[start] = 0;
  let frontier = [start];
  let depth = 0;
  while (frontier.length > 0) {
    const next = [];
    depth++;
    for (const state of frontier) {
      const a = (state / sizeB) | 0, b = state % sizeB;
      for (const m of moves) {
        const ns = moveA[a * 18 + m] * sizeB + moveB[b * 18 + m];
        if (dist[ns] < 0) { dist[ns] = depth; next.push(ns); }
      }
    }
    frontier = next;
  }
  return dist;
}

let built = null;

// Build every table once; returns the bundle the solver searches with.
export function buildTables() {
  if (built) return built;
  const twistMove = buildMoveTable(N_TWIST, twistCube, twistOf);
  const flipMove = buildMoveTable(N_FLIP, flipCube, flipOf);
  const sliceMove = buildMoveTable(N_SLICE, sliceCube, sliceOf);
  const cornerMove = buildMoveTable(N_PERM, (v) => permCube(v, 8, (c, p) => { c.cp = p; }), cornerPermOf);
  const edgeMove = buildMoveTable(N_PERM, (v) => permCube(v, 8, (c, p) => { for (let i = 0; i < 8; i++) c.ep[i] = p[i]; }), edgePermOf);
  const slicePermMove = buildMoveTable(N_SLICEPERM, (v) => permCube(v, 4, (c, p) => { for (let i = 0; i < 4; i++) c.ep[8 + i] = p[i] + 8; }), slicePermOf);

  const allMoves = Array.from({ length: 18 }, (_, i) => i);
  const twistSlice = buildPrune(N_TWIST, twistMove, N_SLICE, sliceMove, SLICE_GOAL, allMoves);
  const flipSlice = buildPrune(N_FLIP, flipMove, N_SLICE, sliceMove, SLICE_GOAL, allMoves);
  const twistFlip = buildPrune(N_TWIST, twistMove, N_FLIP, flipMove, 0, allMoves);
  const cornerSlice = buildPrune(N_PERM, cornerMove, N_SLICEPERM, slicePermMove, 0, G1_MOVES);
  const edgeSlice = buildPrune(N_PERM, edgeMove, N_SLICEPERM, slicePermMove, 0, G1_MOVES);

  built = { twistMove, flipMove, sliceMove, cornerMove, edgeMove, slicePermMove, twistSlice, flipSlice, twistFlip, cornerSlice, edgeSlice };
  return built;
}
