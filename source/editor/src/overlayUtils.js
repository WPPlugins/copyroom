"use client";

/**
 * Shared bits for the on-canvas table and columns tools: a re-measure tick, page-relative
 * geometry (the page can be CSS-zoomed), and a floating menu that reuses the editor's MenuList.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MenuList } from "./Menus";
import styles from "./ContentEditor.module.css";

/** Bumps whenever the editor changes, the window resizes, or the content/page box changes size. */
export function useMeasureTick(editor, pageRef, extra, relevant) {
  const [tick, setTick] = useState(0);
  // Called on every editor transaction: say whether the tool has anything to show (selection in a table, pointer over one).
  // Plain typing elsewhere must not cost a re-render, or fast keyboard input (shift+arrows) lags behind the editor state.
  const relevantRef = useRef(relevant);
  useEffect(() => { relevantRef.current = relevant; });
  useEffect(() => {
    if (!editor) return undefined;
    let raf = 0;
    const bump = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => setTick(n => n + 1)); };
    // Editor changes re-render at once (a checkbox in the properties panel must reflect its own change); layout events wait a frame.
    let was = false;
    const now = () => {
      const rel = !relevantRef.current || !!relevantRef.current();
      if (rel || was) setTick(n => n + 1);
      was = rel;
    };
    editor.on("transaction", now);
    window.addEventListener("resize", bump);
    let ro = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(bump);
      try { ro.observe(editor.view.dom); } catch (e) { /* editor not mounted yet */ }
      if (pageRef.current) ro.observe(pageRef.current);
    }
    bump();
    return () => { cancelAnimationFrame(raf); editor.off("transaction", now); window.removeEventListener("resize", bump); if (ro) ro.disconnect(); };
  }, [editor, pageRef, extra]);
  return tick;
}

/** Converts viewport rects into the page's own (unzoomed) coordinates, the space overlays are positioned in. */
export function pageFrame(page) {
  const pr = page.getBoundingClientRect();
  const k = pr.width / (page.offsetWidth || 1) || 1;
  const ox = pr.left + page.clientLeft * k;
  const oy = pr.top + page.clientTop * k;
  return { k, rel: r => ({ l: (r.left - ox) / k, t: (r.top - oy) / k, r: (r.right - ox) / k, b: (r.bottom - oy) / k }) };
}

/**
 * The part of the viewport a floating panel may use: below the sticky header, menus and toolbar rows
 * and below the sticky ruler, inside the canvas column (so it never lands on the outline or details
 * panes). Viewport coordinates, already inset by `margin`.
 */
export function canvasBounds(page, margin = 8) {
  const root = (page && page.closest && page.closest("[data-copyroom-root]")) || null;
  const canvas = page && page.closest ? page.closest("[data-copyroom-canvas]") : null;
  let top = 0;
  let left = 0;
  let right = window.innerWidth;
  const bottom = window.innerHeight;
  const chrome = root && root.querySelector(":scope > [data-copyroom-chrome]");
  if (chrome) top = Math.max(top, chrome.getBoundingClientRect().bottom);
  const ruler = (canvas || root) && (canvas || root).querySelector("[data-copyroom-ruler-row]");
  if (ruler) top = Math.max(top, ruler.getBoundingClientRect().bottom);
  if (canvas) { const c = canvas.getBoundingClientRect(); left = Math.max(left, c.left); right = Math.min(right, c.right); }
  const b = { top: top + margin, left: left + margin, right: right - margin, bottom: bottom - margin };
  b.width = Math.max(0, b.right - b.left);
  b.height = Math.max(0, b.bottom - b.top);
  return b;
}

/**
 * Places a panel of `size` {w, h} next to `anchor` {top, bottom, left, right} (all viewport coordinates) inside `bounds`
 * (see canvasBounds): below the anchor when it fits, else above, else pinned inside the bounds (the panel then scrolls
 * inside, see `maxHeight`). Starts at the anchor's inline-start edge (`rtl`: its right edge) and is clamped sideways.
 * @returns {{ left: number, top: number, maxHeight: number, placement: 'below'|'above'|'pinned' }}
 */
export function placePopover({ anchor, size, bounds, rtl = false, gap = 8 }) {
  const maxHeight = Math.max(0, bounds.height);
  const h = Math.min(size.h, maxHeight);
  const w = Math.min(size.w, bounds.width);
  const below = anchor.bottom + gap;
  const above = anchor.top - gap - h;
  let top;
  let placement;
  if (below + h <= bounds.bottom && below >= bounds.top) { top = below; placement = "below"; }
  else if (above >= bounds.top && above + h <= bounds.bottom) { top = above; placement = "above"; }
  else { top = Math.max(bounds.top, Math.min(below, bounds.bottom - h)); placement = "pinned"; }
  const start = rtl ? anchor.right - w : anchor.left;
  const left = Math.max(bounds.left, Math.min(start, bounds.right - w));
  return { left, top, maxHeight, placement };
}

/** Is the page laid out right to left? */
export const isRtl = el => !!el && getComputedStyle(el).direction === "rtl";

/**
 * A menu at a viewport point (right-click, grip). `items` is the same data Menus.js renders.
 * Closes on outside click, scroll, resize and Escape; Escape gives focus back to the editor.
 */
/** `editor`: after an item runs the caret goes back to the page (the menu's own button is gone by then). */
export function FloatMenu({ x, y, items, label, onClose, editor }) {
  const ref = useRef(null);
  const [pos, setPos] = useState({ left: x, top: y, ready: false });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const left = Math.max(8, Math.min(x, window.innerWidth - w - 8));
    const top = Math.max(8, Math.min(y, window.innerHeight - h - 8));
    setPos({ left, top, ready: true });
  }, [x, y]);
  useEffect(() => {
    const out = e => { if (ref.current && !ref.current.contains(e.target)) onClose(false); };
    const away = () => onClose(false);
    document.addEventListener("mousedown", out);
    document.addEventListener("touchstart", out);
    document.addEventListener("scroll", away, true);
    window.addEventListener("resize", away);
    return () => {
      document.removeEventListener("mousedown", out);
      document.removeEventListener("touchstart", out);
      document.removeEventListener("scroll", away, true);
      window.removeEventListener("resize", away);
    };
  }, [onClose]);
  if (typeof document === "undefined") return null;
  // Into the editor root, not <body>: the Comfort (dark) theme's colour tokens and rules live on that element.
  const root = (editor && editor.view && editor.view.dom && editor.view.dom.closest && editor.view.dom.closest("[data-copyroom-root]")) || document.body;
  return createPortal(
    <div ref={ref} className={styles.floatMenu} style={{ left: pos.left, top: pos.top, visibility: pos.ready ? "visible" : "hidden" }}>
      <MenuList items={editor ? items.map(i => (i.onSelect ? { ...i, onSelect: () => { i.onSelect(); editor.view.focus(); } } : i)) : items} label={label} onClose={onClose} autoFocus={pos.ready} />
    </div>,
    root,
  );
}
