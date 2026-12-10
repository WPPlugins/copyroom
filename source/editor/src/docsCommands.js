"use client";

/**
 * Editor commands shared by the menu bar, the toolbar and the keyboard shortcuts, plus the
 * live format state (what is bold, which style, which alignment) they all read.
 */
import { useEditorState } from "@tiptap/react";
import { insertBlock, emptyTable, emptyColumns, embedFromUrl } from "./editorUtils";
import { gridToTable } from "./tableGrid";
import { cellAlignAt, setCellAlign, tableInfo, canMoveRow, canMoveColumn } from "./tableCommands";

function tableSignature(state) {
  const i = tableInfo(state);
  if (!i) return "";
  return [i.rows, i.cols, i.row, i.col, i.hasHeader, i.canMerge, i.canSplit, canMoveRow(i, -1), canMoveRow(i, 1), canMoveColumn(i, -1), canMoveColumn(i, 1), cellAlignAt(state)].join(",");
}

const LAYOUT = { type: "constrained" };

function formatSelector(e) {
  if (!e) return null;
  const heading = e.isActive("heading");
  return {
    style: heading ? `h${e.getAttributes("heading").level}` : "p",
    bold: e.isActive("bold"), italic: e.isActive("italic"), underline: e.isActive("underline"), strike: e.isActive("strike"),
    code: e.isActive("code"), sub: e.isActive("subscript"), sup: e.isActive("superscript"), link: e.isActive("link"),
    bullet: e.isActive("bulletList"), ordered: e.isActive("orderedList"), taskList: e.isActive("taskList"), quote: e.isActive("blockquote"),
    align: (e.isActive("table") ? cellAlignAt(e.state) : e.getAttributes(heading ? "heading" : "paragraph").textAlign) || "left",
    inTable: e.isActive("table"),
    // Changes whenever merge/split/move/header/alignment states change, so the Table menu is rebuilt.
    tableSig: e.isActive("table") ? tableSignature(e.state) : "",
    canUndo: e.can().undo(), canRedo: e.can().redo(),
    href: e.getAttributes("link").href || "",
    linkTarget: e.getAttributes("link").target || "",
    selectionEmpty: e.state.selection.empty,
  };
}

/** Live format state. Safe to call before the editor exists (returns null until it does). */
export function useFormatState(editor) {
  const live = useEditorState({ editor, selector: ({ editor: e }) => formatSelector(e) });
  // useEditorState only refreshes on transactions: a freshly created editor has none yet.
  return live || formatSelector(editor);
}

const chain = e => e.chain().focus();

/** The wpButtons row around a position (or the selection): { pos, attributes } or null. */
export function buttonsAt(e, at) {
  const $p = e.state.doc.resolve(at === undefined ? e.state.selection.from : at);
  for (let d = $p.depth; d > 0; d--) {
    if ($p.node(d).type.name === "wpButtons") return { pos: $p.before(d), attributes: $p.node(d).attrs.attributes || {} };
  }
  return null;
}

/** Set the row's layout.justifyContent ("left" removes it). Keeps every other layout key. */
export function setButtonsJustify(e, al, at) {
  const row = buttonsAt(e, at);
  if (!row) return false;
  const layout = { ...(row.attributes.layout || {}) };
  if (al === "left" || !al) delete layout.justifyContent;
  else { layout.type = layout.type || "flex"; layout.justifyContent = al; }
  const next = { ...row.attributes };
  if (Object.keys(layout).length) next.layout = layout; else delete next.layout;
  return e.chain().focus().command(({ tr }) => { tr.setNodeMarkup(row.pos, undefined, { ...tr.doc.nodeAt(row.pos).attrs, attributes: next }); return true; }).run();
}

// Lift every list level around the selection back to plain paragraphs (tiptap's clearNodes cannot do this in this schema).
const unlist = e => {
  for (let n = 0; n < 8; n++) {
    const task = e.isActive("taskList");
    if (!task && !e.isActive("bulletList") && !e.isActive("orderedList")) return;
    if (!e.commands.liftListItem(task ? "taskItem" : "listItem")) return;
  }
};

export const run = {
  undo: e => chain(e).undo().run(),
  redo: e => chain(e).redo().run(),
  bold: e => chain(e).toggleBold().run(),
  italic: e => chain(e).toggleItalic().run(),
  underline: e => chain(e).toggleUnderline().run(),
  strike: e => chain(e).toggleStrike().run(),
  code: e => chain(e).toggleCode().run(),
  sub: e => chain(e).toggleMark("subscript").run(),
  sup: e => chain(e).toggleMark("superscript").run(),
  bullets: e => chain(e).toggleBulletList().run(),
  numbers: e => chain(e).toggleOrderedList().run(),
  taskList: e => e.chain().focus().toggleTaskList().run(),
  quote: e => chain(e).toggleBlockquote().run(),
  // Inside a table, alignment belongs to the cell (the only place the saved table markup can keep it).
  align: (e, al) => {
    if (e.isActive("wpButton")) return setButtonsJustify(e, al === "left" ? undefined : al);
    return e.isActive("table") ? setCellAlign(e, al) : chain(e).setTextAlign(al === "left" ? null : al).run();
  },
  style: (e, s) => (s === "p" ? (unlist(e), chain(e).setParagraph().run()) : chain(e).setHeading({ level: Number(s.slice(1)) }).run()),
  clearFormatting: e => (unlist(e), chain(e).unsetAllMarks().setTextAlign(null).run()),
  selectAll: e => chain(e).selectAll().run(),
  separator: e => insertBlock(e, { type: "horizontalRule" }),
  // A shortcode as its own block (for example a form shortcode). Saved as a core/shortcode block.
  shortcode: (e, text) => insertBlock(e, { type: "wpRaw", attrs: { blockName: "core/shortcode", text: String(text) } }),
  // WordPress core blocks the editor already saves exactly (core/code, html, shortcode, preformatted, pullquote, details, spacer, more, nextpage).
  codeBlock: e => (e.isActive("paragraph") && e.state.selection.$from.parent.content.size > 0 && e.state.selection.empty
    ? chain(e).setNode("wpCode").run()   // like WordPress's "turn into code": the paragraph's text becomes the code
    : insertBlock(e, { type: "wpCode", attrs: { attributes: {} } })),
  html: e => insertBlock(e, { type: "wpRaw", attrs: { blockName: "core/html", text: "" } }),
  emptyShortcode: e => insertBlock(e, { type: "wpRaw", attrs: { blockName: "core/shortcode", text: "" } }),
  preformatted: e => insertBlock(e, { type: "wpPre", attrs: { blockName: "core/preformatted", attributes: {} } }),
  pullquote: e => insertBlock(e, { type: "wpPullquote", attrs: { attributes: {} } }),
  details: (e, summary) => insertBlock(e, { type: "wpDetails", attrs: { attributes: {} }, content: [{ type: "wpSummary", content: [{ type: "text", text: summary }] }, { type: "paragraph" }] }),
  spacer: e => insertBlock(e, { type: "wpSpacer", attrs: { attributes: { height: "100px" } } }),
  readMore: e => insertBlock(e, { type: "wpMore", attrs: { blockName: "core/more", attributes: {} } }),
  pageBreak: e => insertBlock(e, { type: "wpMore", attrs: { blockName: "core/nextpage", attributes: {} } }),
  table: (e, cols = 3, rows = 3) => { const g = gridToTable({ cols, rows }); return insertBlock(e, emptyTable(g.cols, g.bodyRows, g.header)); },
  columns: (e, n) => insertBlock(e, emptyColumns(n)),
  section: e => {
    // Wrap the current block in a section; fall back to inserting an empty one.
    if (!chain(e).wrapIn("wpGroup", { attributes: { layout: LAYOUT } }).run()) {
      insertBlock(e, { type: "wpGroup", attrs: { attributes: { layout: LAYOUT } }, content: [{ type: "paragraph" }] });
    }
  },
  button: (e, label) => insertBlock(e, {
    type: "wpButtons", attrs: { attributes: {} },
    content: [{ type: "wpButton", attrs: { attributes: {} }, content: [{ type: "text", text: label }] }],
  }),
  cover: (e, media, headline) => insertBlock(e, {
    type: "wpCover", attrs: { attributes: { url: media.url, id: media.id, dimRatio: 50, layout: LAYOUT } },
    content: [{ type: "heading", attrs: { level: 2, textAlign: "center" }, content: [{ type: "text", text: headline }] }],
  }),
  image: (e, media) => insertBlock(e, { type: "wpImage", attrs: { attributes: { id: media.id, url: media.url, alt: "", sizeSlug: media.size_slug, linkDestination: "none" } } }),
  video: (e, url) => {
    const attrs = embedFromUrl(url);
    if (!attrs) return false;
    insertBlock(e, { type: "wpEmbed", attrs: { attributes: attrs } });
    return true;
  },
  link: (e, input) => {
    const obj = input && typeof input === "object" ? input : { href: input };
    const v = String(obj.href || "").trim();
    if (!v) return chain(e).extendMarkRange("link").unsetLink().run();
    const url = /^(https?:|mailto:|tel:|#|\/)/i.test(v) ? v : `https://${v}`;
    const attrs = obj.target === "_blank" ? { href: url, target: "_blank", rel: obj.rel || "noopener noreferrer" } : { href: url };
    const text = typeof obj.text === "string" ? obj.text : "";
    const { from, to, empty } = e.state.selection;
    if (empty && e.isActive("link")) return chain(e).extendMarkRange("link").setLink(attrs).run();
    if (empty) {
      return chain(e).insertContent({ type: "text", text: text || url, marks: [{ type: "link", attrs }] }).focus().run();
    }
    const selected = e.state.doc.textBetween(from, to, " ");
    if (text && text !== selected) {
      return chain(e).insertContentAt({ from, to }, { type: "text", text, marks: [{ type: "link", attrs }] }).focus().run();
    }
    return chain(e).extendMarkRange("link").setLink(attrs).focus().run();
  },
  color: (e, choice) => (choice === null ? chain(e).unsetMark("inlineColor").run() : chain(e).setInlineColor(choice).run()),
};

/** Counts for the word count dialog. */
export function documentStats(editor) {
  const text = editor.getText({ blockSeparator: "\n" });
  const words = (text.match(/\S+/g) || []).length;
  const chars = text.replace(/\n/g, "").length;
  const charsNoSpaces = text.replace(/\s/g, "").length;
  let paragraphs = 0;
  editor.state.doc.descendants(n => { if (n.type.name === "paragraph" && n.content.size) paragraphs++; return true; });
  return { words, chars, charsNoSpaces, paragraphs };
}

/** Headings for the outline panel: [{ level, text, pos }]. */
export function documentOutline(doc) {
  const out = [];
  doc.descendants((n, pos) => {
    if (n.type.name === "heading" && n.textContent.trim()) out.push({ level: n.attrs.level, text: n.textContent.trim(), pos });
    return true;
  });
  return out;
}
