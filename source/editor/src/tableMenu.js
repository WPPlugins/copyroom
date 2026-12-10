/**
 * Menu items for table editing, shared by the Table menu in the menu bar, the cell context menu
 * and the row/column grip menus. Plain data (see Menus.js). "Left"/"right" are what the user sees:
 * on a right-to-left page they map to the opposite DOM direction.
 */
import * as T from "./tableCommands";

const done = editor => { editor.view.focus(); };

/**
 * @param {{ t, editor, rtl?: boolean, scope?: 'all'|'row'|'column'|'cell', onProperties?: () => void }} c
 */
export function tableMenuItems({ t, editor, rtl = false, scope = "all", onProperties }) {
  const info = T.tableInfo(editor.state);
  const off = !info;
  const act = fn => () => { fn(); done(editor); };
  const side = visual => (visual === "left" ? (rtl ? "after" : "before") : rtl ? "before" : "after");
  const delta = visual => (visual === "left" ? (rtl ? 1 : -1) : rtl ? -1 : 1);
  const colSide = visual => (side(visual) === "before" ? "before" : "after");

  const rows = [
    { label: t("editor.table.rowAbove"), icon: "arrowUp", disabled: off, onSelect: act(() => T.addRowRel(editor, "above")) },
    { label: t("editor.table.rowBelow"), icon: "arrowDown", disabled: off, onSelect: act(() => T.addRowRel(editor, "below")) },
    { label: t("editor.table.moveRowUp"), disabled: !T.canMoveRow(info, -1), onSelect: act(() => T.moveRow(editor, -1)) },
    { label: t("editor.table.moveRowDown"), disabled: !T.canMoveRow(info, 1), onSelect: act(() => T.moveRow(editor, 1)) },
    { label: t("editor.table.deleteRow"), icon: "trash", disabled: off || info.rows < 2, onSelect: act(() => T.removeRow(editor)) },
  ];
  const cols = [
    { label: t("editor.table.colLeft"), icon: "arrowLeft", disabled: off, onSelect: act(() => T.addColumnRel(editor, colSide("left"))) },
    { label: t("editor.table.colRight"), icon: "arrowRight", disabled: off, onSelect: act(() => T.addColumnRel(editor, colSide("right"))) },
    { label: t("editor.table.moveColLeft"), disabled: !T.canMoveColumn(info, delta("left")), onSelect: act(() => T.moveColumn(editor, delta("left"))) },
    { label: t("editor.table.moveColRight"), disabled: !T.canMoveColumn(info, delta("right")), onSelect: act(() => T.moveColumn(editor, delta("right"))) },
    { label: t("editor.table.deleteCol"), icon: "trash", disabled: off || info.cols < 2, onSelect: act(() => T.removeColumn(editor)) },
  ];
  const align = ["left", "center", "right"].map(al => ({
    label: t(`editor.toolbar.align_${al}`), icon: { left: "alignLeft", center: "alignCenter", right: "alignRight" }[al],
    checked: !off && T.cellAlignAt(editor.state) === al, disabled: off, onSelect: act(() => T.setCellAlign(editor, T.cellAlignAt(editor.state) === al ? null : al)),
  }));
  const cell = [
    { label: t("editor.table.merge"), icon: "merge", disabled: off || !info.canMerge, onSelect: act(() => T.mergeSelectedCells(editor)) },
    { label: t("editor.table.split"), icon: "split", disabled: off || !info.canSplit, onSelect: act(() => T.splitSelectedCell(editor)) },
  ];
  const table = [
    { label: t("editor.table.headerRow"), checked: !off && info.hasHeader, disabled: off, onSelect: act(() => T.toggleHeaderRow(editor)) },
    { label: t("editor.table.properties"), icon: "settings", disabled: off || !onProperties, onSelect: () => onProperties && onProperties() },
    { label: t("editor.table.delete"), icon: "trash", disabled: off, onSelect: act(() => T.removeTable(editor)) },
  ];

  if (scope === "row") return rows;
  if (scope === "column") return cols;
  return [...rows, { separator: true }, ...cols, { separator: true }, ...cell, { separator: true }, ...align, { separator: true }, ...table];
}
