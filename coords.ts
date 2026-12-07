// Kociemba two-phase coordinates, their move tables and pruning tables.
//
// Coordinates (all computed from the cubie state):
//   Phase 1: twist  (corner orientation, 0..2186), flip (edge orientation,
//            0..2047), slice (positions of the four middle-layer edges,
//            0..494; 0 means they sit in the middle layer).
//   Phase 2: corn   (corner permutation, 0..40319),
//            edge   (permutation of the eight U/D edges, 0..40319),
//            sliceP (permutation of the four middle edges, 0..23).
// The subgroup G1 is twist == 0, flip == 0, slice == 0; solved is all zero.
// Pruning tables are built once at start-up by breadth-first search over
// the move tables (deterministic; no clock is read anywhere).

import { MOVES, PHASE2_MOVES, type Cubie } from './cube.ts';

// ---- small combinatorics ---------------------------------------------------
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const CNK: number[][] = [];
for (let n = 0; n <= 12; n++) {
  CNK.push([]);
  for (let k = 0; k <= 4; k++) {
    if (k === 0) CNK[n][k] = 1;
    else if (n < k) CNK[n][k] = 0;
    else if (n === k) CNK[n][k] = 1;
    else CNK[n][k] = CNK[n - 1][k - 1] + CNK[n - 1][k];
  }
}

// ---- coordinate encode / decode --------------------------------------------
// Twist: base-3 digits of co[0..6] (co[7] follows from the sum being 0 mod 3).
export function twistOf(co: number[]): number {
  let t = 0;
  for (let i = 0; i < 7; i++) t = t * 3 + co[i];
  return t;
}
export function twistToCo(t: number, co: number[]): void {
  let s = 0;
  for (let i = 6; i >= 0; i--) { co[i] = t % 3; s += co[i]; t = (t / 3) | 0; }
  co[7] = (3 - (s % 3)) % 3;
}

// Flip: base-2 digits of eo[0..10] (eo[11] follows from the sum being 0 mod 2).
export function flipOf(eo: number[]): number {
  let f = 0;
  for (let i = 0; i < 11; i++) f = f * 2 + eo[i];
  return f;
}
export function flipToEo(f: number, eo: number[]): void {
  let s = 0;
  for (let i = 10; i >= 0; i--) { eo[i] = f % 2; s += eo[i]; f = (f / 2) | 0; }
  eo[11] = s % 2;
}

// Slice: rank of the sorted positions of the middle edges (ep values 8..11)
// among the 12 slots, counted so that the solved positions {8,9,10,11} rank 0.
export function sliceOf(ep: number[]): number {
  const p: number[] = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) p.push(i);
  const rank = CNK[p[0]][1] + CNK[p[1]][2] + CNK[p[2]][3] + CNK[p[3]][4];
  return 494 - rank;
}
export function sliceToPos(s: number, p: number[]): void {
  let rank = 494 - s;
  // p3 = largest p with C(p,4) <= rank
  let p3 = 11;
  while (CNK[p3][4] > rank) p3--;
  rank -= CNK[p3][4];
  let p2 = p3 - 1;
  while (CNK[p2][3] > rank) p2--;
  rank -= CNK[p2][3];
  let p1 = p2 - 1;
  while (CNK[p1][2] > rank) p1--;
  rank -= CNK[p1][2];
  const p0 = rank; // C(p0,1) = p0
  p[0] = p0; p[1] = p1; p[2] = p2; p[3] = p3;
}

// Permutation <-> Lehmer code (factorial number system).
export function permToIndex(p: number[]): number {
  const n = p.length;
  let idx = 0;
  for (let i = 0; i < n; i++) {
    let c = 0;
    for (let j = i + 1; j < n; j++) if (p[j] < p[i]) c++;
    idx += c * FACT[n - 1 - i];
  }
  return idx;
}
export function indexToPerm(idx: number, n: number, p: number[]): void {
  const avail: number[] = [];
  for (let i = 0; i < n; i++) avail.push(i);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const q = (idx / f) | 0;
    idx -= q * f;
    p[i] = avail.splice(q, 1)[0];
  }
}

// Corner permutation: cp[i] is the corner in slot i.
export function cornOf(cp: number[]): number { return permToIndex(cp); }
// Edge permutation of the eight U/D edges: e[i] is the U/D edge in slot i.
export function edgeOf(ep: number[]): number {
  const e = new Array<number>(8);
  for (let i = 0; i < 8; i++) e[i] = ep[i];
  return permToIndex(e);
}
// Middle-edge permutation: s[i] is the middle edge in slot 8+i (as 0..3).
export function slicePermOf(ep: number[]): number {
  const s = new Array<number>(4);
  for (let i = 0; i < 4; i++) s[i] = ep[8 + i] - 8;
  return permToIndex(s);
}

export interface Coords {
  twist: number; flip: number; slice: number;
  corn: number; edge: number; sliceP: number;
}

export function coordsOf(c: Cubie): Coords {
  return {
    twist: twistOf(c.co),
    flip: flipOf(c.eo),
    slice: sliceOf(c.ep),
    corn: cornOf(c.cp),
    edge: edgeOf(c.ep),
    sliceP: slicePermOf(c.ep),
  };
}

// ---- move tables ------------------------------------------------------------
// Inverse edge/corner permutations per move (edge at slot p moves to invEp[p]).
function invPerm(p: number[]): number[] {
  const inv = new Array<number>(p.length);
  for (let i = 0; i < p.length; i++) inv[p[i]] = i;
  return inv;
}

export const TWIST_MOVE = new Uint16Array(2187 * 18);
export const FLIP_MOVE = new Uint16Array(2048 * 18);
export const SLICE_MOVE = new Uint16Array(495 * 18);
export const CORN_MOVE2 = new Uint16Array(40320 * 10);
export const EDGE_MOVE2 = new Uint16Array(40320 * 10);
export const SLICEP_MOVE2 = new Uint8Array(24 * 10);

export function buildMoveTables(): void {
  const co = new Array<number>(8);
  const eo = new Array<number>(12);
  const cp = new Array<number>(8);
  const ep = new Array<number>(12);
  const pos = new Array<number>(4);
  for (let m = 0; m < 18; m++) {
    const mv = MOVES[m];
    const invEp = invPerm(mv.ep);
    for (let t = 0; t < 2187; t++) {
      twistToCo(t, co);
      const nc = new Array<number>(8);
      for (let to = 0; to < 8; to++) nc[to] = (co[mv.cp[to]] + mv.co[to]) % 3;
      TWIST_MOVE[t * 18 + m] = twistOf(nc);
    }
    for (let f = 0; f < 2048; f++) {
      flipToEo(f, eo);
      const ne = new Array<number>(12);
      for (let to = 0; to < 12; to++) ne[to] = (eo[mv.ep[to]] + mv.eo[to]) % 2;
      FLIP_MOVE[f * 18 + m] = flipOf(ne);
    }
    for (let s = 0; s < 495; s++) {
      sliceToPos(s, pos);
      const np = pos.map((p) => invEp[p]).sort((a, b) => a - b);
      const rank = CNK[np[0]][1] + CNK[np[1]][2] + CNK[np[2]][3] + CNK[np[3]][4];
      SLICE_MOVE[s * 18 + m] = 494 - rank;
    }
  }
  for (let j = 0; j < 10; j++) {
    const m = PHASE2_MOVES[j];
    const mv = MOVES[m];
    for (let c = 0; c < 40320; c++) {
      indexToPerm(c, 8, cp);
      const nc = new Array<number>(8);
      for (let to = 0; to < 8; to++) nc[to] = cp[mv.cp[to]];
      CORN_MOVE2[c * 10 + j] = permToIndex(nc);
      // UD edges stay in slots 0..7 under phase-2 moves.
      const ne = new Array<number>(8);
      indexToPerm(c, 8, ep);
      for (let to = 0; to < 8; to++) ne[to] = ep[mv.ep[to]];
      EDGE_MOVE2[c * 10 + j] = permToIndex(ne);
    }
    for (let s = 0; s < 24; s++) {
      indexToPerm(s, 4, pos);
      const ns = new Array<number>(4);
      for (let to = 0; to < 4; to++) ns[to] = pos[mv.ep[8 + to] - 8];
      SLICEP_MOVE2[s * 10 + j] = permToIndex(ns);
    }
  }
}

// ---- pruning tables (BFS) ---------------------------------------------------
export const TWIST_DIST = new Int8Array(2187).fill(-1);
export const TWIST_SLICE_DIST = new Int8Array(2187 * 495).fill(-1);
export const FLIP_SLICE_DIST = new Int8Array(2048 * 495).fill(-1);
export const CORN_SLICE_DIST = new Int8Array(40320 * 24).fill(-1);
export const EDGE_SLICE_DIST = new Int8Array(40320 * 24).fill(-1);

function bfs(dist: Int8Array, size: number, moves: number, next: (state: number, m: number) => number): void {
  const q = new Int32Array(size);
  let head = 0, tail = 0;
  dist[0] = 0;
  q[tail++] = 0;
  while (head < tail) {
    const s = q[head++];
    const d = dist[s];
    for (let m = 0; m < moves; m++) {
      const ns = next(s, m);
      if (dist[ns] < 0) { dist[ns] = d + 1; q[tail++] = ns; }
    }
  }
}

// BFS over a pair of coordinates (a, b) with index a * strideB + b. The
// split is decoded once per state, not once per move.
function bfs2(dist: Int8Array, strideB: number, moves: number,
  nextA: (a: number, m: number) => number, nextB: (b: number, m: number) => number): void {
  const q = new Int32Array(dist.length);
  let head = 0, tail = 0;
  dist[0] = 0;
  q[tail++] = 0;
  while (head < tail) {
    const s = q[head++];
    const d = dist[s];
    const a = (s / strideB) | 0;
    const b = s % strideB;
    for (let m = 0; m < moves; m++) {
      const idx = nextA(a, m) * strideB + nextB(b, m);
      if (dist[idx] < 0) { dist[idx] = d + 1; q[tail++] = idx; }
    }
  }
}

export function buildPruningTables(): void {
  bfs(TWIST_DIST, 2187, 18, (s, m) => TWIST_MOVE[s * 18 + m]);
  bfs2(TWIST_SLICE_DIST, 495, 18,
    (t, m) => TWIST_MOVE[t * 18 + m], (sl, m) => SLICE_MOVE[sl * 18 + m]);
  bfs2(FLIP_SLICE_DIST, 495, 18,
    (f, m) => FLIP_MOVE[f * 18 + m], (sl, m) => SLICE_MOVE[sl * 18 + m]);
  bfs2(CORN_SLICE_DIST, 24, 10,
    (c, m) => CORN_MOVE2[c * 10 + m], (sl, m) => SLICEP_MOVE2[sl * 10 + m]);
  bfs2(EDGE_SLICE_DIST, 24, 10,
    (e, m) => EDGE_MOVE2[e * 10 + m], (sl, m) => SLICEP_MOVE2[sl * 10 + m]);
}

/** Phase-1 heuristic: distance to the subgroup G1 (admissible). */
export function h1(twist: number, flip: number, slice: number): number {
  const a = TWIST_DIST[twist];
  const b = FLIP_SLICE_DIST[flip * 495 + slice];
  const c = TWIST_SLICE_DIST[twist * 495 + slice];
  let m = a > b ? a : b;
  return c > m ? c : m;
}

/** Phase-2 heuristic: distance to solved inside G1 (admissible). */
export function h2(corn: number, edge: number, sliceP: number): number {
  const a = CORN_SLICE_DIST[corn * 24 + sliceP];
  const b = EDGE_SLICE_DIST[edge * 24 + sliceP];
  return a > b ? a : b;
}
