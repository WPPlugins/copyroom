/**
 * Table commands and queries for the direct-manipulation table UI (grips, "+" edges, floating
 * toolbar, context menu, Table menu). Everything works on the live editor state and keeps the
 * schema valid: a cell holds exactly one paragraph, so a merge joins the texts into one paragraph
 * instead of stacking paragraphs. Directions are DOM order ("before"/"after"); the UI maps
 * visual left/right to them for right-to-left pages.
 */
import { Fragment } from '@tiptap/pm/model';
import {
  CellSelection, TableMap, addColumn, addRow, deleteColumn, deleteRow, deleteTable, findTable,
  mergeCells, moveTableColumn, moveTableRow, rowIsHeader, selectedRect, setCellAttr, splitCell, toggleHeader,
} from '@tiptap/pm/tables';
import { withTableStyle, withTableWidth } from './blocks/tableOptions';
import {
  formulaLocale, readFormulas, remapFormulasOnColumnDelete, remapFormulasOnColumnInsert,
  remapFormulasOnRowDelete, remapFormulasOnRowInsert, withFormulaToken,
} from './pro/tableFormulas';

/** Table at the selection: { pos, node, rows, cols, ... } or null. */
export function tableInfo(state) {
  if (!state || !state.selection) return null;
  const found = findTable(state.selection.$from);
  if (!found) return null;
  const { node, pos } = found;
  const map = TableMap.get(node);
  const attrs = (node.attrs && node.attrs.attributes) || {};
  let headRows = 0;
  while (headRows < node.childCount && rowIsHeader(map, node, headRows)) headRows++;
  if (headRows === node.childCount) headRows = 0; // an all-header table keeps its rows in the body
  const sel = state.selection;
  const multi = sel instanceof CellSelection && sel.$anchorCell.pos !== sel.$headCell.pos;
  let rect = null;
  try { rect = selectedRect(state); } catch (e) { rect = null; }
  let spans = false;
  if (rect) {
    const cell = node.nodeAt(map.map[rect.top * map.width + rect.left]);
    spans = !!cell && ((cell.attrs.colspan || 1) > 1 || (cell.attrs.rowspan || 1) > 1);
  }
  return {
    pos, node, map, rows: map.height, cols: map.width, hasHeader: headRows > 0,
    striped: /(^|\s)is-style-stripes(\s|$)/.test(attrs.className || ''),
    fixed: attrs.hasFixedLayout !== false,
    align: attrs.align || null,
    width: tableWidthOf(attrs.className),
    rect, canMerge: multi, canSplit: !multi && spans,
    row: rect ? rect.top : 0, col: rect ? rect.left : 0,
  };
}

/** The table width token (25..75 percent), or null for full width. */
function tableWidthOf(className) {
  const m = /(^|\s)wpwarden-w-(25|33|50|66|75)(\s|$)/.exec(className || '');
  return m ? Number(m[2]) : null;
}

const run = (editor, cmd) => {
  const ok = cmd(editor.view.state, editor.view.dispatch);
  return ok;
};
const rectOf = (node, pos) => ({ map: TableMap.get(node), table: node, tableStart: pos + 1 });

/**
 * Keeps the Pro plugin's table formulas pointing at the same cells after a structural change: rewrites
 * the formula token in the table's className on `tr` (a no-op for tables without formulas).
 * `remap` is one of the remapFormulasOn* helpers, `index` the 0-indexed row/column.
 */
function remapTableFormulas(tr, pos, remap, index) {
  const node = tr.doc.nodeAt(pos);
  if (!node || node.type.name !== 'table') return;
  const attrs = node.attrs.attributes || {};
  const formulas = readFormulas(attrs.className);
  if (!Object.keys(formulas).length) return;
  const className = withFormulaToken(attrs.className, remap(formulas, index), formulaLocale(attrs.className));
  const next = { ...attrs, className };
  if (className === undefined) delete next.className;
  tr.setNodeMarkup(pos, undefined, { ...node.attrs, attributes: next });
}

/** Insert a row so it ends up at row index `index` (0..rows) of the table at `pos`. */
export function insertRowAt(editor, pos, index) {
  const node = editor.view.state.doc.nodeAt(pos);
  if (!node || node.type.name !== 'table') return false;
  const rect = rectOf(node, pos);
  const tr = editor.view.state.tr;
  const at = Math.max(0, Math.min(index, rect.map.height));
  addRow(tr, rect, at);
  remapTableFormulas(tr, pos, remapFormulasOnRowInsert, at);
  editor.view.dispatch(tr);
  return true;
}

export function insertColumnAt(editor, pos, index) {
  const node = editor.view.state.doc.nodeAt(pos);
  if (!node || node.type.name !== 'table') return false;
  const rect = rectOf(node, pos);
  const tr = editor.view.state.tr;
  const at = Math.max(0, Math.min(index, rect.map.width));
  addColumn(tr, rect, at);
  remapTableFormulas(tr, pos, remapFormulasOnColumnInsert, at);
  editor.view.dispatch(tr);
  return true;
}

/** Add a row above or below the row holding the selection. */
export function addRowRel(editor, where) {
  const info = tableInfo(editor.view.state);
  if (!info || !info.rect) return false;
  const body = where === 'above' ? info.rect.top : info.rect.bottom;
  // A new row never becomes part of the header unless it is added inside it.
  return insertRowAt(editor, info.pos, body);
}

export function addColumnRel(editor, where) {
  const info = tableInfo(editor.view.state);
  if (!info || !info.rect) return false;
  return insertColumnAt(editor, info.pos, where === 'before' ? info.rect.left : info.rect.right);
}

/** Runs deleteRow/deleteColumn and remaps the table's formulas for every deleted line (last to first). */
function removeLines(editor, cmd, axis) {
  const state = editor.view.state;
  const info = tableInfo(state);
  if (!info || !info.rect) return cmd(state, editor.view.dispatch);
  const first = axis === 'row' ? info.rect.top : info.rect.left;
  const last = (axis === 'row' ? info.rect.bottom : info.rect.right) - 1;
  const remap = axis === 'row' ? remapFormulasOnRowDelete : remapFormulasOnColumnDelete;
  return cmd(state, tr => {
    for (let i = last; i >= first; i--) remapTableFormulas(tr, info.pos, remap, i);
    editor.view.dispatch(tr);
  });
}
export const removeRow = editor => removeLines(editor, deleteRow, 'row');
export const removeColumn = editor => removeLines(editor, deleteColumn, 'col');
export const removeTable = editor => run(editor, deleteTable);
export const toggleHeaderRow = editor => run(editor, toggleHeader('row'));
export const splitSelectedCell = editor => run(editor, splitCell);

/** Row/column moves by `delta` (-1/+1, DOM order). Header rows stay where they are. */
export function moveRow(editor, delta) {
  const state = editor.view.state;
  const info = tableInfo(state);
  if (!info || !info.rect) return false;
  const from = info.rect.top;
  const to = from + delta;
  if (to < 0 || to >= info.rows || rowIsHeader(info.map, info.node, from) || rowIsHeader(info.map, info.node, to)) return false;
  return run(editor, moveTableRow({ from, to, select: false, pos: info.pos + 1 }));
}
export function moveColumn(editor, delta) {
  const info = tableInfo(editor.view.state);
  if (!info || !info.rect) return false;
  const from = info.rect.left;
  const to = from + delta;
  if (to < 0 || to >= info.cols) return false;
  return run(editor, moveTableColumn({ from, to, select: false, pos: info.pos + 1 }));
}
export function canMoveRow(info, delta) {
  if (!info || !info.rect) return false;
  const to = info.rect.top + delta;
  return to >= 0 && to < info.rows && !rowIsHeader(info.map, info.node, info.rect.top) && !rowIsHeader(info.map, info.node, to);
}
export const canMoveColumn = (info, delta) => !!(info && info.rect && info.rect.left + delta >= 0 && info.rect.left + delta < info.cols);

/** Align the selected cells (a cell selection, or the cell holding the cursor). */
export function setCellAlign(editor, align) {
  return run(editor, setCellAttr('align', align || null));
}

/** Align of the cell at the cursor (or the first selected cell), or null. */
export function cellAlignAt(state) {
  const info = tableInfo(state);
  if (!info || !info.rect) return null;
  const cell = info.node.nodeAt(info.map.map[info.rect.top * info.map.width + info.rect.left]);
  return (cell && cell.attrs.align) || null;
}

/**
 * Merge the selected cell range into one cell. Their texts join into the first cell's single
 * paragraph (separated by a line break), so no content is lost and the schema stays valid.
 */
export function mergeSelectedCells(editor) {
  const state = editor.view.state;
  const sel = state.selection;
  if (!(sel instanceof CellSelection) || sel.$anchorCell.pos === sel.$headCell.pos) return false;
  const rect = selectedRect(state);
  const { map, tableStart } = rect;
  const positions = map.cellsInRect(rect); // document order, spans counted once
  if (positions.length < 2) return false;
  const schema = state.schema;
  const hardBreak = schema.nodes.hardBreak;
  const pieces = [];
  positions.forEach(rel => {
    const cell = rect.table.nodeAt(rel);
    const para = cell.firstChild;
    if (para && para.content.size) pieces.push(para.content);
  });
  let joined = Fragment.empty;
  pieces.forEach((frag, i) => {
    if (i && hardBreak) joined = joined.append(Fragment.from(hardBreak.create()));
    joined = joined.append(frag);
  });
  const tr = state.tr;
  // Empty every cell but the first (last to first so positions stay valid), then put the text in the first.
  [...positions].reverse().forEach((rel, idx, arr) => {
    const isFirst = idx === arr.length - 1;
    const abs = tableStart + rel;
    const cell = tr.doc.nodeAt(abs);
    const paraStart = abs + 1;
    const para = cell.firstChild;
    const from = paraStart + 1;
    const to = paraStart + para.nodeSize - 1;
    if (isFirst) tr.replaceWith(from, to, joined);
    else if (to > from) tr.delete(from, to);
  });
  editor.view.dispatch(tr);
  // Everything but the first cell is now empty, so the stock merge keeps the first cell's content.
  return mergeCells(editor.view.state, editor.view.dispatch);
}

/** Select a whole row / column (index in DOM order) of the table at `pos`. */
export function selectRow(editor, pos, index) {
  const node = editor.view.state.doc.nodeAt(pos);
  if (!node) return false;
  const map = TableMap.get(node);
  const $cell = editor.view.state.doc.resolve(pos + 1 + map.map[index * map.width]);
  editor.view.dispatch(editor.view.state.tr.setSelection(CellSelection.rowSelection($cell)));
  return true;
}
export function selectColumn(editor, pos, index) {
  const node = editor.view.state.doc.nodeAt(pos);
  if (!node) return false;
  const map = TableMap.get(node);
  const $cell = editor.view.state.doc.resolve(pos + 1 + map.map[index]);
  editor.view.dispatch(editor.view.state.tr.setSelection(CellSelection.colSelection($cell)));
  return true;
}

/** Merge `patch` into the table's block attributes (undefined removes a key). */
export function setTableAttributes(editor, pos, patch) {
  const node = editor.view.state.doc.nodeAt(pos);
  if (!node || node.type.name !== 'table') return false;
  const next = { ...(node.attrs.attributes || {}), ...patch };
  Object.keys(next).forEach(k => { if (next[k] === undefined) delete next[k]; });
  editor.view.dispatch(editor.view.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, attributes: next }));
  return true;
}
export const setFixedLayout = (editor, pos, fixed) => setTableAttributes(editor, pos, { hasFixedLayout: fixed ? true : false });
export function setStriped(editor, pos, striped) {
  const node = editor.view.state.doc.nodeAt(pos);
  const cur = node && node.attrs.attributes && node.attrs.attributes.className;
  return setTableAttributes(editor, pos, { className: withTableStyle(cur, striped) });
}
/** Replace the table's className (the Pro plugin's table styles build it with withTableTokens). */
export const setTableClassName = (editor, pos, className) => setTableAttributes(editor, pos, { className: className || undefined });
export const setTableAlign = (editor, pos, align) => setTableAttributes(editor, pos, { align: align || undefined });
export function setTableWidth(editor, pos, width) {
  const node = editor.view.state.doc.nodeAt(pos);
  const cur = node && node.attrs.attributes && node.attrs.attributes.className;
  return setTableAttributes(editor, pos, { className: withTableWidth(cur, width) });
}
