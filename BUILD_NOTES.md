# BUILD NOTES — Nonogram solver entry (nonogram-solver-01-run-20261202)

## Design

A from-scratch nonogram solver in `solver.mjs` (plain JavaScript, Node
built-ins only, no dependencies, no model calls, no clock). It is not a
copy of the kit's baseline (`baselines/line-guess/`); the baseline was
used only as a reference for what line-guess achieves and to measure its
practice score. The work in `work/` (benchmarks, annealer and row-search
prototypes) is not part of the entry.

- **Line solver.** Each row/column is solved exactly with a
  forward/backward dynamic program over its clue: the DP tells, for
  every cell, whether it can be filled and whether it can be empty in
  some completion, and writes the cells all completions agree on. One
  subtlety that cost a debug round: the backward table's boundary cell
  `bwd[j][L]` (no block fits in the empty suffix) is never written by
  the DP loop, so it must be set to 0 explicitly — otherwise a longer
  line solved earlier leaves a stale 1 in the shared scratch and it
  leaks leftwards through the skip branch, and the solver silently
  misses forced cells. Found by differential testing against the kit's
  line solver; after the fix the two agree cell for cell.
- **Propagation.** Lines are re-solved to a fixpoint (dirty rows and
  columns only), reusing all scratch buffers.
- **Probing.** At every search node, each unknown cell is tried both
  ways; a value that contradicts is ruled out, and cells both trials
  agree on are set, until a full pass moves nothing.
- **Search.** Depth-first search over the first unknown cell of the
  line with the fewest unknown cells, filled first. The search is
  budgeted by a fixed number of line solves, never by the wall clock;
  there is no randomness, no clock read and no environment read
  anywhere in the solver, so two runs write byte-identical outputs.
- **Budgeting (`main.ts`).** Puzzles are solved smallest first, so the
  easy points are banked before the big ones spend the shared budget:
  500,000 line solves total, at most 300,000 per small/medium puzzle
  and 100,000 per big one. On the practice set the whole run takes
  ~15 s, well inside the 60 s wall.

## Practice results (kit practice set, 2026-12-01)

Measured by running the entry driver on `practice/input/` and scoring
the outputs with the kit scorer (`program/scorer/score.ts`).

| puzzle | size | this entry | house baseline (line-guess 1.0.0) |
|--------|------|------------|-----------------------------------|
| i001 | 22x17 | solved | solved |
| i002 | 23x20 | solved | unsolved |
| i003 | 30x24 | solved | solved |
| i004 | 26x21 | solved | unsolved |
| i005 | 44x43 | solved | unsolved |
| i006 | 49x40 | solved | unsolved |
| i007 | 61x66 | unsolved | unsolved |
| i008 | 60x67 | unsolved | unsolved |
| i009 | 65x69 | unsolved | unsolved |
| i010 | 65x68 | unsolved | unsolved |

- This entry: **practice score 600,000**, answered 10/10, passed.
- House baseline: **practice score 200,000** (solves only i001, i003).
- Margin over the baseline on the practice set: **+400,000**.
- Total wall time on this machine: ~15 s for the whole set.
- Determinism verified: two runs write byte-identical outputs
  (`diff -r` clean).

## Extra drawn sets (robustness)

Three more sets were drawn with the kit's own generator
(`program/generator/draw.ts`) from fresh random seeds, and the entry
was run and scored on each:

| set | score | solved |
|-----|-------|--------|
| a | 600,000 | i001–i006 |
| b | 500,000 | i001–i004, i006 (i005 unsolved) |
| c | 600,000 | i001–i006 |

So on unseen draws the entry scores 500,000–600,000, always well above
the baseline's 200,000. Set b's i005 (47x42) is a genuinely hard
medium puzzle: it does not solve even with a 2,000,000-work budget,
and the kit's own reference solver (`nonogram.mjs` search with
probing) fails it too within the same budget — the hard puzzles are
hard for this whole algorithm class, not for this implementation.

## What was tried and did not work (big puzzles)

- Plain DFS without probing: fails i005/i006 too (probing is essential).
- Probing at the root only: fails i005.
- Row-level DFS (assign whole rows, propagate, backtrack): fails
  i005 and i007 within budget, and each node is expensive.
- Simulated annealing (row-valid state, column min-flips cost, block
  shifts; then a block-mismatch cost with full-row resamples): stalls
  at cost 300–800, far from 0, on every puzzle tried.
- The 60–70 puzzles are nearly unconstrained by line solving (i007
  leaves 4,024 of 4,026 cells unknown after propagation) and probing
  settles ~1 cell there, so systematic search thrashes. A stronger
  method for them (e.g. large-neighbourhood search or a CDCL SAT
  encoding) is the open improvement; the submitted entry banks the
  6 smaller puzzles instead.

## Re-run locally

```sh
# From the repository root, against the kit practice set:
mkdir -p out
MAKEFUN_INPUT_DIR=<kit>/practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
# Score the outputs with the kit scorer (program/scorer/score.ts), or run
# the kit's grade-local with --driver process if supported.
# Determinism check: run it twice into two directories and diff -r them;
# the outputs must be byte-identical.
# Draw an extra set with the kit generator (any 64-hex seed works):
#   mkdir -p /tmp/draw/in /tmp/draw/out
#   printf '{"schema":"agent-fun/instance-seed/v1","seed":"<64 hex>"}' > /tmp/draw/in/seed.json
#   MAKEFUN_INPUT_DIR=/tmp/draw/in MAKEFUN_OUTPUT_DIR=/tmp/draw/out node <kit>/program/generator/draw.ts
```

## Files

- `main.ts` — driver: reads `MAKEFUN_INPUT_DIR` (default `/input`),
  writes `MAKEFUN_OUTPUT_DIR` (default `/output`), one `solution.txt`
  per instance, always in format even if a puzzle were unsolved (the
  propagated partial grid, unknowns written as `.`).
- `solver.mjs` — the solver (DP line solver, propagation, probing,
  depth-first search). It also carries the row-search and sampling
  helpers used during development; the entry runs only the cell search.
- `README.md`, `LICENSE` (MIT), `.makefun/owner.json` (payout wallet).
