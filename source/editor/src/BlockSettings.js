"use client";

/**
 * Settings for the section, cover, button or table the cursor is in: colours from the site's palette
 * (or a custom colour), cover image and overlay, width, button link, interactive table options.
 * Shown at the top of the settings panel only while one of those blocks is active.
 */
import { useEffect, useRef, useState } from "react";
import { useEditorState } from "@tiptap/react";
import { useI18n } from "../lib/i18n";
import styles from "./ContentEditor.module.css";
import TableOptions from "./TableOptions";
import { CoverPosition } from "./pro/ProDesign";
import { buttonsAt, setButtonsJustify } from "./docsCommands";
import { textToRich, richToText } from "./editorUtils";

const TYPES = ["wpButton", "wpCover", "wpGroup", "table", "wpImage"];

/** Same header rule as convert.js fromNode: leading all-header rows, none when every row is a header. */
function tableShape(table) {
  const rows = [];
  table.forEach(r => rows.push(r));
  let head = 0;
  while (head < rows.length && rows[head].childCount && rows[head].content.content.every(c => c.type.name === "tableHeader")) head++;
  if (head === rows.length) head = 0;
  const merged = rows.slice(head).some(r => r.content.content.some(c => (c.attrs.colspan || 1) > 1 || (c.attrs.rowspan || 1) > 1));
  return { hasHeader: head > 0, merged };
}

/**
 * Innermost group/cover/button/table around the selection: { name, pos, attributes }. A table also carries
 * the section or cover wrapping it as `parent`, so a wrapper holding only a table keeps its settings reachable.
 */
function activeBlock(editor) {
  const { selection } = editor.state;
  if (selection.node && TYPES.includes(selection.node.type.name)) {
    return { name: selection.node.type.name, pos: selection.from, attributes: selection.node.attrs.attributes || {} };
  }
  const { $from } = selection;
  let out = null;
  for (let d = $from.depth; d > 0; d--) {
    const n = $from.node(d);
    if (!TYPES.includes(n.type.name)) continue;
    const b = { name: n.type.name, pos: $from.before(d), attributes: n.attrs.attributes || {} };
    if (out) return n.type.name === "table" ? out : { ...out, parent: b };
    if (n.type.name !== "table") return b;
    out = { ...b, ...tableShape(n) };
  }
  return out;
}

function setBlockAttributes(editor, pos, attributes) {
  editor.chain().command(({ tr }) => {
    const node = tr.doc.nodeAt(pos);
    if (!node) return false;
    tr.setNodeMarkup(pos, undefined, { ...node.attrs, attributes });
    return true;
  }).run();
}

/** Drop undefined keys and an empty style object so saved attributes stay minimal. */
function clean(a) {
  const out = Object.fromEntries(Object.entries(a).filter(([, v]) => v !== undefined));
  if (out.style && out.style.color) {
    const c = Object.fromEntries(Object.entries(out.style.color).filter(([, v]) => v));
    if (Object.keys(c).length) out.style = { ...out.style, color: c };
    else {
      const { color, ...rest } = out.style;
      if (Object.keys(rest).length) out.style = rest; else delete out.style;
    }
  }
  return out;
}

function ColorControl({ label, palette, slug, custom, onChange }) {
  const { t } = useI18n();
  const current = slug ? (palette.find(p => p.slug === slug) || {}).color : custom;
  return (
    <div className={styles.field}>
      <span>{label}</span>
      <div className={styles.swatchRow}>
        {palette.map(p => (
          <button key={p.slug} type="button" className={`${styles.swatch} ${slug === p.slug ? styles.swatchActive : ""}`} style={{ background: p.color }}
            title={p.name} aria-label={p.name} aria-pressed={slug === p.slug} onClick={() => onChange({ slug: p.slug })} />
        ))}
        <input type="color" className={styles.colorInput} aria-label={t("editor.block.customColor")} value={/^#[0-9a-f]{6}$/i.test(current || "") ? current : "#ffffff"}
          onChange={e => onChange({ custom: e.target.value })} />
        <button type="button" className={styles.smallBtn} onClick={() => onChange({})}>{t("editor.block.clear")}</button>
      </div>
    </div>
  );
}

/** Apply a { slug } / { custom } / {} choice to a slug attribute and a style.color key. */
function withColor(a, slugKey, styleKey, choice) {
  const color = { ...((a.style && a.style.color) || {}) };
  color[styleKey] = choice.custom || undefined;
  return clean({ ...a, [slugKey]: choice.slug || undefined, style: { ...(a.style || {}), color } });
}

const STYLE_TOKENS = ["is-style-fill", "is-style-outline"];
const withoutStyle = s => String(s || "").split(/\s+/).filter(x => x && !STYLE_TOKENS.includes(x));

/** Button style variant read from the saved class tokens (fill is WordPress's default and saves no class). */
function buttonVariant(a) {
  const x = a.__extra;
  return String((x && x.comment && x.comment.className) || "").split(/\s+/).includes("is-style-outline") ? "outline" : "fill";
}

/** Attributes with the style class set as WordPress saves it: outline adds is-style-outline, fill removes it. */
function withButtonVariant(a, variant) {
  const x = a.__extra || {};
  const comment = { ...(x.comment || {}) };
  const wrapper = { ...(x.wrapper || {}) };
  const cls = withoutStyle(comment.className);
  const wcls = withoutStyle((wrapper.class || []).join ? wrapper.class.join(" ") : wrapper.class);
  if (variant === "outline") { cls.push("is-style-outline"); wcls.push("is-style-outline"); }
  if (cls.length) comment.className = cls.join(" "); else delete comment.className;
  const order = Array.isArray(x.order) && comment.className && !x.order.includes("className") ? [...x.order, "className"] : x.order;
  const next = { ...x, comment, order };
  if (x.wrapper || wcls.length) next.wrapper = { ...wrapper, class: wcls };
  if (!x.wrapper && !wcls.length) delete next.wrapper;
  if (order === undefined) delete next.order;
  return { ...a, __extra: next };
}

/** Name of the section, cover or button the cursor is in (wpGroup, wpCover, wpButton), or null. */
export function useActiveBlockName(editor) {
  const { t } = useI18n();
  const badge = t("editor.table.badge");
  // The editor canvas badge on interactive tables is CSS content, so its translated text goes in a custom property.
  useEffect(() => {
    if (!editor) return undefined;
    const apply = () => {
      try {
        // On the editor root itself: EditorContent re-parents it after mount, so its parent is not stable.
        editor.view.dom.style.setProperty("--ce-table-badge", JSON.stringify(badge));
      } catch { /* not mounted yet: the mount event applies it */ }
    };
    apply();
    editor.on("mount", apply);
    return () => { editor.off("mount", apply); };
  }, [editor, badge]);
  return useEditorState({ editor, selector: ({ editor: e }) => { const b = e && e.isEditable ? activeBlock(e) : null; return b ? b.name : null; } });
}

export default function BlockSettings({ editor, palette, canUpload, onUploadCoverImage, uploading, canInteractiveTables = false, proDesign }) {
  const block = useEditorState({ editor, selector: ({ editor: e }) => (e && e.isEditable ? activeBlock(e) : null) });
  if (!block) return null;
  const props = { editor, palette, canUpload, onUploadCoverImage, uploading, canInteractiveTables, proDesign };
  return (
    <div className={styles.settings}>
      <BlockSection key={`${block.name}-${block.pos}`} block={block} {...props} />
      {block.parent && <BlockSection key={`${block.parent.name}-${block.parent.pos}`} block={block.parent} {...props} />}
    </div>
  );
}

function BlockSection({ editor, block, palette, canUpload, onUploadCoverImage, uploading, canInteractiveTables, proDesign }) {
  const { t } = useI18n();
  const fileRef = useRef(null);
  const [urlDraft, setUrlDraft] = useState(null);
  const a = block.attributes;
  const update = next => setBlockAttributes(editor, block.pos, clean(next));
  const sc = (a.style && a.style.color) || {};

  return (
    <section className={styles.settingsSection} aria-label={t("editor.block.label")}>
      <h3>{t(`editor.block.title_${block.name}`)}</h3>

      {block.name === "wpButton" && (
        <>
          <label className={styles.field}>
            <span>{t("editor.block.buttonLink")}</span>
            <input className={styles.input} value={urlDraft !== null ? urlDraft : a.url || ""} placeholder="https://"
              onChange={e => setUrlDraft(e.target.value)}
              onBlur={() => {
                if (urlDraft === null) return;
                const v = urlDraft.trim();
                update({ ...a, url: v ? (/^(https?:|mailto:|tel:|#|\/)/i.test(v) ? v : `https://${v}`) : undefined });
                setUrlDraft(null);
              }} />
          </label>
          <label className={styles.check}>
            <input type="checkbox" checked={a.linkTarget === "_blank"}
              onChange={e => update(e.target.checked ? { ...a, linkTarget: "_blank", rel: "noreferrer noopener" } : { ...a, linkTarget: undefined, rel: undefined })} />
            {t("editor.block.newTab")}
          </label>
          <div className={styles.field} role="group" aria-label={t("editor.block.buttonAlign")}>
            <span>{t("editor.block.buttonAlign")}</span>
            <div className={styles.swatchRow}>
              {["left", "center", "right"].map(al => {
                const row = buttonsAt(editor, block.pos);
                const cur = (row && row.attributes.layout && row.attributes.layout.justifyContent) || "left";
                return <button key={al} type="button" className={styles.smallBtn} aria-pressed={cur === al} style={cur === al ? { fontWeight: 700 } : undefined}
                  onClick={() => setButtonsJustify(editor, al, block.pos)}>{t(`editor.block.align_${al}`)}</button>;
              })}
            </div>
          </div>
          <div className={styles.field} role="group" aria-label={t("editor.block.buttonStyle")}>
            <span>{t("editor.block.buttonStyle")}</span>
            <div className={styles.swatchRow}>
              {["fill", "outline"].map(v => (
                <button key={v} type="button" className={styles.smallBtn} aria-pressed={buttonVariant(a) === v} style={buttonVariant(a) === v ? { fontWeight: 700 } : undefined}
                  onClick={() => update(withButtonVariant(a, v))}>{t(`editor.block.style_${v}`)}</button>
              ))}
            </div>
          </div>
        </>
      )}

      {block.name === "wpCover" && (
        <>
          <div className={styles.field}>
            <span>{t("editor.block.coverImage")}</span>
            {a.url && <img src={a.url} alt="" className={styles.coverThumb} />}
            <div className={styles.swatchRow}>
              {canUpload && (
                <button type="button" className={styles.smallBtn} disabled={uploading} onClick={() => fileRef.current && fileRef.current.click()}>
                  {uploading ? t("editor.toolbar.uploading") : a.url ? t("editor.block.replaceImage") : t("editor.block.addImage")}
                </button>
              )}
              {a.url && <button type="button" className={styles.smallBtn} onClick={() => update({ ...a, url: undefined, id: undefined, alt: undefined })}>{t("editor.block.removeImage")}</button>}
            </div>
            <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/gif,image/webp,image/avif" hidden
              onChange={async e => {
                const f = e.target.files && e.target.files[0];
                e.target.value = "";
                if (!f) return;
                const m = await onUploadCoverImage(f);
                if (m) update({ ...a, url: m.url, id: m.id });
              }} />
          </div>
          <ColorControl label={t("editor.block.overlay")} palette={palette} slug={a.overlayColor} custom={a.customOverlayColor}
            onChange={c => update({ ...a, overlayColor: c.slug || undefined, customOverlayColor: c.custom || undefined, isUserOverlayColor: c.slug || c.custom ? true : undefined })} />
          <label className={styles.field}>
            <span>{t("editor.block.overlayOpacity", { value: a.dimRatio === undefined ? 100 : a.dimRatio })}</span>
            <input type="range" min="0" max="100" step="10" value={a.dimRatio === undefined ? 100 : a.dimRatio}
              onChange={e => { const v = Number(e.target.value); update({ ...a, dimRatio: v === 100 ? undefined : v }); }} />
          </label>
          <label className={styles.field}>
            <span>{t("editor.block.minHeight")}</span>
            <span className={styles.swatchRow}>
              <input className={styles.input} type="number" min="0" step="10" style={{ width: "96px" }} value={a.minHeight || ""}
                onChange={e => { const v = e.target.value === "" ? undefined : Math.max(0, Number(e.target.value)); update({ ...a, minHeight: v, minHeightUnit: v === undefined ? undefined : a.minHeightUnit || "px" }); }} />
              <select className={styles.input} value={a.minHeightUnit || "px"} onChange={e => update({ ...a, minHeightUnit: e.target.value })} aria-label={t("editor.block.unit")}>
                <option value="px">px</option>
                <option value="vh">vh</option>
              </select>
            </span>
          </label>
          <label className={styles.check}>
            <input type="checkbox" checked={a.isDark === false} onChange={e => update({ ...a, isDark: e.target.checked ? false : undefined })} />
            {t("editor.block.lightBackground")}
          </label>
          {proDesign && <CoverPosition a={a} update={update} />}
        </>
      )}

      {block.name === "wpImage" && (
        <>
          {a.url && <img src={a.url} alt="" className={styles.coverThumb} />}
          <label className={styles.field}>
            <span>{t("editor.image.alt")}</span>
            <input key={a.alt || ""} className={styles.input} defaultValue={a.alt || ""} placeholder={t("editor.image.altPlaceholder")}
              onBlur={e => { if (e.target.value !== (a.alt || "")) update({ ...a, alt: e.target.value }); }} />
          </label>
          <label className={styles.field}>
            <span>{t("editor.image.caption")}</span>
            <input key={richToText(a.caption)} className={styles.input} defaultValue={richToText(a.caption)} placeholder={t("editor.image.captionPlaceholder")}
              onBlur={e => { if (e.target.value !== richToText(a.caption)) update({ ...a, caption: e.target.value ? textToRich(e.target.value) : undefined }); }} />
          </label>
          <div className={styles.field} role="group" aria-label={t("editor.image.align")}>
            <span>{t("editor.image.align")}</span>
            <div className={styles.swatchRow}>
              {["left", "center", "right", "wide", "full"].map(al => (
                <button key={al} type="button" className={styles.smallBtn} aria-pressed={a.align === al} style={a.align === al ? { fontWeight: 700 } : undefined}
                  onClick={() => update({ ...a, align: a.align === al ? undefined : al })}>{t(`editor.image.align_${al}`)}</button>
              ))}
            </div>
          </div>
          <div className={styles.field} role="group" aria-label={t("editor.image.width")}>
            <span>{t("editor.image.width")}</span>
            <div className={styles.swatchRow}>
              {["25%", "50%", "75%", "100%"].map(p => (
                <button key={p} type="button" className={styles.smallBtn} aria-pressed={a.width === p} style={a.width === p ? { fontWeight: 700 } : undefined}
                  aria-label={t("editor.image.sizePercent", { value: p })}
                  onClick={() => update({ ...a, width: p, height: undefined, aspectRatio: undefined, scale: undefined })}>{p}</button>
              ))}
              <button type="button" className={styles.smallBtn} aria-pressed={!a.width} style={!a.width ? { fontWeight: 700 } : undefined}
                onClick={() => update({ ...a, width: undefined, height: undefined, aspectRatio: undefined, scale: undefined })}>{t("editor.image.sizeOriginal")}</button>
            </div>
            <span className={styles.swatchRow}>
              <input key={a.width || ""} className={styles.input} type="number" min="48" step="1" style={{ width: "96px" }} aria-label={t("editor.image.width")}
                defaultValue={a.width && /px$/.test(a.width) ? parseInt(a.width, 10) : ""}
                onBlur={e => { const v = Number(e.target.value); if (e.target.value !== "" && v >= 48) update({ ...a, width: `${Math.round(v)}px`, height: undefined, aspectRatio: undefined, scale: undefined }); }} />
              <span aria-hidden="true">px</span>
            </span>
          </div>
          <label className={styles.field}>
            <span>{t("editor.image.link")}</span>
            <input key={a.href || ""} className={styles.input} defaultValue={a.href || ""} placeholder="https://"
              onBlur={e => {
                const v = e.target.value.trim();
                if (v === (a.href || "")) return;
                if (!v) { const { href: _h, linkTarget: _t, rel: _r, ...rest } = a; update({ ...rest, linkDestination: "none" }); return; }
                update({ ...a, href: /^(https?:|mailto:|tel:|#|\/)/i.test(v) ? v : `https://${v}`, linkDestination: "custom" });
              }} />
          </label>
          <label className={styles.check}>
            <input type="checkbox" checked={a.linkTarget === "_blank"}
              onChange={e => update(e.target.checked ? { ...a, linkTarget: "_blank", rel: "noreferrer noopener" } : { ...a, linkTarget: undefined, rel: undefined })} />
            {t("editor.block.newTab")}
          </label>
          <button type="button" className={styles.dangerLink} onClick={() => editor.chain().focus().deleteSelection().run()}>{t("editor.image.remove")}</button>
        </>
      )}

      {block.name === "table" && <TableOptions block={block} update={update} canInteractiveTables={canInteractiveTables} />}

      {(block.name === "wpGroup" || block.name === "wpButton") && (
        <>
          <ColorControl label={t("editor.block.background")} palette={palette} slug={a.backgroundColor} custom={sc.background}
            onChange={c => update(withColor(a, "backgroundColor", "background", c))} />
          <ColorControl label={t("editor.block.textColor")} palette={palette} slug={a.textColor} custom={sc.text}
            onChange={c => update(withColor(a, "textColor", "text", c))} />
        </>
      )}

      {(block.name === "wpGroup" || block.name === "wpCover") && (
        <label className={styles.field}>
          <span>{t("editor.block.width")}</span>
          <select className={styles.input} value={a.align || ""} onChange={e => update({ ...a, align: e.target.value || undefined })}>
            <option value="">{t("editor.image.align_none")}</option>
            <option value="wide">{t("editor.image.align_wide")}</option>
            <option value="full">{t("editor.image.align_full")}</option>
          </select>
        </label>
      )}

      {block.name !== "table" && <button type="button" className={styles.dangerLink} onClick={() => {
        // Remove only the wrapper for sections and covers (keep what is inside); remove a button entirely.
        editor.chain().focus().command(({ tr }) => {
          const n = tr.doc.nodeAt(block.pos);
          if (!n) return false;
          if (block.name === "wpButton") tr.delete(block.pos, block.pos + n.nodeSize);
          else tr.replaceWith(block.pos, block.pos + n.nodeSize, n.content);
          return true;
        }).run();
      }}>{t(block.name === "wpButton" ? "editor.block.removeButton" : "editor.block.unwrap")}</button>}
    </section>
  );
}
