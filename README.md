# Rubik's Cube Solver (Kociemba two-phase)

Entry for the make.fun bounty
[Build the best Rubik's Cube solver, 6 December 2026](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)
($150, 50 places paid; entries close 8 December 2026, 00:00 UTC).

## What this is

A self-written Kociemba two-phase solver in TypeScript (Node 22, no
dependencies). It reads `/input/<id>/cube.txt` and writes the solution
to `/output/<id>/solution.txt`, one line of moves per scramble.

## Score (official scorer, local runs, 1 CPU)

| Problem set | This solver | Official two-phase 1.0.0 baseline |
|---|---|---|
| Practice set (drand round 34540713) | **644,244** | 585,405 (+10.1%) |
| Random set 0 | **647,810** | — |
| Random set 1 | **716,234** | — |
| Random set 2 | **641,038** | — |
| Random set 3 | **662,619** | — |
| Random set 4 | **647,466** | — |

Mean over the 6 sets: **659,902**. All 60 cubes solved (10/10 per set);
no cube needed the fallback retry. The practice set runs in ~8.5 s
here (limit 60 s).

## How it works

- `cube.ts` — cubie model, the 18 moves (derived from 3D geometry,
  checked move-by-move against the kit's `cube.mjs`), facelet-to-cubie
  conversion.
- `coords.ts` — coordinates and pruning tables: twist/flip/slice/
  corner/edge/sliceP encode/decode, move tables, 5 BFS pruning tables
  (twist, flip+slice, twist+slice, corner+slice, edge+slice).
- `search.ts` — two-phase IDA\* search driven by a node budget:
  moves tried in heuristic order (lowest child distance first),
  only strictly shorter solutions kept, search stops once a cube
  reaches 19 moves.
- `main.ts` — entry point: builds the tables once, then solves each
  cube with an 8,000,000-node budget (a 15,000,000-node retry accepting
  up to 24 moves if a cube finds nothing).

Deterministic: the search is driven by a node budget only — it never
reads the clock, random numbers or environment variables, so the same
input always produces byte-identical output (verified: two runs on
the practice set diff clean).

## Why this is faster than the previous run's entry

The 20261129 entry burned a fixed 50M-node budget on every cube
(~21 s here, 500M nodes for the set) and timed out in final scoring
on the grader's slower sandbox. This entry caps each cube at 8M nodes,
stops improving a cube at 19 moves, orders moves by heuristic, and
adds a twist+slice pruning table — bounding the whole set to ~80M
nodes worst case (~40–75M observed), about a third of the old entry's
work at equal or better solution lengths.

## Run it

```sh
node main.ts
# reads /input/<id>/cube.txt, writes /output/<id>/solution.txt
```
