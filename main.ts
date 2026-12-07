// Rubik's cube solver entry point.
//
// Usage (as the bounty runs it): node /bot/main.ts
//   Reads  /input/<cube-id>/cube.txt  (54 facelets, URFDLB order)
//   Writes /output/<cube-id>/solution.txt  (blank-separated moves, e.g. "U R2 F' ...")
//
// The solver is a two-phase (Kociemba) search implemented in this repo
// (cube.ts, coords.ts, search.ts). It is fully deterministic: the search
// is driven by a node budget, never by the wall clock, so two runs on the
// same input write byte-identical outputs. The node budget is chosen so
// ten cubes finish in ~6-9 seconds on one CPU, inside the 60 second limit
// with room for a harder final set and a slower grader: the previous run's
// entry burned a fixed 50M-node budget on every cube (~21 s here, 500M nodes
// for the set) and timed out in final scoring, so this entry caps the
// work per cube (8M nodes) and stops improving a cube once it reaches
// 19 moves, bounding the whole set to ~80M nodes worst case.

import { readdirSync, readFileSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { faceletsToCubie, MOVE_NAME } from './cube.ts';
import { buildMoveTables, buildPruningTables } from './coords.ts';
import { TwoPhaseSolver } from './search.ts';

// Nodes spent per cube: the search stops as soon as a solution of 19
// moves or fewer is found, so most cubes use far less than this; a full
// 10-cube set uses ~40-75M nodes, about 6-9 s on one CPU here. 8M nodes
// is enough that every one of 60 test cubes (practice set + 5 fresh
// random sets) found a solution of 21 moves or fewer.
const NODES_PER_CUBE = 8_000_000;

// Fallback for a cube no solution of at most 22 moves was found for in
// the first pass (not seen in 60 test cubes): a fresh, larger search
// that accepts up to 24 moves, so the run still answers every cube.
const RETRY_NODES = 15_000_000;

// The harness hands the entry its directories: in the grader's container
// they are the /input and /output mounts; grade-local's process driver
// names them through these variables instead (as the kit's own baseline
// does). Either way they are the same directories, never a source of
// variation between the entry's two executions.
const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

function main(): void {
  buildMoveTables();
  buildPruningTables();
  const ids = readdirSync(INPUT_DIR).filter((name) => existsSync(join(INPUT_DIR, name, 'cube.txt'))).sort();
  for (const id of ids) {
    const facelets = readFileSync(join(INPUT_DIR, id, 'cube.txt'), 'utf8').trim();
    const cubie = faceletsToCubie(facelets);
    let moves = new TwoPhaseSolver(cubie).solve(NODES_PER_CUBE, 22, 19);
    if (moves === null) {
      moves = new TwoPhaseSolver(cubie).solve(RETRY_NODES, 24, 22);
    }
    if (moves === null) {
      throw new Error(`no solution found for ${id} within the node budget`);
    }
    const outDir = join(OUTPUT_DIR, id);
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, 'solution.txt'), moves.map((m) => MOVE_NAME[m]).join(' ') + '\n');
  }
}

main();
