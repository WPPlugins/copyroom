"use client";

/**
 * Direct table editing on the canvas, as in a word processor. While the cursor is in a table (or the
 * pointer is over one): a grip at each row's start edge and each column's top edge (click to
 * select it and open its menu), "+" buttons at the bottom and trailing edges, and a small
 * floating toolbar of icon buttons. Right-click on a cell opens the full table menu.
 * Everything is positioned in page coordinates (see overlayUtils.js) and is RTL aware:
 * the row grips sit at the inline start, the trailing "+" at the inline end.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { TextSelection } from "@tiptap/pm/state";
import { CellSelection, TableMap, findTable } from "@tiptap/pm/tables";
import { useI18n } from "../lib/i18n";
import Icon from "./Icons";
import { FloatMenu, canvasBounds, isRtl, pageFrame, placePopover, useMeasureTick } from "./overlayUtils";
import { tableMenuItems } from "./tableMenu";
import * as T from "./tableCommands";
import { TABLE_WIDTHS } from "./blocks/tableOptions";
import { TableStyle } from "./pro/ProDesign";
import FormulaBar from "./pro/FormulaBar";
import { readFormulas, formatRef } from "./pro/tableFormulas";
import useEscapeClose from "./useEscapeClose";
import styles from "./ContentEditor.module.css";

/** Every top-level-or-nested table: [{ pos, node, dom }]. */
function tablesOf(editor) {
  const out = [];
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === "table") out.push({ pos, node, dom: editor.view.nodeDOM(pos) });
    return true;
  });
  return out;
}

/** Page-relative rows, columns and outline of the table at `pos`, or null while it is not laid out. */
function measure(editor, page, pos) {
  const wrap = editor.view.nodeDOM(pos);
  const table = wrap && wrap.querySelector && wrap.querySelector("table");
  if (!table) return null;
  const f = pageFrame(page);
  const tr = f.rel(table.getBoundingClientRect());
  if (!(tr.r - tr.l)) return null;
  const rows = [...table.rows].map(r => { const b = f.rel(r.getBoundingClientRect()); return { t: b.t, b: b.b }; });
  const node = editor.state.doc.nodeAt(pos);
  const map = TableMap.get(node);
  // Column edges from cells that start in the column and span only it; else split a spanning cell evenly.
  const cols = [];
  {
    for (let c = 0; c < map.width; c++) {
      let edge = null;
      for (let r = 0; r < map.height && !edge; r++) {
        const cellPos = map.map[r * map.width + c];
        const cell = node.nodeAt(cellPos);
        if (!cell || (cell.attrs.colspan || 1) !== 1) continue;
        const dom = editor.view.nodeDOM(pos + 1 + cellPos);
        if (dom && dom.getBoundingClientRect) { const b = f.rel(dom.getBoundingClientRect()); edge = { l: b.l, r: b.r }; }
      }
      if (!edge) {
        const cellPos = map.map[c];
        const cell = node.nodeAt(cellPos);
        const dom = editor.view.nodeDOM(pos + 1 + cellPos);
        const span = (cell && cell.attrs.colspan) || 1;
        const startCol = map.colCount(cellPos);
        if (dom && dom.getBoundingClientRect) {
          const b = f.rel(dom.getBoundingClientRect());
          const w = (b.r - b.l) / span;
          const idx = c - startCol;
          edge = isRtl(table) ? { l: b.r - w * (idx + 1), r: b.r - w * idx } : { l: b.l + w * idx, r: b.l + w * (idx + 1) };
        }
      }
      cols.push(edge || { l: tr.l, r: tr.r });
    }
  }
  return { box: tr, rows, cols };
}

function IconBtn({ label, icon, onClick, active, disabled, danger }) {
  return (
    <button type="button" className={`${styles.ttBtn} ${active ? styles.ttBtnActive : ""} ${danger ? styles.ttBtnDanger : ""}`} title={label} aria-label={label}
      aria-pressed={active === undefined ? undefined : !!active} disabled={disabled} onMouseDown={e => e.preventDefault()} onClick={onClick}>
      <Icon name={icon} size={18} />
    </button>
  );
}

const POPOVER_MAX_H = 620; // the .tablePopover height cap in ContentEditor.module.css

function Properties({ editor, info, onClose, proDesign, maxHeight }) {
  const { t, locale } = useI18n();
  const ref = useRef(null);
  const attrs = (info.node.attrs && info.node.attrs.attributes) || {};
  useEffect(() => {
    const out = e => { if (ref.current && !ref.current.contains(e.target) && !(e.target.closest && e.target.closest("[data-table-props-btn]"))) onClose(); };
    document.addEventListener("mousedown", out);
    return () => document.removeEventListener("mousedown", out);
  }, [onClose]);
  // Escape closes the panel on every open (also the first, before the focus has moved into it) and hands the focus back to the table.
  useEscapeClose(ref, () => { onClose(); editor.view.focus(); }, "[data-table-props-btn]");
  return (
    <div ref={ref} role="dialog" aria-label={t("editor.table.properties")} className={styles.tablePopover} style={maxHeight != null ? { maxHeight: `min(${POPOVER_MAX_H}px, ${maxHeight}px)` } : undefined}>
      <div className={styles.tablePopHead}>
        <strong>{t("editor.table.properties")}</strong>
        <button type="button" className={styles.ttBtn} aria-label={t("editor.close")} title={t("editor.close")} onClick={() => { onClose(); editor.view.focus(); }}><Icon name="close" size={16} /></button>
      </div>
      <label className={styles.field}>
        <span>{t("editor.table.layout")}</span>
        <select className={styles.input} value={info.fixed ? "fixed" : "auto"} onChange={e => T.setFixedLayout(editor, info.pos, e.target.value === "fixed")}>
          <option value="fixed">{t("editor.table.layoutFixed")}</option>
          <option value="auto">{t("editor.table.layoutAuto")}</option>
        </select>
      </label>
      <label className={styles.field}>
        <span>{t("editor.table.tableAlign")}</span>
        <select className={styles.input} value={attrs.align || ""} onChange={e => T.setTableAlign(editor, info.pos, e.target.value)}>
          <option value="">{t("editor.image.align_none")}</option>
          <option value="left">{t("editor.toolbar.align_left")}</option>
          <option value="center">{t("editor.toolbar.align_center")}</option>
          <option value="right">{t("editor.toolbar.align_right")}</option>
        </select>
      </label>
      <label className={styles.field}>
        <span>{t("editor.table.width")}</span>
        <select className={styles.input} value={info.width ? String(info.width) : ""} onChange={e => T.setTableWidth(editor, info.pos, e.target.value ? Number(e.target.value) : null)}>
          <option value="">{t("editor.table.widthFull")}</option>
          {TABLE_WIDTHS.map(w => <option key={w} value={String(w)}>{t("editor.table.widthPercent", { percent: new Intl.NumberFormat(locale || undefined, { style: "percent" }).format(w / 100) })}</option>)}
        </select>
      </label>
      <label className={styles.check}>
        <input type="checkbox" checked={info.hasHeader} onChange={() => T.toggleHeaderRow(editor)} />
        {t("editor.table.headerRowOption")}
      </label>
      <label className={styles.check}>
        <input type="checkbox" checked={info.striped} onChange={e => T.setStriped(editor, info.pos, e.target.checked)} />
        {t("editor.table.striped")}
      </label>
      {proDesign && <TableStyle className={attrs.className} onChange={cls => T.setTableClassName(editor, info.pos, cls)} />}
      <p className={styles.tableNote}>{t("editor.table.layoutNote")}</p>
      <button type="button" className={styles.dangerLink} onClick={() => { T.removeTable(editor); onClose(); editor.view.focus(); }}>{t("editor.table.delete")}</button>
    </div>
  );
}

/**
 * The Table properties panel. It is a viewport-fixed panel (not part of the page overlay, which scrolls and is CSS-zoomed with
 * the page, and is taller than the room above a table near the top of the page), kept inside the visible canvas: below the sticky
 * header, toolbar rows and ruler, beside the panes. It opens under the table when it fits, else above, else pinned inside the
 * canvas and scrolling. It follows scrolling, resizing and layout changes (second toolbar row, hidden menus, zoom).
 */
function PropertiesPopover({ editor, info, pageRef, tablePos, rtl, onClose, proDesign }) {
  const wrapRef = useRef(null);
  const [place, setPlace] = useState(null);
  const root = (pageRef.current && pageRef.current.closest("[data-copyroom-root]")) || (typeof document !== "undefined" ? document.body : null);

  const reposition = useCallback(() => {
    const page = pageRef.current;
    const wrap = wrapRef.current;
    if (!page || !wrap || !editor.view) return;
    const dom = editor.view.nodeDOM(tablePos);
    if (!dom || !dom.getBoundingClientRect) return;
    const r = dom.getBoundingClientRect();
    const bounds = canvasBounds(page);
    const pop = wrap.firstElementChild;
    if (!pop) return;
    const next = placePopover({ anchor: { top: r.top, bottom: r.bottom, left: r.left, right: r.right }, size: { w: pop.offsetWidth, h: Math.min(pop.scrollHeight, POPOVER_MAX_H) }, bounds, rtl });
    setPlace(prev => (prev && prev.left === next.left && prev.top === next.top && prev.maxHeight === next.maxHeight ? prev : next));
  }, [editor, pageRef, tablePos, rtl]);

  useLayoutEffect(() => { reposition(); });
  useEffect(() => {
    const on = () => reposition();
    window.addEventListener("scroll", on, true);
    window.addEventListener("resize", on);
    editor.on("transaction", on);
    let ro = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(on);
      const page = pageRef.current;
      const chrome = page && page.closest("[data-copyroom-root]") && page.closest("[data-copyroom-root]").querySelector(":scope > [data-copyroom-chrome]");
      if (chrome) ro.observe(chrome);
      if (wrapRef.current && wrapRef.current.firstElementChild) ro.observe(wrapRef.current.firstElementChild);
    }
    return () => { window.removeEventListener("scroll", on, true); window.removeEventListener("resize", on); editor.off("transaction", on); if (ro) ro.disconnect(); };
  }, [editor, pageRef, reposition]);

  if (!root) return null;
  return createPortal(
    <div ref={wrapRef} className={styles.tablePopWrap} dir={rtl ? "rtl" : "ltr"}
      style={{ left: place ? place.left : 0, top: place ? place.top : 0, visibility: place ? "visible" : "hidden" }}>
      <Properties editor={editor} info={info} onClose={onClose} proDesign={proDesign} maxHeight={place ? place.maxHeight : undefined} />
    </div>,
    root,
  );
}

export default function TableTools({ editor, pageRef, zoom, apiRef, proDesign }) {
  const { t, locale } = useI18n();
  const hoverRef = useRef(null);
  const tick = useMeasureTick(editor, pageRef, zoom, () => hoverRef.current != null || !!(editor.isEditable && findTable(editor.state.selection.$from)));
  const [hover, setHoverState] = useState(null); // table position under the pointer
  const setHover = useCallback(v => { hoverRef.current = v; setHoverState(v); }, []);
  const [menu, setMenu] = useState(null);
  const [propsOpen, setPropsOpen] = useState(false);
  const [showFormulaBar, setShowFormulaBar] = useState(false);
  const [geo, setGeo] = useState(null);

  const state = editor && editor.view ? editor.state : null;
  const info = state && editor.isEditable ? T.tableInfo(state) : null;
  const activePos = info ? info.pos : hover;

  useEffect(() => { if (apiRef) apiRef.current = { openProperties: () => setPropsOpen(true) }; return () => { if (apiRef) apiRef.current = null; }; }, [apiRef]);

  // Which table is the pointer over? The overlay's own controls keep the current one.
  useEffect(() => {
    const page = pageRef.current;
    if (!page || !editor) return undefined;
    const over = e => {
      if (e.target.closest && e.target.closest("[data-table-tools]")) return;
      const wrap = e.target.closest && e.target.closest(".tableWrapper");
      if (!wrap) { setHover(null); return; }
      const hit = tablesOf(editor).find(x => x.dom === wrap);
      setHover(hit ? hit.pos : null);
    };
    const leave = () => setHover(null);
    page.addEventListener("mouseover", over);
    page.addEventListener("mouseleave", leave);
    return () => { page.removeEventListener("mouseover", over); page.removeEventListener("mouseleave", leave); };
  }, [editor, pageRef, setHover]);

  useLayoutEffect(() => {
    if (!editor || !pageRef.current || activePos == null || !editor.state.doc.nodeAt(activePos) || editor.state.doc.nodeAt(activePos).type.name !== "table") { setGeo(null); return; }
    const g = measure(editor, pageRef.current, activePos);
    if (g) { const wrap = editor.view.nodeDOM(activePos); g.rtl = isRtl(wrap && wrap.querySelector("table")); g.pageW = pageRef.current.clientWidth; }
    setGeo(prev => (JSON.stringify(prev) === JSON.stringify(g) ? prev : g));
  }, [editor, pageRef, activePos, tick, zoom]);

  // Right-click (or the context-menu key) on a cell.
  useEffect(() => {
    if (!editor) return undefined;
    const dom = editor.view.dom;
    const onCtx = e => {
      const cell = e.target.closest && e.target.closest("td, th");
      if (!cell || !editor.isEditable) return;
      e.preventDefault();
      const { state: st, view } = editor;
      const hit = view.posAtCoords({ left: e.clientX, top: e.clientY });
      const keyboard = e.clientX === 0 && e.clientY === 0;
      const sel = st.selection;
      let inRange = false;
      if (sel instanceof CellSelection && hit) {
        const rect = T.tableInfo(st) && T.tableInfo(st).rect;
        const here = T.tableInfo(st.apply(st.tr.setSelection(TextSelection.near(st.doc.resolve(hit.pos)))));
        inRange = !!(rect && here && here.rect && here.rect.top >= rect.top && here.rect.bottom <= rect.bottom && here.rect.left >= rect.left && here.rect.right <= rect.right);
      }
      if (!keyboard && hit && !inRange) view.dispatch(st.tr.setSelection(TextSelection.near(st.doc.resolve(hit.pos))));
      let x = e.clientX;
      let y = e.clientY;
      if (keyboard) { const c = view.coordsAtPos(view.state.selection.from); x = c.left; y = c.bottom; }
      setMenu({ x, y, scope: "all", rtl: isRtl(cell) });
    };
    // A plain click inside an existing cell range collapses it to a caret (prosemirror-tables would keep the range).
    const onDown = e => {
      const { state: st, view } = editor;
      if (e.button !== 0 || e.shiftKey || !(st.selection instanceof CellSelection)) return;
      if (!(e.target.closest && e.target.closest("td, th"))) return;
      const hit = view.posAtCoords({ left: e.clientX, top: e.clientY });
      if (hit) view.dispatch(st.tr.setSelection(TextSelection.near(st.doc.resolve(hit.pos))));
    };
    dom.addEventListener("contextmenu", onCtx);
    dom.addEventListener("mousedown", onDown, true);
    return () => { dom.removeEventListener("contextmenu", onCtx); dom.removeEventListener("mousedown", onDown, true); };
  }, [editor]);

  const closeMenu = useCallback(back => { setMenu(null); if (back && editor) editor.view.focus(); }, [editor]);
  const openProps = useCallback(() => setPropsOpen(true), []);

  if (!editor || !state) return null;
  if (!geo || activePos == null) {
    return menu ? <FloatMenu editor={editor} x={menu.x} y={menu.y} items={tableMenuItems({ t, editor, rtl: menu.rtl, scope: menu.scope, onProperties: openProps })} label={t("editor.table.label")} onClose={closeMenu} /> : null;
  }

  const { box, rows, cols, rtl, pageW } = geo;
  const nRows = rows.length;
  const nCols = cols.length;
  const edgeLeft = rtl ? box.r + 4 : box.l - 18; // inline-start edge
  const trailLeft = rtl ? box.l - 28 : box.r + 6; // inline-end edge
  const sel = info && info.pos === activePos ? info.rect : null;
  // A whole-row selection lights only its row grip, a whole-column selection only its column grip.
  const wholeRow = !!sel && nCols > 1 && sel.left === 0 && sel.right === nCols;
  const wholeCol = !!sel && nRows > 1 && sel.top === 0 && sel.bottom === nRows;
  const rowActive = i => !!sel && !(wholeCol && !wholeRow) && i >= sel.top && i < sel.bottom;
  const colActive = i => !!sel && !(wholeRow && !wholeCol) && i >= sel.left && i < sel.right;

  const openGripMenu = (e, scope, index) => {
    const r = e.currentTarget.getBoundingClientRect();
    if (scope === "row") T.selectRow(editor, activePos, index); else T.selectColumn(editor, activePos, index);
    setMenu({ x: scope === "row" ? (rtl ? r.left - 220 : r.right + 4) : r.left, y: scope === "row" ? r.top : r.bottom + 4, scope, rtl });
  };

  const cur = info && info.pos === activePos ? info : null;
  const attrs = (cur && cur.node.attrs && cur.node.attrs.attributes) || {};
  const formulas = readFormulas(attrs.className);
  const cellRef = cur ? formatRef(cur.col, cur.row) : "";
  const hasFormulaAtCursor = !!(cellRef && formulas[cellRef]);
  const formulaOpen = !!proDesign && !!cur && (showFormulaBar || hasFormulaAtCursor);

  const showToolbar = !!info && info.pos === activePos && !propsOpen;
  const dockH = formulaOpen ? 120 : 52;
  const headGap = formulaOpen ? 26 : 22;
  const above = box.t - headGap - dockH >= 0;
  const barTop = above ? box.t - headGap : box.b + 34;
  const barStyle = {
    top: barTop,
    transform: above ? "translateY(-100%)" : undefined,
    ...(rtl ? { right: Math.max(0, pageW - box.r) } : { left: Math.max(0, box.l) }),
  };

  return (
    <>
      <div className={styles.tableOverlay} data-table-tools="" dir={rtl ? "rtl" : "ltr"}>
        {rows.map((r, i) => (
          <button key={`r${i}`} type="button" tabIndex={-1}
            className={`${styles.rowGrip} ${formulaOpen ? styles.rowGripFx : ""} ${rowActive(i) ? styles.gripActive : ""}`}
            style={{ left: formulaOpen ? (rtl ? box.r + 4 : box.l - 26) : edgeLeft, top: r.t, width: formulaOpen ? 22 : undefined, height: Math.max(r.b - r.t, 8) }}
            aria-label={t("editor.table.rowMenu", { n: i + 1 })} title={t("editor.table.rowMenu", { n: i + 1 })}
            onMouseDown={e => e.preventDefault()} onClick={e => openGripMenu(e, "row", i)}>
            {formulaOpen ? <span className={styles.gripLabel}>{new Intl.NumberFormat(locale).format(i + 1)}</span> : <Icon name="grip" size={12} />}
          </button>
        ))}
        {cols.map((c, i) => (
          <button key={`c${i}`} type="button" tabIndex={-1}
            className={`${styles.colGrip} ${formulaOpen ? styles.colGripFx : ""} ${colActive(i) ? styles.gripActive : ""}`}
            style={{ left: c.l, top: formulaOpen ? box.t - 22 : box.t - 18, width: Math.max(c.r - c.l, 8), height: formulaOpen ? 18 : undefined }}
            aria-label={t("editor.table.colMenu", { n: i + 1 })} title={t("editor.table.colMenu", { n: i + 1 })}
            onMouseDown={e => e.preventDefault()} onClick={e => openGripMenu(e, "column", i)}>
            {formulaOpen ? <span className={styles.gripLabel}>{formatRef(i, 0).replace(/\d+$/, "")}</span> : <Icon name="grip" size={12} className={styles.gripRot} />}
          </button>
        ))}
        <button type="button" tabIndex={-1} className={styles.plusBtn} style={{ left: (box.l + box.r) / 2 - 11, top: box.b + 5 }}
          aria-label={t("editor.table.addRowEnd")} title={t("editor.table.addRowEnd")}
          onMouseDown={e => e.preventDefault()} onClick={() => T.insertRowAt(editor, activePos, nRows)}><Icon name="plus" size={14} /></button>
        <button type="button" tabIndex={-1} className={styles.plusBtn} style={{ left: trailLeft, top: (box.t + box.b) / 2 - 11 }}
          aria-label={t("editor.table.addColEnd")} title={t("editor.table.addColEnd")}
          onMouseDown={e => e.preventDefault()} onClick={() => T.insertColumnAt(editor, activePos, nCols)}><Icon name="plus" size={14} /></button>

        {showToolbar && cur && (() => {
          return (
            <div className={styles.tableFloat} style={barStyle} role="toolbar" aria-label={t("editor.table.label")}>
              {formulaOpen && (
                <div className={styles.tableFloatRow}>
                  <FormulaBar
                    editor={editor}
                    tablePos={activePos}
                    col={cur.col}
                    row={cur.row}
                    className={attrs.className}
                    locale={locale}
                  />
                </div>
              )}
              {["left", "center", "right"].map(al => (
                <IconBtn key={al} label={t(`editor.toolbar.align_${al}`)} icon={{ left: "alignLeft", center: "alignCenter", right: "alignRight" }[al]}
                  active={T.cellAlignAt(editor.state) === al} onClick={() => T.setCellAlign(editor, T.cellAlignAt(editor.state) === al ? null : al)} />
              ))}
              <span className={styles.tbSep} aria-hidden="true" />
              <IconBtn label={t("editor.table.merge")} icon="merge" disabled={!cur.canMerge} onClick={() => T.mergeSelectedCells(editor)} />
              <IconBtn label={t("editor.table.split")} icon="split" disabled={!cur.canSplit} onClick={() => T.splitSelectedCell(editor)} />
              <span className={styles.tbSep} aria-hidden="true" />
              <IconBtn label={t("editor.table.headerRow")} icon="headerRow" active={cur.hasHeader} onClick={() => T.toggleHeaderRow(editor)} />
              {proDesign && (
                <IconBtn
                  label={t("editor.pro.table.formula")}
                  icon="fx"
                  active={formulaOpen}
                  onClick={() => setShowFormulaBar(v => !v)}
                />
              )}
              <button type="button" data-table-props-btn="" className={styles.ttBtn} title={t("editor.table.properties")} aria-label={t("editor.table.properties")}
                aria-haspopup="dialog" aria-expanded={propsOpen} onMouseDown={e => e.preventDefault()} onClick={() => setPropsOpen(true)}><Icon name="settings" size={18} /></button>
              <IconBtn label={t("editor.table.delete")} icon="trash" danger onClick={() => T.removeTable(editor)} />
            </div>
          );
        })()}
      </div>
      {propsOpen && info && info.pos === activePos && (
        <PropertiesPopover editor={editor} info={info} pageRef={pageRef} tablePos={activePos} rtl={rtl} onClose={() => setPropsOpen(false)} proDesign={proDesign} />
      )}
      {menu && <FloatMenu editor={editor} x={menu.x} y={menu.y} items={tableMenuItems({ t, editor, rtl: menu.rtl, scope: menu.scope, onProperties: openProps })} label={t("editor.table.label")} onClose={closeMenu} />}
    </>
  );
}
