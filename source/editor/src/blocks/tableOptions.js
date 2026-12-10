/**
 * Table class names on a plain core/table (reading them, and the striped style and width), so the markup stays core
 * block markup: WordPress validates it on every version and a site without the Copyroom plugin
 * shows a normal table. The plugin's front-end script (assets/js/interactive-tables.js) reads the
 * same tokens; keep both grammars in step.
 */

/** Table widths (percent of the content column). 100 is the default and has no token. The plugins' table CSS reads wpwarden-w-N. */
export const TABLE_WIDTHS = [75, 66, 50, 33, 25];

/** Table styles (the Pro plugin): header row colour, borders, cell spacing, bold first column. The Pro plugin's table CSS reads them. */
export const TABLE_HEAD_STYLES = ['dark', 'blue', 'green', 'red', 'grey', 'light'];
export const TABLE_BORDERS = ['none', 'light', 'dark', 'thick'];
export const TABLE_SPACING = ['compact', 'roomy'];

const TOKEN = /^(is-style-(regular|stripes)|wpwarden-(table|search|sort|filter|firstcol|rows-(10|25|50|100)|w-(25|33|50|66|75)|head-(dark|blue|green|red|grey|light)|border-(none|light|dark|thick)|cells-(compact|roomy)|fx-[A-Za-z0-9_-]+))$/;

const OFF = { valid: true, search: false, sort: false, filter: false, rows: null, styleToken: null, width: null, head: null, border: null, spacing: null, firstCol: false, fxToken: null };

/** Reads a table's className. `valid` is false for anything the editor must keep untouched. */
export function parseTableOptions(className) {
  if (className === undefined) return { ...OFF };
  if (typeof className !== 'string' || !className.trim()) return { ...OFF, valid: false };
  const tokens = className.trim().split(/\s+/);
  const out = { ...OFF };
  let marker = false;
  let rowsSeen = 0;
  let styleSeen = 0;
  let widthSeen = 0;
  let fxSeen = 0;
  if (new Set(tokens).size !== tokens.length) out.valid = false;
  for (const tk of tokens) {
    if (!TOKEN.test(tk)) { out.valid = false; continue; }
    if (tk.startsWith('is-style-')) { styleSeen++; out.styleToken = tk; continue; }
    if (tk.startsWith('wpwarden-w-')) { widthSeen++; out.width = Number(tk.slice('wpwarden-w-'.length)); continue; }
    if (tk.startsWith('wpwarden-head-')) { if (out.head) out.valid = false; out.head = tk.slice('wpwarden-head-'.length); continue; }
    if (tk.startsWith('wpwarden-border-')) { if (out.border) out.valid = false; out.border = tk.slice('wpwarden-border-'.length); continue; }
    if (tk.startsWith('wpwarden-cells-')) { if (out.spacing) out.valid = false; out.spacing = tk.slice('wpwarden-cells-'.length); continue; }
    if (tk.startsWith('wpwarden-fx-')) { fxSeen++; out.fxToken = tk.slice('wpwarden-fx-'.length); continue; }
    if (tk === 'wpwarden-firstcol') { out.firstCol = true; continue; }
    if (tk === 'wpwarden-table') marker = true;
    else if (tk === 'wpwarden-search') out.search = true;
    else if (tk === 'wpwarden-sort') out.sort = true;
    else if (tk === 'wpwarden-filter') out.filter = true;
    else { rowsSeen++; out.rows = Number(tk.slice(tk.lastIndexOf('-') + 1)); }
  }
  if (rowsSeen > 1 || styleSeen > 1 || widthSeen > 1 || fxSeen > 1) out.valid = false;
  const anyOption = out.search || out.sort || out.filter || out.rows !== null;
  if (anyOption && !marker) out.valid = false;
  if (marker && !anyOption) out.valid = false;
  return out;
}

/**
 * className with the table width set (25..75 percent) or removed (null or 100 = full width). Order stays canonical:
 * the is-style-* token, then the width, then the interactive tokens. Returns undefined when nothing remains.
 */
export function withTableWidth(className, width) {
  const tokens = typeof className === 'string' ? className.trim().split(/\s+/).filter(Boolean) : [];
  const style = tokens.filter(tk => tk.startsWith('is-style-'));
  const rest = tokens.filter(tk => !tk.startsWith('is-style-') && !tk.startsWith('wpwarden-w-'));
  const w = TABLE_WIDTHS.includes(Number(width)) ? [`wpwarden-w-${Number(width)}`] : [];
  const list = [...style, ...w, ...rest];
  return list.length ? list.join(' ') : undefined;
}

/**
 * className with the striped style on or off. The is-style-stripes token goes first, like
 * the canonical order; any wpwarden-* tokens are kept. Returns undefined when nothing remains.
 */
export function withTableStyle(className, striped) {
  const tokens = typeof className === 'string' ? className.trim().split(/\s+/).filter(Boolean) : [];
  const rest = tokens.filter(tk => !tk.startsWith('is-style-'));
  const list = striped ? ['is-style-stripes', ...rest] : rest;
  return list.length ? list.join(' ') : undefined;
}

const STYLE_TOKEN = /^wpwarden-(head-|border-|cells-|firstcol$)/;

/**
 * className with the table style tokens set ({ head, border, spacing, firstCol }; null/false = none). They go after the width and
 * before the interactive tokens; every other token is kept. Returns undefined when nothing remains.
 */
export function withTableTokens(className, { head = null, border = null, spacing = null, firstCol = false } = {}) {
  const tokens = typeof className === 'string' ? className.trim().split(/\s+/).filter(Boolean) : [];
  const lead = tokens.filter(tk => tk.startsWith('is-style-') || tk.startsWith('wpwarden-w-'));
  const rest = tokens.filter(tk => !tk.startsWith('is-style-') && !tk.startsWith('wpwarden-w-') && !STYLE_TOKEN.test(tk));
  const mid = [
    TABLE_HEAD_STYLES.includes(head) && `wpwarden-head-${head}`,
    TABLE_BORDERS.includes(border) && `wpwarden-border-${border}`,
    TABLE_SPACING.includes(spacing) && `wpwarden-cells-${spacing}`,
    firstCol && 'wpwarden-firstcol',
  ].filter(Boolean);
  const list = [...lead, ...mid, ...rest];
  return list.length ? list.join(' ') : undefined;
}
