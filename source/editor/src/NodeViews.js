"use client";

/**
 * React node views: the image block (caption, alt text, alignment, link) and the locked
 * (opaque) block. Both are atoms; the editor never edits their markup directly.
 */
import { useEffect, useRef, useState } from "react";
import { NodeViewWrapper, NodeViewContent, ReactNodeViewRenderer } from "@tiptap/react";
import DOMPurify from "dompurify";
import { useI18n } from "../lib/i18n";
import Icon from "./Icons";
import { textToRich, richToText, embedPreviewUrl, embedFromUrl } from "./editorUtils";
import { useBridge } from "./ai/WritingAssistContext";
import { imageContext } from "./ai/selection";
import { altHasNoClues } from "./ai/actions";
import { fieldKeyDown } from "./exitBlocks";
import { blockTitle, isTemplateBlock, visibleHtml, whyKey } from "./opaqueInfo";
import { loadContent } from "./convert";
import { spacerHeight } from "./blocks/registry";
import { parseBlocks } from "./blocks/grammar";
import { proNodeViews } from "./pro/ProViews";
import styles from "./ContentEditor.module.css";

const ALIGN_BUTTONS = [
  { v: "left", icon: "alignLeft" },
  { v: "center", icon: "alignCenter" },
  { v: "right", icon: "alignRight" },
  { v: "wide", text: "W" },
  { v: "full", text: "F" },
];
const PRESETS = ["25%", "50%", "75%", "100%"];
const MIN_WIDTH = 48;

/** Handles: corners keep the aspect ratio like the sides do (height is always automatic). */
const HANDLES = [
  { id: "nw", dir: -1 }, { id: "w", dir: -1 }, { id: "sw", dir: -1 },
  { id: "ne", dir: 1 }, { id: "e", dir: 1 }, { id: "se", dir: 1 },
];

function ImageView({ node, updateAttributes, deleteNode, selected, editor, getPos }) {
  const { t } = useI18n();
  const a = node.attrs.attributes || {};
  const editable = editor.isEditable;
  const imgRef = useRef(null);
  const boxRef = useRef(null);
  const drag = useRef(null);
  const [liveWidth, setLiveWidth] = useState(null); // px shown while dragging
  const [measured, setMeasured] = useState(null); // rendered width in px (follows any resize)
  useEffect(() => {
    const el = imgRef.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(() => setMeasured(el.offsetWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, [a.url]);

  const set = patch => {
    const next = { ...a, ...patch };
    for (const k of Object.keys(next)) if (next[k] === undefined) delete next[k];
    updateAttributes({ attributes: next });
  };
  const setLink = href => {
    const v = href.trim();
    if (!v) {
      const { href: _h, linkTarget: _t, rel: _r, ...rest } = a;
      updateAttributes({ attributes: { ...rest, linkDestination: "none" } });
    } else {
      set({ href: /^(https?:|mailto:|tel:|#|\/)/i.test(v) ? v : `https://${v}`, linkDestination: "custom" });
    }
  };

  // Width limits: not wider than the column the image sits in.
  const maxWidth = () => {
    const holder = boxRef.current && boxRef.current.closest("[data-node-view-wrapper]");
    const parent = holder && holder.parentElement;
    return Math.max(MIN_WIDTH, parent ? parent.clientWidth : 800);
  };
  const scale = () => {
    const el = imgRef.current;
    return el && el.offsetWidth ? el.getBoundingClientRect().width / el.offsetWidth : 1; // page zoom
  };
  const setWidth = w => set({ width: `${Math.round(Math.min(maxWidth(), Math.max(MIN_WIDTH, w)))}px`, height: undefined, aspectRatio: undefined, scale: undefined });

  const startDrag = (e, dir) => {
    if (!imgRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, w: imgRef.current.offsetWidth, dir, k: scale(), max: maxWidth() };
  };
  const moveDrag = e => {
    const d = drag.current;
    if (!d) return;
    const w = Math.min(d.max, Math.max(MIN_WIDTH, d.w + (d.dir * (e.clientX - d.x)) / d.k));
    setLiveWidth(Math.round(w));
    // Resize the image directly while dragging; the attribute is written once on release.
    if (imgRef.current) imgRef.current.style.width = `${Math.round(w)}px`;
  };
  const endDrag = e => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    if (e.currentTarget.hasPointerCapture && e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    const w = imgRef.current ? imgRef.current.offsetWidth : null;
    setLiveWidth(null);
    if (w) setWidth(w);
  };
  const keyResize = (e, dir) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const step = e.shiftKey ? 1 : 10;
    const current = imgRef.current ? imgRef.current.offsetWidth : 0;
    setWidth(current + (e.key === "ArrowRight" ? step : -step) * dir);
  };

  const shownWidth = liveWidth !== null ? liveWidth : measured;
  // A percentage (the 25/50/75/100% presets) is a share of the text area: it goes on the frame so the selection frame and handles hug the image. While dragging, the live pixel width takes over.
  const pctWidth = typeof a.width === "string" && a.width.endsWith("%");
  return (
    <NodeViewWrapper className={`${styles.imageBlock} ${selected ? styles.selected : ""}`} data-align={a.align || ""}>
      {editable && selected && (
        <div className={styles.imageBar} contentEditable={false} role="toolbar" aria-label={t("editor.image.toolbar")}>
          {ALIGN_BUTTONS.map(b => (
            <button key={b.v} type="button" className={`${styles.tb} ${a.align === b.v ? styles.tbActive : ""}`} aria-pressed={a.align === b.v} title={t(`editor.image.align_${b.v}`)} aria-label={t(`editor.image.align_${b.v}`)}
              onMouseDown={e => e.preventDefault()} onClick={() => set({ align: a.align === b.v ? undefined : b.v })}>
              {b.icon ? <Icon name={b.icon} size={16} /> : <span className={styles.tbText}>{b.text}</span>}
            </button>
          ))}
          <span className={styles.tbSep} aria-hidden="true" />
          {PRESETS.map(p => (
            <button key={p} type="button" className={`${styles.tb} ${a.width === p ? styles.tbActive : ""} ${styles.tbText}`} aria-pressed={a.width === p} aria-label={t("editor.image.sizePercent", { value: p })}
              onMouseDown={e => e.preventDefault()} onClick={() => set({ width: p, height: undefined, aspectRatio: undefined, scale: undefined })}>{p}</button>
          ))}
          <button type="button" className={`${styles.tb} ${!a.width ? styles.tbActive : ""} ${styles.tbText}`} aria-pressed={!a.width} onMouseDown={e => e.preventDefault()}
            onClick={() => set({ width: undefined, height: undefined, aspectRatio: undefined, scale: undefined })}>{t("editor.image.sizeOriginal")}</button>
          <span className={styles.tbSep} aria-hidden="true" />
          <label className={styles.widthField}>
            <span className={styles.srOnly}>{t("editor.image.width")}</span>
            <input type="number" min={MIN_WIDTH} step="1" value={shownWidth || ""} aria-label={t("editor.image.width")}
              onChange={e => { const v = Number(e.target.value); if (v >= MIN_WIDTH) setWidth(v); }} onKeyDown={fieldKeyDown(editor, getPos)} />
            <span aria-hidden="true">px</span>
          </label>
        </div>
      )}
      <figure className={styles.imageFigure}>
        {a.url ? (
          <div ref={boxRef} className={styles.imageBox} data-drag-handle style={pctWidth && liveWidth === null ? { width: a.width } : undefined}>
            <img ref={imgRef} src={a.url} alt={a.alt || ""} style={liveWidth !== null ? { width: `${liveWidth}px` } : a.width ? { width: pctWidth ? "100%" : a.width } : undefined} draggable={false} />
            {editable && selected && HANDLES.map(h => (
              <button key={h.id} type="button" className={`${styles.handle} ${styles[`handle_${h.id}`]}`} contentEditable={false} tabIndex={0}
                aria-label={t("editor.image.resizeHandle", { side: t(`editor.image.handle_${h.id}`) })}
                onPointerDown={e => startDrag(e, h.dir)} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag} onKeyDown={e => keyResize(e, h.dir)} />
            ))}
            {liveWidth !== null && <span className={styles.sizeTip} role="status">{liveWidth} px</span>}
          </div>
        ) : <div className={styles.imageMissing}>{t("editor.image.missing")}</div>}
        {editable ? (
          <input
            className={styles.caption}
            placeholder={t("editor.image.captionPlaceholder")}
            defaultValue={richToText(a.caption)}
            onBlur={e => { if (e.target.value !== richToText(a.caption)) set({ caption: e.target.value ? textToRich(e.target.value) : undefined }); }}
            aria-label={t("editor.image.caption")}
            onKeyDown={fieldKeyDown(editor, getPos)}
          />
        ) : (a.caption ? <figcaption className={styles.caption}>{richToText(a.caption)}</figcaption> : null)}
      </figure>
      {editable && selected && (
        <div className={styles.imageControls} contentEditable={false}>
          <label>
            {t("editor.image.alt")}
            {/* Keyed by the value so an alt text written elsewhere (writing help) shows here. */}
            <input key={a.alt || ""} defaultValue={a.alt || ""} placeholder={t("editor.image.altPlaceholder")} onBlur={e => { if (e.target.value !== (a.alt || "")) set({ alt: e.target.value }); }} onKeyDown={fieldKeyDown(editor, getPos)} />
          </label>
          <AltSuggestButton editor={editor} getPos={getPos} />
          <label>
            {t("editor.image.link")}
            <input defaultValue={a.href || ""} placeholder="https://" onBlur={e => setLink(e.target.value)} onKeyDown={fieldKeyDown(editor, getPos)} />
          </label>
          <label>
            <input type="checkbox" checked={a.linkTarget === "_blank"}
              onChange={e => set({ linkTarget: e.target.checked ? "_blank" : undefined, rel: e.target.checked ? "noreferrer noopener" : undefined })} />
            {t("editor.block.newTab")}
          </label>
          <button type="button" className={styles.dangerLink} onClick={deleteNode}>{t("editor.image.remove")}</button>
        </div>
      )}
    </NodeViewWrapper>
  );
}

/** "Suggest alt text" (writing help), only when the client has it. */
export function AltSuggestButton({ editor, getPos }) {
  const { t } = useI18n();
  const bridge = useBridge(editor);
  if (!bridge || !bridge.suggestAlt) return null;
  const pos = typeof getPos === "function" ? getPos() : null;
  const ctx = typeof pos === "number" ? imageContext(editor.state.doc, pos) : null;
  const reason = bridge.altReason || (!ctx ? t("editor.ai.disabled.unsupported") : altHasNoClues(ctx) ? t("editor.ai.disabled.altNoClues") : "");
  return (
    <span>
      <button type="button" className={styles.aiInlineBtn} disabled={!!reason} aria-describedby={reason ? "ce-alt-ai-reason" : undefined}
        onMouseDown={e => e.preventDefault()} onClick={() => bridge.suggestAlt(pos)}>
        <Icon name="sparkle" size={14} />{t("editor.ai.actions.imageAlt")}
      </button>
      {reason && <small id="ce-alt-ai-reason" className={styles.muted}> {reason}</small>}
    </span>
  );
}

function preview(raw) {
  const tpl = document.createElement("template");
  tpl.innerHTML = String(raw || "").replace(/<!--[\s\S]*?-->/g, " ");
  const text = (tpl.content.textContent || "").replace(/\s+/g, " ").trim();
  return text.length > 160 ? `${text.slice(0, 160)}…` : text;
}

/**
 * Site HTML shown inside the editor: scripts, styles, forms, frames and event handlers are removed,
 * and the preview ignores the pointer, so nothing in it can run or navigate.
 */
const PREVIEW_FORBID = ["script", "style", "iframe", "object", "embed", "form", "input", "button", "select", "textarea", "link", "meta", "base", "svg", "math"];
export function safePreviewHtml(html) {
  return DOMPurify.sanitize(String(html || ""), { FORBID_TAGS: PREVIEW_FORBID, FORBID_ATTR: ["srcdoc", "formaction", "ping"], ALLOW_DATA_ATTR: false });
}

// React 18 (WordPress 6.6 to 6.8) does not write a JSX `inert` boolean to the DOM, React 19 does. Set it on the element
// ourselves (property where the browser has it, attribute as the fallback) so the preview is inert on both.
function makeInert(el) {
  if (!el) return;
  el.inert = true;
  el.setAttribute("inert", "");
}

export function HtmlPreview({ html, className }) {
  const clean = safePreviewHtml(html);
  if (!clean.trim()) return null;
  return <div ref={makeInert} className={`${styles.rawPreview} ${className || ""}`} aria-hidden="true" dangerouslySetInnerHTML={{ __html: clean }} />;
}

/** Replace the node at getPos() with the editor nodes for `markup` (what loading that markup gives). */
function replaceNodeWithMarkup(editor, getPos, markup, profile) {
  const loaded = loadContent(markup, profile || undefined);
  const nodes = (loaded.doc.content || []).filter(n => !(n.type === "paragraph" && !n.content && loaded.doc.content.length === 1));
  if (!nodes.length) return false;
  return editor.chain().focus().command(({ tr, state }) => {
    const pos = getPos();
    const cur = typeof pos === "number" ? tr.doc.nodeAt(pos) : null;
    if (!cur) return false;
    tr.replaceWith(pos, pos + cur.nodeSize, nodes.map(j => state.schema.nodeFromJSON(j)));
    return true;
  }).run();
}

const EDIT_ERRORS = {
  empty: "editor.html.errEmpty",
  parse: "editor.html.errParse",
  kses: "editor.html.errKses",
};

/** "Edit as HTML" for a locked block: raw markup in a code field, checked before it replaces the block. */
function RawMarkupEditor({ editor, getPos, raw, onClose }) {
  const { t } = useI18n();
  const bridge = useBridge(editor);
  const [text, setText] = useState(raw);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  async function apply() {
    setProblem("");
    const value = text.trim();
    if (!value) { setProblem(t(EDIT_ERRORS.empty)); return; }
    const { errors } = parseBlocks(value);
    if (errors.length) { setProblem(t(EDIT_ERRORS.parse)); return; }
    setBusy(true);
    try {
      if (bridge && bridge.validate) {
        let v = null;
        try { v = await bridge.validate(value); } catch { v = null; }
        if (v && v.kses_unchanged === false) { setProblem(t(EDIT_ERRORS.kses)); return; }
      }
      if (!replaceNodeWithMarkup(editor, getPos, value, bridge && bridge.profile)) setProblem(t(EDIT_ERRORS.parse));
      else onClose();
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={styles.rawEdit} contentEditable={false}>
      <label className={styles.rawLabel}>
        {t("editor.html.label")}
        <textarea className={styles.rawArea} value={text} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onClose(); editor.view.focus(); } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.stopPropagation(); apply(); } }} spellCheck={false} dir="ltr" rows={Math.min(16, Math.max(5, text.split("\n").length + 1))} />
      </label>
      <p className={styles.opaqueHint}>{t("editor.html.advanced")}</p>
      {problem && <p className={styles.rawProblem} role="alert">{problem}</p>}
      <div className={styles.rawActions}>
        <button type="button" className={styles.primaryBtn} onClick={apply} disabled={busy}>{t("editor.html.apply")}</button>
        <button type="button" className={styles.secondaryBtn} onClick={onClose}>{t("editor.html.cancel")}</button>
      </div>
    </div>
  );
}

function OpaqueView({ node, selected, deleteNode, editor, getPos }) {
  const { t } = useI18n();
  const [editing, setEditing] = useState(false);
  const { blockName, reason, raw } = node.attrs;
  const title = blockName ? blockTitle(blockName) : t("editor.opaque.html");
  const template = isTemplateBlock(blockName);
  const html = visibleHtml(raw);
  const text = preview(raw);
  const editable = editor.isEditable;
  return (
    <NodeViewWrapper className={`${styles.opaque} ${template ? styles.opaqueTemplate : ""} ${selected ? styles.selected : ""}`} data-drag-handle data-block={blockName || ""}>
      <div className={styles.opaqueHead}>
        <span aria-hidden="true">{template ? "▦" : "🔒"}</span>
        <strong>{t(template ? "editor.opaque.templateLabel" : "editor.opaque.titleLabel", { name: title })}</strong>
        {blockName && <code className={styles.opaqueCode}>{blockName}</code>}
        {editable && <button type="button" className={styles.dangerLink} onClick={deleteNode}>{t("editor.opaque.remove")}</button>}
      </div>
      {!template && html.trim() && <HtmlPreview html={html} className={styles.opaquePreview} />}
      {!template && !html.trim() && <div className={styles.opaqueBody}>{text || t("editor.opaque.noPreview")}</div>}
      <div className={styles.opaqueHint}>{t(`editor.opaque.why.${whyKey(blockName, reason)}`, { name: title })}</div>
      {editable && !template && !editing && (
        <button type="button" className={styles.linkBtn} contentEditable={false} onClick={() => setEditing(true)}>{t("editor.html.edit")}</button>
      )}
      {editable && editing && <RawMarkupEditor editor={editor} getPos={getPos} raw={raw || ""} onClose={() => setEditing(false)} />}
    </NodeViewWrapper>
  );
}

/**
 * Custom HTML, shortcode and classic content: shown as a preview (HTML) or as text, edited in a
 * code field. The text is saved exactly as typed.
 */
function RawView({ node, updateAttributes, deleteNode, selected, editor, getPos }) {
  const { t } = useI18n();
  const { blockName, text } = node.attrs;
  const kind = blockName === "core/shortcode" ? "shortcode" : blockName === "core/freeform" ? "freeform" : "html";
  const editable = editor.isEditable;
  const [open, setOpen] = useState(kind === "shortcode" || !text);
  return (
    <NodeViewWrapper className={`${styles.rawBlock} ${selected ? styles.selected : ""}`} data-block={blockName} data-drag-handle>
      <div className={styles.opaqueHead}>
        <span aria-hidden="true">&lt;/&gt;</span>
        <strong>{t(`editor.raw.${kind}`)}</strong>
        {editable && kind !== "shortcode" && <button type="button" className={styles.linkBtn} onClick={() => setOpen(o => !o)}>{t(open ? "editor.raw.preview" : "editor.html.edit")}</button>}
        {editable && <button type="button" className={styles.dangerLink} onClick={deleteNode}>{t("editor.opaque.remove")}</button>}
      </div>
      {open && editable ? (
        <textarea
          className={styles.rawArea}
          value={text}
          dir="ltr"
          spellCheck={false}
          rows={Math.min(24, Math.max(4, String(text).split("\n").length + 1))}
          aria-label={t(`editor.raw.${kind}`)}
          placeholder={t(`editor.raw.placeholder_${kind}`)}
          onChange={e => updateAttributes({ text: e.target.value })}
          onKeyDown={fieldKeyDown(editor, getPos, { multiline: true })}
        />
      ) : kind === "shortcode" ? (
        <code className={styles.rawShortcode}>{text}</code>
      ) : (
        <HtmlPreview html={text} />
      )}
      <div className={styles.opaqueHint}>{t(`editor.raw.hint_${kind}`)}</div>
    </NodeViewWrapper>
  );
}

/** core/spacer: an empty band of the block's height. */
function SpacerView({ node, selected }) {
  const { t } = useI18n();
  const h = spacerHeight(node.attrs.attributes || {});
  return (
    <NodeViewWrapper className={`${styles.spacerBlock} ${selected ? styles.selected : ""}`} style={{ height: h }} data-drag-handle>
      <span contentEditable={false}>{t("editor.spacer.label", { height: h })}</span>
    </NodeViewWrapper>
  );
}

/** core/more and core/nextpage: a labelled divider. */
function MoreView({ node, selected }) {
  const { t } = useI18n();
  const a = node.attrs.attributes || {};
  const label = node.attrs.blockName === "core/nextpage" ? t("editor.more.nextpage") : a.customText || t("editor.more.more");
  return (
    <NodeViewWrapper className={`${styles.moreBlock} ${selected ? styles.selected : ""}`} data-drag-handle>
      <span contentEditable={false}>{label}</span>
    </NodeViewWrapper>
  );
}

/** core/pullquote: the quote is typed in place, the citation is a field under it. */
function PullquoteView({ node, updateAttributes, editor, getPos }) {
  const { t } = useI18n();
  const a = node.attrs.attributes || {};
  const editable = editor.isEditable;
  const cite = richToText(a.citation);
  return (
    <NodeViewWrapper className={`wp-block-pullquote ${styles.pullquote}`}>
      <blockquote><NodeViewContent as="p" /></blockquote>
      {editable ? (
        <input
          className={styles.caption}
          contentEditable={false}
          defaultValue={cite}
          placeholder={t("editor.pullquote.citation")}
          aria-label={t("editor.pullquote.citation")}
          onKeyDown={fieldKeyDown(editor, getPos)}
          onBlur={e => { if (e.target.value !== cite) { const { citation, ...rest } = a; updateAttributes({ attributes: e.target.value ? { ...rest, citation: textToRich(e.target.value) } : rest }); } }}
        />
      ) : (cite ? <cite>{cite}</cite> : null)}
    </NodeViewWrapper>
  );
}

function EmbedView({ node, updateAttributes, deleteNode, selected, editor, getPos }) {
  const { t } = useI18n();
  const a = node.attrs.attributes || {};
  const editable = editor.isEditable;
  const set = patch => updateAttributes({ attributes: { ...a, ...patch } });
  const player = embedPreviewUrl(a);
  return (
    <NodeViewWrapper className={`${styles.embedBlock} ${selected ? styles.selected : ""}`} data-align={a.align || ""}>
      <figure className={styles.imageFigure} data-drag-handle>
        {player ? (
          <div className={styles.embedFrame}>
            <iframe src={player} title={t("editor.embed.previewTitle")} loading="lazy" allow="encrypted-media; picture-in-picture" referrerPolicy="strict-origin-when-cross-origin" sandbox="allow-scripts allow-same-origin allow-presentation" />
            {/* Clicks select the block in the editor instead of starting the video. */}
            <div className={styles.embedShield} />
          </div>
        ) : <div className={styles.imageMissing}>{a.url}</div>}
        {editable ? (
          <input className={styles.caption} placeholder={t("editor.image.captionPlaceholder")} defaultValue={richToText(a.caption)} aria-label={t("editor.image.caption")} onKeyDown={fieldKeyDown(editor, getPos)}
            onBlur={e => { if (e.target.value !== richToText(a.caption)) set({ caption: e.target.value ? textToRich(e.target.value) : undefined }); }} />
        ) : (a.caption ? <figcaption className={styles.caption}>{richToText(a.caption)}</figcaption> : null)}
      </figure>
      {editable && selected && (
        <div className={styles.imageControls} contentEditable={false}>
          <label>
            {t("editor.embed.url")}
            <input defaultValue={a.url || ""} onKeyDown={fieldKeyDown(editor, getPos)} onBlur={e => { const next = embedFromUrl(e.target.value); if (next && next.url !== a.url) set({ ...next }); }} />
          </label>
          <label>
            {t("editor.image.align")}
            <select value={a.align || ""} onChange={e => set({ align: e.target.value || undefined })}>
              {["", "wide", "full"].map(v => <option key={v} value={v}>{t(`editor.image.align_${v || "none"}`)}</option>)}
            </select>
          </label>
          <button type="button" className={styles.dangerLink} onClick={deleteNode}>{t("editor.embed.remove")}</button>
        </div>
      )}
    </NodeViewWrapper>
  );
}

// Without trackNodeViewPosition Tiptap keeps the position a node view had when created, so after
// typing above an image a click no longer shows its toolbar or resize handles.
const VIEW_OPTIONS = { trackNodeViewPosition: true };
export const nodeViews = {
  wpImage: ReactNodeViewRenderer(ImageView, VIEW_OPTIONS),
  opaque: ReactNodeViewRenderer(OpaqueView, VIEW_OPTIONS),
  wpRaw: ReactNodeViewRenderer(RawView, VIEW_OPTIONS),
  wpPullquote: ReactNodeViewRenderer(PullquoteView, VIEW_OPTIONS),
  wpSpacer: ReactNodeViewRenderer(SpacerView, VIEW_OPTIONS),
  wpMore: ReactNodeViewRenderer(MoreView, VIEW_OPTIONS),
  wpEmbed: ReactNodeViewRenderer(EmbedView, VIEW_OPTIONS),
  ...proNodeViews,
};
