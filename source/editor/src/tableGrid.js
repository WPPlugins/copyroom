/**
 * Pure state for the Insert > Table grid picker (word-processor style): a hover grid of up to
 * GRID_COLS x GRID_ROWS cells, a live "N x M" caption, arrow-key movement.
 */
export const GRID_COLS = 10;
export const GRID_ROWS = 8;

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

export const clampSel = (sel, cols = GRID_COLS, rows = GRID_ROWS) => ({
  cols: clamp(Math.round(sel.cols) || 1, 1, cols),
  rows: clamp(Math.round(sel.rows) || 1, 1, rows),
});

/** Is the cell at (col,row), 1-based, inside the highlighted rectangle? */
export const isLit = (sel, col, row) => col <= sel.cols && row <= sel.rows;

/**
 * Next selection for an arrow key. `rtl` mirrors the horizontal keys, because the grid grows
 * from the right edge in a right-to-left page. Other keys return the selection unchanged.
 */
export function moveSel(sel, key, rtl = false, cols = GRID_COLS, rows = GRID_ROWS) {
  let dc = 0;
  let dr = 0;
  if (key === 'ArrowRight') dc = rtl ? -1 : 1;
  else if (key === 'ArrowLeft') dc = rtl ? 1 : -1;
  else if (key === 'ArrowDown') dr = 1;
  else if (key === 'ArrowUp') dr = -1;
  else if (key === 'Home') dc = -cols;
  else if (key === 'End') dc = cols;
  return clampSel({ cols: sel.cols + dc, rows: sel.rows + dr }, cols, rows);
}

/** Body rows for emptyTable(): the header row counts as one of the chosen rows. */
export function gridToTable(sel) {
  const { cols, rows } = clampSel(sel);
  return rows === 1 ? { cols, bodyRows: 1, header: false } : { cols, bodyRows: rows - 1, header: true };
}
