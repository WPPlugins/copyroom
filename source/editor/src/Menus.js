"use client";

/**
 * Menu primitives for the editor chrome: the word-processor style menu bar (File, Edit, ...) and the
 * dropdown buttons used in the toolbar. Keyboard: arrows move, Enter selects, Escape closes and
 * gives focus back to the button; the menu bar also moves between menus with Left/Right.
 *
 * An item is { label, onSelect, shortcut?, icon?, checked?, disabled?, hidden?, separator?, description? }.
 * `description` (for example why an item is disabled) is shown as a tooltip and read by screen readers.
 * `checked` (true/false) makes it a check item; leave it undefined for a plain item.
 */
import { useCallback, useEffect, useId, useRef, useState } from "react";
import Icon from "./Icons";
import TableGridPicker from "./TableGridPicker";
import styles from "./ContentEditor.module.css";

export function isMac() {
  return typeof navigator !== "undefined" && /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent || "");
}

/** "Mod+Shift+H" -> "⌘⇧H" on Mac, "Ctrl+Shift+H" elsewhere. */
export function shortcutLabel(keys) {
  if (!keys) return "";
  const mac = isMac();
  const map = mac ? { Mod: "⌘", Shift: "⇧", Alt: "⌥" } : { Mod: "Ctrl", Shift: "Shift", Alt: "Alt" };
  const parts = keys.split("+").map(k => map[k] || k);
  return mac ? parts.join("") : parts.join("+");
}

function visible(items) {
  // Drop hidden items and separators that would be first, last or doubled.
  const out = [];
  for (const it of items) {
    if (it.hidden) continue;
    if (it.separator && (!out.length || out[out.length - 1].separator)) continue;
    out.push(it);
  }
  while (out.length && out[out.length - 1].separator) out.pop();
  return out;
}

export function MenuList({ items, onClose, autoFocus = false, onHorizontal, label }) {
  const ref = useRef(null);
  const uid = useId();
  const list = visible(items);
  // An item with `grid: { onPick }` expands a table-size grid under it (Insert > Table).
  const [gridOpen, setGridOpen] = useState(false);
  const [gridFocus, setGridFocus] = useState(false);
  const gridBtn = useRef(null);
  const gridRef = useRef(null);
  const [flyPos, setFlyPos] = useState(null);
  // The grid closes shortly after the pointer leaves its item and the grid (a short delay so crossing the gap between them does not close it),
  // and at once when another menu item is hovered. Keyboard use is not affected: it stays open while the grid has focus.
  const leaveTimer = useRef(null);
  const closeGrid = () => { clearTimeout(leaveTimer.current); setGridOpen(false); setGridFocus(false); };
  useEffect(() => () => clearTimeout(leaveTimer.current), []);
  // A flyout grid is fixed beside its menu row (the list scrolls, so an absolute child would be clipped).
  const openGrid = (focus, flyout) => {
    if (flyout !== false && gridBtn.current) {
      const r = gridBtn.current.getBoundingClientRect();
      const w = 250; // grid width plus padding
      const rtl = getComputedStyle(gridBtn.current).direction === "rtl";
      const fitsRight = window.innerWidth - r.right >= Math.max(w + 4, 260);
      const fitsLeft = r.left >= w + 4;
      const right = rtl ? !fitsLeft && fitsRight : fitsRight || !fitsLeft;
      setFlyPos({ top: Math.max(8, Math.min(r.top, window.innerHeight - 290)), left: Math.max(8, right ? r.right + 2 : r.left - w - 2) });
    }
    setGridOpen(true); setGridFocus(focus);
  };

  const buttons = () => [...ref.current.querySelectorAll('button[role^="menuitem"]:not(:disabled)')];
  useEffect(() => {
    if (autoFocus && ref.current) {
      const first = buttons()[0];
      if (first) first.focus();
    }
  }, [autoFocus]);

  const onKeyDown = e => {
    const b = buttons();
    const i = b.indexOf(document.activeElement);
    if (e.key === "ArrowDown") { e.preventDefault(); (b[(i + 1) % b.length] || b[0]).focus(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); (b[(i - 1 + b.length) % b.length] || b[b.length - 1]).focus(); }
    else if (e.key === "Home") { e.preventDefault(); b[0] && b[0].focus(); }
    else if (e.key === "End") { e.preventDefault(); b[b.length - 1] && b[b.length - 1].focus(); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onClose(true); }
    else if (e.key === "Tab") onClose(false);
    else if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && onHorizontal) { e.preventDefault(); onHorizontal(e.key === "ArrowRight" ? 1 : -1); }
  };

  return (
    <ul ref={ref} role="menu" aria-label={label} className={styles.menuList} onKeyDown={onKeyDown}>
      {list.map((it, i) => {
        if (it.separator) return <li key={`s${i}`} role="separator" className={styles.menuSep} />;
        if (it.grid) {
          return (
            <li key={`g${i}`} role="none"
              onMouseEnter={() => clearTimeout(leaveTimer.current)}
              onMouseLeave={() => { clearTimeout(leaveTimer.current); leaveTimer.current = setTimeout(() => { if (!gridRef.current || !gridRef.current.contains(document.activeElement)) closeGrid(); }, 180); }}>
              <button ref={gridBtn} type="button" role="menuitem" aria-haspopup="grid" aria-expanded={gridOpen} className={styles.menuItem}
                onMouseDown={e => e.preventDefault()}
                onMouseEnter={() => openGrid(false, it.grid.flyout)}
                onKeyDown={e => { if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); e.stopPropagation(); openGrid(true, it.grid.flyout); } }}
                onClick={() => openGrid(true, it.grid.flyout)}>
                <span className={styles.menuIcon}>{it.icon ? <Icon name={it.icon} size={16} /> : null}</span>
                <span className={styles.menuLabel}>{it.label}</span>
                <span className={styles.menuShortcut} aria-hidden="true"><Icon name="chevron" size={14} /></span>
              </button>
              {gridOpen && (
                <TableGridPicker wrapRef={gridRef} autoFocus={gridFocus} flyStyle={it.grid.flyout !== false && flyPos ? { position: "fixed", ...flyPos } : null}
                  onPick={sel => { onClose(false); it.grid.onPick(sel); }}
                  onEscape={() => onClose(true)}
                  onExitUp={() => { setGridOpen(false); setGridFocus(false); if (gridBtn.current) gridBtn.current.focus(); }} />
              )}
            </li>
          );
        }
        const isCheck = it.checked !== undefined;
        const descId = it.description ? `${uid}-d${i}` : undefined;
        return (
          <li key={`${it.label}-${i}`} role="none">
            {descId && <span id={descId} className={styles.srOnly}>{it.description}</span>}
            <button type="button" role={isCheck ? "menuitemcheckbox" : "menuitem"} aria-checked={isCheck ? !!it.checked : undefined} disabled={it.disabled}
              title={it.description} aria-describedby={descId}
              className={styles.menuItem} onMouseDown={e => e.preventDefault()}
              onMouseEnter={() => { if (gridOpen) closeGrid(); }}
              onClick={() => { onClose(false); if (it.onSelect) it.onSelect(); }}>
              <span className={styles.menuIcon}>{isCheck ? (it.checked ? <Icon name="check" size={16} /> : null) : it.icon ? <Icon name={it.icon} size={16} /> : null}</span>
              <span className={styles.menuLabel} style={it.style}>{it.label}</span>
              {it.shortcut && <span className={styles.menuShortcut}>{shortcutLabel(it.shortcut)}</span>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Close on a click outside the wrapper element, and on Escape handled by the list. */
export function useOutside(ref, active, close) {
  useEffect(() => {
    if (!active) return undefined;
    const h = e => { if (ref.current && !ref.current.contains(e.target)) close(false); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [ref, active, close]);
}

/** menus: [{ id, label, items }] */
export function MenuBar({ menus, label }) {
  const [open, setOpen] = useState(null);
  const [focusFirst, setFocusFirst] = useState(false);
  const wrap = useRef(null);
  const titles = useRef({});

  const close = useCallback(returnFocus => {
    setOpen(prev => {
      if (returnFocus && prev && titles.current[prev]) titles.current[prev].focus();
      return null;
    });
    setFocusFirst(false);
  }, []);
  useOutside(wrap, open !== null, close);

  const move = (id, dir) => {
    const i = menus.findIndex(m => m.id === id);
    const next = menus[(i + dir + menus.length) % menus.length];
    setOpen(next.id);
    setFocusFirst(true);
    if (titles.current[next.id]) titles.current[next.id].focus();
  };

  return (
    <div ref={wrap} role="menubar" aria-label={label} className={styles.menubar}>
      {menus.map(m => (
        <div key={m.id} className={styles.menuWrap}>
          <button ref={el => { titles.current[m.id] = el; }} type="button" role="menuitem" aria-haspopup="menu" aria-expanded={open === m.id}
            className={`${styles.menuTitle} ${open === m.id ? styles.menuTitleOpen : ""}`}
            onMouseDown={e => e.preventDefault()}
            onClick={() => { setFocusFirst(false); setOpen(open === m.id ? null : m.id); }}
            onMouseEnter={() => { if (open !== null && open !== m.id) setOpen(m.id); }}
            onKeyDown={e => {
              if (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ") { e.preventDefault(); setOpen(m.id); setFocusFirst(true); }
              else if (e.key === "ArrowRight") { e.preventDefault(); move(m.id, 1); }
              else if (e.key === "ArrowLeft") { e.preventDefault(); move(m.id, -1); }
              else if (e.key === "Escape") close(false);
            }}>
            {m.label}
          </button>
          {open === m.id && (
            <div className={styles.menuPopup}>
              <MenuList items={m.items} label={m.label} onClose={close} autoFocus={focusFirst} onHorizontal={dir => move(m.id, dir)} />
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

/** A button that opens a menu below it (toolbar dropdowns, the Publish split button). `items` may be a function, read when the menu opens. */
export function DropdownButton({ items, ariaLabel, className, popupClassName, children, title, disabled, align = "start", openRef }) {
  const [open, setOpen] = useState(false);
  const [focusFirst, setFocusFirst] = useState(false);
  const wrap = useRef(null);
  const btn = useRef(null);
  const close = useCallback(returnFocus => {
    setOpen(false);
    setFocusFirst(false);
    if (returnFocus && btn.current) btn.current.focus();
  }, []);
  useOutside(wrap, open, close);
  // Lets a keyboard shortcut elsewhere open this menu with focus on its first item.
  useEffect(() => {
    if (!openRef) return undefined;
    openRef.current = () => { setOpen(true); setFocusFirst(true); };
    return () => { openRef.current = null; };
  }, [openRef]);

  return (
    <div ref={wrap} className={styles.menuWrap}>
      <button ref={btn} type="button" className={className} aria-label={ariaLabel} title={title || ariaLabel} aria-haspopup="menu" aria-expanded={open} disabled={disabled}
        onMouseDown={e => e.preventDefault()}
        onClick={() => { setFocusFirst(false); setOpen(o => !o); }}
        onKeyDown={e => { if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setFocusFirst(true); } else if (e.key === "Escape") close(false); }}>
        {children}
      </button>
      {open && (
        <div className={`${styles.menuPopup} ${align === "end" ? styles.menuPopupEnd : ""} ${popupClassName || ""}`}>
          <MenuList items={typeof items === "function" ? items() : items} label={ariaLabel} onClose={close} autoFocus={focusFirst} />
        </div>
      )}
    </div>
  );
}
