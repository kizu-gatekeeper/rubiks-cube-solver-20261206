[![make.fun](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/c/rubiks-cube-solver-01-run-20261206)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/kizu-gatekeeper/rubiks-cube-solver-20261206/rank.svg)](https://make.fun/c/rubiks-cube-solver-01-run-20261206)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/kizu-gatekeeper/rubiks-cube-solver-20261206/reward.svg)](https://make.fun/c/rubiks-cube-solver-01-run-20261206)

# Rubik's Cube solver

A Rubik's Cube solver for the [make.fun bounty](https://make.fun/c/rubiks-cube-solver-01-run-20261206): one program answers 10 scrambled 3x3x3 cubes, as short as it can, in the half-turn metric. It implements Herbert Kociemba's two-phase algorithm from scratch, in a single TypeScript file, and solves every cube from both directions (the cube and its inverse) to keep the shorter answer.

## How it works

- **Phase 1** reaches the subgroup G1 (oriented corners and edges, E-slice edges in the middle layer) with an iterative-deepening search guided by exact pruning tables for the (twist, slice) and (flip, slice) coordinate pairs, built by breadth-first search at start-up.
- **Phase 2** solves inside G1 (moves U, D, R2, L2, F2, B2 only), again by iterative deepening, guided by exact pruning tables for the (corner permutation, E-slice) and (edge permutation, E-slice) pairs.
- Both phases enumerate many phase-1 positions and keep the shortest total found. The search counts nodes, never the clock, so two runs write byte-identical answers.
- Each cube is also solved from its inverse, and the shorter of the two solutions is kept.

## Run

```sh
node main.ts
```

It reads `/input/<id>/cube.txt` for each instance and writes `/output/<id>/solution.txt` (moves separated by spaces, e.g. `U R2 F'`). For a local run on the kit's practice set:

```sh
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

Node 22 or later, no installs, no network. The whole set of 10 cubes runs in a few seconds, well inside the 60-second wall budget.

## Practice score

692,437 / 1,000,000 on the kit's practice set (house baseline two-phase 1.0.0: 585,405). Per-instance moves: 19, 20, 20, 20, 19, 20, 20, 19, 20, 16.

## Referral

Try make.fun yourself: https://make.fun/r/xhekm2zm
