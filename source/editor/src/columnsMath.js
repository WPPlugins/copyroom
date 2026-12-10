/**
 * Width math for the columns layout. Widths are percentages that always sum to 100, are
 * multiples of SNAP when dragged, never go below MIN, and are saved as core/column `width`
 * strings such as "33.33%". A column without a width shares the remainder, like WordPress.
 */
export const SNAP = 5;
export const MIN = 10;

const r2 = n => Math.round(n * 100) / 100;

/** "33.33%" -> 33.33, anything else -> null. */
export function parseWidth(w) {
  const m = typeof w === 'string' && /^(\d+(\.\d+)?)%$/.exec(w.trim());
  return m ? Number(m[1]) : null;
}
export const formatWidth = n => `${r2(n)}%`;

/** Effective percentage of every column, given each column's saved width (or undefined). */
export function effectiveWidths(saved) {
  const n = saved.length;
  const parsed = saved.map(parseWidth);
  const set = parsed.filter(w => w !== null);
  const free = n - set.length;
  const rest = Math.max(0, 100 - set.reduce((a, b) => a + b, 0));
  return parsed.map(w => (w !== null ? w : free ? r2(rest / free) : 0));
}

/** Makes the list sum to exactly 100 (to 2 decimals) by adjusting the last entry. */
export function normalize(list) {
  const out = list.map(r2);
  const diff = r2(100 - out.reduce((a, b) => a + b, 0));
  out[out.length - 1] = r2(out[out.length - 1] + diff);
  return out;
}

/**
 * Moves the boundary between column `i` and `i + 1` by `delta` percentage points. The boundary
 * snaps to SNAP, and both neighbours keep at least MIN. Other columns are untouched.
 */
export function dragBoundary(widths, i, delta, { snap = true } = {}) {
  const start = widths.slice(0, i).reduce((a, b) => a + b, 0);
  const end = start + widths[i] + widths[i + 1];
  let b = start + widths[i] + delta;
  if (snap) b = Math.round(b / SNAP) * SNAP;
  b = Math.min(end - MIN, Math.max(start + MIN, b));
  const out = widths.slice();
  out[i] = r2(b - start);
  out[i + 1] = r2(end - b);
  return normalize(out);
}

/** Widths after adding a column at the end: existing columns shrink proportionally. */
export function widthsAfterAdd(widths) {
  const n = widths.length + 1;
  const share = 100 / n;
  return normalize([...widths.map(w => (w * (100 - share)) / 100), share]);
}

/** Widths after removing column `i`: the rest grow proportionally to fill 100. */
export function widthsAfterRemove(widths, i) {
  const rest = widths.filter((_, k) => k !== i);
  const sum = rest.reduce((a, b) => a + b, 0) || 1;
  return normalize(rest.map(w => (w * 100) / sum));
}

export const equalWidths = n => normalize(Array.from({ length: n }, () => 100 / n));
