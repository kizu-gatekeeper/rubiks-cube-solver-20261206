// A Rubik's Cube solver: Herbert Kociemba's two-phase algorithm, implemented from
// scratch in this file. One program answers all ten instances of a set in one run.
//
// Coordinates
//   Phase 1 (reach the subgroup G1: oriented corners/edges, E-slice edges in place):
//     twist  0..2186  corner orientation (base 3, first seven corners)
//     flip   0..2047  edge orientation (base 2, first eleven edges)
//     slice  0..494   which four slots hold the E-slice edges (FR, FL, BL, BR),
//                     ranked so that 0 means they sit in the middle layer
//   Phase 2 (solve inside G1, moves U D R2 L2 F2 B2 only):
//     cperm  0..40319 corner permutation (Lehmer code)
//     eperm  0..40319 permutation of the eight U/D edges (Lehmer code)
//     eslice 0..23    permutation of the four E-slice edges (Lehmer code)
//
// Search
//   Phase 1: iterative-deepening DFS with pruning tables that give the exact
//   distance of (twist, slice) and of (flip, slice) pairs, built by BFS at start.
//   Phase 2: iterative-deepening DFS with pruning tables that give the exact
//   distance of (cperm, eslice) and of (eperm, eslice) pairs, also built by BFS.
//   Both searches count nodes, never the clock, so two runs write identical bytes.
//   Same-face neighbours and commuting face pairs (U/D, R/L, F/B) are never
//   repeated in a row: any such sequence reorders to an equally short canonical one.
//
// Budget: one deterministic node budget shared across the set's ten cubes, split
// fairly (what is left over rolls to the cubes still to come). The first solution
// found for a cube is kept, then improved while the budget lasts.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------- cube model
// Faces U R F D L B; corners URF UFL ULB UBR DFR DLF DBL DRB (0..7);
// edges UR UF UL UB DR DF DL DB FR FL BL BR (0..11).
// A basic turn is a clockwise quarter turn seen from that face. Cubie convention:
//   after a move m, the cubie at position i came from position m.cp[i], and its
//   orientation grew by m.co[i] (corners, mod 3) or m.eo[i] (edges, mod 2).
const B_CP = [
  [3, 0, 1, 2, 4, 5, 6, 7], // U
  [4, 1, 2, 0, 7, 5, 6, 3], // R
  [1, 5, 2, 3, 0, 4, 6, 7], // F
  [0, 1, 2, 3, 5, 6, 7, 4], // D
  [0, 2, 6, 3, 4, 1, 5, 7], // L
  [0, 1, 3, 7, 4, 5, 2, 6], // B
];
const B_CO = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [2, 0, 0, 1, 1, 0, 0, 2],
  [1, 2, 0, 0, 2, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 2, 0, 0, 2, 1, 0],
  [0, 0, 1, 2, 0, 0, 2, 1],
];
const B_EP = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], // U
  [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], // R
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], // F
  [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], // D
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], // L
  [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], // B
];
const B_EO = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
];

// The 18 moves: move m is face (m / 3 | 0), (m % 3) + 1 quarter turns.
const M_CP = [];
const M_CO = [];
const M_EP = [];
const M_EO = [];
for (let f = 0; f < 6; f++) {
  for (let p = 0; p < 3; p++) {
    let cp = [0, 1, 2, 3, 4, 5, 6, 7];
    let co = [0, 0, 0, 0, 0, 0, 0, 0];
    let ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    let eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (let k = 0; k <= p; k++) {
      const ncp = new Array(8);
      const nco = new Array(8);
      const nep = new Array(12);
      const neo = new Array(12);
      for (let i = 0; i < 8; i++) {
        ncp[i] = cp[B_CP[f][i]];
        nco[i] = (co[B_CP[f][i]] + B_CO[f][i]) % 3;
      }
      for (let i = 0; i < 12; i++) {
        nep[i] = ep[B_EP[f][i]];
        neo[i] = (eo[B_EP[f][i]] + B_EO[f][i]) % 2;
      }
      cp = ncp;
      co = nco;
      ep = nep;
      eo = neo;
    }
    M_CP.push(cp);
    M_CO.push(co);
    M_EP.push(ep);
    M_EO.push(eo);
  }
}
const MOVE_NAME = [];
for (const f of ['U', 'R', 'F', 'D', 'L', 'B']) {
  for (const s of ['', '2', "'"]) MOVE_NAME.push(f + s);
}
// Phase 2 moves: U U2 U' D D2 D' R2 L2 F2 B2 (indices into the 18).
const P2 = [0, 1, 2, 9, 10, 11, 4, 7, 13, 16];

// Facelet tables (Kociemba order U R F D L B, nine facelets a face).
const CF = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const CC = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EF = [
  [5, 10], [7, 19], [3, 37], [1, 46],
  [32, 16], [28, 25], [30, 43], [34, 52],
  [23, 12], [21, 41], [50, 39], [48, 14],
];
const EC = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

// Facelet string -> cubie arrays. Corner orientation is the slot (0, 1 or 2) of the
// corner's facelet triple that holds the U/D colour; edge orientation is 1 when
// the edge's two colours are swapped relative to their home slots.
function faceletsToCubie(s) {
  const cp = new Array(8);
  const co = new Array(8);
  const ep = new Array(12);
  const eo = new Array(12);
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    for (; ori < 3; ori++) {
      const c = s[CF[i][ori]];
      if (c === 'U' || c === 'D') break;
    }
    const c1 = s[CF[i][(ori + 1) % 3]];
    const c2 = s[CF[i][(ori + 2) % 3]];
    for (let j = 0; j < 8; j++) {
      if (c1 === CC[j][1] && c2 === CC[j][2]) {
        cp[i] = j;
        co[i] = ori;
        break;
      }
    }
  }
  for (let i = 0; i < 12; i++) {
    for (let j = 0; j < 12; j++) {
      if (s[EF[i][0]] === EC[j][0] && s[EF[i][1]] === EC[j][1]) {
        ep[i] = j;
        eo[i] = 0;
        break;
      }
      if (s[EF[i][0]] === EC[j][1] && s[EF[i][1]] === EC[j][0]) {
        ep[i] = j;
        eo[i] = 1;
        break;
      }
    }
  }
  return { cp, co, ep, eo };
}

// ---------------------------------------------------------------- coordinates
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
// Binomial coefficients C[n][k] for n <= 12.
const C = [];
for (let n = 0; n <= 12; n++) {
  C.push(new Array(13).fill(0));
  C[n][0] = 1;
  C[n][n] = 1;
  for (let k = 1; k < n; k++) C[n][k] = C[n - 1][k - 1] + C[n - 1][k];
}
const binom = (n, k) => (k < 0 || k > n ? 0 : C[n][k]);

const TWIST_N = 2187;
const FLIP_N = 2048;
const SLICE_N = 495;
const CPERM_N = 40320;
const EPERM_N = 40320;
const ESLICE_N = 24;

function twistOf(co) {
  let t = 0;
  for (let i = 0; i < 7; i++) t = t * 3 + co[i];
  return t;
}
function twistToCo(t, co) {
  let sum = 0;
  for (let i = 6; i >= 0; i--) {
    co[i] = t % 3;
    sum += co[i];
    t = (t / 3) | 0;
  }
  co[7] = (3 - (sum % 3)) % 3;
}
function flipOf(eo) {
  let f = 0;
  for (let i = 0; i < 11; i++) f = f * 2 + eo[i];
  return f;
}
function flipToEo(f, eo) {
  let sum = 0;
  for (let i = 10; i >= 0; i--) {
    eo[i] = f % 2;
    sum += eo[i];
    f = (f / 2) | 0;
  }
  eo[11] = sum % 2;
}
// Rank of the four E-slice edge slots, mirrored so 0 means the middle layer.
function sliceOf(ep) {
  const pos = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) pos.push(i);
  let s = 0;
  for (let k = 0; k < 4; k++) s += binom(11 - pos[3 - k], k + 1);
  return s;
}
function sliceToSlots(s, slots) {
  // Unrank the mirrored positions, then mirror back.
  let rem = s;
  const y = [];
  for (let k = 4; k >= 1; k--) {
    let x = k - 1;
    while (binom(x + 1, k) <= rem) x++;
    y.push(x);
    rem -= binom(x, k);
  }
  for (let k = 0; k < 4; k++) slots[k] = 11 - y[3 - k];
  slots.sort((a, b) => a - b);
}
// Lehmer code of an 8-permutation, and of a 4-permutation.
function perm8Of(p) {
  let c = 0;
  for (let i = 0; i < 8; i++) {
    let n = 0;
    for (let j = i + 1; j < 8; j++) if (p[j] < p[i]) n++;
    c += n * FACT[7 - i];
  }
  return c;
}
function perm8ToP(c, p) {
  const avail = [0, 1, 2, 3, 4, 5, 6, 7];
  for (let i = 0; i < 8; i++) {
    const f = FACT[7 - i];
    const idx = (c / f) | 0;
    c -= idx * f;
    p[i] = avail[idx];
    for (let k = idx; k < 7 - i; k++) avail[k] = avail[k + 1];
  }
}
function perm4Of(p) {
  let c = 0;
  for (let i = 0; i < 4; i++) {
    let n = 0;
    for (let j = i + 1; j < 4; j++) if (p[j] < p[i]) n++;
    c += n * FACT[3 - i];
  }
  return c;
}
function perm4ToP(c, p) {
  const avail = [0, 1, 2, 3];
  for (let i = 0; i < 4; i++) {
    const f = FACT[3 - i];
    const idx = (c / f) | 0;
    c -= idx * f;
    p[i] = avail[idx];
    for (let k = idx; k < 3 - i; k++) avail[k] = avail[k + 1];
  }
}

// ------------------------------------------------------------ move tables
// twistMove[t * 18 + m], flipMove[f * 18 + m], sliceMove[s * 18 + m]:
// the coordinate after move m. cpMove / epMove / esMove are the same idea for
// phase 2, indexed by the phase-2 move list P2 (10 moves).
const twistMove = new Uint16Array(TWIST_N * 18);
const flipMove = new Uint16Array(FLIP_N * 18);
const sliceMove = new Uint16Array(SLICE_N * 18);
const cpMove = new Uint16Array(CPERM_N * 10);
const epMove = new Uint16Array(EPERM_N * 10);
const esMove = new Uint8Array(ESLICE_N * 10);

function buildMoveTables() {
  const co = new Array(8);
  const nco = new Array(8);
  for (let t = 0; t < TWIST_N; t++) {
    twistToCo(t, co);
    for (let m = 0; m < 18; m++) {
      const mc = M_CP[m];
      const mo = M_CO[m];
      for (let i = 0; i < 8; i++) nco[i] = (co[mc[i]] + mo[i]) % 3;
      twistMove[t * 18 + m] = twistOf(nco);
    }
  }
  const eo = new Array(12);
  const neo = new Array(12);
  for (let f = 0; f < FLIP_N; f++) {
    flipToEo(f, eo);
    for (let m = 0; m < 18; m++) {
      const me = M_EP[m];
      const mo = M_EO[m];
      for (let i = 0; i < 12; i++) neo[i] = (eo[me[i]] + mo[i]) % 2;
      flipMove[f * 18 + m] = flipOf(neo);
    }
  }
  const slots = new Array(4);
  const isSlice = new Array(12);
  const ep = new Array(12);
  for (let s = 0; s < SLICE_N; s++) {
    sliceToSlots(s, slots);
    for (let i = 0; i < 12; i++) isSlice[i] = false;
    for (const x of slots) isSlice[x] = true;
    for (let m = 0; m < 18; m++) {
      const me = M_EP[m];
      for (let i = 0; i < 12; i++) ep[i] = isSlice[me[i]] ? 8 : 0;
      sliceMove[s * 18 + m] = sliceOf(ep);
    }
  }
  const cp = new Array(8);
  const ncp = new Array(8);
  for (let c = 0; c < CPERM_N; c++) {
    perm8ToP(c, cp);
    for (let j = 0; j < 10; j++) {
      const mc = M_CP[P2[j]];
      for (let i = 0; i < 8; i++) ncp[i] = cp[mc[i]];
      cpMove[c * 10 + j] = perm8Of(ncp);
    }
  }
  const p8 = new Array(8);
  const np8 = new Array(8);
  for (let e = 0; e < EPERM_N; e++) {
    perm8ToP(e, p8);
    for (let j = 0; j < 10; j++) {
      const me = M_EP[P2[j]];
      for (let i = 0; i < 8; i++) np8[i] = p8[me[i]];
      epMove[e * 10 + j] = perm8Of(np8);
    }
  }
  const p4 = new Array(4);
  const np4 = new Array(4);
  for (let e = 0; e < ESLICE_N; e++) {
    perm4ToP(e, p4);
    for (let j = 0; j < 10; j++) {
      const me = M_EP[P2[j]];
      for (let i = 0; i < 4; i++) np4[i] = p4[me[8 + i] - 8];
      esMove[e * 10 + j] = perm4Of(np4);
    }
  }
}

// ------------------------------------------------------------ pruning tables
// Breadth-first distances over a product of two coordinates. dist[a * sizeB + b]
// is the exact move distance of the pair (a, b) to (0, 0), ignoring everything
// else, so it never overestimates the true distance: an admissible heuristic.
function bfsPrune(sizeA, sizeB, moveA, moveB, nMoves) {
  const n = sizeA * sizeB;
  const dist = new Int8Array(n).fill(-1);
  const q = new Int32Array(n);
  let qh = 0;
  let qt = 0;
  dist[0] = 0;
  q[qt++] = 0;
  while (qh < qt) {
    const idx = q[qh++];
    const a = (idx / sizeB) | 0;
    const b = idx % sizeB;
    const d = dist[idx] + 1;
    const baseA = a * nMoves;
    const baseB = b * nMoves;
    for (let m = 0; m < nMoves; m++) {
      const nidx = moveA[baseA + m] * sizeB + moveB[baseB + m];
      if (dist[nidx] === -1) {
        dist[nidx] = d;
        q[qt++] = nidx;
      }
    }
  }
  return dist;
}

let tsPrun; // twist x slice, 2187 * 495
let fsPrun; // flip x slice, 2048 * 495
let cpsPrun; // cperm x eslice, 40320 * 24
let epsPrun; // eperm x eslice, 40320 * 24

function buildPruningTables() {
  tsPrun = bfsPrune(TWIST_N, SLICE_N, twistMove, sliceMove, 18);
  fsPrun = bfsPrune(FLIP_N, SLICE_N, flipMove, sliceMove, 18);
  cpsPrun = bfsPrune(CPERM_N, ESLICE_N, cpMove, esMove, 10);
  epsPrun = bfsPrune(EPERM_N, ESLICE_N, epMove, esMove, 10);
}

// ------------------------------------------------------------------- search
// Deterministic node budget for the whole run; a cube's share is what is left
// divided by the cubes still to come.
const TOTAL_NODES = 60000000;
let nodesLeft = TOTAL_NODES;
const ABORT = {};
let cubeNodes = 0;
let cubeLimit = 0;
let p2AttemptStart = 0;
// Nodes a single phase-2 attempt may spend before giving up on that phase-1
// position and moving on to the next one. While no solution is recorded yet the
// cap is much larger, so the first solution is found, not merely hoped for.
const P2_NODE_CAP = 1000000;
const P2_NODE_CAP_FIRST = 400000;
let p2Cap = P2_NODE_CAP;
// Phase-1 positions tried per phase-1 depth.
const P1_TRIES_PER_DEPTH = 3000;

const p1Path = new Array(24);
const p2Path = new Array(24);

function setCubeBudget(limit) {
  cubeNodes = 0;
  cubeLimit = limit;
}

// Phase-2 iterative-deepening search from a G1 state. Returns the phase-2 move
// list (indices into P2) or null. `maxDepth` bounds the search.
function phase2Search(cp, ep, es, maxDepth) {
  if (cp === 0 && ep === 0 && es === 0) return [];
  const h0 = Math.max(cpsPrun[cp * 24 + es], epsPrun[ep * 24 + es]);
  p2AttemptStart = cubeNodes;
  for (let lim = h0; lim <= maxDepth; lim++) {
    const r = phase2DFS(cp, ep, es, 0, lim, -1);
    if (r !== null) return r;
    if (cubeNodes - p2AttemptStart > p2Cap) return null;
  }
  return null;
}

// Depth-first phase-2 search; returns the move list from here, or null.
function phase2DFS(cp, ep, es, depth, lim, lastFace) {
  if (++cubeNodes > cubeLimit) throw ABORT;
  if (cubeNodes - p2AttemptStart > p2Cap) return null;
  if (cp === 0 && ep === 0 && es === 0) return p2Path.slice(0, depth);
  if (depth === lim) return null;
  const rem = lim - depth;
  for (let j = 0; j < 10; j++) {
    const m = P2[j];
    const face = (m / 3) | 0;
    if (face === lastFace) continue;
    // Commuting pairs only in canonical order: never U after D, R2 after L2,
    // F2 after B2.
    if ((face === 0 && lastFace === 3) || (face === 1 && lastFace === 4) || (face === 2 && lastFace === 5)) continue;
    const ncp = cpMove[cp * 10 + j];
    const nep = epMove[ep * 10 + j];
    const nes = esMove[es * 10 + j];
    if (Math.max(cpsPrun[ncp * 24 + nes], epsPrun[nep * 24 + nes]) >= rem) continue;
    p2Path[depth] = j;
    const r = phase2DFS(ncp, nep, nes, depth + 1, lim, face);
    if (r !== null) return r;
    if (cubeNodes - p2AttemptStart > p2Cap) return null;
  }
  return null;
}

// Enumerate phase-1 solutions of exactly `maxDepth` moves, calling `onSol`
// with each move list. `onSol` returns true to stop enumerating this depth.
// Returns true when enumeration stopped early (by the callback or the budget).
function phase1DFS(twist, flip, slice, depth, maxDepth, lastFace, onSol) {
  if (++cubeNodes > cubeLimit) throw ABORT;
  if (depth === maxDepth) {
    if (twist === 0 && flip === 0 && slice === 0) return onSol(p1Path.slice(0, depth));
    return false;
  }
  const rem = maxDepth - depth;
  for (let m = 0; m < 18; m++) {
    const face = (m / 3) | 0;
    if (face === lastFace) continue;
    // Canonical order for commuting pairs: never U after D, R after L, F after B.
    if ((face === 0 && lastFace === 3) || (face === 1 && lastFace === 4) || (face === 2 && lastFace === 5)) continue;
    const nt = twistMove[twist * 18 + m];
    const nf = flipMove[flip * 18 + m];
    const ns = sliceMove[slice * 18 + m];
    if (Math.max(tsPrun[nt * 495 + ns], fsPrun[nf * 495 + ns]) >= rem) continue;
    p1Path[depth] = m;
    if (phase1DFS(nt, nf, ns, depth + 1, maxDepth, face, onSol)) return true;
  }
  return false;
}

// Apply a move list to cubie arrays (used to reach the G1 state of a phase-1
// solution and read its phase-2 coordinates). Returns fresh arrays.
function applyMoves(cube, moves) {
  let cp = cube.cp;
  let co = cube.co;
  let ep = cube.ep;
  let eo = cube.eo;
  for (const m of moves) {
    const mc = M_CP[m];
    const mo = M_CO[m];
    const me = M_EP[m];
    const mz = M_EO[m];
    const ncp = new Array(8);
    const nco = new Array(8);
    const nep = new Array(12);
    const neo = new Array(12);
    for (let i = 0; i < 8; i++) {
      ncp[i] = cp[mc[i]];
      nco[i] = (co[mc[i]] + mo[i]) % 3;
    }
    for (let i = 0; i < 12; i++) {
      nep[i] = ep[me[i]];
      neo[i] = (eo[me[i]] + mz[i]) % 2;
    }
    cp = ncp;
    co = nco;
    ep = nep;
    eo = neo;
  }
  return { cp, co, ep, eo };
}

// Solve one cube (cubie state). Returns the move list (indices into the 18
// moves); an empty list when no solution was found within the node budget.
function solveCubie(cube) {
  const twist0 = twistOf(cube.co);
  const flip0 = flipOf(cube.eo);
  const slice0 = sliceOf(cube.ep);
  if (twist0 === 0 && flip0 === 0 && slice0 === 0) {
    const cp0 = perm8Of(cube.cp);
    const ep0 = perm8Of(cube.ep.slice(0, 8));
    const es0 = perm4Of(cube.ep.slice(8).map((v) => v - 8));
    if (cp0 === 0 && ep0 === 0 && es0 === 0) return [];
  }
  const h1 = Math.max(tsPrun[twist0 * 495 + slice0], fsPrun[flip0 * 495 + slice0]);
  let best = 31;
  let bestSol = null;
  try {
    for (let d1 = h1; d1 <= 12 && d1 < best; d1++) {
      let tried = 0;
      phase1DFS(twist0, flip0, slice0, 0, d1, -1, (sol1) => {
        tried++;
        if (tried > P1_TRIES_PER_DEPTH) return true;
        const maxD2 = Math.min(18, best - 1 - d1);
        if (maxD2 < 0) return true;
        // Phase-2 coordinates of the cube after the phase-1 moves.
        const after = applyMoves(
          { cp: cube.cp.slice(), co: cube.co.slice(), ep: cube.ep.slice(), eo: cube.eo.slice() },
          sol1,
        );
        const cp1 = perm8Of(after.cp);
        const ep1 = perm8Of(after.ep.slice(0, 8));
        const es1 = perm4Of(after.ep.slice(8).map((v) => v - 8));
        p2Cap = bestSol === null ? P2_NODE_CAP_FIRST : P2_NODE_CAP;
        const sol2 = phase2Search(cp1, ep1, es1, maxD2);
        if (sol2 !== null) {
          const total = d1 + sol2.length;
          if (total < best) {
            best = total;
            bestSol = sol1.concat(sol2.map((j) => P2[j]));
          }
        }
        return false;
      });
    }
  } catch (e) {
    if (e !== ABORT) throw e;
  }
  return bestSol === null ? [] : bestSol;
}

// Solve one cube from its facelet string.
function solveCube(facelets) {
  return solveCubie(faceletsToCubie(facelets));
}

// The inverse of a cubie state: the cube that undoes it. Corner orientation is
// negated, edge orientation is its own inverse.
function invertCube(c) {
  const icp = new Array(8);
  const ico = new Array(8);
  const iep = new Array(12);
  const ieo = new Array(12);
  for (let i = 0; i < 8; i++) {
    icp[c.cp[i]] = i;
    ico[c.cp[i]] = (3 - c.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    iep[c.ep[i]] = i;
    ieo[c.ep[i]] = c.eo[i];
  }
  return { cp: icp, co: ico, ep: iep, eo: ieo };
}

// Invert a move list: reverse the order and invert each move (same face, the
// opposite power). If `moves` solves the inverse cube, this solves the cube.
function invertMoves(moves) {
  const out = new Array(moves.length);
  for (let i = 0; i < moves.length; i++) {
    const m = moves[moves.length - 1 - i];
    out[i] = ((m / 3) | 0) * 3 + (2 - (m % 3));
  }
  return out;
}

// Solve a cube from both directions: the cube itself and its inverse. The two
// searches explore different phase-1 positions, so the shorter of the two
// solutions is often a move or two shorter than either alone. The caller sets
// the node budget before each call (see the main loop); this only picks the
// shorter answer.
function solveBoth(fwdMoves, invMoves) {
  let moves = fwdMoves;
  if (invMoves.length > 0 && (fwdMoves.length === 0 || invMoves.length < fwdMoves.length)) {
    moves = invertMoves(invMoves);
  }
  return moves;
}

buildMoveTables();
buildPruningTables();

// ---------------------------------------------------------------------- main
const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const ids = readdirSync(I).sort();
for (let k = 0; k < ids.length; k++) {
  const id = ids[k];
  const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
  const cube = faceletsToCubie(facelets);
  // This cube's share of the remaining node budget; the forward search takes
  // half, the inverse search takes the rest (including what forward left).
  const share = Math.max(400000, Math.ceil(nodesLeft / (ids.length - k)));
  setCubeBudget(Math.max(200000, Math.ceil(share / 2)));
  const fwdMoves = solveCubie(cube);
  const fwdNodes = cubeNodes;
  setCubeBudget(Math.max(200000, share - fwdNodes));
  const invMoves = solveCubie(invertCube(cube));
  const invNodes = cubeNodes;
  nodesLeft -= fwdNodes + invNodes;
  if (nodesLeft < 0) nodesLeft = 0;
  const moves = solveBoth(fwdMoves, invMoves);
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), moves.map((m) => MOVE_NAME[m]).join(' ') + '\n');
}
