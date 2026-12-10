"use client";

/**
 * The editor toolbar, laid out like a word processor: find, undo, redo, zoom, text style, bold,
 * italic, underline, strikethrough, text colour, highlight, link, image, alignment, lists, and a
 * More menu for the rest. Table editing happens in the table itself (TableTools.js).
 */
import { useEffect, useRef, useState } from "react";
import { useI18n } from "../lib/i18n";
import Icon from "./Icons";
import { DropdownButton, shortcutLabel, useOutside } from "./Menus";
import { run, useFormatState } from "./docsCommands";
import { useVoiceDictation } from "./voiceDictation";
import styles from "./ContentEditor.module.css";

const DEFAULT_COLORS = ["#000000", "#5f6368", "#abb8c3", "#cf2e2e", "#ff6900", "#fcb900", "#00d084", "#0693e3", "#9b51e0", "#ffffff"];
export const ZOOMS = [50, 75, 90, 100, 125, 150, 200];

function Btn({ label, shortcut, active, disabled, onClick, children, className }) {
  const title = shortcut ? `${label} (${shortcutLabel(shortcut)})` : label;
  return (
    <button type="button" className={`${styles.tb} ${active ? styles.tbActive : ""} ${className || ""}`} title={title} aria-label={label}
      aria-pressed={active === undefined ? undefined : !!active} disabled={disabled} onMouseDown={e => e.preventDefault()} onClick={onClick}>
      {children}
    </button>
  );
}

const Sep = () => <span className={styles.tbSep} aria-hidden="true" />;

/** Text colour or highlight: a button that opens a swatch grid. */
function ColorButton({ editor, kind, label, palette }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const wrap = useRef(null);
  useOutside(wrap, open, () => setOpen(false));
  const swatches = (palette && palette.length ? palette.map(p => ({ color: p.color, name: p.name })) : DEFAULT_COLORS.map(c => ({ color: c, name: c })));
  const pick = choice => { run.color(editor, choice === null ? null : { [kind === "text" ? "color" : "background"]: choice }); setOpen(false); };
  return (
    <div ref={wrap} className={styles.menuWrap}>
      <Btn label={label} active={open} onClick={() => setOpen(o => !o)}>
        {kind === "text" ? <span className={styles.colorGlyph}>A</span> : <Icon name="highlighter" size={18} />}
      </Btn>
      {open && (
        <div className={styles.menuPopup} role="dialog" aria-label={label}>
          <div className={styles.swatchGrid}>
            {swatches.map(s => (
              <button key={s.color + s.name} type="button" className={styles.swatch} style={{ background: s.color }} title={s.name} aria-label={s.name}
                onMouseDown={e => e.preventDefault()} onClick={() => pick(s.color)} />
            ))}
          </div>
          <div className={styles.swatchFoot}>
            <button type="button" className={styles.smallBtn} onMouseDown={e => e.preventDefault()} onClick={() => pick(null)}>{t("editor.toolbar.clearColor")}</button>
            <label className={styles.customColor}>
              {t("editor.block.customColor")}
              <input type="color" defaultValue="#000000" onChange={e => pick(e.target.value)} />
            </label>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * ai (optional): { items() -> menu items, openRef } for the writing help dropdown; absent when
 * writing help is off for this client.
 */
export default function Toolbar({ rtl, editor, palette, canUpload, uploading, onPickImage, onPickCover, onOpenLink, onOpenVideo, onToggleFind, zoom, zoomFactor, onZoom, onOpenDetails, blockChip, ai, hideMore, extraMoreItems, fontControl, appearanceControl, timerControl }) {
  const { t, locale } = useI18n();
  const f = useFormatState(editor);
  const dictation = useVoiceDictation({ editor, locale });
  const toggleDictation = dictation.toggle;
  useEffect(() => {
    if (!dictation.supported) return undefined;
    const onKey = e => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && !e.altKey && String(e.key).toLowerCase() === "d") { e.preventDefault(); toggleDictation(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dictation.supported, toggleDictation]);
  if (!f) return null;

  const styleItems = [
    { label: t("editor.toolbar.paragraph"), checked: f.style === "p", onSelect: () => run.style(editor, "p") },
    { separator: true },
    ...[1, 2, 3, 4, 5, 6].map(l => ({ label: t("editor.toolbar.heading", { level: l }), style: { fontWeight: "bold", fontSize: `${[22, 19, 17, 15, 14, 13][l - 1]}px` }, checked: f.style === `h${l}`, shortcut: `Mod+Alt+${l}`, onSelect: () => run.style(editor, `h${l}`) })),
  ];
  const styleLabel = f.style === "p" ? t("editor.toolbar.paragraph") : t("editor.toolbar.heading", { level: f.style.slice(1) });
  const alignIcon = { left: "alignLeft", center: "alignCenter", right: "alignRight", justify: "alignJustify" };
  const alignItems = ["left", "center", "right", "justify"].map(al => ({
    label: t(`editor.toolbar.align_${al}`), icon: alignIcon[al],
    checked: f.align === al, shortcut: { left: "Mod+Shift+L", center: "Mod+Shift+E", right: "Mod+Shift+R", justify: "Mod+Shift+J" }[al],
    onSelect: () => run.align(editor, al),
  }));
  const zoomItems = [
    { label: t("editor.toolbar.zoomFit"), checked: zoom === 0, onSelect: () => onZoom(0) },
    ...ZOOMS.map(z => ({ label: `${z}%`, checked: zoom === z, onSelect: () => onZoom(z) })),
  ];
  const moreItems = [
    { label: t("editor.toolbar.code"), checked: f.code, onSelect: () => run.code(editor) },
    { label: t("editor.toolbar.subscript"), checked: f.sub, onSelect: () => run.sub(editor) },
    { label: t("editor.toolbar.superscript"), checked: f.sup, onSelect: () => run.sup(editor) },
    { separator: true },
    { label: t("editor.toolbar.quote"), icon: "quote", shortcut: "Mod+Shift+B", onSelect: () => run.quote(editor) },
    { label: t("editor.toolbar.separator"), icon: "line", onSelect: () => run.separator(editor) },
    { label: t("editor.toolbar.table"), icon: "table", grid: { flyout: true, onPick: sel => run.table(editor, sel.cols, sel.rows) } },
    { label: t("editor.toolbar.columns2"), icon: "columns", onSelect: () => run.columns(editor, 2) },
    { label: t("editor.toolbar.columns3"), icon: "columns", onSelect: () => run.columns(editor, 3) },
    { label: t("editor.toolbar.section"), icon: "section", onSelect: () => { run.section(editor); if (onOpenDetails) onOpenDetails(); } },
    { label: t("editor.toolbar.cover"), icon: "cover", disabled: !canUpload, onSelect: onPickCover },
    { label: t("editor.toolbar.button"), icon: "button", onSelect: () => { run.button(editor, t("editor.blocks.buttonDefault")); if (onOpenDetails) onOpenDetails(); } },
    { label: t("editor.toolbar.video"), icon: "video", onSelect: onOpenVideo },
    { separator: true },
    { label: t("editor.menu.clearFormatting"), icon: "clear", shortcut: "Mod+\\", onSelect: () => run.clearFormatting(editor) },
    ...(extraMoreItems || []),
  ];
  return (
    <div className={styles.toolbarWrap}>
      <div className={styles.toolbar} data-copyroom-chrome="true" role="toolbar" aria-label={t("editor.toolbar.label")}>
        <Btn label={t("editor.toolbar.find")} shortcut="Mod+F" onClick={onToggleFind}><Icon name="search" size={18} /></Btn>
        <Btn label={t("editor.toolbar.undo")} shortcut="Mod+Z" disabled={!f.canUndo} onClick={() => run.undo(editor)}><Icon name="undo" size={18} flip={rtl} /></Btn>
        <Btn label={t("editor.toolbar.redo")} shortcut="Mod+Shift+Z" disabled={!f.canRedo} onClick={() => run.redo(editor)}><Icon name="redo" size={18} flip={rtl} /></Btn>
        <Sep />
        <DropdownButton ariaLabel={t("editor.toolbar.zoom")} className={`${styles.tb} ${styles.tbWide}`} items={zoomItems}>
          <span>{zoom === 0 ? `${Math.round((zoomFactor || 1) * 100)}%` : `${zoom}%`}</span><Icon name="chevron" size={14} />
        </DropdownButton>
        <Sep />
        <DropdownButton ariaLabel={t("editor.toolbar.blockType")} className={`${styles.tb} ${styles.tbStyle}`} items={styleItems}>
          <span className={styles.tbStyleLabel}>{styleLabel}</span><Icon name="chevron" size={14} />
        </DropdownButton>
        {fontControl && <Sep />}
        {fontControl}
        <Sep />
        <Btn label={t("editor.toolbar.bold")} shortcut="Mod+B" active={f.bold} onClick={() => run.bold(editor)}><Icon name="bold" size={18} /></Btn>
        <Btn label={t("editor.toolbar.italic")} shortcut="Mod+I" active={f.italic} onClick={() => run.italic(editor)}><Icon name="italic" size={18} /></Btn>
        <Btn label={t("editor.toolbar.underline")} shortcut="Mod+U" active={f.underline} onClick={() => run.underline(editor)}><Icon name="underline" size={18} /></Btn>
        <Btn label={t("editor.toolbar.strike")} shortcut="Mod+Shift+S" active={f.strike} onClick={() => run.strike(editor)}><Icon name="strike" size={18} /></Btn>
        <ColorButton editor={editor} kind="text" label={t("editor.toolbar.textColor")} palette={palette} />
        <ColorButton editor={editor} kind="background" label={t("editor.toolbar.highlight")} palette={palette} />
        <Sep />
        <Btn label={t("editor.toolbar.link")} shortcut="Mod+K" active={f.link} onClick={onOpenLink}><Icon name="link" size={18} /></Btn>
        {canUpload && <Btn label={uploading ? t("editor.toolbar.uploading") : t("editor.toolbar.image")} disabled={uploading} onClick={onPickImage}><Icon name="image" size={18} /></Btn>}
        {dictation.supported && <Btn label={dictation.listening ? t("editor.toolbar.dictating") : t("editor.toolbar.dictate")} shortcut="Mod+Shift+D" active={dictation.listening} className={dictation.listening ? styles.tbRecording : ""} onClick={dictation.toggle}><Icon name="mic" size={18} /></Btn>}
        <Sep />
        <DropdownButton ariaLabel={t("editor.toolbar.align")} className={`${styles.tb} ${styles.tbWide}`} items={alignItems}>
          <Icon name={alignIcon[f.align] || "alignLeft"} size={18} /><Icon name="chevron" size={14} />
        </DropdownButton>
        <Btn label={t("editor.toolbar.bulletList")} shortcut="Mod+Shift+8" active={f.bullet} onClick={() => run.bullets(editor)}><Icon name="bullets" size={18} /></Btn>
        <Btn label={t("editor.toolbar.orderedList")} shortcut="Mod+Shift+7" active={f.ordered} onClick={() => run.numbers(editor)}><Icon name="numbers" size={18} /></Btn>
        <Btn label={t("editor.toolbar.taskList")} shortcut="Mod+Shift+9" active={f.taskList} onClick={() => run.taskList(editor)}><Icon name="taskList" size={18} /></Btn>
        {/* With the Pro plugin's second toolbar row showing, those tools are there instead of in this menu. */}
        {!hideMore && <DropdownButton ariaLabel={t("editor.toolbar.more")} className={styles.tb} items={moreItems} align="end"><Icon name="more" size={18} /></DropdownButton>}
        {timerControl}
        {appearanceControl}
        {ai && (
          <>
            <Sep />
            {ai.needsSetup ? (
              <button
                type="button"
                className={styles.tb}
                aria-label={t("editor.ai.button")}
                title={t("editor.ai.setupTitle")}
                onClick={ai.onSetup}
              >
                <Icon name="sparkle" size={18} />
              </button>
            ) : (
              <DropdownButton ariaLabel={t("editor.ai.button")} title={`${t("editor.ai.button")} (${shortcutLabel("Mod+Alt+J")})`} className={styles.tb} items={ai.items} align="end" openRef={ai.openRef}>
                <Icon name="sparkle" size={18} /><Icon name="chevron" size={14} />
              </DropdownButton>
            )}
          </>
        )}
        {blockChip && (
          <>
            <span className={styles.spacer} />
            <button type="button" className={styles.blockChip} onMouseDown={e => e.preventDefault()} onClick={blockChip.onClick}>{blockChip.label}</button>
          </>
        )}
      </div>

    </div>
  );
}
