"use client";

/**
 * True Zen Focus Mode for solo writers:
 * - Typewriter scrolling: keeps the active cursor line vertically centered.
 * - Paragraph dimming: dims non-active blocks to keep focus on the current thought.
 * - Minimalist floating stats pill (words, reading time).
 */
import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

export const zenPluginKey = new PluginKey("zenFocusMode");

export const ZenFocus = Extension.create({
  name: "zenFocus",

  addOptions() {
    return {
      active: false,
      scrollContainer: null,
    };
  },

  addStorage() {
    return {
      active: false,
      scrollContainer: null,
    };
  },

  addCommands() {
    return {
      setZen: (active, scrollContainer = null) => ({ editor }) => {
        if (!editor.storage.zenFocus) editor.storage.zenFocus = {};
        editor.storage.zenFocus.active = !!active;
        if (scrollContainer) editor.storage.zenFocus.scrollContainer = scrollContainer;
        editor.view.dispatch(editor.state.tr);
        return true;
      },
      toggleZen: (scrollContainer = null) => ({ editor }) => {
        if (!editor.storage.zenFocus) editor.storage.zenFocus = {};
        const cur = !editor.storage.zenFocus.active;
        editor.storage.zenFocus.active = cur;
        if (scrollContainer) editor.storage.zenFocus.scrollContainer = scrollContainer;
        editor.view.dispatch(editor.state.tr);
        return cur;
      },
    };
  },

  addProseMirrorPlugins() {
    const extension = this;
    const options = this.options;

    return [
      new Plugin({
        key: zenPluginKey,
        props: {
          decorations(state) {
            const isZen = extension.editor?.storage?.zenFocus?.active ?? options.active;
            if (!isZen) return DecorationSet.empty;
            const { doc, selection } = state;
            const { $from } = selection;
            const currentBlockPos = $from.before(1); // top-level block position

            const decos = [];
            doc.forEach((node, offset) => {
              // Dim all top-level blocks that do not contain the cursor
              if (offset !== currentBlockPos) {
                decos.push(
                  Decoration.node(offset, offset + node.nodeSize, {
                    class: "ce-zen-dimmed",
                  })
                );
              }
            });
            return DecorationSet.create(doc, decos);
          },
        },

        view() {
          return {
            update(view, prevState) {
              const isZen = extension.editor?.storage?.zenFocus?.active ?? options.active;
              if (!isZen) return;
              if (view.state.selection.eq(prevState.selection)) return;

              // Typewriter scroll: keep cursor line at ~45% of viewport
              try {
                const { from } = view.state.selection;
                const coords = view.coordsAtPos(from);
                if (!coords) return;

                const targetY = window.innerHeight * 0.45;
                const diff = coords.top - targetY;
                if (Math.abs(diff) > 20) {
                  const container = extension.editor?.storage?.zenFocus?.scrollContainer || options.scrollContainer || window;
                  if (container === window) {
                    window.scrollBy({ top: diff, behavior: "smooth" });
                  } else if (container && container.scrollBy) {
                    container.scrollBy({ top: diff, behavior: "smooth" });
                  }
                }
              } catch (e) {
                // Ignore scrolling measurement errors
              }
            },
          };
        },
      }),
    ];
  },
});

export function readingTime(words) {
  const n = Math.max(0, Number(words) || 0);
  if (n === 0) return 0;
  return Math.max(1, Math.round(n / 250));
}
