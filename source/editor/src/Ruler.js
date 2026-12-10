"use client";

/**
 * Page ruler, as in a word processor: inches or centimetres, shaded page margins, a guide for the
 * site's content width, and two kinds of live controls:
 *   - left and right indent markers for the paragraph or heading the cursor is in (saved as
 *     core spacing.padding), and
 *   - column dividers while the cursor is in a columns block (saved as the columns' widths).
 * Markers are keyboard accessible (arrows, Shift for fine steps) and double click resets.
 *
 * The ruler always reads left to right: indents are physical left/right padding.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useEditorState } from "@tiptap/react";
import { useI18n } from "../lib/i18n";
import styles from "./ContentEditor.module.css";

export const PAGE_MARGIN = 72; // px, matches the page padding in the stylesheet
const PX_PER_INCH = 96;
const PX_PER_CM = 96 / 2.54;
const SNAP = 8; // px; Alt or Shift = 1px
const MIN_TEXT = 48; // narrowest a paragraph may be squeezed to
const MIN_COLUMN_PCT = 10;

const px = v => {
  const n = parseFloat(v);
  if (Number.isNaN(n)) return 0;
  if (/rem|em/.test(String(v))) return n * 16;
  return n;
};

/** Everything the ruler draws, read from the editor and the DOM after each transaction. */
function readGeometry(editor, pageEl) {
  if (!editor || !pageEl || !editor.isEditable) return { text: null, columns: null };
  const pageRect = pageEl.getBoundingClientRect();
  const k = pageEl.offsetWidth ? pageRect.width / pageEl.offsetWidth : 1;
  const { $from } = editor.state.selection;
  let text = null;
  let cols = null;
  for (let d = $from.depth; d > 0; d--) {
    const n = $from.node(d);
    if (!text && (n.type.name === 'paragraph' || n.type.name === 'heading')) {
      text = { pos: $from.before(d), left: px(n.attrs.indentLeft), right: px(n.attrs.indentRight) };
    }
    if (!cols && n.type.name === 'wpColumns') {
      const dom = editor.view.nodeDOM($from.before(d));
      if (dom && dom.getBoundingClientRect) {
        const box = dom.getBoundingClientRect();
        const colEls = [...dom.children].filter(c => c.classList && c.classList.contains('ce-column'));
        cols = {
          pos: $from.before(d),
          left: (box.left - pageRect.left) / k,
          width: box.width / k,
          edges: colEls.map(c => { const r = c.getBoundingClientRect(); return { left: (r.left - pageRect.left) / k, right: (r.right - pageRect.left) / k }; }),
        };
      }
    }
  }
  // A paragraph inside a column is indented inside that column: the page ruler only edits full-width text.
  if (text && cols) text = null;
  return { text, columns: cols };
}

function Ticks({ width, unit }) {
  const items = useMemo(() => {
    const out = [];
    const per = unit === "cm" ? PX_PER_CM : PX_PER_INCH;
    const step = unit === "cm" ? per / 2 : per / 8; // half centimetre, eighth of an inch
    const inner = width - 2 * PAGE_MARGIN;
    for (let i = 0; ; i++) {
      const x = PAGE_MARGIN + i * step;
      if (x > width - PAGE_MARGIN + 0.5) break;
      const whole = unit === "cm" ? i % 2 === 0 : i % 8 === 0;
      const half = unit === "cm" ? false : i % 4 === 0;
      out.push({ x, h: whole ? 8 : half ? 6 : 4, label: whole && i > 0 ? String(unit === "cm" ? i / 2 : i / 8) : null });
    }
    // Mirrored numbers in the left margin, as word processors do.
    for (let i = 1; PAGE_MARGIN - i * (unit === "cm" ? per : per) > 4; i++) out.push({ x: PAGE_MARGIN - i * per, h: 8, label: String(i) });
    return { ticks: out, inner };
  }, [width, unit]);
  return (
    <svg className={styles.rulerTicks} width={width} height={24} aria-hidden="true">
      {items.ticks.map((t, i) => (
        <g key={i}>
          <line x1={t.x} x2={t.x} y1={12 - t.h / 2} y2={12 + t.h / 2} stroke="#747775" strokeWidth="1" />
          {t.label && <text x={t.x} y={9} fontSize="9" textAnchor="middle" fill="#5f6368">{t.label}</text>}
        </g>
      ))}
    </svg>
  );
}

/** A draggable, focusable marker. `onChange(px)` receives the proposed ruler position. */
function Marker({ kind, x, min, max, label, valueText, onChange, onReset, onDragEnd, rulerRef }) {
  const drag = useRef(null);
  const start = e => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = true;
  };
  const move = e => {
    if (!drag.current || !rulerRef.current) return;
    const el = rulerRef.current;
    const k = el.offsetWidth ? el.getBoundingClientRect().width / el.offsetWidth : 1;
    const raw = (e.clientX - el.getBoundingClientRect().left) / k;
    const snapped = e.altKey || e.shiftKey ? Math.round(raw) : Math.round((raw - PAGE_MARGIN) / SNAP) * SNAP + PAGE_MARGIN;
    onChange(Math.min(max, Math.max(min, snapped)));
  };
  const end = e => {
    if (!drag.current) return;
    drag.current = false;
    if (e.currentTarget.hasPointerCapture && e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    if (onDragEnd) onDragEnd();
  };
  const key = e => {
    const step = e.shiftKey || e.altKey ? 1 : SNAP;
    if (e.key === "ArrowLeft") { e.preventDefault(); onChange(Math.min(max, Math.max(min, x - step))); }
    else if (e.key === "ArrowRight") { e.preventDefault(); onChange(Math.min(max, Math.max(min, x + step))); }
    else if (e.key === "Home") { e.preventDefault(); onChange(min); }
    else if (e.key === "End") { e.preventDefault(); onChange(max); }
    else if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); onReset(); }
  };
  return (
    <div role="slider" tabIndex={0} aria-label={label} aria-orientation="horizontal" aria-valuemin={Math.round(min)} aria-valuemax={Math.round(max)} aria-valuenow={Math.round(x)} aria-valuetext={valueText}
      className={`${styles.marker} ${styles[`marker_${kind}`]}`} style={{ left: `${x}px` }} title={`${label}: ${valueText}`}
      data-marker="1"
      onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onKeyDown={key} onDoubleClick={onReset} />
  );
}

const GAP_MAX = 64;
const GAP_DEFAULT = 24;
const GAP_SNAPS = [16, 24, 32, 48];

/** Dual-bracket gutter handle [◀ gap ▶] at a column boundary: drag sideways, Alt/Shift = 1px, double click = 24px. */
function GutterHandle({ x, gap, label, valueText, onChange, onReset, onDragEnd, rulerRef }) {
  const drag = useRef(null);
  const clamp = v => Math.min(GAP_MAX, Math.max(0, v));
  const snap = (v, fine) => {
    if (fine) return clamp(Math.round(v));
    const near = GAP_SNAPS.find(sn => Math.abs(sn - v) <= 3);
    return clamp(near !== undefined ? near : Math.round(v));
  };
  const start = e => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, gap };
  };
  const move = e => {
    if (!drag.current || !rulerRef.current) return;
    const el = rulerRef.current;
    const k = el.offsetWidth ? el.getBoundingClientRect().width / el.offsetWidth : 1;
    // The gap spreads both ways from the divider: moving the pointer by d changes it by 2d.
    onChange(snap(drag.current.gap + ((e.clientX - drag.current.x) / k) * 2, e.altKey || e.shiftKey));
  };
  const end = e => {
    if (!drag.current) return;
    drag.current = null;
    if (e.currentTarget.hasPointerCapture && e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    if (onDragEnd) onDragEnd();
  };
  const key = e => {
    const step = e.shiftKey || e.altKey ? 1 : 8;
    if (e.key === "ArrowRight" || e.key === "ArrowUp") { e.preventDefault(); onChange(clamp(gap + step)); }
    else if (e.key === "ArrowLeft" || e.key === "ArrowDown") { e.preventDefault(); onChange(clamp(gap - step)); }
    else if (e.key === "Home") { e.preventDefault(); onChange(0); }
    else if (e.key === "End") { e.preventDefault(); onChange(GAP_MAX); }
    else if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); onReset(); }
  };
  return (
    <div role="slider" tabIndex={0} aria-label={label} aria-valuemin={0} aria-valuemax={GAP_MAX} aria-valuenow={Math.round(gap)} aria-valuetext={valueText}
      className={styles.gutterHandle} style={{ left: `${x}px` }} title={`${label}: ${valueText}`} data-marker="1"
      onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onKeyDown={key} onDoubleClick={onReset}>
      <span aria-hidden="true">◀</span><span aria-hidden="true">▶</span>
    </div>
  );
}

export default function Ruler({ editor, pageRef, width, unit, contentWidth, guideDrag }) {
  const { t } = useI18n();
  const rulerRef = useRef(null);
  const [tip, setTip] = useState(null);

  const geo = useEditorState({
    editor,
    selector: ({ editor: e }) => readGeometry(e, pageRef.current),
  }) || { text: null, columns: null };

  // Repaint when the page changes size (zoom, panels): a transaction without a document change.
  useEffect(() => {
    const el = pageRef.current;
    if (!el || !editor || typeof ResizeObserver === "undefined") return undefined;
    let raf = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => { if (!editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta("addToHistory", false).setMeta("ruler", true)); });
    });
    ro.observe(el);
    return () => { ro.disconnect(); cancelAnimationFrame(raf); };
  }, [editor, pageRef]);

  const inner = width - 2 * PAGE_MARGIN;
  const fmt = v => (unit === "cm" ? `${(v / PX_PER_CM).toFixed(1)} cm` : `${(v / PX_PER_INCH).toFixed(2)} in`);

  const setIndent = (pos, side, value) => {
    editor.chain().command(({ tr, state }) => {
      const node = state.doc.nodeAt(pos);
      if (!node) return false;
      const key = side === "left" ? "indentLeft" : "indentRight";
      tr.setNodeMarkup(pos, undefined, { ...node.attrs, [key]: value > 0 ? `${Math.round(value)}px` : null });
      return true;
    }).run();
  };

  const setColumnWidths = (pos, widths) => {
    editor.chain().command(({ tr, state }) => {
      const cols = state.doc.nodeAt(pos);
      if (!cols) return false;
      let offset = pos + 1;
      cols.forEach((col, _o, i) => {
        const attrs = { ...(col.attrs.attributes || {}), width: `${widths[i]}%` };
        tr.setNodeMarkup(offset, undefined, { ...col.attrs, attributes: attrs });
        offset += col.nodeSize;
      });
      return true;
    }).run();
  };

  const setColumnGap = (pos, gap) => {
    editor.chain().command(({ tr, state }) => {
      const cols = state.doc.nodeAt(pos);
      if (!cols) return false;
      const a = cols.attrs.attributes || {};
      const style = { ...(a.style || {}), spacing: { ...(a.style?.spacing || {}), blockGap: { ...(a.style?.spacing?.blockGap || {}), left: `${gap}px` } } };
      tr.setNodeMarkup(pos, undefined, { ...cols.attrs, attributes: { ...a, style } });
      return true;
    }).run();
  };

  const t0 = geo.text;
  const c0 = geo.columns;

  // Column dividers: the boundary between each pair of neighbouring columns.
  const dividers = [];
  if (c0 && c0.edges.length > 1) {
    const total = c0.edges.reduce((s, e) => s + (e.right - e.left), 0);
    const pcts = c0.edges.map(e => ((e.right - e.left) / total) * 100);
    for (let i = 0; i < c0.edges.length - 1; i++) {
      const x = (c0.edges[i].right + c0.edges[i + 1].left) / 2;
      dividers.push({ i, x, pcts, total, gap: Math.max(0, Math.round(c0.edges[i + 1].left - c0.edges[i].right)) });
    }
  }

  const gdProps = guideDrag ? {
    onPointerDown: guideDrag.onPointerDown,
    onPointerMove: guideDrag.onPointerMove,
    onPointerUp: guideDrag.onPointerUp,
    style: { width: `${width}px`, cursor: guideDrag ? 'crosshair' : undefined },
  } : { style: { width: `${width}px` } };
  return (
    <div ref={rulerRef} className={styles.ruler} dir="ltr" role="group" aria-label={t("editor.ruler.label")} {...gdProps}>
      <div className={styles.rulerMargin} style={{ left: 0, width: `${PAGE_MARGIN}px` }} />
      <div className={styles.rulerMargin} style={{ right: 0, width: `${PAGE_MARGIN}px` }} />
      {contentWidth > 0 && contentWidth < inner && (
        <div className={styles.rulerGuide} style={{ left: `${PAGE_MARGIN}px`, width: `${contentWidth}px` }} title={t("editor.ruler.contentWidth", { value: Math.round(contentWidth) })} />
      )}
      <Ticks width={width} unit={unit} />

      {t0 && (() => {
        const leftX = PAGE_MARGIN + t0.left;
        const rightX = width - PAGE_MARGIN - t0.right;
        return (
          <>
            <Marker kind="left" x={leftX} min={PAGE_MARGIN} max={rightX - MIN_TEXT} rulerRef={rulerRef}
              label={t("editor.ruler.leftIndent")} valueText={fmt(t0.left)}
              onChange={x => { setTip(fmt(x - PAGE_MARGIN)); setIndent(t0.pos, "left", x - PAGE_MARGIN); }} onReset={() => setIndent(t0.pos, "left", 0)} onDragEnd={() => setTip(null)} />
            <Marker kind="right" x={rightX} min={leftX + MIN_TEXT} max={width - PAGE_MARGIN} rulerRef={rulerRef}
              label={t("editor.ruler.rightIndent")} valueText={fmt(t0.right)}
              onChange={x => { setTip(fmt(width - PAGE_MARGIN - x)); setIndent(t0.pos, "right", width - PAGE_MARGIN - x); }} onReset={() => setIndent(t0.pos, "right", 0)} onDragEnd={() => setTip(null)} />
          </>
        );
      })()}

      {dividers.map(d => {
        const lo = d.x - (d.pcts[d.i] - MIN_COLUMN_PCT) * d.total / 100;
        const hi = d.x + (d.pcts[d.i + 1] - MIN_COLUMN_PCT) * d.total / 100;
        return (
          <Marker key={d.i} kind="column" x={d.x} min={lo} max={hi} rulerRef={rulerRef}
            label={t("editor.ruler.columnDivider", { n: d.i + 1 })} valueText={`${Math.round(d.pcts[d.i])}% | ${Math.round(d.pcts[d.i + 1])}%`}
            onChange={x => {
              const delta = ((x - d.x) / d.total) * 100;
              const next = d.pcts.map((p, j) => (j === d.i ? p + delta : j === d.i + 1 ? p - delta : p)).map(p => Math.round(p * 100) / 100);
              setTip(`${Math.round(next[d.i])}% | ${Math.round(next[d.i + 1])}%`);
              setColumnWidths(c0.pos, next);
            }}
            onReset={() => setColumnWidths(c0.pos, d.pcts.map(() => Math.round((10000 / d.pcts.length)) / 100))}
            onDragEnd={() => setTip(null)} />
        );
      })}
      {dividers.map(d => (
        <GutterHandle key={`g${d.i}`} x={d.x} gap={d.gap} rulerRef={rulerRef}
          label={t("editor.ruler.gutterLabel", { n: d.i + 1 })} valueText={t("editor.ruler.gutter", { value: d.gap })}
          onChange={g => { setTip(t("editor.ruler.gutter", { value: g })); setColumnGap(c0.pos, g); }}
          onReset={() => { setTip(t("editor.ruler.gutter", { value: GAP_DEFAULT })); setColumnGap(c0.pos, GAP_DEFAULT); }}
          onDragEnd={() => setTip(null)} />
      ))}
      {tip && <div className={styles.rulerTip} role="status">{tip}</div>}
    </div>
  );
}
