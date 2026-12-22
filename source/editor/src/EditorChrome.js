"use client";

/**
 * Chrome around the editing page, laid out like a word processor: the header (back, title, save status,
 * Details toggle, Publish split button), the headings outline, and the small dialogs (link,
 * video, word count, keyboard shortcuts).
 */
import { useEffect, useRef, useState } from "react";
import { useEditorState } from "@tiptap/react";
import { useI18n } from "../lib/i18n";
import Icon from "./Icons";
import { DropdownButton, shortcutLabel } from "./Menus";
import { documentOutline } from "./docsCommands";
import { SHORTCUTS } from "./docsMenus";
import { pushDismiss } from "./dismiss";
import styles from "./ContentEditor.module.css";

// ---------------------------------------------------------------- header

export function EditorHeader({ rtl, title, onTitle, onTitleEnter, placeholder, readOnly, status, saveText, onBack, words, onWordCount, showDetails, onToggleDetails, primary, onSave, secondary, busy, review, onPreview, previewBusy, compact, onToggleCompact }) {
  const { t } = useI18n();
  return (
    <div className={styles.header} data-copyroom-chrome="true">
      <button type="button" className={styles.headerIcon} onClick={onBack} aria-label={t("editor.backToList")} title={t("editor.backToList")}>
        <Icon name="doc" size={26} />
      </button>
      <div className={styles.titleBlock}>
        <input className={styles.titleInput} value={title} dir={rtl ? "rtl" : "auto"} readOnly={!!readOnly} placeholder={placeholder} aria-label={t("editor.titleLabel")} maxLength={300}
          onChange={e => onTitle(e.target.value.replace(/\n/g, " "))}
          onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); onTitleEnter(); } }} />
        <div className={styles.statusRow} aria-live="polite">
          {/* A post waiting for review (status "pending") shows one pill: the review one, not also the plain "Pending review". */}
          {review
            ? <span className={styles.statusPill} data-status="pending" role="status">{t("editor.workflow.pill")}</span>
            : <span className={styles.statusPill} data-status={status}>{t(`editor.status.${status}`)}</span>}
          <span className={styles.saveText}>{saveText}</span>
        </div>
      </div>
      <span className={styles.spacer} />
      <button type="button" className={styles.wordsBtn} onClick={onWordCount}>{t("editor.words", { count: words })}</button>
      <button type="button" className={styles.headerIcon} onClick={onToggleCompact} aria-pressed={!!compact} aria-label={t(compact ? "editor.header.showMenus" : "editor.header.hideMenus")} title={`${t(compact ? "editor.header.showMenus" : "editor.header.hideMenus")} (${shortcutLabel("Mod+Shift+F")})`}>
        <Icon name="chevron" size={18} className={compact ? undefined : styles.flipV} />
      </button>
      {!readOnly && (
        <button type="button" className={styles.headerBtn} onClick={onPreview} disabled={previewBusy} aria-label={t("editor.preview.button")} title={t("editor.preview.button")}>
          <Icon name="eye" size={18} /><span className={styles.headerBtnText}>{t("editor.preview.button")}</span>
        </button>
      )}
      <button type="button" className={`${styles.headerBtn} ${showDetails ? styles.headerBtnOn : ""}`} onClick={onToggleDetails} aria-pressed={showDetails} aria-label={t("editor.header.details")} title={t("editor.header.details")}>
        <Icon name="panel" size={18} /><span className={styles.headerBtnText}>{t("editor.header.details")}</span>
      </button>
      {!readOnly && (
        <div className={styles.split}>
          <button type="button" className={styles.splitMain} disabled={busy || !!primary.disabled} onClick={() => onSave(primary.action)}>{primary.label}</button>
          {secondary.length > 0 && (
            <DropdownButton ariaLabel={t("editor.actions.moreActions")} className={styles.splitMore} items={secondary} align="end" disabled={busy}>
              <Icon name="chevron" size={16} />
            </DropdownButton>
          )}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- outline

export function Outline({ editor, onClose }) {
  const { t } = useI18n();
  const items = useEditorState({ editor, selector: ({ editor: e }) => (e ? documentOutline(e.state.doc) : []) }) || [];
  const minLevel = items.length ? Math.min(...items.map(i => i.level)) : 1;
  useEffect(() => {
    const unreg = pushDismiss(() => { onClose(); editor && editor.commands.focus(); });
    return unreg;
  }, [onClose, editor]);
  return (
    <nav className={styles.outline} aria-label={t("editor.outline.title")}>
      <div className={styles.paneHead}>
        <button type="button" className={styles.headerIcon} onClick={onClose} aria-label={t("editor.outline.hide")} title={t("editor.outline.hide")}><Icon name="outline" size={20} /></button>
        <h2 className={styles.paneTitle}>{t("editor.outline.title")}</h2>
      </div>
      {items.length === 0 ? (
        <p className={styles.outlineEmpty}>{t("editor.outline.empty")}</p>
      ) : (
        <ul className={styles.outlineList}>
          {items.map(h => (
            <li key={h.pos}>
              <button type="button" className={styles.outlineItem} style={{ paddingInlineStart: `${12 + (h.level - minLevel) * 14}px` }}
                onClick={() => editor.chain().focus().setTextSelection(h.pos + 1).scrollIntoView().run()}>
                {h.text}
              </button>
            </li>
          ))}
        </ul>
      )}
    </nav>
  );
}

// ---------------------------------------------------------------- dialogs

export function Dialog({ title, onClose, onBack, children, wide, dirty }) {
  const { t, locale } = useI18n();
  const ref = useRef(null);
  const returnTo = useRef(typeof document !== "undefined" ? document.activeElement : null);
  const rtl = locale === "ar";
  useEffect(() => {
    const unreg = pushDismiss(onClose);
    const el = ref.current;
    const first = el && el.querySelector("input, select, textarea, button:not([data-close]):not([data-back])");
    (first || (el && el.querySelector("button"))).focus();
    const prev = returnTo.current;
    return () => {
      unreg();
      if (prev && prev.focus && document.contains(prev)) prev.focus();
    };
  }, [onClose]);
  const onKeyDown = e => {
    if (e.key === "Tab") {
      // Keep focus inside the dialog.
      const f = [...ref.current.querySelectorAll("input, button:not(:disabled), select, textarea, [href]")];
      if (!f.length) return;
      const i = f.indexOf(document.activeElement);
      if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
    }
  };
  return (
    <div className={styles.scrim} onMouseDown={e => { if (e.target === e.currentTarget && !dirty) onClose(); }}>
      <div ref={ref} className={`${styles.dialog} ${wide ? styles.dialogWide : ""}`} role="dialog" aria-modal="true" aria-label={title} onKeyDown={onKeyDown}>
        <div className={styles.dialogHead}>
          {onBack && (
            <button type="button" data-back className={styles.headerIcon} onClick={onBack} aria-label={t("editor.back") || "Back"} title={t("editor.back") || "Back"}>
              <Icon name={rtl ? "arrowRight" : "arrowLeft"} size={18} />
            </button>
          )}
          <h2 className={styles.dialogTitle}>{title}</h2>
          <button type="button" data-close className={styles.headerIcon} onClick={onClose} aria-label={t("editor.close")}><Icon name="close" size={18} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function LinkDialog({ text: initialText, href, target, hasLink, onApply, onRemove, onClose, client }) {
  const { t } = useI18n();
  const [value, setValue] = useState(href || "");
  const [text, setText] = useState(initialText || "");
  const [openInNewTab, setOpenInNewTab] = useState(target === "_blank");
  const [results, setResults] = useState([]);
  const [searched, setSearched] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  // Empty value lists recent posts straight away; typing searches (debounced).
  useEffect(() => {
    if (!client || !client.searchLinks) return;
    let active = true;
    const timer = setTimeout(() => {
      client.searchLinks(value)
        .then(res => {
          if (!active) return;
          setResults((res && res.results) || []);
          setSearched(true);
          setActiveIndex(-1);
        })
        .catch(() => { if (active) { setResults([]); setSearched(true); } });
    }, value ? 200 : 0);
    return () => { active = false; clearTimeout(timer); };
  }, [value, client]);

  const apply = (url, label = text) => {
    onApply({ href: url, text: label, target: openInNewTab ? "_blank" : undefined, rel: openInNewTab ? "noopener noreferrer" : undefined });
    onClose();
  };

  const selectPost = post => {
    setValue(post.link);
    if (!text) setText(post.title);
    apply(post.link, text || post.title);
  };

  const onKeyDown = e => {
    if (!results.length) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex(i => (i + 1 < results.length ? i + 1 : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex(i => (i - 1 >= 0 ? i - 1 : results.length - 1));
    } else if (e.key === "Enter" && activeIndex >= 0 && results[activeIndex]) {
      e.preventDefault();
      selectPost(results[activeIndex]);
    }
  };

  const submit = e => {
    e.preventDefault();
    if (activeIndex >= 0 && results[activeIndex]) {
      selectPost(results[activeIndex]);
    } else {
      apply(value);
    }
  };

  const showList = !!(client && client.searchLinks) && searched;

  return (
    <Dialog title={t("editor.toolbar.link")} onClose={onClose}>
      <form onSubmit={submit} className={styles.dialogBody} onKeyDown={onKeyDown}>
        <input
          autoFocus
          className={styles.input}
          value={value}
          onChange={e => setValue(e.target.value)}
          placeholder={t("editor.link.searchOrUrl", "Search posts or paste URL...")}
          aria-label={t("editor.link.url", "Link address")}
          dir="ltr"
        />
        <input
          className={styles.input}
          value={text}
          onChange={e => setText(e.target.value)}
          placeholder={t("editor.link.textPlaceholder", "Text to display...")}
          aria-label={t("editor.link.text", "Text to display")}
        />
        <label>
          <input type="checkbox" checked={openInNewTab} onChange={e => setOpenInNewTab(e.target.checked)} />
          {" "}{t("editor.link.openInNewTab", "Open in new tab")}
        </label>
        {showList && !value && results.length > 0 && <div>{t("editor.link.recentPosts", "Recent posts")}</div>}
        {showList && results.length > 0 && (
          <div className={styles.linkResults} role="listbox">
            {results.map((r, idx) => (
              <button
                key={r.id}
                type="button"
                className={`${styles.linkResultItem} ${idx === activeIndex ? styles.linkResultActive : ""}`}
                onClick={() => selectPost(r)}
                onMouseEnter={() => setActiveIndex(idx)}
              >
                <span className={styles.linkResultTitle}>{r.title}</span>
                <span className={styles.linkResultBadge}>{r.type}</span>
              </button>
            ))}
          </div>
        )}
        {showList && value && results.length === 0 && <div role="status">{t("editor.link.noResults", "No posts found")}</div>}
        <div className={styles.dialogFoot}>
          {hasLink && <button type="button" className={styles.smallBtn} onClick={() => { onRemove(); onClose(); }}>{t("editor.toolbar.removeLink")}</button>}
          <span className={styles.spacer} />
          <button type="submit" className={styles.primaryBtn}>{t("editor.toolbar.apply")}</button>
        </div>
      </form>
    </Dialog>
  );
}

export function VideoDialog({ onInsert, onClose }) {
  const { t } = useI18n();
  const [value, setValue] = useState("");
  const [error, setError] = useState(false);
  const submit = e => {
    e.preventDefault();
    if (onInsert(value)) onClose(); else setError(true);
  };
  return (
    <Dialog title={t("editor.toolbar.video")} onClose={onClose}>
      <form onSubmit={submit} className={styles.dialogBody}>
        <input className={styles.input} value={value} onChange={e => { setValue(e.target.value); setError(false); }} placeholder={t("editor.toolbar.videoPlaceholder")} aria-label={t("editor.toolbar.video")} dir="ltr" />
        {error && <p className={styles.errorText} role="alert">{t("editor.toolbar.videoUnsupported")}</p>}
        <div className={styles.dialogFoot}>
          <span className={styles.spacer} />
          <button type="submit" className={styles.primaryBtn}>{t("editor.toolbar.insert")}</button>
        </div>
      </form>
    </Dialog>
  );
}

export function WordCountDialog({ stats, onClose }) {
  const { t, locale } = useI18n();
  const fmt = n => new Intl.NumberFormat(locale).format(n);
  const rows = [["words", stats.words], ["characters", stats.chars], ["charactersNoSpaces", stats.charsNoSpaces], ["paragraphs", stats.paragraphs]];
  return (
    <Dialog title={t("editor.menu.wordCount")} onClose={onClose}>
      <dl className={styles.statList}>
        {rows.map(([k, v]) => (<div key={k} className={styles.statRow}><dt>{t(`editor.wordCount.${k}`)}</dt><dd>{fmt(v)}</dd></div>))}
      </dl>
    </Dialog>
  );
}

export function ShortcutsDialog({ onClose }) {
  const { t } = useI18n();
  return (
    <Dialog title={t("editor.menu.shortcuts")} onClose={onClose} wide>
      <ul className={styles.shortcutList}>
        {SHORTCUTS.map(([label, keys]) => (
          <li key={label + keys} className={styles.statRow}><span>{t(label)}</span><kbd className={styles.kbd}>{shortcutLabel(keys)}</kbd></li>
        ))}
      </ul>
    </Dialog>
  );
}

// ---------------------------------------------------------------- resizable panes

/**
 * Vertical splitter between a side pane and the page. `side` is the pane's logical side
 * ("start" for the outline, "end" for Details), so dragging and arrow keys also work mirrored
 * in right-to-left. Double click resets the width.
 */
export function Splitter({ side, value, min, max, onChange, onReset, label }) {
  const drag = useRef(null);
  const sign = el => (side === "start" ? 1 : -1) * (getComputedStyle(el).direction === "rtl" ? -1 : 1);
  const clamp = v => Math.min(max, Math.max(min, Math.round(v)));
  return (
    <div role="separator" aria-orientation="vertical" aria-label={label} aria-valuenow={Math.round(value)} aria-valuemin={min} aria-valuemax={max} tabIndex={0}
      className={styles.splitter}
      onPointerDown={e => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, v: value, s: sign(e.currentTarget) }; }}
      onPointerMove={e => { if (drag.current) onChange(clamp(drag.current.v + (e.clientX - drag.current.x) * drag.current.s)); }}
      onPointerUp={e => { drag.current = null; if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId); }}
      onPointerCancel={() => { drag.current = null; }}
      onDoubleClick={onReset}
      onKeyDown={e => {
        const step = e.shiftKey ? 4 : 16;
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); onChange(clamp(value + (e.key === "ArrowRight" ? step : -step) * sign(e.currentTarget))); }
        else if (e.key === "Home") { e.preventDefault(); onChange(min); }
        else if (e.key === "End") { e.preventDefault(); onChange(max); }
        else if (e.key === "Enter") { e.preventDefault(); onReset(); }
      }} />
  );
}
