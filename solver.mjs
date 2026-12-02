// My own nonogram solver: complete DP line solving, propagation to a
// fixpoint, probing, and depth-first search. Written from scratch; the
// algorithm (forward/backward DP per line) is the standard textbook one.
//
// Grid cells: 0 = unknown, 1 = filled, 2 = empty. Clues are arrays of
// block lengths per row (top to bottom) and column (left to right).
// Work is counted in line solves, never by the clock, so a run is
// deterministic: same input, same node budget, same output bytes.

export const UNKNOWN = 0;
export const FILLED = 1;
export const EMPTY = 2;

/** Parse puzzle.txt text into {width, height, rows, cols}. */
export function readPuzzle(text) {
  const lines = text.trim().split('\n');
  const [width, height] = lines[0].split(' ').map(Number);
  const clue = (l) => (l.trim() === '0' ? [] : l.trim().split(/\s+/).map(Number));
  const rows = lines.slice(1, 1 + height).map(clue);
  const cols = lines.slice(1 + height, 1 + height + width).map(clue);
  return { width, height, rows, cols };
}

/** Scratch buffers for one line solve, reused across calls. */
export function makeScratch(maxLen, maxBlocks) {
  const W1 = maxLen + 1;
  const W2 = maxLen + 2;
  return {
    fwd: new Uint8Array((maxBlocks + 1) * W1),
    bwd: new Uint8Array((maxBlocks + 1) * W2),
    filledBefore: new Int32Array(maxLen + 1),
    emptyBefore: new Int32Array(maxLen + 1),
    canEmpty: new Uint8Array(maxLen),
    fillMark: new Int32Array(maxLen + 1),
    W1,
    W2,
  };
}

/**
 * Solve one line exactly. `line` is the current cells (UNKNOWN/FILLED/EMPTY),
 * `clue` the block lengths. Writes every cell all valid completions agree
 * on into `out` (other cells stay as in `line`), and returns false when no
 * completion fits the current cells.
 */
export function solveLine(line, clue, out, sc) {
  const L = line.length;
  const k = clue.length;
  const { fwd, bwd, filledBefore, emptyBefore, canEmpty, fillMark, W1, W2 } = sc;
  for (let i = 0; i < L; i++) {
    filledBefore[i + 1] = filledBefore[i] + (line[i] === FILLED ? 1 : 0);
    emptyBefore[i + 1] = emptyBefore[i] + (line[i] === EMPTY ? 1 : 0);
  }
  const noEmpty = (a, b) => emptyBefore[b] - emptyBefore[a] === 0;
  const noFilled = (a, b) => filledBefore[b] - filledBefore[a] === 0;
  // fwd[j*(L+1)+i]: blocks 0..j-1 fit in [0, i).
  // Boundary: fwd[j][0] is 0 for j >= 1 (no block fits in zero cells). The
  // loop below writes i in [1, L], never i = 0, so set it here explicitly.
  for (let j = 1; j <= k; j++) fwd[j * W1] = 0;
  for (let i = 0; i <= L; i++) fwd[i] = noFilled(0, i) ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1];
    const base = j * W1;
    const prev = (j - 1) * W1;
    for (let i = 1; i <= L; i++) {
      let ok = fwd[base + i - 1] === 1 && line[i - 1] !== FILLED;
      const s = i - len;
      if (!ok && s >= 0 && noEmpty(s, i)) {
        if (j === 1) ok = fwd[s] === 1;
        else ok = s >= 1 && line[s - 1] !== FILLED && fwd[prev + s - 1] === 1;
      }
      fwd[base + i] = ok ? 1 : 0;
    }
  }
  if (fwd[k * W1 + L] !== 1) return false;
  // bwd[j*(L+2)+i]: blocks j..k-1 fit in [i, L).
  // Boundary: no block fits in the empty suffix [L, L), so bwd[j][L] is 0
  // for j < k. The loop below writes i in [0, L), never i = L, so set it
  // here — otherwise a longer line solved earlier leaves a stale 1 behind
  // in the shared scratch and it leaks leftwards through the skip branch.
  for (let j = 0; j < k; j++) bwd[j * W2 + L] = 0;
  for (let i = 0; i <= L; i++) bwd[k * W2 + i] = noFilled(i, L) ? 1 : 0;
  for (let j = k - 1; j >= 0; j--) {
    const len = clue[j];
    const base = j * W2;
    const next = (j + 1) * W2;
    for (let i = L - 1; i >= 0; i--) {
      let ok = line[i] !== FILLED && bwd[base + i + 1] === 1;
      const e = i + len;
      if (!ok && e <= L && noEmpty(i, e)) {
        if (j === k - 1) ok = bwd[k * W2 + e] === 1;
        else ok = e < L && line[e] !== FILLED && bwd[next + e + 1] === 1;
      }
      bwd[base + i] = ok ? 1 : 0;
    }
  }
  // canEmpty[c]: some completion leaves cell c empty.
  for (let c = 0; c < L; c++) {
    if (line[c] === FILLED) {
      canEmpty[c] = 0;
      continue;
    }
    let e = 0;
    for (let j = 0; j <= k; j++) {
      if (fwd[j * W1 + c] === 1 && bwd[j * W2 + c + 1] === 1) {
        e = 1;
        break;
      }
    }
    canEmpty[c] = e;
  }
  // canFill via difference array over all valid block placements.
  for (let i = 0; i <= L; i++) fillMark[i] = 0;
  for (let j = 0; j < k; j++) {
    const len = clue[j];
    const prev = j * W1;
    const next = (j + 1) * W2;
    for (let s = 0; s + len <= L; s++) {
      if (!noEmpty(s, s + len)) continue;
      const left = j === 0 ? fwd[s] === 1 : s >= 1 && line[s - 1] !== FILLED && fwd[prev + s - 1] === 1;
      if (!left) continue;
      const e = s + len;
      const right = j === k - 1 ? bwd[k * W2 + e] === 1 : e < L && line[e] !== FILLED && bwd[next + e + 1] === 1;
      if (!right) continue;
      fillMark[s]++;
      fillMark[e]--;
    }
  }
  let run = 0;
  for (let c = 0; c < L; c++) {
    run += fillMark[c];
    const canFill = run > 0;
    const canEmp = canEmpty[c] === 1;
    if (line[c] === FILLED) out[c] = FILLED;
    else if (line[c] === EMPTY) out[c] = EMPTY;
    else if (canFill && canEmp) out[c] = UNKNOWN;
    else if (canFill) out[c] = FILLED;
    else if (canEmp) out[c] = EMPTY;
    else return false;
  }
  return true;
}

/** Per-solver reusable state (line buffers, dirty flags, scratch). */
export function makeSolver(puzzle) {
  const { width: W, height: H } = puzzle;
  const maxLen = Math.max(W, H);
  let maxBlocks = 0;
  for (const c of [...puzzle.rows, ...puzzle.cols]) maxBlocks = Math.max(maxBlocks, c.length);
  return {
    puzzle,
    sc: makeScratch(maxLen, maxBlocks),
    cnt: makeCountScratch(maxLen, maxBlocks),
    rowBuf: new Int8Array(W),
    rowOut: new Int8Array(W),
    colBuf: new Int8Array(H),
    colOut: new Int8Array(H),
    rowDirty: new Uint8Array(H),
    colDirty: new Uint8Array(W),
    work: 0,
  };
}

/** Scratch for the count DP (bwd counts, capped). */
export function makeCountScratch(maxLen, maxBlocks) {
  return {
    bwdC: new Float64Array((maxBlocks + 1) * (maxLen + 2)),
    filledBefore: new Int32Array(maxLen + 1),
    emptyBefore: new Int32Array(maxLen + 1),
    W2: maxLen + 2,
    CAP: 1e15,
  };
}

/**
 * Backward completion COUNTS for a line: bwdC[j*(L+2)+i] = number of ways
 * blocks j..k-1 fit in [i, L), capped at CAP. Same recurrence as the
 * boolean bwd DP, but counting. Returns the total count bwdC[0].
 */
export function lineCounts(line, clue, cnt) {
  const L = line.length;
  const k = clue.length;
  const { bwdC, filledBefore, emptyBefore, W2, CAP } = cnt;
  for (let i = 0; i < L; i++) {
    filledBefore[i + 1] = filledBefore[i] + (line[i] === FILLED ? 1 : 0);
    emptyBefore[i + 1] = emptyBefore[i] + (line[i] === EMPTY ? 1 : 0);
  }
  const noEmpty = (a, b) => emptyBefore[b] - emptyBefore[a] === 0;
  const noFilled = (a, b) => filledBefore[b] - filledBefore[a] === 0;
  for (let i = 0; i <= L; i++) bwdC[k * W2 + i] = noFilled(i, L) ? 1 : 0;
  for (let j = k - 1; j >= 0; j--) {
    const len = clue[j];
    const base = j * W2;
    const next = (j + 1) * W2;
    for (let i = L - 1; i >= 0; i--) {
      let n = line[i] !== FILLED ? bwdC[base + i + 1] : 0;
      const e = i + len;
      if (e <= L && noEmpty(i, e)) {
        if (j === k - 1) n += bwdC[k * W2 + e];
        else if (e < L && line[e] !== FILLED) n += bwdC[next + e + 1];
      }
      bwdC[base + i] = n > CAP ? CAP : n;
    }
  }
  return bwdC[0];
}

/**
 * Sample a uniform-ish random completion of `line` (consistent with its
 * fixed cells) using the backward counts. Returns an Int8Array, or null
 * when no completion exists. `rng` supplies next() in [0, 1).
 */
export function sampleLine(line, clue, rng, cnt) {
  const L = line.length;
  const k = clue.length;
  const { bwdC, W2 } = cnt;
  const total = lineCounts(line, clue, cnt);
  if (total === 0) return null;
  const out = new Int8Array(L);
  let i = 0;
  let j = 0;
  while (i < L) {
    if (j >= k) {
      out[i] = EMPTY;
      i++;
      continue;
    }
    const emptyW = line[i] !== FILLED ? bwdC[j * W2 + i + 1] : 0;
    const len = clue[j];
    const e = i + len;
    let blockW = 0;
    if (e <= L) {
      // block fits only if its cells are not EMPTY
      let ok = true;
      for (let t = i; t < e; t++) if (line[t] === EMPTY) { ok = false; break; }
      if (ok) {
        if (j === k - 1) blockW = bwdC[k * W2 + e];
        else if (e < L && line[e] !== FILLED) blockW = bwdC[(j + 1) * W2 + e + 1];
      }
    }
    const sum = emptyW + blockW;
    if (sum === 0) return null;
    if (rng.next() * sum < emptyW) {
      out[i] = EMPTY;
      i++;
    } else {
      for (let t = i; t < e; t++) out[t] = FILLED;
      i = e;
      j++;
      if (i < L) {
        out[i] = EMPTY; // mandatory separator
        i++;
      }
    }
  }
  return out;
}

/** xoshiro128** PRNG seeded from a string (deterministic). */
export function makeRng(seedText) {
  let h1 = 2166136261;
  let h2 = 2166136261;
  let h3 = 2166136261;
  let h4 = 2166136261;
  for (let i = 0; i < seedText.length; i++) {
    const c = seedText.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 16777619) >>> 0;
    h3 = Math.imul(h3 ^ (c * 31 + i), 16777619) >>> 0;
    h4 = Math.imul(h4 ^ (c + 7 * i), 16777619) >>> 0;
  }
  let a = h1 | 1;
  let b = h2 | 1;
  let c = h3 | 1;
  let d = h4 | 1;
  const rotl = (x, k) => (x << k) | (x >>> (32 - k));
  return {
    next() {
      const r = rotl((b * 5) >>> 0, 7) * 9;
      const t = (b << 9) >>> 0;
      c ^= a; d ^= b; b ^= c; a ^= d; c ^= t; d = rotl(d, 11);
      return (r >>> 0) / 4294967296;
    },
    int(n) {
      return Math.floor(this.next() * n);
    },
  };
}

/**
 * Enumerate up to `limit` completions of `line` (consistent with its fixed
 * cells), in lexicographic order. Uses the backward counts for viability.
 */
export function enumerateLine(line, clue, limit, cnt) {
  const L = line.length;
  const k = clue.length;
  const { bwdC, W2, emptyBefore } = cnt;
  lineCounts(line, clue, cnt);
  const out = [];
  const cur = new Int8Array(L);
  const noEmpty = (a, b) => emptyBefore[b] - emptyBefore[a] === 0;
  const rec = (i, j) => {
    if (out.length >= limit) return;
    if (i >= L) {
      if (j >= k) out.push(cur.slice());
      return;
    }
    if (j >= k) {
      for (let t = i; t < L; t++) cur[t] = EMPTY;
      out.push(cur.slice());
      return;
    }
    // cell i empty
    if (line[i] !== FILLED && bwdC[j * W2 + i + 1] > 0) {
      cur[i] = EMPTY;
      rec(i + 1, j);
      if (out.length >= limit) return;
    }
    // block j starts at i
    const len = clue[j];
    const e = i + len;
    if (e <= L && noEmpty(i, e)) {
      const ok = j === k - 1 ? bwdC[k * W2 + e] > 0 : e < L && line[e] !== FILLED && bwdC[(j + 1) * W2 + e + 1] > 0;
      if (ok) {
        for (let t = i; t < e; t++) cur[t] = FILLED;
        if (e < L) {
          cur[e] = EMPTY;
          rec(e + 1, j + 1);
        } else {
          rec(e, j + 1);
        }
      }
    }
  };
  rec(0, 0);
  return out;
}

/**
 * Sample a uniform random arrangement for a row clue (0=empty, 1=filled),
 * via stars-and-bars over the free cells. `rng` supplies next()/int().
 */
export function sampleRow(rng, len, clue) {
  const k = clue.length;
  const total = clue.reduce((a, b) => a + b, 0);
  const m = k + 1;
  const free = len - total - Math.max(0, k - 1);
  const pos = new Set();
  while (pos.size < m - 1) pos.add(rng.int(free + m - 1));
  const gaps = new Array(m).fill(0);
  let g = 0;
  for (let i = 0; i < free + m - 1; i++) {
    if (pos.has(i)) g++;
    else gaps[g]++;
  }
  const row = new Int8Array(len);
  let p = gaps[0];
  for (let j = 0; j < k; j++) {
    for (let t = 0; t < clue[j]; t++) row[p++] = 1;
    p += 1 + gaps[j + 1];
  }
  return row;
}

/**
 * Row-level depth-first search: assign whole rows (the unassigned row with
 * the fewest unknown cells first), propagate after each row, backtrack on
 * contradiction. `maxTries` bounds the arrangements tried per row;
 * `budget` bounds total line solves. Deterministic given the seed.
 * Returns {solution (Int8Array or null), work, complete, nodes}.
 */
export function rowSearch(puzzle, { budget = 1_000_000, maxTries = 40, seed = 'row' } = {}) {
  const s = makeSolver(puzzle);
  const { width: W, height: H, rows } = puzzle;
  const rng = makeRng(seed);
  const grid = new Int8Array(W * H);
  const assigned = new Uint8Array(H);
  let solution = null;
  let out = false;
  let nodes = 0;

  let st = propagate(s, grid);
  if (st === 'solved') return { solution: grid.slice(), work: s.work, complete: true, nodes: 0 };
  if (st === 'contradiction') return { solution: null, work: s.work, complete: true, nodes: 0 };

  const dfs = () => {
    if (out || solution) return;
    nodes++;
    // pick the unassigned row with fewest unknown cells
    let y = -1;
    let bestUnknown = Infinity;
    for (let r = 0; r < H; r++) {
      if (assigned[r]) continue;
      let n = 0;
      for (let x = 0; x < W; x++) if (grid[r * W + x] === UNKNOWN) n++;
      if (n < bestUnknown) {
        bestUnknown = n;
        y = r;
      }
    }
    if (y < 0) {
      if (verify(puzzle, grid)) solution = grid.slice();
      return;
    }
    if (bestUnknown === 0) {
      assigned[y] = 1;
      dfs();
      assigned[y] = 0;
      return;
    }
    const line = grid.subarray(y * W, (y + 1) * W);
    const total = lineCounts(line, rows[y], s.cnt);
    let arrangements;
    if (total > 0 && total <= maxTries) {
      arrangements = enumerateLine(line, rows[y], maxTries, s.cnt);
      // shuffle with the seeded rng so different seeds explore differently
      for (let i = arrangements.length - 1; i > 0; i--) {
        const j = rng.int(i + 1);
        [arrangements[i], arrangements[j]] = [arrangements[j], arrangements[i]];
      }
    } else {
      arrangements = [];
      const seen = new Set();
      for (let t = 0; t < maxTries && arrangements.length < maxTries; t++) {
        const arr = sampleLine(line, rows[y], rng, s.cnt);
        if (!arr) break;
        const key = arr.join(',');
        if (seen.has(key)) continue;
        seen.add(key);
        arrangements.push(arr);
      }
    }
    const snapshot = grid.slice();
    for (const arr of arrangements) {
      if (out || solution) return;
      for (let x = 0; x < W; x++) grid[y * W + x] = arr[x];
      assigned[y] = 1;
      const st2 = propagate(s, grid);
      if (s.work > budget) {
        out = true;
        return;
      }
      if (st2 === 'solved') {
        solution = grid.slice();
        return;
      }
      if (st2 !== 'contradiction') dfs();
      grid.set(snapshot);
      assigned[y] = 0;
    }
  };

  dfs();
  return { solution, work: s.work, complete: !out, nodes };
}

/**
 * Propagate to a fixpoint on `grid` (changed in place). dirtyRows/dirtyCols
 * are Uint8Arrays marking which lines to (re)check; null means all.
 * Returns 'solved' | 'stuck' | 'contradiction'. Counts line solves in s.work.
 */
export function propagate(s, grid, dirtyRows = null, dirtyCols = null) {
  const { width: W, height: H, rows, cols } = s.puzzle;
  const rd = s.rowDirty;
  const cd = s.colDirty;
  rd.fill(0);
  cd.fill(0);
  if (dirtyRows) rd.set(dirtyRows);
  else rd.fill(1);
  if (dirtyCols) cd.set(dirtyCols);
  else cd.fill(1);
  for (let more = true; more; ) {
    more = false;
    for (let y = 0; y < H; y++) {
      if (!rd[y]) continue;
      rd[y] = 0;
      let unknown = 0;
      for (let x = 0; x < W; x++) {
        s.rowBuf[x] = grid[y * W + x];
        if (s.rowBuf[x] === UNKNOWN) unknown++;
      }
      if (unknown === 0) continue;
      s.work++;
      if (!solveLine(s.rowBuf, rows[y], s.rowOut, s.sc)) return 'contradiction';
      for (let x = 0; x < W; x++) {
        if (s.rowOut[x] !== s.rowBuf[x]) {
          grid[y * W + x] = s.rowOut[x];
          cd[x] = 1;
          more = true;
        }
      }
    }
    for (let x = 0; x < W; x++) {
      if (!cd[x]) continue;
      cd[x] = 0;
      let unknown = 0;
      for (let y = 0; y < H; y++) {
        s.colBuf[y] = grid[y * W + x];
        if (s.colBuf[y] === UNKNOWN) unknown++;
      }
      if (unknown === 0) continue;
      s.work++;
      if (!solveLine(s.colBuf, cols[x], s.colOut, s.sc)) return 'contradiction';
      for (let y = 0; y < H; y++) {
        if (s.colOut[y] !== s.colBuf[y]) {
          grid[y * W + x] = s.colOut[y];
          rd[y] = 1;
          more = true;
        }
      }
    }
  }
  for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) return 'stuck';
  return verify(s.puzzle, grid) ? 'solved' : 'contradiction';
}

/** Whether a fully decided grid satisfies every clue. */
export function verify(puzzle, grid) {
  const { width: W, height: H, rows, cols } = puzzle;
  const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
  const lineClue = (cells) => {
    const out = [];
    let run = 0;
    for (const c of cells) {
      if (c === FILLED) run++;
      else if (run > 0) {
        out.push(run);
        run = 0;
      }
    }
    if (run > 0) out.push(run);
    return out;
  };
  for (let y = 0; y < H; y++) {
    if (!same(lineClue(grid.subarray(y * W, (y + 1) * W)), rows[y])) return false;
  }
  for (let x = 0; x < W; x++) {
    const col = new Array(H);
    for (let y = 0; y < H; y++) col[y] = grid[y * W + x];
    if (!same(lineClue(col), cols[x])) return false;
  }
  return true;
}

/** First unknown cell of the line (row or column) with fewest unknown cells. */
export function branchCell(puzzle, grid) {
  const { width: W, height: H } = puzzle;
  let best = -1;
  let bestCount = Infinity;
  for (let y = 0; y < H; y++) {
    let n = 0;
    let first = -1;
    for (let x = 0; x < W; x++) {
      if (grid[y * W + x] === UNKNOWN) {
        n++;
        if (first < 0) first = y * W + x;
      }
    }
    if (n > 0 && n < bestCount) {
      bestCount = n;
      best = first;
    }
  }
  for (let x = 0; x < W; x++) {
    let n = 0;
    let first = -1;
    for (let y = 0; y < H; y++) {
      if (grid[y * W + x] === UNKNOWN) {
        n++;
        if (first < 0) first = y * W + x;
      }
    }
    if (n > 0 && n < bestCount) {
      bestCount = n;
      best = first;
    }
  }
  return best;
}

/**
 * Depth-first search for one solution. `budget` is the max line solves.
 * Returns {solution (Int8Array or null), work, complete}.
 * probing: 'none' | 'root' (probe at the root only) | 'all' (probe at every node).
 */
export function search(puzzle, { budget = 1_000_000, probing = 'none' } = {}) {
  const s = makeSolver(puzzle);
  const { width: W, height: H } = puzzle;
  let solution = null;
  let out = false;

  const settle = (grid) => {
    const st = propagate(s, grid);
    if (s.work > budget) out = true;
    return st;
  };

  const visit = (grid, depth) => {
    if (out || solution) return;
    let status;
    if (probing === 'all' || (probing === 'root' && depth === 0)) {
      status = probe(s, grid, budget);
      if (s.work > budget) out = true;
    } else {
      status = settle(grid);
    }
    if (out || status === 'contradiction') return;
    if (status === 'solved') {
      solution = grid;
      return;
    }
    const cell = branchCell(puzzle, grid);
    if (cell < 0) return;
    for (const v of [FILLED, EMPTY]) {
      const g = grid.slice();
      g[cell] = v;
      visit(g, depth + 1);
      if (out || solution) return;
    }
  };

  const root = new Int8Array(W * H);
  visit(root, 0);
  // The root grid holds the propagated (partial) state: a valid-format
  // answer for a puzzle the search did not finish.
  return { solution, partial: root.slice(), work: s.work, complete: !out };
}

/**
 * Probing on `grid` (changed in place): line-solve, then try every unknown
 * cell both ways; a value that contradicts is ruled out, cells both trials
 * agree on are set. Repeats until a full pass moves nothing. Returns the
 * settle status. (The classic probing step; my own implementation.)
 */
function probe(s, grid, budget) {
  const { width: W } = s.puzzle;
  let status = propagate(s, grid);
  if (status !== 'stuck' || s.work > budget) return status;
  const dr = new Uint8Array(s.puzzle.height);
  const dc = new Uint8Array(W);
  for (let moved = true; moved; ) {
    moved = false;
    for (let cell = 0; cell < grid.length; cell++) {
      if (grid[cell] !== UNKNOWN) continue;
      const results = [];
      for (const v of [FILLED, EMPTY]) {
        const g = grid.slice();
        g[cell] = v;
        dr.fill(0);
        dc.fill(0);
        dr[(cell / W) | 0] = 1;
        dc[cell % W] = 1;
        const st = propagate(s, g, dr, dc);
        results.push({ grid: g, status: st });
        if (s.work > budget) return 'stuck';
      }
      const [a, b] = results;
      if (a.status === 'solved') {
        grid.set(a.grid);
        return 'solved';
      }
      if (b.status === 'solved' && a.status === 'contradiction') {
        grid.set(b.grid);
        return 'solved';
      }
      if (a.status === 'contradiction' && b.status === 'contradiction') return 'contradiction';
      let changed = false;
      if (a.status === 'contradiction') {
        grid.set(b.grid);
        changed = true;
      } else if (b.status === 'contradiction') {
        grid.set(a.grid);
        changed = true;
      } else {
        for (let i = 0; i < grid.length; i++) {
          if (grid[i] === UNKNOWN && a.grid[i] !== UNKNOWN && a.grid[i] === b.grid[i]) {
            grid[i] = a.grid[i];
            changed = true;
          }
        }
        if (changed) {
          status = propagate(s, grid);
          if (status !== 'stuck') return status;
        }
      }
      if (changed) moved = true;
    }
  }
  return 'stuck';
}

/** Grid to solution.txt text. */
export function gridText(puzzle, grid) {
  const out = [];
  for (let y = 0; y < puzzle.height; y++) {
    let row = '';
    for (let x = 0; x < puzzle.width; x++) row += grid[y * puzzle.width + x] === FILLED ? '#' : '.';
    out.push(row);
  }
  return out.join('\n') + '\n';
}
