/**
 * The menu bar definition (File, Edit, View, Insert, Format, Tools, Help) as plain data, built
 * from the current editor state and a set of handlers. Kept free of React so it can be tested.
 *
 * @param {object} c context:
 *   t, editor, f (format state), readOnly, post, primary { action, label }, canPublish, busy,
 *   canUpload, showOutline, showDetails, showRuler, rulerUnit, zoom, draftLike
 *   on: { save(action), back(), find(), outline(), details(), zoom(n), image(), cover(), link(),
 *         video(), wordCount(), shortcuts(), history(), viewSite() }
 *   brandSupport (optional, Pro plugin white-label): { label, url, video_url }; adds a Help item when on.support is set
 *   ai (optional, writing help; omitted when it is off for this client):
 *     { run(action, tone), reason: '' | why the text actions are disabled,
 *       seo(field) | null (no SEO plugin), seoReason: '' | why the SEO suggestions are disabled }
 */
import { run } from "./docsCommands";
import { aiTextItems } from "./ai/actions";
import { tableMenuItems } from "./tableMenu";
import { FREE } from "./edition";

export const SHORTCUTS = [
  ["editor.actions.saveDraft", "Mod+S"],
  ["editor.toolbar.undo", "Mod+Z"],
  ["editor.toolbar.redo", "Mod+Shift+Z"],
  ["editor.toolbar.find", "Mod+F"],
  ["editor.menu.findReplace", "Mod+Shift+H"],
  ["editor.toolbar.bold", "Mod+B"],
  ["editor.toolbar.italic", "Mod+I"],
  ["editor.toolbar.underline", "Mod+U"],
  ["editor.toolbar.strike", "Mod+Shift+S"],
  ["editor.toolbar.link", "Mod+K"],
  ["editor.toolbar.bulletList", "Mod+Shift+8"],
  ["editor.toolbar.orderedList", "Mod+Shift+7"],
  ["editor.toolbar.taskList", "Mod+Shift+9"],
  ["editor.toolbar.quote", "Mod+Shift+B"],
  ["editor.toolbar.align_left", "Mod+Shift+L"],
  ["editor.toolbar.align_center", "Mod+Shift+E"],
  ["editor.toolbar.align_right", "Mod+Shift+R"],
  ["editor.toolbar.align_justify", "Mod+Shift+J"],
  ["editor.menu.heading1to6", "Mod+Alt+1-6"],
  ["editor.menu.clearFormatting", "Mod+\\"],
  ["editor.preview.button", "Mod+Shift+P"],
  ["editor.menu.compact", "Mod+Shift+F"],
  ["editor.menu.zenMode", "Mod+Alt+F"],
  ["editor.menu.wordCount", "Mod+Shift+C"],
  ["editor.menu.shortcuts", "Mod+/"],
  ["editor.ai.button", "Mod+Alt+J"],
];

export function buildMenus(c) {
  const { t, editor, f, readOnly, post, primary, canPublish, busy, canUpload, showOutline, showDetails, showRuler, rulerUnit, zoom, compact, zen = false, draftLike, on = {}, ai, rtl, pro = null, brandSupport = null } = c;
  const status = (post && post.status) || "draft";
  const live = status === "publish" || status === "future";

  const file = [
    { label: t("editor.actions.saveDraft"), shortcut: "Mod+S", hidden: readOnly || !draftLike, disabled: busy, onSelect: () => on.save("draft") },
    { label: primary.label, hidden: readOnly, disabled: busy || !!primary.disabled, onSelect: () => on.save(primary.action) },
    { label: t("editor.actions.switchToDraft"), hidden: readOnly || !(canPublish && live), disabled: busy, onSelect: () => on.save("draft") },
    { separator: true },
    { label: t("editor.preview.button"), icon: "eye", shortcut: "Mod+Shift+P", hidden: readOnly, disabled: busy, onSelect: on.preview },
    { label: t("editor.menu.importDoc"), icon: "upload", hidden: readOnly || !on.importDoc, disabled: busy, onSelect: on.importDoc },
    { label: t("editor.menu.versionHistory"), icon: "history", hidden: FREE || !(post && post.id), onSelect: on.history },
    { label: t("editor.settings.viewLive"), icon: "eye", hidden: !(post && post.link && status === "publish"), onSelect: on.viewSite },
    { separator: true },
    { label: t("editor.backToList"), icon: "doc", onSelect: on.back },
  ];

  const edit = [
    { label: t("editor.toolbar.undo"), shortcut: "Mod+Z", disabled: !f.canUndo, onSelect: () => run.undo(editor) },
    { label: t("editor.toolbar.redo"), shortcut: "Mod+Shift+Z", disabled: !f.canRedo, onSelect: () => run.redo(editor) },
    { separator: true },
    { label: t("editor.menu.selectAll"), shortcut: "Mod+A", onSelect: () => run.selectAll(editor) },
    { separator: true },
    { label: t("editor.menu.findReplace"), shortcut: "Mod+Shift+H", icon: "search", onSelect: on.find },
  ];

  const view = [
    { label: t("editor.menu.showOutline"), checked: !!showOutline, onSelect: on.outline },
    { label: t("editor.menu.showDetails"), checked: !!showDetails, onSelect: on.details },
    { label: t("editor.menu.showRuler"), checked: !!showRuler, hidden: readOnly, onSelect: on.ruler },
    { label: t("editor.menu.rulerInches"), checked: rulerUnit === "in", hidden: readOnly || !showRuler, onSelect: () => on.rulerUnit("in") },
    { label: t("editor.menu.rulerCm"), checked: rulerUnit === "cm", hidden: readOnly || !showRuler, onSelect: () => on.rulerUnit("cm") },
    { label: t("editor.menu.compact"), checked: !!compact, shortcut: "Mod+Shift+F", onSelect: on.compact },
    { label: t("editor.menu.zenMode"), checked: !!zen, shortcut: "Mod+Alt+F", onSelect: () => on.zen && on.zen() },
    ...(pro && !readOnly ? pro.viewItems : []),
    { separator: true },
    { label: t("editor.menu.zoomFit"), checked: zoom === 0, onSelect: () => on.zoom(0) },
    ...[75, 100, 125].map(z => ({ label: t("editor.menu.zoomTo", { value: z }), checked: zoom === z, onSelect: () => on.zoom(z) })),
  ];

  const insert = [
    { label: t("editor.toolbar.image"), icon: "image", hidden: !canUpload, onSelect: on.image },
    { label: t("editor.toolbar.table"), icon: "table", grid: { flyout: true, onPick: sel => run.table(editor, sel.cols, sel.rows) } },
    { label: t("editor.toolbar.columns2"), icon: "columns", onSelect: () => run.columns(editor, 2) },
    { label: t("editor.toolbar.columns3"), icon: "columns", onSelect: () => run.columns(editor, 3) },
    { separator: true },
    { label: t("editor.toolbar.section"), icon: "section", onSelect: () => { run.section(editor); on.details(true); } },
    { label: t("editor.toolbar.cover"), icon: "cover", hidden: !canUpload, onSelect: on.cover },
    { label: t("editor.toolbar.button"), icon: "button", onSelect: () => { run.button(editor, t("editor.blocks.buttonDefault")); on.details(true); } },
    { label: t("editor.toolbar.video"), icon: "video", onSelect: on.video },
    { separator: true },
    { label: t("editor.toolbar.separator"), icon: "line", onSelect: () => run.separator(editor) },
    { label: t("editor.toolbar.quote"), icon: "quote", shortcut: "Mod+Shift+B", onSelect: () => run.quote(editor) },
    { label: t("editor.toolbar.link"), icon: "link", shortcut: "Mod+K", onSelect: on.link },
    { separator: true },
    // WordPress core blocks for code and markup, and page structure
    { label: t("editor.toolbar.codeBlock"), icon: "codeBlock", onSelect: () => run.codeBlock(editor) },
    { label: t("editor.toolbar.htmlBlock"), icon: "html", onSelect: () => run.html(editor) },
    { label: t("editor.toolbar.shortcodeBlock"), icon: "shortcode", onSelect: () => run.emptyShortcode(editor) },
    { label: t("editor.toolbar.preformatted"), icon: "pre", onSelect: () => run.preformatted(editor) },
    { label: t("editor.toolbar.pullquote"), icon: "pullquote", onSelect: () => run.pullquote(editor) },
    { label: t("editor.toolbar.details"), icon: "details", onSelect: () => run.details(editor, t("editor.blocks.detailsDefault")) },
    { separator: true },
    { label: t("editor.toolbar.spacer"), icon: "spacer", onSelect: () => run.spacer(editor) },
    ...(pro ? pro.insertItems : []),
  ];

  const format = [
    { label: t("editor.toolbar.bold"), shortcut: "Mod+B", checked: f.bold, onSelect: () => run.bold(editor) },
    { label: t("editor.toolbar.italic"), shortcut: "Mod+I", checked: f.italic, onSelect: () => run.italic(editor) },
    { label: t("editor.toolbar.underline"), shortcut: "Mod+U", checked: f.underline, onSelect: () => run.underline(editor) },
    { label: t("editor.toolbar.strike"), shortcut: "Mod+Shift+S", checked: f.strike, onSelect: () => run.strike(editor) },
    { label: t("editor.toolbar.code"), checked: f.code, onSelect: () => run.code(editor) },
    { label: t("editor.toolbar.superscript"), checked: f.sup, onSelect: () => run.sup(editor) },
    { label: t("editor.toolbar.subscript"), checked: f.sub, onSelect: () => run.sub(editor) },
    { separator: true },
    { label: t("editor.toolbar.paragraph"), checked: f.style === "p", onSelect: () => run.style(editor, "p") },
    ...[1, 2, 3].map(l => ({ label: t("editor.toolbar.heading", { level: l }), shortcut: `Mod+Alt+${l}`, checked: f.style === `h${l}`, onSelect: () => run.style(editor, `h${l}`) })),
    { separator: true },
    ...["left", "center", "right", "justify"].map(al => ({
      label: t(`editor.toolbar.align_${al}`), icon: { left: "alignLeft", center: "alignCenter", right: "alignRight", justify: "alignJustify" }[al],
      shortcut: { left: "Mod+Shift+L", center: "Mod+Shift+E", right: "Mod+Shift+R", justify: "Mod+Shift+J" }[al], onSelect: () => run.align(editor, al),
    })),
    { separator: true },
    { label: t("editor.toolbar.bulletList"), shortcut: "Mod+Shift+8", checked: f.bullet, onSelect: () => run.bullets(editor) },
    { label: t("editor.toolbar.orderedList"), shortcut: "Mod+Shift+7", checked: f.ordered, onSelect: () => run.numbers(editor) },
    { label: t("editor.toolbar.taskList"), icon: "taskList", shortcut: "Mod+Shift+9", checked: f.taskList, onSelect: () => run.taskList(editor) },
    { separator: true },
    { label: t("editor.menu.clearFormatting"), icon: "clear", shortcut: "Mod+\\", onSelect: () => run.clearFormatting(editor) },
    ...(pro ? pro.formatItems : []),
  ];

  const tools = [
    { label: t("editor.menu.wordCount"), shortcut: "Mod+Shift+C", onSelect: on.wordCount },
    { label: t("editor.menu.findReplace"), shortcut: "Mod+Shift+H", icon: "search", onSelect: on.find },
    ...(ai ? [
      { separator: true },
      ...aiTextItems(t, ai),
      { separator: true },
      { label: t("editor.ai.actions.seoTitle"), icon: "sparkle", hidden: !ai.seo, disabled: !!ai.seoReason, description: ai.seoReason || undefined, onSelect: () => ai.seo("title") },
      { label: t("editor.ai.actions.seoDescription"), icon: "sparkle", hidden: !ai.seo, disabled: !!ai.seoReason, description: ai.seoReason || undefined, onSelect: () => ai.seo("description") },
    ] : []),
  ];

  const help = [
    { label: t("editor.menu.shortcuts"), icon: "keyboard", shortcut: "Mod+/", onSelect: on.shortcuts },
    // Agency support (Pro plugin white-label only): absent without it, so the free plugin has no such item.
    ...(brandSupport && on.support ? [{ label: brandSupport.label || t("editor.pro.support.menuItem"), icon: "help", onSelect: on.support }] : []),
  ];

  const all = [
    { id: "file", label: t("editor.menu.file"), items: file },
    { id: "edit", label: t("editor.menu.edit"), items: edit },
    { id: "view", label: t("editor.menu.view"), items: view },
    { id: "insert", label: t("editor.menu.insert"), items: insert },
    { id: "format", label: t("editor.menu.format"), items: format },
    { id: "table", label: t("editor.menu.table"), items: tableMenuItems({ t, editor, rtl: !!rtl, onProperties: f.inTable ? on.tableProps : undefined }) },
    { id: "tools", label: t("editor.menu.tools"), items: tools },
    { id: "help", label: t("editor.menu.help"), items: help },
  ];
  // A read-only post can still be viewed, navigated and searched; nothing that edits is offered.
  return readOnly ? all.filter(m => ["file", "view", "help"].includes(m.id)) : all;
}
