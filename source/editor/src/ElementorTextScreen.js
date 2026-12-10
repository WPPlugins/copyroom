"use client";

/**
 * Elementor text mode: the texts of an Elementor page as a list of fields in page order, grouped
 * by section, edited without touching the layout. Only changed fields are sent, together with
 * the version they were loaded at; the site refuses the save (409) if the page changed since,
 * or while the page is open in Elementor or has unpublished Elementor changes.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { safeHttpUrl } from "../lib/safeUrl";
import { useEditor, useEditorState, EditorContent } from "@tiptap/react";
import { useI18n } from "../lib/i18n";
import { EditorHeader, Splitter, LinkDialog, WordCountDialog } from "./EditorChrome";
import PreviewScreen from "./PreviewScreen";
import Icon from "./Icons";
import { errorText } from "./EditorScreen";
import { DropdownButton } from "./Menus";
import { FieldAi, plainCapture, plainApply, richCapture, richApply, richTrack, useElementorWritingHelp } from "./ElementorWritingHelp";
import { readDraft, writeDraft, clearDraft, toLocalInput, fromWpGmt } from "./editorUtils";
import {
  widgetName, reasonKey, lockReason, settingPart, groupFields, cleanPlain, changedFields, reapplyChanges,
  baseValues, valueText, textStats, elementorDraftKey, richMode, richExtensions, richContent, richHtml,
  richRoundTrips, BLOCKER_CODES,
} from "./elementorText";
import styles from "./ContentEditor.module.css";
import { addElementorSchedule } from "./editionExtras";

const DETAILS_W = { def: 320, min: 260, max: 560 };
const DRAFTLIKE = ["draft", "pending", "auto-draft"];

function readPref(key, fallback) {
  try { return window.localStorage.getItem(key) || fallback; } catch { return fallback; }
}
function writePref(key, value) {
  try { window.localStorage.setItem(key, String(value)); } catch { /* storage unavailable */ }
}

// ---------------------------------------------------------------- fields

function FieldLabel({ field, fields, htmlFor, id }) {
  const { t } = useI18n();
  const part = settingPart(field, fields);
  const partText = part ? t(`editor.elementor.part.${part.key}`, { n: part.number || "" }).trim() : "";
  const Tag = htmlFor ? "label" : "span";
  return (
    <Tag className={styles.elFieldLabel} htmlFor={htmlFor} id={id}>
      <span className={styles.elWidget}>{widgetName(t, field.widget, field.label)}</span>
      {partText && <span>{partText}</span>}
    </Tag>
  );
}

function PlainField({ field, fields, value, onChange, disabled, ai, aiPanel }) {
  const ref = useRef(null);
  const id = `el-${field.id.replace(/[^\w-]/g, "_")}`;
  const valueRef = useRef(value);
  const onChangeRef = useRef(onChange);
  useEffect(() => { valueRef.current = value; onChangeRef.current = onChange; }, [value, onChange]);
  const capture = () => plainCapture(ref, valueRef);
  const makeApply = captured => payload => plainApply(captured, payload, valueRef, onChangeRef);
  // Grow with the text instead of scrolling inside a small box.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);
  return (
    <div className={styles.elField} data-field={field.id}>
      <div className={styles.elLabelRow}>
        <FieldLabel field={field} fields={fields} htmlFor={id} />
        {ai && !disabled && <FieldAi ai={ai} field={field} start={(action, tone) => ai.start(field, action, tone, capture, makeApply)} />}
      </div>
      <textarea ref={ref} id={id} rows={1} dir="auto" className={`${styles.elInput} ${field.widget === "heading" ? styles.elInputHeading : ""}`}
        value={value} disabled={disabled}
        onKeyDown={e => { if (e.key === "Enter") e.preventDefault(); }}
        onChange={e => onChange(cleanPlain(e.target.value))} />
      {aiPanel}
    </div>
  );
}

function RichToolbar({ editor, mode, onLink }) {
  const { t } = useI18n();
  const f = useEditorState({
    editor,
    selector: ({ editor: e }) => ({ bold: e.isActive("bold"), italic: e.isActive("italic"), underline: e.isActive("underline"), link: e.isActive("link"), bullets: e.isActive("bulletList"), numbers: e.isActive("orderedList") }),
  }) || {};
  const btn = (name, label, active, fn) => (
    <button type="button" className={`${styles.tb} ${active ? styles.tbActive : ""}`} aria-pressed={!!active} aria-label={label} title={label}
      onMouseDown={e => e.preventDefault()} onClick={() => fn(editor.chain().focus()).run()}>
      <Icon name={name} size={16} />
    </button>
  );
  return (
    <div className={styles.elRichBar} role="toolbar" aria-label={t("editor.elementor.formatting")}>
      {btn("bold", t("editor.toolbar.bold"), f.bold, c => c.toggleBold())}
      {btn("italic", t("editor.toolbar.italic"), f.italic, c => c.toggleItalic())}
      {btn("underline", t("editor.toolbar.underline"), f.underline, c => c.toggleUnderline())}
      <button type="button" className={`${styles.tb} ${f.link ? styles.tbActive : ""}`} aria-pressed={!!f.link} aria-label={t("editor.toolbar.link")} title={t("editor.toolbar.link")}
        onMouseDown={e => e.preventDefault()} onClick={onLink}>
        <Icon name="link" size={16} />
      </button>
      {mode === "block" && btn("bullets", t("editor.toolbar.bulletList"), f.bullets, c => c.toggleBulletList())}
      {mode === "block" && btn("numbers", t("editor.toolbar.orderedList"), f.numbers, c => c.toggleOrderedList())}
    </div>
  );
}

function RichField({ field, fields, value, onChange, disabled, rtl, ai, aiPanel }) {
  // The mode comes from the loaded value and stays fixed, so a heading never gains a <p>.
  const [mode] = useState(() => richMode(field.value));
  const [focused, setFocused] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const onChangeRef = useRef(onChange);
  useEffect(() => { onChangeRef.current = onChange; }, [onChange]);
  const labelId = `el-${field.id.replace(/[^\w-]/g, "_")}-label`;
  const editor = useEditor({
    extensions: richExtensions(mode),
    content: richContent(value, mode),
    immediatelyRender: false,
    editable: !disabled,
    editorProps: { attributes: { class: styles.elRich, dir: "auto", "aria-labelledby": labelId, role: "textbox", "aria-multiline": mode === "block" ? "true" : "false" } },
    onUpdate: ({ editor: e }) => onChangeRef.current(richHtml(e, mode)),
    onFocus: () => setFocused(true),
    onBlur: () => setFocused(false),
  }, []);
  useEffect(() => { if (editor) editor.setEditable(!disabled); }, [editor, disabled]);
  // Values replaced from outside (restore, reload after save) are loaded without an update event.
  useEffect(() => {
    if (!editor) return;
    if (richHtml(editor, mode) !== value) editor.commands.setContent(richContent(value, mode), { emitUpdate: false });
  }, [editor, value, mode]);
  const href = editor && editor.isActive("link") ? editor.getAttributes("link").href : "";
  // A focused field works on the selection (or the paragraph at the cursor); otherwise on all of it.
  const capture = () => richCapture(editor);
  const makeApply = captured => richApply(editor, captured);
  const track = captured => richTrack(editor, captured);
  return (
    <div className={`${styles.elField} ${focused ? styles.elFieldFocus : ""}`} data-field={field.id} dir={rtl ? "rtl" : undefined}>
      <div className={styles.elLabelRow}>
        <FieldLabel field={field} fields={fields} id={labelId} />
        {ai && editor && !disabled && <FieldAi ai={ai} field={field} start={(action, tone) => ai.start(field, action, tone, capture, makeApply, track)} />}
      </div>
      {editor && !disabled && <RichToolbar editor={editor} mode={mode} onLink={() => setLinkOpen(true)} />}
      <div className={styles.elRichWrap}><EditorContent editor={editor} /></div>
      {linkOpen && editor && (
        <LinkDialog href={href} hasLink={!!href}
          onApply={v => { const url = v.trim(); if (url) editor.chain().focus().extendMarkRange("link").setLink({ href: url }).run(); else editor.chain().focus().extendMarkRange("link").unsetLink().run(); }}
          onRemove={() => editor.chain().focus().extendMarkRange("link").unsetLink().run()}
          onClose={() => setLinkOpen(false)} />
      )}
      {aiPanel}
    </div>
  );
}

function LockedItem({ widget, label, part, reason, text, name }) {
  const { t } = useI18n();
  return (
    <div className={`${styles.elField} ${styles.elLocked}`} data-locked={reason}>
      <span className={styles.elFieldLabel}>
        <span className={styles.elWidget}>{name || widgetName(t, widget, label)}</span>
        {part && <span>{part}</span>}
        <span className={styles.elLockTag}>{t("editor.elementor.lockedTag")}</span>
      </span>
      {text && <p className={styles.elLockedText} dir="auto">{text}</p>}
      <p className={styles.elReason}>{t(reasonKey(reason, widget), { name: name || widgetName(t, widget, label) })}</p>
    </div>
  );
}

// ---------------------------------------------------------------- screen

export default function ElementorTextScreen({ client, postId, type, me, onBack }) {
  const { t, locale } = useI18n();
  const caps = (me && me.capabilities && me.capabilities[type]) || {};
  const rtl = !!(me && me.rtl);
  const [doc, setDoc] = useState(null);
  const [base, setBase] = useState({});
  const [values, setValues] = useState({});
  const [title, setTitle] = useState("");
  const [baseTitle, setBaseTitle] = useState("");
  const [scheduleAt, setScheduleAt] = useState(null);
  const [blockers, setBlockers] = useState([]);
  const [loadError, setLoadError] = useState(null);
  const [saving, setSaving] = useState(null);
  const [message, setMessage] = useState(null);
  const [conflict, setConflict] = useState(null); // action that hit editor_conflict
  const [restore, setRestore] = useState(null);
  const [preview, setPreview] = useState(null);
  const [showDetails, setShowDetails] = useState(false);
  const [detailsW, setDetailsW] = useState(() => { const n = Number(readPref("pax_editor_details_w", String(DETAILS_W.def))); return n >= DETAILS_W.min && n <= DETAILS_W.max ? n : DETAILS_W.def; });
  const [compact, setCompact] = useState(() => readPref("pax_editor_compact", "0") === "1");
  const [dialog, setDialog] = useState(null);
  const [now, setNow] = useState(() => Date.now());

  // Refs mirror state for handlers that run after an await (save, conflict recovery).
  const live = useRef({ doc: null, base: {}, values: {}, title: "", baseTitle: "", scheduleAt: null, saving: null });
  useEffect(() => { live.current = { doc, base, values, title, baseTitle, scheduleAt, saving }; }, [doc, base, values, title, baseTitle, scheduleAt, saving]);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30 * 1000);
    return () => clearInterval(id);
  }, []);

  /** Take a fresh copy from the site as the new baseline; `vals` overrides the field values. */
  const adopt = useCallback((d, vals) => {
    const b = baseValues(d.fields);
    const v = vals || b;
    live.current = { ...live.current, doc: d, base: b, values: v };
    setDoc(d);
    setBase(b);
    setValues(v);
    setBlockers(d.blockers || []);
    setScheduleAt(d.status === "future" ? fromWpGmt(d.date_gmt) : null);
  }, []);

  // ---------------------------------------------------------------- load
  useEffect(() => {
    let cancelled = false;
    client.getElementor(postId)
      .then(d => {
        if (cancelled) return;
        adopt(d);
        setTitle(d.title || "");
        setBaseTitle(d.title || "");
        const draft = readDraft(elementorDraftKey(postId, d.version));
        if (draft && ((draft.changes && Object.keys(draft.changes).length) || (typeof draft.title === "string" && draft.title !== (d.title || "")))) setRestore(draft);
      })
      .catch(err => { if (!cancelled) setLoadError(err); });
    return () => { cancelled = true; };
  }, [client, postId, adopt]);

  const fields = useMemo(() => (doc ? doc.fields || [] : []), [doc]);
  // Rich fields the small editor would change on load are shown locked instead.
  const complex = useMemo(() => {
    const out = new Set();
    for (const f of fields) if (f.kind === "rich" && !lockReason(f) && !richRoundTrips(f.value)) out.add(f.id);
    return out;
  }, [fields]);
  const editable = useMemo(() => fields.filter(f => !lockReason(f) && !complex.has(f.id)), [fields, complex]);
  const changes = useMemo(() => changedFields(editable, values, base), [editable, values, base]);
  const changeCount = Object.keys(changes).length;
  const titleChanged = title !== baseTitle;
  const dirty = changeCount > 0 || titleChanged;
  const draftKeyNow = doc ? elementorDraftKey(postId, doc.version) : null;

  // ---------------------------------------------------------------- local autosave
  useEffect(() => {
    if (!draftKeyNow || restore) return undefined;
    const id = setTimeout(() => {
      if (dirty) writeDraft(draftKeyNow, { changes, title });
      else clearDraft(draftKeyNow);
    }, 800);
    return () => clearTimeout(id);
  }, [draftKeyNow, dirty, changes, title, restore]);

  useEffect(() => {
    const h = e => {
      const c = live.current;
      if (c.doc && (c.title !== c.baseTitle || Object.keys(changedFields(c.doc.fields, c.values, c.base)).length)) { e.preventDefault(); e.returnValue = ""; }
    };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, []);

  const setField = useCallback((id, v) => setValues(prev => (prev[id] === v ? prev : { ...prev, [id]: v })), []);

  // ---------------------------------------------------------------- writing help (AI): see ElementorWritingHelp.js
  const { aiVisible, aiReason, aiStart, aiPanelFor } = useElementorWritingHelp({ t, locale, postId, type, live, setMessage, values, setField });

  // ---------------------------------------------------------------- save
  const save = useCallback(async action => {
    const cur = live.current;
    if (!cur.doc || cur.saving) return;
    const sentValues = cur.values;
    const sentChanges = changedFields(cur.doc.fields.filter(f => !lockReason(f) && !complex.has(f.id)), cur.values, cur.base);
    const body = { version: cur.doc.version, changes: sentChanges };
    if (cur.title !== cur.baseTitle) body.title = cur.title;
    const status = cur.doc.status;
    if (action === "draft") body.status = "draft";
    if (action === "pending") body.status = "pending";
    if (action === "publish") body.status = "publish";
    addElementorSchedule(body, { action, status, cur });   // scheduling (not in the Copyroom free plugin)
    if (!Object.keys(sentChanges).length && body.title === undefined && (!body.status || (body.status === status && body.status !== "future"))) {
      setMessage({ kind: "ok", text: t("editor.elementor.nothingToSave") });
      return;
    }
    setSaving(action);
    live.current = { ...live.current, saving: action };
    setMessage(null);
    const oldKey = elementorDraftKey(postId, cur.doc.version);
    try {
      const r = await client.saveElementor(postId, body);
      clearDraft(oldKey);
      let latest = null;
      try { latest = await client.getElementor(postId); } catch { /* keep what we sent as the baseline */ }
      const typedSince = live.current.values;
      if (latest) {
        // Keep anything typed while the save was in flight; take the site's copy for the rest
        // (rich text may come back filtered by WordPress for accounts without unfiltered_html).
        const merged = {};
        for (const f of latest.fields || []) merged[f.id] = typedSince[f.id] !== undefined && typedSince[f.id] !== sentValues[f.id] ? typedSince[f.id] : f.value;
        adopt(latest, merged);
      } else {
        const d = { ...cur.doc, version: r.version, status: body.status || status, title: body.title !== undefined ? body.title : cur.doc.title };
        const nb = { ...cur.base, ...sentChanges };
        live.current = { ...live.current, doc: d, base: nb };
        setDoc(d);
        setBase(nb);
      }
      // post_update_failed: the texts are stored under r.version, but the title/status update was not.
      const partial = r && r.warning === "post_update_failed";
      const newTitle = latest ? latest.title || "" : body.title !== undefined && !partial ? body.title : cur.baseTitle;
      setBaseTitle(newTitle);
      if (live.current.title === cur.title && !partial) setTitle(newTitle);
      setConflict(null);
      if (partial) {
        setMessage({ kind: "error", text: t("editor.elementor.postUpdateFailed") });
        return;
      }
      setMessage({ kind: "ok", text: t(`editor.saved.${action}`) });
    } catch (err) {
      if (err.code === "editor_conflict") setConflict(action);
      else if (BLOCKER_CODES[err.code]) setBlockers(b => (b.includes(BLOCKER_CODES[err.code]) ? b : [...b, BLOCKER_CODES[err.code]]));
      else setMessage({ kind: "error", text: errorText(t, err) });
    } finally {
      setSaving(null);
      live.current = { ...live.current, saving: null };
    }
  }, [client, postId, complex, adopt, t]);

  // Conflict: start again from the site's copy, or put my changes on top of it.
  const loadLatest = async () => {
    try {
      const d = await client.getElementor(postId);
      if (live.current.doc) clearDraft(elementorDraftKey(postId, live.current.doc.version));
      adopt(d);
      setTitle(d.title || "");
      setBaseTitle(d.title || "");
      setConflict(null);
      setMessage(null);
    } catch (err) {
      setMessage({ kind: "error", text: errorText(t, err) });
    }
  };
  const keepMine = async () => {
    const action = conflict;
    const cur = live.current;
    const mine = changedFields(cur.doc.fields, cur.values, cur.base);
    try {
      const d = await client.getElementor(postId);
      const { values: v, dropped } = reapplyChanges(d.fields, mine);
      adopt(d, v);
      setBaseTitle(d.title || "");
      setConflict(null);
      if (dropped.length) {
        setMessage({ kind: "error", text: t("editor.elementor.conflictDropped", { count: dropped.length }) });
        return;
      }
      await save(action);
    } catch (err) {
      setMessage({ kind: "error", text: errorText(t, err) });
    }
  };

  // Blockers are re-checked on request; edits stay in place.
  const recheck = async () => {
    try {
      const d = await client.getElementor(postId);
      if (d.version === (live.current.doc && live.current.doc.version)) setBlockers(d.blockers || []);
      else if (!Object.keys(changedFields(live.current.doc.fields, live.current.values, live.current.base)).length) {
        // A typed title stays; only its baseline moves to the site's copy.
        const keepTitle = live.current.title !== live.current.baseTitle;
        adopt(d);
        if (!keepTitle) setTitle(d.title || "");
        setBaseTitle(d.title || "");
      }
      else { setBlockers(d.blockers || []); setConflict("update"); }
    } catch (err) {
      setMessage({ kind: "error", text: errorText(t, err) });
    }
  };

  // ---------------------------------------------------------------- preview
  const openPreview = useCallback(async () => {
    const cur = live.current;
    if (!cur.doc) return;
    setPreview({ url: null, busy: true, error: null });
    try {
      const ch = changedFields(cur.doc.fields.filter(f => !lockReason(f) && !complex.has(f.id)), cur.values, cur.base);
      const r = await client.preview({ post_id: postId, title: cur.title, elementor: { post_id: postId, version: cur.doc.version, changes: ch } });
      setPreview({ url: r.url, busy: false, error: null });
    } catch (err) {
      setPreview({ url: null, busy: false, error: errorText(t, err) });
    }
  }, [client, postId, complex, t]);

  useEffect(() => {
    const h = e => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod || e.altKey) return;
      const k = e.key.toLowerCase();
      const d = live.current.doc;
      if (k === "s" && !e.shiftKey) {
        e.preventDefault();
        if (!d || blockers.length) return;
        if (DRAFTLIKE.includes(d.status)) save("draft"); else setMessage({ kind: "ok", text: t("editor.saveHint") });
      } else if (k === "p" && e.shiftKey) { e.preventDefault(); openPreview(); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [save, openPreview, blockers, t]);

  const goBack = () => {
    if (dirty && !window.confirm(t("editor.confirmLeave"))) return;
    onBack();
  };
  const toggleCompact = () => setCompact(v => { writePref("pax_editor_compact", v ? "0" : "1"); return !v; });
  const resizeDetails = w => { setDetailsW(w); writePref("pax_editor_details_w", w); };

  // ---------------------------------------------------------------- render
  if (loadError) {
    return (
      <div className={styles.screenMessage}>
        <p>{errorText(t, loadError)}</p>
        <button type="button" className={styles.smallBtn} onClick={onBack}>{t("editor.backToList")}</button>
      </div>
    );
  }
  if (!doc) return <div className={styles.screenMessage}>{t("editor.loading")}</div>;

  const status = doc.status || "draft";
  const canPublish = doc.can_publish !== undefined ? !!doc.can_publish : !!caps.publish;
  const future = scheduleAt && scheduleAt.getTime() > now + 60 * 1000;
  const busy = !!saving;
  const blocked = blockers.length > 0;
  const draftLike = DRAFTLIKE.includes(status);

  let primary;
  if (status === "publish") primary = { action: "update", label: t("editor.actions.update") };
  else if (status === "future") primary = { action: "update", label: t("editor.actions.updateSchedule") };
  else if (!canPublish) primary = { action: "pending", label: status === "pending" ? t("editor.actions.update") : t("editor.actions.submit") };
  else if (future) primary = { action: "schedule", label: t("editor.actions.schedule") };
  else primary = { action: "publish", label: t("editor.actions.publish") };
  const secondary = [
    { label: t("editor.actions.saveDraft"), shortcut: "Mod+S", hidden: !draftLike, onSelect: () => save("draft") },
    { label: t("editor.actions.switchToDraft"), hidden: !(canPublish && (status === "publish" || status === "future")), onSelect: () => save("draft") },
  ].filter(x => !x.hidden);

  const stats = textStats(fields, values);
  const saveText = saving ? t("editor.saving") : dirty ? t("editor.elementor.unsavedCount", { count: changeCount + (titleChanged ? 1 : 0) }) : t("editor.allSaved");
  const { sections, rest } = groupFields(fields, doc.skipped);

  const aiField = aiVisible && !blocked ? { reason: aiReason, start: aiStart } : null;
  const renderField = f => {
    const reason = lockReason(f) || (complex.has(f.id) ? "complex_formatting" : null);
    if (reason) {
      const part = settingPart(f, fields);
      return <LockedItem key={f.id} widget={f.widget} label={f.label} reason={reason} text={valueText(f, f.value)}
        part={part ? t(`editor.elementor.part.${part.key}`, { n: part.number || "" }).trim() : ""} />;
    }
    const v = values[f.id] !== undefined ? values[f.id] : f.value;
    if (f.kind === "rich") return <RichField key={f.id} field={f} fields={fields} value={v} onChange={x => setField(f.id, x)} rtl={rtl} ai={aiField} aiPanel={aiPanelFor(f)} />;
    return <PlainField key={f.id} field={f} fields={fields} value={v} onChange={x => setField(f.id, x)} ai={aiField} aiPanel={aiPanelFor(f)} />;
  };
  const renderSkipped = (s, i) => (
    <LockedItem key={`s-${s.element_id || i}-${i}`} widget={s.widget} label={s.label} reason={s.reason} />
  );

  return (
    <div className={styles.docs} data-mode="elementor-text">
      <div className={styles.chrome}>
        <EditorHeader
          title={title} onTitle={v => setTitle(v)} onTitleEnter={() => { const el = document.querySelector(`.${styles.elBody} textarea, .${styles.elBody} [contenteditable="true"]`); if (el) el.focus(); }}
          placeholder={t(type === "page" ? "editor.header.untitledPage" : "editor.header.untitledPost")}
          readOnly={false} status={status} saveText={saveText} onBack={goBack}
          compact={compact} onToggleCompact={toggleCompact}
          words={stats.words} onWordCount={() => setDialog("words")} showDetails={showDetails} onToggleDetails={() => setShowDetails(v => !v)}
          primary={primary} onSave={save} secondary={secondary} busy={busy || blocked}
          onPreview={openPreview} previewBusy={!!(preview && preview.busy)}
        />
        {!compact && (
          <div className={styles.elModeBar}>
            <strong>{t("editor.elementor.modeTitle")}</strong>
            <span>{t("editor.elementor.modeHint", { count: editable.length })}</span>
          </div>
        )}
        {message && <div className={message.kind === "error" ? styles.bannerError : styles.bannerOk} role={message.kind === "error" ? "alert" : "status"}>{message.text}</div>}
        {blockers.map(b => (
          <div key={b} className={styles.bannerError} role="alert" data-blocker={b}>
            {t(`editor.elementor.blocker.${b}`)}
            <button type="button" className={styles.smallBtn} onClick={recheck}>{t("editor.elementor.checkAgain")}</button>
          </div>
        ))}
        {conflict && (
          <div className={styles.bannerError} role="alert">
            {t("editor.elementor.conflict")}
            <button type="button" className={styles.smallBtn} onClick={loadLatest}>{t("editor.conflict.loadLatest")}</button>
            <button type="button" className={styles.smallBtn} onClick={keepMine}>{t("editor.conflict.overwrite")}</button>
          </div>
        )}
        {restore && (
          <div className={styles.bannerInfo} role="status">
            {t("editor.restore.text")}
            <button type="button" className={styles.smallBtn} onClick={() => {
              const { values: v } = reapplyChanges(fields.filter(f => !complex.has(f.id)), restore.changes || {});
              setValues(v);
              if (typeof restore.title === "string") setTitle(restore.title);
              setRestore(null);
            }}>{t("editor.restore.restore")}</button>
            <button type="button" className={styles.smallBtn} onClick={() => { clearDraft(draftKeyNow); setRestore(null); }}>{t("editor.restore.discard")}</button>
          </div>
        )}
      </div>

      <div className={styles.workspace}>
        <main className={styles.canvasPane}>
          <div className={styles.pageWrap}>
            <div className={`${styles.page} ${styles.elBody}`} dir={rtl ? "rtl" : "ltr"} aria-label={t("editor.elementor.fieldsLabel")}>
              {!fields.length && !rest.length && <p className={styles.muted}>{t("editor.elementor.empty")}</p>}
              {sections.map((s, i) => {
                // Unnamed sections are numbered here, in the viewer's language.
                const heading = s.label || (s.kind === "item" ? t("editor.elementor.part.item", { n: s.index || i + 1 }) : t("editor.elementor.section", { n: s.index || i + 1 }));
                return (
                  <section key={`${s.id}-${i}`} className={styles.elSection} aria-label={heading}>
                    <h2 className={styles.elSectionTitle} dir="auto">{heading}</h2>
                    {s.fields.map(renderField)}
                    {s.skipped.map(renderSkipped)}
                  </section>
                );
              })}
              {rest.length > 0 && (
                <section className={styles.elSection} aria-label={t("editor.elementor.otherParts")}>
                  <h2 className={styles.elSectionTitle}>{t("editor.elementor.otherParts")}</h2>
                  {rest.map(renderSkipped)}
                </section>
              )}
            </div>
          </div>
        </main>

        {showDetails && (
          <>
            <Splitter side="end" value={detailsW} min={DETAILS_W.min} max={DETAILS_W.max} onChange={resizeDetails} onReset={() => resizeDetails(DETAILS_W.def)} label={t("editor.panes.resizeDetails")} />
            <aside className={styles.detailsPane} style={{ "--pane-w": `${detailsW}px` }} aria-label={t("editor.settings.label")}>
              <div className={styles.paneHead}>
                <h2 className={styles.paneTitle}>{t("editor.header.details")}</h2>
                <button type="button" className={styles.headerIcon} onClick={() => setShowDetails(false)} aria-label={t("editor.header.detailsClose")} title={t("editor.header.detailsClose")}><Icon name="close" size={18} /></button>
              </div>
              <div className={styles.settings}>
                <section className={styles.settingsSection}>
                  <h3>{t("editor.settings.status")}</h3>
                  <p className={styles.settingsValue}>{t(`editor.status.${status}`)}</p>
                  {canPublish && (
                    <label className={styles.field}>
                      <span>{t("editor.settings.scheduleAt")}</span>
                      <input type="datetime-local" value={toLocalInput(scheduleAt)} onChange={e => setScheduleAt(e.target.value ? new Date(e.target.value) : null)} />
                      <small className={styles.muted}>{t("editor.settings.scheduleHint")}</small>
                    </label>
                  )}
                  {doc.link && status === "publish" && <a className={styles.link} href={safeHttpUrl(doc.link)} target="_blank" rel="noopener noreferrer">{t("editor.settings.viewLive")}</a>}
                </section>
                <section className={styles.settingsSection}>
                  <h3>{t("editor.elementor.layoutTitle")}</h3>
                  <p className={styles.muted}>{t("editor.elementor.layoutHint")}</p>
                </section>
              </div>
            </aside>
          </>
        )}
      </div>

      {preview && <PreviewScreen state={preview} title={title} status={status} onClose={() => setPreview(null)} onReload={openPreview} />}
      {dialog === "words" && <WordCountDialog stats={stats} onClose={() => setDialog(null)} />}
    </div>
  );
}
