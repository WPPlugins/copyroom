"use client";

/**
 * On-canvas tools for the columns layout: a drag handle between neighbouring columns (percent
 * widths snapped to 5, at least 10 each, always summing to 100, saved as core/column `width`),
 * and a small toolbar to add or remove a column, make widths equal, or delete the layout.
 * Handles are keyboard operable separators (arrow keys move the boundary by 5 points).
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useI18n } from "../lib/i18n";
import Icon from "./Icons";
import { FloatMenu, isRtl, pageFrame, useMeasureTick } from "./overlayUtils";
import { SNAP, dragBoundary, effectiveWidths, equalWidths, formatWidth, widthsAfterAdd, widthsAfterRemove } from "./columnsMath";
import styles from "./ContentEditor.module.css";

/** Innermost wpColumns holding the selection: { pos, node, index } or null. */
export function columnsAt(state) {
  const { $from } = state.selection;
  for (let d = $from.depth; d > 0; d--) {
    if ($from.node(d).type.name === "wpColumns") {
      const node = $from.node(d);
      const index = d + 1 <= $from.depth ? $from.index(d) : 0;
      return { pos: $from.before(d), node, index };
    }
  }
  return null;
}

const savedWidths = node => {
  const out = [];
  node.forEach(c => out.push(c.attrs.attributes && c.attrs.attributes.width));
  return out;
};

/** Writes widths (percent numbers, or null to clear) to every column of the layout at `pos`. */
export function setColumnWidths(editor, pos, widths) {
  const { state, view } = editor;
  const node = state.doc.nodeAt(pos);
  if (!node || node.type.name !== "wpColumns") return false;
  const tr = state.tr;
  let off = pos + 1;
  node.forEach((c, _o, i) => {
    const attributes = { ...(c.attrs.attributes || {}) };
    if (widths) attributes.width = formatWidth(widths[i]); else delete attributes.width;
    tr.setNodeMarkup(off, undefined, { ...c.attrs, attributes });
    off += c.nodeSize;
  });
  view.dispatch(tr);
  return true;
}

export function addColumnTo(editor, pos) {
  const { state, view } = editor;
  const node = state.doc.nodeAt(pos);
  if (!node || node.childCount >= 6) return false;
  const had = savedWidths(node).some(Boolean);
  const widths = had ? widthsAfterAdd(effectiveWidths(savedWidths(node))) : null;
  const col = state.schema.nodes.wpColumn.createAndFill({ attributes: {} });
  view.dispatch(state.tr.insert(pos + node.nodeSize - 1, col));
  if (widths) setColumnWidths(editor, pos, widths);
  return true;
}

export function removeColumnFrom(editor, pos, index) {
  const { state, view } = editor;
  const node = state.doc.nodeAt(pos);
  if (!node || node.childCount <= 2) return false;
  const had = savedWidths(node).some(Boolean);
  const widths = had ? widthsAfterRemove(effectiveWidths(savedWidths(node)), index) : null;
  let off = pos + 1;
  for (let i = 0; i < index; i++) off += node.child(i).nodeSize;
  view.dispatch(state.tr.delete(off, off + node.child(index).nodeSize));
  if (widths) setColumnWidths(editor, pos, widths);
  return true;
}

export const makeEqual = (editor, pos) => setColumnWidths(editor, pos, null);

export function deleteColumns(editor, pos) {
  const node = editor.state.doc.nodeAt(pos);
  if (!node) return false;
  editor.view.dispatch(editor.state.tr.delete(pos, pos + node.nodeSize));
  return true;
}

function Btn({ label, icon, onClick, disabled, danger }) {
  return (
    <button type="button" className={`${styles.ttBtn} ${danger ? styles.ttBtnDanger : ""}`} title={label} aria-label={label} disabled={disabled}
      onMouseDown={e => e.preventDefault()} onClick={onClick}><Icon name={icon} size={18} /></button>
  );
}

export default function ColumnsTools({ editor, pageRef, zoom }) {
  const { t, locale } = useI18n();
  const hoverRef = useRef(null);
  const tick = useMeasureTick(editor, pageRef, zoom, () => hoverRef.current != null || !!(editor.isEditable && columnsAt(editor.state)));
  const [hover, setHoverState] = useState(null);
  const setHover = useCallback(v => { hoverRef.current = v; setHoverState(v); }, []);
  const [geo, setGeo] = useState(null);
  const [drag, setDrag] = useState(null); // { i, widths, x }
  const [menu, setMenu] = useState(null);
  const dragRef = useRef(null);

  const here = editor && editor.view && editor.isEditable ? columnsAt(editor.state) : null;
  const activePos = here ? here.pos : hover;

  useEffect(() => {
    const page = pageRef.current;
    if (!page || !editor) return undefined;
    const over = e => {
      if (e.target.closest && e.target.closest("[data-columns-tools]")) return;
      const el = e.target.closest && e.target.closest(".ce-columns");
      if (!el) { setHover(null); return; }
      let found = null;
      editor.state.doc.descendants((n, pos) => { if (n.type.name === "wpColumns" && editor.view.nodeDOM(pos) === el) found = pos; return true; });
      setHover(found);
    };
    const leave = () => setHover(null);
    page.addEventListener("mouseover", over);
    page.addEventListener("mouseleave", leave);
    return () => { page.removeEventListener("mouseover", over); page.removeEventListener("mouseleave", leave); };
  }, [editor, pageRef, setHover]);

  /* Measuring the DOM after layout is the one place state is set from an effect here. */
  /* eslint-disable react-hooks/set-state-in-effect */
  useLayoutEffect(() => {
    const doc = editor && editor.state.doc;
    const node = doc && activePos != null ? doc.nodeAt(activePos) : null;
    if (!node || node.type.name !== "wpColumns" || !pageRef.current) { setGeo(null); return; }
    const wrap = editor.view.nodeDOM(activePos);
    if (!wrap || !wrap.getBoundingClientRect) { setGeo(null); return; }
    const f = pageFrame(pageRef.current);
    const box = f.rel(wrap.getBoundingClientRect());
    const rects = [];
    let off = activePos + 1;
    node.forEach(c => { const d = editor.view.nodeDOM(off); rects.push(d && d.getBoundingClientRect ? f.rel(d.getBoundingClientRect()) : null); off += c.nodeSize; });
    const rtl = isRtl(wrap);
    const g = { box, rects, rtl, widths: effectiveWidths(savedWidths(node)), width: wrap.getBoundingClientRect().width, n: node.childCount, pageW: pageRef.current.clientWidth };
    setGeo(prev => (JSON.stringify(prev) === JSON.stringify(g) ? prev : g));
  }, [editor, pageRef, activePos, tick, zoom]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const commit = useCallback((pos, widths) => setColumnWidths(editor, pos, widths), [editor]);

  const startDrag = (e, i) => {
    if (!geo) return;
    e.preventDefault();
    const rr = geo.rects[i], nr = geo.rects[i + 1];
    const initialHandleX = rr && nr ? (geo.rtl ? (rr.l + nr.r) / 2 : (rr.r + nr.l) / 2) : 0;
    const start = { x: e.clientX, widths: geo.widths, i, pos: activePos, rtl: geo.rtl, total: geo.width, handleX: initialHandleX };
    const delta = ev => ((geo.rtl ? -1 : 1) * (ev.clientX - start.x) / start.total) * 100;
    dragRef.current = start;
    setDrag({ i, widths: geo.widths });
    const wrap = () => { const d = editor.view.nodeDOM(start.pos); return d && d.nodeType === 1 ? d : null; };
    const paint = w => {
      const el = wrap();
      if (!el) return;
      [i, i + 1].forEach(c => {
        const col = el.children[c];
        if (col) { col.style.flexGrow = "0"; col.style.flexShrink = "0"; col.style.flexBasis = `${w[c]}%`; }
      });
    };
    const move = ev => {
      const currentHandleX = start.handleX + (ev.clientX - start.x);
      const w = dragBoundary(start.widths, i, delta(ev));
      paint(w);
      setDrag({ i, widths: w, handleX: currentHandleX });
    };
    const up = ev => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", up);
      const w = dragBoundary(start.widths, i, delta(ev));
      const el = wrap();
      if (el) [i, i + 1].forEach(c => {
        const col = el.children[c];
        if (col) { col.style.flexGrow = ""; col.style.flexShrink = ""; col.style.flexBasis = ""; }
      });
      dragRef.current = null;
      setDrag(null);
      commit(start.pos, w);
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", up);
  };

  const onKey = (e, i) => {
    if (!geo || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    const dir = (e.key === "ArrowRight" ? 1 : -1) * (geo.rtl ? -1 : 1);
    const w = e.key === "Home" ? dragBoundary(geo.widths, i, -100) : e.key === "End" ? dragBoundary(geo.widths, i, 100) : dragBoundary(geo.widths, i, dir * SNAP);
    commit(activePos, w);
  };

  const pctFmt = new Intl.NumberFormat(locale || undefined, { maximumFractionDigits: 2 });

  if (!editor || !geo || activePos == null) return null;
  const { box, rects, rtl } = geo;
  const widths = drag ? drag.widths : geo.widths;
  const pageW = geo.pageW;
  const barTop = box.t < 56 ? box.b + 6 : box.t - 44;
  const barStyle = rtl ? { top: barTop, right: Math.max(0, pageW - box.r) } : { top: barTop, left: Math.max(0, box.l) };
  const idx = here && here.pos === activePos ? Math.min(here.index, geo.n - 1) : geo.n - 1;
  const items = [
    { label: t("editor.columns.add"), icon: "plus", disabled: geo.n >= 6, onSelect: () => addColumnTo(editor, activePos) },
    { label: t("editor.columns.remove"), icon: "trash", disabled: geo.n <= 2, onSelect: () => removeColumnFrom(editor, activePos, idx) },
    { label: t("editor.columns.equal"), icon: "equal", onSelect: () => makeEqual(editor, activePos) },
    { separator: true },
    { label: t("editor.columns.delete"), icon: "trash", onSelect: () => deleteColumns(editor, activePos) },
  ];

  return (
    <>
      <div className={styles.tableOverlay} data-columns-tools="" dir={rtl ? "rtl" : "ltr"}>
        {rects.slice(0, -1).map((r, i) => {
          const nx = rects[i + 1];
          if (!r || !nx || Math.abs(r.t - nx.t) > 6) return null; // wrapped onto another line: no boundary to drag
          const x = rtl ? (r.l + nx.r) / 2 : (r.r + nx.l) / 2;
          const w = widths[i];
          const currentX = drag && drag.i === i && drag.handleX !== undefined ? drag.handleX : x;
          return (
            <div key={i} role="separator" tabIndex={0} aria-orientation="vertical" aria-valuemin={10} aria-valuemax={90} aria-valuenow={Math.round(w)}
              aria-label={t("editor.columns.handle", { n: i + 1, m: i + 2 })}
              title={t("editor.columns.handle", { n: i + 1, m: i + 2 })}
              className={`${styles.colHandle} ${drag && drag.i === i ? styles.colHandleDrag : ""}`}
              style={{ left: currentX - 7, top: Math.min(r.t, nx.t), height: Math.max(r.b, nx.b) - Math.min(r.t, nx.t) }}
              onPointerDown={e => startDrag(e, i)} onKeyDown={e => onKey(e, i)}>
              <span className={styles.colHandleBar} />
              {drag && drag.i === i && (
                <span className={styles.colHandleTip} role="status">{pctFmt.format(drag.widths[i])}% | {pctFmt.format(drag.widths[i + 1])}%</span>
              )}
            </div>
          );
        })}
        {here && here.pos === activePos && (
          <div className={styles.tableFloat} style={barStyle} role="toolbar" aria-label={t("editor.columns.label")}>
            <Btn label={t("editor.columns.add")} icon="plus" disabled={geo.n >= 6} onClick={() => addColumnTo(editor, activePos)} />
            <Btn label={t("editor.columns.remove")} icon="trash" disabled={geo.n <= 2} onClick={() => removeColumnFrom(editor, activePos, idx)} />
            <Btn label={t("editor.columns.equal")} icon="equal" onClick={() => makeEqual(editor, activePos)} />
            <span className={styles.tbSep} aria-hidden="true" />
            <button type="button" className={styles.ttBtn} title={t("editor.columns.menu")} aria-label={t("editor.columns.menu")} aria-haspopup="menu"
              onMouseDown={e => e.preventDefault()}
              onClick={e => { const b = e.currentTarget.getBoundingClientRect(); setMenu({ x: b.left, y: b.bottom + 4 }); }}><Icon name="more" size={18} /></button>
          </div>
        )}
      </div>
      {menu && <FloatMenu editor={editor} x={menu.x} y={menu.y} items={items} label={t("editor.columns.label")} onClose={back => { setMenu(null); if (back) editor.view.focus(); }} />}
    </>
  );
}
