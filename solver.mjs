// solver.mjs — the two-phase search.
//
// Phase 1 (IDA* on twist/flip/slice, guided by the two phase-1 pruning
// tables) walks the cube into G1. Every time it arrives, phase 2 (IDA* on
// the permutation coordinates, G1 moves only) tries to finish within the
// moves still allowed. The allowed total starts generous and tightens to
// one less than the best solution so far, so the search keeps finding
// shorter solutions until the node budget runs out or the solution reaches
// 14 moves — the length that scores full points at any par in this
// competition (par is the scramble's 16–18 moves less two). The same search
// runs on the inverse cube and the shorter of the two wins. The budget
// counts search nodes, never clocks, so a run is byte-for-byte
// reproducible.
//
// The search paths live in two preallocated typed arrays and the table
// references are hoisted into module locals: the inner loops do no
// allocation and no property chasing, which is what buys the extra nodes
// per second this design spends on depth.

import { Cube, invertMoves, mergeMoves } from './cube.mjs';
import {
  buildTables, twistOf, flipOf, sliceOf, cornerPermOf, edgePermOf, slicePermOf,
  N_SLICE, N_SLICEPERM, G1_MOVES,
} from './coords.mjs';

const AXIS = [0, 1, 2, 0, 1, 2]; // U,D share an axis; R,L; F,B
const FACE_OF = new Int8Array(18);
for (let m = 0; m < 18; m++) FACE_OF[m] = (m / 3) | 0;
const BUDGET_OUT = Symbol('budget-out');
const FULL_POINTS = 14; // a solution this short scores 1,000 at any par here

let T = null; // the table bundle, built once
let twistMove, flipMove, sliceMove, cornerMove, edgeMove, slicePermMove;
let twistSlice, flipSlice, twistFlip, cornerSlice, edgeSlice;

function ensureTables() {
  if (T) return;
  T = buildTables();
  twistMove = T.twistMove; flipMove = T.flipMove; sliceMove = T.sliceMove;
  cornerMove = T.cornerMove; edgeMove = T.edgeMove; slicePermMove = T.slicePermMove;
  twistSlice = T.twistSlice; flipSlice = T.flipSlice; twistFlip = T.twistFlip;
  cornerSlice = T.cornerSlice; edgeSlice = T.edgeSlice;
}

// The phase-1 lower bound at a node: the strongest of the three pair tables.
function bound1(twist, flip, slice) {
  const a = twistSlice[twist * N_SLICE + slice];
  const b = flipSlice[flip * N_SLICE + slice];
  const c = twistFlip[twist * 2048 + flip];
  return a > b ? (a > c ? a : c) : (b > c ? b : c);
}

class Search {
  constructor(cube, budget) {
    this.cube = cube;
    this.budget = budget; // { used, limit } shared across the whole set
    this.best = null; // best move array so far, for this cube
    this.target = FULL_POINTS; // stop improving at this length
    this.path1 = new Int8Array(16); // the current phase-1 path (at most 12)
    this.path2 = new Int8Array(24); // the current phase-2 path
    this.foundLen = -1; // phase-2 solution length, set by dfs2 at its goal
  }

  // Phase 2: finish the G1 cube `cube` in at most maxDepth moves. Returns
  // the solution's length (its moves are in this.path2) or -1.
  phase2(cube, maxDepth) {
    const cp = cornerPermOf(cube), ep = edgePermOf(cube), sp = slicePermOf(cube);
    const h0 = Math.max(cornerSlice[cp * N_SLICEPERM + sp], edgeSlice[ep * N_SLICEPERM + sp]);
    for (let d = h0; d <= maxDepth; d++) {
      this.foundLen = -1;
      if (this.dfs2(d, cp, ep, sp, -1, 0)) return this.foundLen;
    }
    return -1;
  }

  dfs2(depth, cp, ep, sp, prevFace, plen) {
    const B = this.budget;
    if (++B.used > B.limit) throw BUDGET_OUT;
    const h = Math.max(cornerSlice[cp * N_SLICEPERM + sp], edgeSlice[ep * N_SLICEPERM + sp]);
    if (h === 0) { this.foundLen = plen; return true; }
    if (h > depth || depth === 0) return false;
    const path = this.path2;
    for (let i = 0; i < G1_MOVES.length; i++) {
      const m = G1_MOVES[i];
      const face = FACE_OF[m];
      if (face === prevFace) continue;
      if (prevFace >= 0 && AXIS[face] === AXIS[prevFace] && face < prevFace) continue;
      path[plen] = m;
      if (this.dfs2(depth - 1, cornerMove[cp * 18 + m], edgeMove[ep * 18 + m], slicePermMove[sp * 18 + m], face, plen + 1)) return true;
    }
    return false;
  }

  // One phase-1 goal was reached by the first `plen` moves of path1: try
  // to finish the cube there.
  tryPhase2(plen) {
    const cap = (this.best ? this.best.length - 1 : 30) - plen;
    if (cap < 0) return;
    const staged = this.cube.clone();
    for (let i = 0; i < plen; i++) staged.applyMove(this.path1[i]);
    const restLen = this.phase2(staged, cap);
    if (restLen >= 0) {
      const total = new Array(plen + restLen);
      for (let i = 0; i < plen; i++) total[i] = this.path1[i];
      for (let i = 0; i < restLen; i++) total[plen + i] = this.path2[i];
      if (!this.best || total.length < this.best.length) this.best = total;
    }
  }

  dfs1(depth, twist, flip, slice, prevFace, plen) {
    const B = this.budget;
    if (++B.used > B.limit) throw BUDGET_OUT;
    const h = bound1(twist, flip, slice);
    if (h === 0) { this.tryPhase2(plen); return; }
    if (h > depth || depth === 0) return;
    const path = this.path1;
    for (let m = 0; m < 18; m++) {
      const face = FACE_OF[m];
      if (face === prevFace) continue;
      if (prevFace >= 0 && AXIS[face] === AXIS[prevFace] && face < prevFace) continue;
      path[plen] = m;
      this.dfs1(depth - 1, twistMove[twist * 18 + m], flipMove[flip * 18 + m], sliceMove[slice * 18 + m], face, plen + 1);
      if (this.best && this.best.length <= this.target) return; // cannot score better
    }
  }

  // Improve on this cube until the soft node limit or the target length.
  // Returns the best move array found (possibly null if nothing was found
  // in the budget).
  improve(softLimit, par) {
    this.target = par > 0 ? par : FULL_POINTS;
    const outerLimit = this.budget.limit;
    this.budget.limit = Math.min(outerLimit, softLimit);
    try {
      const twist = twistOf(this.cube), flip = flipOf(this.cube), slice = sliceOf(this.cube);
      const lb = bound1(twist, flip, slice);
      for (let d1 = lb; d1 <= 12; d1++) {
        if (this.best && (this.best.length <= this.target || d1 >= this.best.length)) break;
        this.dfs1(d1, twist, flip, slice, -1, 0);
        if (this.best && this.best.length <= this.target) break;
      }
    } catch (e) {
      if (e !== BUDGET_OUT) throw e;
    } finally {
      this.budget.limit = outerLimit;
    }
    return this.best;
  }
}

// Solve one cube object: the improving search on the cube, then on its
// inverse, keeping the shorter of the two.
function solveCubeObject(cube, budget, par) {
  if (cube.isSolved()) return [];

  const start = budget.used;
  const alloc = budget.limit - start;
  const fwd = new Search(cube, budget);
  fwd.improve(start + Math.floor(alloc * 0.6), par);
  let best = fwd.best;

  if (!best || best.length > par) {
    const inv = new Search(cube.inverse(), budget);
    inv.best = best ? invertMoves(best) : null;
    inv.improve(budget.limit, par);
    if (inv.best) {
      const invSolution = invertMoves(inv.best);
      if (!best || invSolution.length < best.length) best = invSolution;
    }
  }
  return best;
}

function solveView(facelets, budget, par) {
  return solveCubeObject(Cube.fromFacelets(facelets), budget, par);
}

// Solve one facelet string. `budget` is shared across the set; `par` is the
// length the score stops rewarding when the caller knows it (0 = unknown:
// search until the budget or the depth limit runs out). The improving
// search runs on the cube, then on its inverse, and keeps the shorter
// solution. Always returns a move array: if the improvement search somehow
// found nothing, a plain deep two-phase pass guarantees an answer.
export function solveCube(facelets, budget, par = 0) {
  ensureTables();
  let best = solveView(facelets, budget, par);

  if (!best) {
    // Last resort, outside the shared budget: one plain deep pass. Phase 1
    // never needs more than 12 moves and phase 2 never more than 18, so a
    // first-solution search with those caps always answers.
    const cube = Cube.fromFacelets(facelets);
    const rescue = new Search(cube, { used: 0, limit: Number.MAX_SAFE_INTEGER });
    rescue.best = null;
    const twist = twistOf(cube), flip = flipOf(cube), slice = sliceOf(cube);
    for (let d1 = 0; d1 <= 12 && !rescue.best; d1++) {
      rescue.dfs1(d1, twist, flip, slice, -1, 0);
    }
    best = rescue.best;
  }
  return mergeMoves(best);
}
