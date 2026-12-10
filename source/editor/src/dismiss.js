"use client";

/**
 * Shared layer stack for modals, drawers, and popovers.
 * Guarantees that pressing Escape closes only the topmost overlay,
 * and handles click-outside dismissal consistently.
 */
import { useEffect } from "react";

const stack = [];

// A layer may pass `accepts(event)`: when it returns false the layer is skipped for that keypress and the next layer below gets it
// (a floating panel that only reacts to Escape pressed in or next to it, while Escape anywhere else still reaches the layers beneath).
const guards = new Map();

export function pushDismiss(handler, accepts) {
  stack.push(handler);
  if (accepts) guards.set(handler, accepts);
  return () => {
    const idx = stack.lastIndexOf(handler);
    if (idx !== -1) stack.splice(idx, 1);
    if (stack.indexOf(handler) === -1) guards.delete(handler);
  };
}

export function topDismiss(e) {
  for (let i = stack.length - 1; i >= 0; i--) {
    const guard = guards.get(stack[i]);
    if (!guard || !e || guard(e)) return stack[i];
  }
  return null;
}

if (typeof window !== "undefined") {
  window.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape") {
        const top = topDismiss(e);
        if (top) {
          e.preventDefault();
          e.stopPropagation();
          top();
        }
      }
    },
    true
  );
}

export function useDismiss({ ref, onClose, escape = true, outside = true, ignore }) {
  useEffect(() => {
    const unreg = escape && onClose ? pushDismiss(onClose) : () => {};
    const onPointer = (e) => {
      if (!outside || !ref || !ref.current) return;
      if (ref.current.contains(e.target)) return;
      if (ignore && ignore.current && ignore.current.contains(e.target)) return;
      onClose(e);
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("touchstart", onPointer);
    return () => {
      unreg();
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("touchstart", onPointer);
    };
  }, [ref, onClose, escape, outside, ignore]);
}
