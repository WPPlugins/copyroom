/**
 * Getting out of objects. Some blocks hold the caret in a way ProseMirror's defaults cannot leave: a button's label, a code block, a quote
 * or list at the very end of the page have no line after them, so the arrow keys, Enter and the mouse all stay inside. A writer must always
 * be able to keep typing after an object:
 *
 *  - ArrowDown / ArrowRight at the end of the last block of the page: a new empty line below it.
 *  - Enter in a button: leaves the buttons row for a new line below it (more buttons come from the Details panel).
 *  - Enter on a third empty line at the end of a code or preformatted block: leaves it (the two newlines are removed).
 *  - Ctrl/Cmd + Enter anywhere: a new line below the whole block the caret is in.
 *  - A click on the blank page area below the last block: the caret goes to a new line below it.
 *
 * The empty line is not saved: saving drops empty paragraphs at the very end (convert.js docToBlocks).
 */
import { Extension } from '@tiptap/core';
import { Plugin, PluginKey, Selection, TextSelection } from '@tiptap/pm/state';

const isEmptyPara = n => !!n && n.type.name === 'paragraph' && n.content.size === 0;

/** An empty paragraph at `pos` (a position between blocks), with the caret in it. */
function paragraphAt(editor, pos) {
  const { state, view } = editor;
  const tr = state.tr.insert(pos, state.schema.nodes.paragraph.create());
  tr.setSelection(TextSelection.create(tr.doc, pos + 1)).scrollIntoView();
  view.dispatch(tr);
  view.focus();
  return true;
}

/** Caret to a new line below the last block of the page (or into the empty line already there). */
export function continueBelow(editor) {
  if (!editor || !editor.isEditable) return false;
  const { doc } = editor.state;
  const last = doc.lastChild;
  if (isEmptyPara(last)) {
    editor.chain().focus().setTextSelection(doc.content.size - 1).run();
    return true;
  }
  return paragraphAt(editor, doc.content.size);
}

/**
 * Leave a block's own field (an image caption, a shortcode box...) for the page: the caret goes to the first text after the block, or to a
 * new empty line when nothing follows. Climbs out of containers that cannot hold a paragraph (a gallery).
 */
export function leaveNode(editor, getPos) {
  const pos = typeof getPos === 'function' ? getPos() : null;
  if (typeof pos !== 'number') { editor.view.focus(); return false; }
  const { state } = editor;
  const node = state.doc.nodeAt(pos);
  if (!node) { editor.view.focus(); return false; }
  let end = pos + node.nodeSize;
  const next = Selection.findFrom(state.doc.resolve(end), 1, true);
  if (next) {
    editor.view.focus();
    editor.view.dispatch(state.tr.setSelection(next).scrollIntoView());
    return true;
  }
  // Nothing to land in: a new line after the nearest block that accepts one.
  let $e = state.doc.resolve(end);
  while ($e.depth > 0 && !$e.parent.canReplaceWith($e.index(), $e.index(), state.schema.nodes.paragraph)) {
    end = $e.after();
    $e = state.doc.resolve(end);
  }
  return paragraphAt(editor, end);
}

/** onKeyDown for a field inside an object: Escape (or Enter in a one-line field, Ctrl/Cmd+Enter in a box) goes back to the page. */
export function fieldKeyDown(editor, getPos, { multiline = false } = {}) {
  return e => {
    const leave = e.key === 'Escape' || (e.key === 'Enter' && (!multiline || e.ctrlKey || e.metaKey));
    if (!leave) return;
    e.preventDefault();
    e.stopPropagation();
    e.target.blur();   // saves the field (its onBlur)
    leaveNode(editor, getPos);
  };
}

/** Only when nothing follows the caret anywhere in the document: otherwise the browser's own arrow movement works. */
function atVeryEnd(state) {
  const $f = state.selection.$from;
  return !Selection.findFrom(state.doc.resolve($f.after()), 1, true);
}

function arrowExit(editor, dir) {
  const { state, view } = editor;
  const { selection } = state;
  if (!selection.empty || !selection.$from.parent.isTextblock || !editor.isEditable) return false;
  const $f = selection.$from;
  if ($f.depth < 1 || $f.node(1).type.name === 'paragraph' && $f.depth === 1) return false;   // a plain last paragraph has nothing to leave
  if ($f.index(0) !== state.doc.childCount - 1) return false;
  if (!view.endOfTextblock(dir)) return false;
  if (!atVeryEnd(state)) return false;
  return paragraphAt(editor, $f.after(1));
}

function enterInButton(editor) {
  const { state } = editor;
  const $f = state.selection.$from;
  if ($f.parent.type.name !== 'wpButton' || !editor.isEditable) return false;
  for (let d = $f.depth; d >= 1; d--) {
    if ($f.node(d).type.name === 'wpButtons') return paragraphAt(editor, $f.after(d));
  }
  return false;
}

function enterInCode(editor) {
  const { state, view } = editor;
  const { selection } = state;
  const $f = selection.$from;
  const name = $f.parent.type.name;
  if (!selection.empty || (name !== 'wpCode' && name !== 'wpPre') || !editor.isEditable) return false;
  if ($f.parentOffset !== $f.parent.content.size || !/\n\n$/.test($f.parent.textContent)) return false;
  const end = $f.pos;
  const after = $f.after();
  view.dispatch(state.tr.delete(end - 2, end));
  return paragraphAt(editor, after - 2);
}

function exitWholeBlock(editor) {
  const { state } = editor;
  const $f = state.selection.$from;
  if ($f.depth < 1 || !editor.isEditable) return false;
  return paragraphAt(editor, $f.after(1));
}

function inFirstCell(state) {
  const $f = state.selection.$from;
  for (let d = $f.depth; d >= 2; d--) {
    const n = $f.node(d).type.name;
    if (n === 'tableCell' || n === 'tableHeader') return $f.index(d - 1) === 0 && $f.index(d - 2) === 0;
  }
  return false;
}

const INDENT_STEP = 40;   // px, the same unit the ruler writes

/** Tab never carries the writer out of the page: lists and tables keep their own Tab; elsewhere it indents (Shift+Tab outdents). */
function tabInText(editor, dir) {
  if (!editor.isEditable) return false;
  if (editor.isActive('listItem')) return false;
  if (editor.isActive('table')) {
    // The table's own Tab walks the cells (and adds a row at the end). Shift+Tab in the very first cell has nowhere to go: stay in the page.
    if (dir < 0 && inFirstCell(editor.state)) return true;
    return false;
  }
  const { state } = editor;
  const $f = state.selection.$from;
  const name = $f.parent.type.name;
  if (name === 'wpCode' || name === 'wpPre') {
    if (dir > 0) editor.commands.insertContent('\t');
    return true;
  }
  if (name === 'paragraph' || name === 'heading') {
    const cur = parseFloat($f.parent.attrs.indentLeft) || 0;
    const next = Math.max(0, cur + dir * INDENT_STEP);
    editor.commands.setIndent({ left: next ? `${next}px` : null, right: $f.parent.attrs.indentRight || null });
    return true;
  }
  return true;   // buttons, summaries, captions: stay in the page
}

export const ExitBlocks = Extension.create({
  name: 'exitBlocks',
  priority: 1000,
  addKeyboardShortcuts() {
    return {
      ArrowDown: ({ editor }) => arrowExit(editor, 'down'),
      ArrowRight: ({ editor }) => arrowExit(editor, 'right'),
      Enter: ({ editor }) => enterInButton(editor) || enterInCode(editor),
      'Mod-Enter': ({ editor }) => exitWholeBlock(editor),
      Tab: ({ editor }) => tabInText(editor, 1),
      'Shift-Tab': ({ editor }) => tabInText(editor, -1),
    };
  },
  addProseMirrorPlugins() {
    const editor = this.editor;
    return [new Plugin({
      key: new PluginKey('exitBlocksClick'),
      props: {
        handleDOMEvents: {
          // A click on the page itself (not on a block) below the last block: carry on writing there.
          mousedown: (view, event) => {
            if (event.target !== view.dom || event.button !== 0 || !editor.isEditable) return false;
            const lastDom = view.dom.lastElementChild;
            if (!lastDom || event.clientY <= lastDom.getBoundingClientRect().bottom) return false;
            if (view.state.doc.lastChild && view.state.doc.lastChild.type.name === 'paragraph') return false;   // the browser puts the caret in it already
            event.preventDefault();
            return continueBelow(editor);
          },
        },
      },
    })];
  },
});
