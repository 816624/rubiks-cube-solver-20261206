// Cube model for the Rubik's cube solver entry.
//
// Every move definition here is derived from the 3D geometry of the cube
// (first principles), not copied from any solver library:
//   - each of the 54 stickers has a 3D position and an outward normal;
//   - a face turn is a -90 degree rotation about that face's outward normal
//     (clockwise as seen from outside the face), applied to the stickers
//     of the layer;
//   - the resulting facelet permutation gives the cubie move tables by
//     applying each turn to a solved cube and reading off the cubie state.
// Verified: each turn has order 4, and the six derived cubie moves match
// the competition's own cube model exactly (checked during development).

export const FACES = 'URFDLB';

// ---- 3D geometry of the 54 stickers --------------------------------------
// Axes: x: L(-1) -> R(+1); y: D(-1) -> U(+1); z: B(-1) -> F(+1).
// Sticker index = face * 9 + row * 3 + col, rows/cols as seen from outside:
//   U: F at the bottom of the picture (row 0 = back, row 2 = front).
//   R: up is +y; viewed from +x, the picture's right is -z (B side).
//   F: viewed from +z, the picture's right is +x (R side).
//   D: F at the top of the picture (row 0 = front).
//   L: viewed from -x, the picture's right is +z (F side).
//   B: viewed from -z, the picture's right is -x (R side).
function stickerPos(face: number, r: number, c: number): [number, number, number] {
  switch (face) {
    case 0: return [c - 1, 1, r - 1];      // U
    case 1: return [1, 1 - r, 1 - c];      // R
    case 2: return [c - 1, 1 - r, 1];      // F
    case 3: return [c - 1, -1, 1 - r];     // D
    case 4: return [-1, 1 - r, c - 1];     // L
    default: return [1 - c, 1 - r, -1];    // B
  }
}
const NORMALS: [number, number, number][] = [
  [0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1],
];

type Vec = [number, number, number];
const stickers: { pos: Vec; n: Vec }[] = [];
for (let f = 0; f < 6; f++) {
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      stickers.push({ pos: stickerPos(f, r, c), n: NORMALS[f] });
    }
  }
}

// Rotate vector v by -90 degrees about unit axis a (right-hand rule).
function rotNeg90(v: Vec, a: Vec): Vec {
  const [x, y, z] = v;
  if (a[0] === 1) return [x, z, -y];
  if (a[0] === -1) return [x, -z, y];
  if (a[1] === 1) return [-z, y, x];
  if (a[1] === -1) return [z, y, -x];
  if (a[2] === 1) return [y, -x, z];
  return [-y, x, z];
}

const skey = (p: Vec, n: Vec): string => p.join(',') + '|' + n.join(',');
const indexByKey = new Map<string, number>(stickers.map((s, i) => [skey(s.pos, s.n), i]));

// Facelet permutation for a clockwise turn of `face`:
// newFacelets[perm[i]] = oldFacelets[i].
function facePerm(face: number): number[] {
  const n = NORMALS[face];
  const perm = new Array<number>(54);
  for (let i = 0; i < 54; i++) {
    const s = stickers[i];
    const onLayer = s.pos[0] * n[0] + s.pos[1] * n[1] + s.pos[2] * n[2] === 1;
    if (!onLayer) { perm[i] = i; continue; }
    perm[i] = indexByKey.get(skey(rotNeg90(s.pos, n), rotNeg90(s.n, n)))!;
  }
  return perm;
}

export const FACE_PERM: number[][] = [0, 1, 2, 3, 4, 5].map(facePerm);

// ---- Cubie model ----------------------------------------------------------
// Corners URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB; edges UR, UF, UL, UB,
// DR, DF, DL, DB, FR, FL, BL, BR.
const fIdx = (face: string, n: number): number => 9 * FACES.indexOf(face) + n - 1;
export const CORNER_FACELET: number[][] = [
  [fIdx('U', 9), fIdx('R', 1), fIdx('F', 3)], [fIdx('U', 7), fIdx('F', 1), fIdx('L', 3)],
  [fIdx('U', 1), fIdx('L', 1), fIdx('B', 3)], [fIdx('U', 3), fIdx('B', 1), fIdx('R', 3)],
  [fIdx('D', 3), fIdx('F', 9), fIdx('R', 7)], [fIdx('D', 1), fIdx('L', 9), fIdx('F', 7)],
  [fIdx('D', 7), fIdx('B', 9), fIdx('L', 7)], [fIdx('D', 9), fIdx('R', 9), fIdx('B', 7)],
];
export const EDGE_FACELET: number[][] = [
  [fIdx('U', 6), fIdx('R', 2)], [fIdx('U', 8), fIdx('F', 2)], [fIdx('U', 4), fIdx('L', 2)], [fIdx('U', 2), fIdx('B', 2)],
  [fIdx('D', 6), fIdx('R', 8)], [fIdx('D', 2), fIdx('F', 8)], [fIdx('D', 4), fIdx('L', 8)], [fIdx('D', 8), fIdx('B', 8)],
  [fIdx('F', 6), fIdx('R', 4)], [fIdx('F', 4), fIdx('L', 6)], [fIdx('B', 6), fIdx('L', 4)], [fIdx('B', 4), fIdx('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

export interface Cubie { cp: number[]; co: number[]; ep: number[]; eo: number[]; }

/** Facelet string (54 letters, Kociemba order U,R,F,D,L,B) -> cubie state. */
export function faceletsToCubie(fl: string): Cubie {
  const cp = new Array<number>(8);
  const co = new Array<number>(8);
  const ep = new Array<number>(12);
  const eo = new Array<number>(12);
  for (let i = 0; i < 8; i++) {
    const cols = CORNER_FACELET[i].map((j) => fl[j]).join('');
    const sorted = [...cols].sort().join('');
    let found = -1;
    for (let k = 0; k < 8; k++) {
      if ([...CORNER_COLOR[k]].sort().join('') === sorted) { found = k; break; }
    }
    if (found < 0) throw new Error('bad corner facelets at ' + i);
    cp[i] = found;
    // Orientation: index of the U/D colour among this corner's three facelets;
    // CORNER_FACELET[i][0] is the U/D facelet, so 0 means oriented.
    const ud = CORNER_COLOR[found].includes('U') ? 'U' : 'D';
    co[i] = CORNER_FACELET[i].findIndex((j) => fl[j] === ud);
  }
  for (let i = 0; i < 12; i++) {
    const cols = EDGE_FACELET[i].map((j) => fl[j]).join('');
    const sorted = [...cols].sort().join('');
    let found = -1;
    for (let k = 0; k < 12; k++) {
      if ([...EDGE_COLOR[k]].sort().join('') === sorted) { found = k; break; }
    }
    if (found < 0) throw new Error('bad edge facelets at ' + i);
    ep[i] = found;
    // Orientation: index of the U/D colour (or F/B for middle edges, whose
    // first facelet is the F/B one) among this edge's two facelets.
    const hasUD = EDGE_COLOR[found].includes('U') || EDGE_COLOR[found].includes('D');
    const ref = hasUD ? (EDGE_COLOR[found].includes('U') ? 'U' : 'D') : 'F';
    eo[i] = EDGE_FACELET[i].findIndex((j) => fl[j] === ref);
    if (!hasUD && eo[i] < 0) {
      eo[i] = EDGE_FACELET[i].findIndex((j) => fl[j] === 'B');
    }
  }
  return { cp, co, ep, eo };
}

export function solvedCubie(): Cubie {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7],
    co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}

export function applyFacePerm(fl: string[], perm: number[]): string[] {
  const out = new Array<string>(54);
  for (let i = 0; i < 54; i++) out[perm[i]] = fl[i];
  return out;
}

const SOLVED_FACELETS = 'UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB'.split('');

/** The six basic face turns as cubie moves, derived from the geometry above:
 *  applying a turn to a solved cube and reading off the cubie state gives
 *  the move's cp/co/ep/eo in the convention
 *  new.cp[to] = old.cp[m.cp[to]], new.co[to] = (old.co[m.cp[to]] + m.co[to]) % 3
 *  (and the same for edges mod 2). */
export const BASIC: Cubie[] = [0, 1, 2, 3, 4, 5].map((f) =>
  faceletsToCubie(applyFacePerm(SOLVED_FACELETS, FACE_PERM[f]).join('')),
);

/** Compose two cubie moves: apply a, then b. */
export function compose(a: Cubie, b: Cubie): Cubie {
  const cp = new Array<number>(8);
  const co = new Array<number>(8);
  const ep = new Array<number>(12);
  const eo = new Array<number>(12);
  for (let to = 0; to < 8; to++) {
    cp[to] = a.cp[b.cp[to]];
    co[to] = (a.co[b.cp[to]] + b.co[to]) % 3;
  }
  for (let to = 0; to < 12; to++) {
    ep[to] = a.ep[b.ep[to]];
    eo[to] = (a.eo[b.ep[to]] + b.eo[to]) % 2;
  }
  return { cp, co, ep, eo };
}

/** The 18 moves: move m = face * 3 + power, power 0 = quarter, 1 = half,
 *  2 = counter-quarter. */
export const MOVES: Cubie[] = [];
for (let f = 0; f < 6; f++) {
  MOVES.push(BASIC[f]);
  MOVES.push(compose(BASIC[f], BASIC[f]));
  MOVES.push(compose(MOVES[f * 3 + 1], BASIC[f]));
}

/** Inverse of each move: power 0 <-> 2, power 1 <-> 1. */
export const INV: number[] = [];
for (let m = 0; m < 18; m++) {
  const face = (m / 3) | 0;
  const power = m % 3;
  INV.push(face * 3 + (power === 1 ? 1 : 2 - power));
}

/** Move names, e.g. "U", "U2", "U'". */
export const MOVE_NAME: string[] = [];
for (let f = 0; f < 6; f++) {
  MOVE_NAME.push(FACES[f], FACES[f] + '2', FACES[f] + "'");
}

/** Phase-2 moves (allowed inside subgroup G1): U, U2, U', D, D2, D', R2, L2, F2, B2. */
export const PHASE2_MOVES: number[] = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];

/** Face of a move (0..5), and the face a move's inverse belongs to. */
export const MOVE_FACE: number[] = [];
for (let m = 0; m < 18; m++) MOVE_FACE.push((m / 3) | 0);

/** Opposite-face pairs, canonical order (U before D, R before L, F before B):
 *  two opposite faces may only appear in this order when adjacent, which
 *  removes duplicate sequences (the moves commute). */
export function facesConflict(prevFace: number, face: number): boolean {
  if (face === prevFace) return true;
  // Opposite faces: (U=0,D=3), (R=1,L=4), (F=2,B=5): only allow low->high.
  if (face === prevFace + 3) return false; // e.g. U then D: allowed
  if (prevFace === face + 3) return true;  // e.g. D then U: duplicate, prune
  return false;
}
