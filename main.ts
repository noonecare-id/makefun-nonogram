// Nonogram solver entry: one program answers all 10 puzzles of a set.
// For each puzzle it runs a depth-first search over complete DP line
// solving with probing at every node (see solver.mjs). Work is budgeted
// in line solves, never by the clock, so two runs write the same bytes.
// Smallest puzzles are solved first, so the easy points are banked before
// the big ones spend the shared budget.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gridText, readPuzzle, search } from './solver.mjs';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Total line solves across the whole set. The small and medium puzzles
// solve in ~85,000 work between them on the practice set; the big ones
// are given a bounded share each in case one of them is easier than the
// practice big ones. ~500,000 work runs in ~15 s on this machine, well
// inside the 60 s wall.
const TOTAL_BUDGET = 500000;

const ids = readdirSync(I).sort();
const puzzles = ids.map((id) => ({
  id,
  puzzle: readPuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8')),
}));
puzzles.sort((a, b) => a.puzzle.width * a.puzzle.height - b.puzzle.width * b.puzzle.height);

let remaining = TOTAL_BUDGET;
for (const { id, puzzle } of puzzles) {
  const area = puzzle.width * puzzle.height;
  const cap = area <= 2500 ? 300000 : 100000;
  const budget = Math.min(remaining, cap);
  const r = search(puzzle, { budget, probing: 'all' });
  remaining -= r.work;
  const grid = r.solution ?? r.partial;
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), gridText(puzzle, grid));
}
