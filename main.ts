// main.ts — the entry point the grader runs (node /bot/main.ts, Node 22).
// Reads every instance of the set from /input/<id>/cube.txt and writes the
// solution to /output/<id>/solution.txt. Outside the grader,
// MAKEFUN_INPUT_DIR and MAKEFUN_OUTPUT_DIR stand in for /input and /output.
//
// The set shares one node budget: each cube gets an equal share of what is
// left, so a cube that solves to par quickly hands its unused budget to the
// harder cubes behind it. The budget counts search nodes, never clocks, so
// two runs of this program write exactly the same bytes.

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { solveCube, } from './solver.mjs';
import { movesToString } from './cube.mjs';

const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
// Total search nodes for the whole set. Calibrated so the set finishes far
// inside the 60-second wall on one core; see README.md.
const TOTAL_NODES = 250_000_000;

function main() {
  const ids = readdirSync(INPUT_DIR, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort();
  const budget = { used: 0, limit: TOTAL_NODES };
  ids.forEach((id, i) => {
    const cubeText = readFileSync(join(INPUT_DIR, id, 'cube.txt'), 'utf8').trim();
    // This cube's share: what is left of the budget, split evenly over the
    // cubes still to come (this one included).
    const share = budget.used + Math.floor((TOTAL_NODES - budget.used) / (ids.length - i));
    const cubeBudget = { used: budget.used, limit: share };
    const moves = solveCube(cubeText, cubeBudget);
    budget.used = cubeBudget.used;
    const outDir = join(OUTPUT_DIR, id);
    if (!existsSync(outDir)) mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, 'solution.txt'), movesToString(moves) + '\n');
  });
}

main();
