/**
 * Lets node views (created once, outside React state) reach writing help: EditorScreen calls
 * setBridge() with suggestAlt (a function, or null when help is off) and altReason. Node views do
 * not re-render when EditorScreen does, so they subscribe with useBridge() instead of reading the
 * storage during render.
 */
import { useCallback, useSyncExternalStore } from 'react';
import { Extension } from '@tiptap/core';

export const WritingAssistBridge = Extension.create({
  name: 'writingAssistBridge',
  addStorage() {
    return { suggestAlt: null, altReason: '', validate: null, profile: null, version: 0, listeners: new Set() };
  },
});

export function bridgeOf(editor) {
  return (editor && editor.storage && editor.storage.writingAssistBridge) || null;
}

/** Updates the bridge and re-renders subscribed node views, only when something changed. */
export function setBridge(editor, { suggestAlt, altReason, validate = null, profile = null }) {
  const b = bridgeOf(editor);
  if (!b) return;
  b.validate = validate; // read on demand by the "Edit as HTML" check, never rendered
  b.profile = profile;
  const reason = altReason || '';
  if (!!b.suggestAlt === !!suggestAlt && b.altReason === reason) {
    b.suggestAlt = suggestAlt; // same state, newer closure: no re-render needed
    return;
  }
  b.suggestAlt = suggestAlt;
  b.altReason = reason;
  b.version += 1;
  b.listeners.forEach(fn => fn());
}

/** The bridge, re-rendering the caller whenever setBridge changes it. */
export function useBridge(editor) {
  const b = bridgeOf(editor);
  const subscribe = useCallback(fn => {
    if (!b) return () => {};
    b.listeners.add(fn);
    return () => b.listeners.delete(fn);
  }, [b]);
  useSyncExternalStore(
    subscribe,
    () => (b ? b.version : 0),
    () => 0
  );
  return b;
}
