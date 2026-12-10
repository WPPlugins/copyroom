"use client";

/**
 * Insert > Table grid, as in a word processor: hover (or arrow keys) to size the table, a live
 * "4 x 3" caption (columns x rows), click or Enter to insert, Escape to close. One tab stop
 * (role grid with aria-activedescendant), cells grow on phones for touch.
 */
import { useEffect, useId, useRef, useState } from "react";
import { useI18n } from "../lib/i18n";
import { GRID_COLS, GRID_ROWS, clampSel, isLit, moveSel } from "./tableGrid";
import styles from "./ContentEditor.module.css";

const COLS = Array.from({ length: GRID_COLS }, (_, i) => i + 1);
const ROWS = Array.from({ length: GRID_ROWS }, (_, i) => i + 1);

export default function TableGridPicker({ onPick, onEscape, onExitUp, autoFocus, flyStyle, wrapRef }) {
  const { t, locale } = useI18n();
  const uid = useId();
  const ref = useRef(null);
  const [sel, setSel] = useState({ cols: 3, rows: 3 });
  const fmt = new Intl.NumberFormat(locale || undefined);
  const caption = t("editor.table.gridCaption", { cols: fmt.format(sel.cols), rows: fmt.format(sel.rows) });

  useEffect(() => { if (autoFocus && ref.current) ref.current.focus(); }, [autoFocus]);

  const cellOf = e => {
    const el = e.target.closest && e.target.closest("[data-c]");
    return el ? { cols: Number(el.dataset.c), rows: Number(el.dataset.r) } : null;
  };

  const onKeyDown = e => {
    const rtl = getComputedStyle(ref.current).direction === "rtl";
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); onPick(sel); return; }
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); if (onEscape) onEscape(); return; }
    if (e.key === "ArrowUp" && sel.rows === 1) { e.preventDefault(); e.stopPropagation(); if (onExitUp) onExitUp(); return; }
    if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) {
      e.preventDefault();
      e.stopPropagation();
      setSel(s => moveSel(s, e.key, rtl));
    }
  };

  return (
    <div ref={wrapRef} className={`${styles.gridPicker} ${flyStyle ? styles.gridFlyout : ""}`} style={flyStyle || undefined}>
      <div ref={ref} role="grid" tabIndex={0} aria-label={t("editor.table.gridLabel")} aria-describedby={`${uid}-cap`}
        aria-activedescendant={`${uid}-${sel.cols}-${sel.rows}`} className={styles.tableGrid}
        onKeyDown={onKeyDown}
        onMouseDown={e => e.preventDefault()}
        onPointerMove={e => { const c = cellOf(e); if (c && (c.cols !== sel.cols || c.rows !== sel.rows)) setSel(clampSel(c)); }}
        onClick={e => { const c = cellOf(e); if (c) onPick(clampSel(c)); }}>
        {ROWS.map(r => (
          <div key={r} role="row" className={styles.tableGridRow}>
            {COLS.map(c => (
              <div key={c} id={`${uid}-${c}-${r}`} role="gridcell" data-c={c} data-r={r} aria-selected={isLit(sel, c, r)}
                aria-label={t("editor.table.gridCell", { cols: c, rows: r })}
                className={`${styles.tableGridCell} ${isLit(sel, c, r) ? styles.tableGridLit : ""}`} />
            ))}
          </div>
        ))}
      </div>
      <div id={`${uid}-cap`} className={styles.tableGridCaption} aria-live="polite">{caption}</div>
    </div>
  );
}
