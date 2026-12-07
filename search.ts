// Two-phase IDA* search (Kociemba's algorithm, implemented here from the
// algorithm's description), driven by a NODE budget, never by the wall
// clock: two runs on the same input write byte-identical outputs.
//
// Differences from the 20261129 entry (which timed out in final scoring
// because it burned a fixed 50M-node budget on every cube):
//  - moves are tried in heuristic order (lowest child h first), which
//    finds good phase-1 paths and phase-2 finishes far earlier;
//  - h1 also uses a twist+slice pruning table, so phase-1 prunes harder;
//  - solve() takes a stopAt length: it stops the phase-1 loop as soon as
//    the best solution is that short, instead of burning the whole budget
//    chasing one more move;
//  - the caller owns a GLOBAL node budget shared across the set's cubes,
//    so a cube that is already short never eats nodes another cube needs.
//
// Move pruning: never the same face twice running, and two opposite faces
// only in the canonical order (U before D, R before L, F before B), which
// removes duplicate sequences (those moves commute). A phase-1 path whose
// last move is itself a phase-2 move is skipped for phase 2: the state
// before that move is also in G1 and was already tried with one more
// move of phase-2 room.

import { MOVES, PHASE2_MOVES, MOVE_FACE, facesConflict, compose, type Cubie } from './cube.ts';
import {
  coordsOf, h1, h2,
  TWIST_MOVE, FLIP_MOVE, SLICE_MOVE,
  CORN_MOVE2, EDGE_MOVE2, SLICEP_MOVE2,
} from './coords.ts';

// True for the moves that belong to the phase-2 set <U, D, R2, F2, L2, B2>.
const IS_PHASE2_MOVE: boolean[] = new Array<boolean>(18).fill(false);
for (const m of PHASE2_MOVES) IS_PHASE2_MOVE[m] = true;

export class TwoPhaseSolver {
  private nodes = 0;
  private budget = 0;
  private aborted = false;
  private path1: number[] = new Array<number>(24);
  private path2: number[] = new Array<number>(24);
  private d2len = 0;
  private best: number[] | null = null;
  private bestLen = 0;
  private stopAt = 20;
  private root: Cubie;
  // Scratch for move ordering, one row per search depth: the child call
  // reorders ITS row, so a parent's ordered list must not live in shared
  // flat arrays (that bug produced invalid "solutions" in testing).
  private om: number[][] = Array.from({ length: 25 }, () => new Array<number>(18));
  private ot: number[][] = Array.from({ length: 25 }, () => new Array<number>(18));
  private of: number[][] = Array.from({ length: 25 }, () => new Array<number>(18));
  private os: number[][] = Array.from({ length: 25 }, () => new Array<number>(18));
  private oh: number[][] = Array.from({ length: 25 }, () => new Array<number>(18));
  private o2m: number[][] = Array.from({ length: 25 }, () => new Array<number>(10));
  private o2c: number[][] = Array.from({ length: 25 }, () => new Array<number>(10));
  private o2e: number[][] = Array.from({ length: 25 }, () => new Array<number>(10));
  private o2s: number[][] = Array.from({ length: 25 }, () => new Array<number>(10));
  private o2h: number[][] = Array.from({ length: 25 }, () => new Array<number>(10));

  constructor(root: Cubie) { this.root = root; }
  getNodes(): number { return this.nodes; }
  getBestLen(): number { return this.bestLen; }

  /** Solve the root cube within `budget` nodes. Returns move indices
   *  (0..17), or null when no solution of length <= maxLen was found.
   *  Stops early once a solution of length <= stopAt is found. */
  solve(budget: number, maxLen = 22, stopAt = 20): number[] | null {
    const c = coordsOf(this.root);
    if (c.twist === 0 && c.flip === 0 && c.slice === 0 &&
        c.corn === 0 && c.edge === 0 && c.sliceP === 0) return [];
    this.best = null;
    this.bestLen = maxLen + 1;
    this.stopAt = stopAt;
    this.nodes = 0;
    this.budget = budget;
    this.aborted = false;
    for (let d1 = 0; d1 < this.bestLen && !this.aborted; d1++) {
      if (this.bestLen <= stopAt) break;
      this.dfs1(d1, 0, c.twist, c.flip, c.slice, -1);
    }
    return this.best;
  }

  /** Phase-1 DFS to exactly depth d1 (togo counts down). */
  private dfs1(d1: number, depth: number, twist: number, flip: number, slice: number, prevFace: number): void {
    if (this.aborted) return;
    if (++this.nodes > this.budget) { this.aborted = true; return; }
    const togo = d1 - depth;
    if (togo === 0) {
      if (h1(twist, flip, slice) === 0 && (depth === 0 || !IS_PHASE2_MOVE[this.path1[depth - 1]])) {
        this.tryPhase2(d1);
      }
      return;
    }
    if (h1(twist, flip, slice) > togo) return;
    // Order the legal moves by the child's h1, lowest first.
    const om = this.om[depth], ot = this.ot[depth], of = this.of[depth],
          os = this.os[depth], oh = this.oh[depth];
    let n = 0;
    const baseT = twist * 18, baseF = flip * 18, baseS = slice * 18;
    for (let m = 0; m < 18; m++) {
      const face = MOVE_FACE[m];
      if (prevFace >= 0 && facesConflict(prevFace, face)) continue;
      const t = TWIST_MOVE[baseT + m];
      const f = FLIP_MOVE[baseF + m];
      const s = SLICE_MOVE[baseS + m];
      om[n] = m; ot[n] = t; of[n] = f; os[n] = s;
      oh[n] = h1(t, f, s);
      n++;
    }
    // Insertion sort by h (n <= 18, mostly already near-ordered).
    for (let i = 1; i < n; i++) {
      const hm = oh[i], mm = om[i], tm = ot[i], fm = of[i], sm = os[i];
      let j = i - 1;
      while (j >= 0 && oh[j] > hm) {
        oh[j + 1] = oh[j]; om[j + 1] = om[j];
        ot[j + 1] = ot[j]; of[j + 1] = of[j]; os[j + 1] = os[j];
        j--;
      }
      oh[j + 1] = hm; om[j + 1] = mm; ot[j + 1] = tm; of[j + 1] = fm; os[j + 1] = sm;
    }
    for (let i = 0; i < n; i++) {
      this.path1[depth] = om[i];
      this.dfs1(d1, depth + 1, ot[i], of[i], os[i], MOVE_FACE[om[i]]);
      if (this.aborted) return;
      if (this.bestLen <= this.stopAt) return; // stopAt reached by a phase-2 find
    }
  }

  /** The cube is in G1 after the phase-1 path of length d1: reconstruct
   *  its cubie state by replaying the path, then run the phase-2 search
   *  by iterative deepening on d2. */
  private tryPhase2(d1: number): void {
    let cub: Cubie = {
      cp: this.root.cp.slice(), co: this.root.co.slice(),
      ep: this.root.ep.slice(), eo: this.root.eo.slice(),
    };
    for (let i = 0; i < d1; i++) cub = compose(cub, MOVES[this.path1[i]]);
    const c = coordsOf(cub);
    const lastFace = d1 === 0 ? -1 : MOVE_FACE[this.path1[d1 - 1]];
    for (let d2 = h2(c.corn, c.edge, c.sliceP); d1 + d2 < this.bestLen; d2++) {
      if (this.dfs2(d2, 0, c.corn, c.edge, c.sliceP, lastFace)) {
        this.best = this.path1.slice(0, d1).concat(this.path2.slice(0, this.d2len));
        this.bestLen = d1 + this.d2len;
        return;
      }
      if (this.aborted) return;
    }
  }

  /** Phase-2 DFS to exactly depth d2 (togo counts down). Returns true on
   *  a solution, recording its length in d2len (may be shorter than d2
   *  when the cube is solved early). */
  private dfs2(d2: number, depth: number, corn: number, edge: number, sliceP: number, prevFace: number): boolean {
    if (this.aborted) return false;
    if (++this.nodes > this.budget) { this.aborted = true; return false; }
    const h = h2(corn, edge, sliceP);
    if (h === 0) { this.d2len = depth; return true; }
    const togo = d2 - depth;
    if (togo === 0) return false;
    if (h > togo) return false;
    const o2m = this.o2m[depth], o2c = this.o2c[depth], o2e = this.o2e[depth],
          o2s = this.o2s[depth], o2h = this.o2h[depth];
    let n = 0;
    const baseC = corn * 10, baseE = edge * 10, baseS = sliceP * 10;
    for (let j = 0; j < 10; j++) {
      const m = PHASE2_MOVES[j];
      const face = MOVE_FACE[m];
      if (prevFace >= 0 && facesConflict(prevFace, face)) continue;
      const cn = CORN_MOVE2[baseC + j];
      const en = EDGE_MOVE2[baseE + j];
      const sn = SLICEP_MOVE2[baseS + j];
      o2m[n] = m; o2c[n] = cn; o2e[n] = en; o2s[n] = sn;
      o2h[n] = h2(cn, en, sn);
      n++;
    }
    for (let i = 1; i < n; i++) {
      const hm = o2h[i], mm = o2m[i], cm = o2c[i], em = o2e[i], sm = o2s[i];
      let j = i - 1;
      while (j >= 0 && o2h[j] > hm) {
        o2h[j + 1] = o2h[j]; o2m[j + 1] = o2m[j];
        o2c[j + 1] = o2c[j]; o2e[j + 1] = o2e[j]; o2s[j + 1] = o2s[j];
        j--;
      }
      o2h[j + 1] = hm; o2m[j + 1] = mm; o2c[j + 1] = cm; o2e[j + 1] = em; o2s[j + 1] = sm;
    }
    for (let i = 0; i < n; i++) {
      this.path2[depth] = o2m[i];
      if (this.dfs2(d2, depth + 1, o2c[i], o2e[i], o2s[i], MOVE_FACE[o2m[i]])) return true;
      if (this.aborted) return false;
    }
    return false;
  }
}
