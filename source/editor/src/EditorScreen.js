"use client";

/**
 * One post or page in the editor: loads it from the site, edits it as blocks, and saves,
 * publishes or schedules it straight to WordPress. Local autosave runs on every change;
 * remote autosave only for drafts (a published post changes only when the client clicks Update).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useEditor, useEditorState, EditorContent } from "@tiptap/react";
import { closeHistory } from "@tiptap/pm/history";
import { useI18n } from "../lib/i18n";
import { baseExtensions } from "./schema";
import { nodeViews } from "./NodeViews";
import { loadContent, saveContent } from "./convert";
import { profileFor } from "./blocks";
import { parseDocumentFile, IMPORT_ACCEPT } from "./documentImport";
import { cleanPastedHtml, findMatches, replaceAll, draftKey, readDraft, writeDraft, clearDraft, fromWpGmt } from "./editorUtils";
import Toolbar, { ZOOMS } from "./Toolbar";
import { MenuBar } from "./Menus";
import { buildMenus } from "./docsMenus";
import { EditorHeader, Outline, Splitter, LinkDialog, VideoDialog, WordCountDialog, ShortcutsDialog } from "./EditorChrome";
import { run, useFormatState, documentStats } from "./docsCommands";
import PostSettings, { SEO_LIMITS } from "./PostSettings";
import BlockSettings, { useActiveBlockName } from "./BlockSettings";
import TableTools from "./TableTools";
import ColumnsTools from "./ColumnsTools";
import Icon from "./Icons";
import Ruler from "./Ruler";
import PreviewScreen from "./PreviewScreen";
import { buildThemeCss } from "./themeStyles";
import useWritingHelp from "./useWritingHelp";
import { addSaveExtras, timedAutosave } from "./editionExtras";
import { WritingAssistBridge, setBridge } from "./ai/WritingAssistContext";
import { useProDesign } from "./pro/ProDesign";
import SupportDrawer, { readSupport } from "./pro/SupportDrawer";
import { pushDismiss } from "./dismiss";
import { useGuides, GuideLayer, useRulerDragGuide } from "./pro/GuideLayer";
import { TableFormulas } from "./pro/tableFormulas";
import { DESIGN_CSS } from "./pro/designCss";
import { ImageIngest } from "./imageIngest";
import { openMediaLibrary } from "./mediaPicker";
import { ZenFocus, readingTime } from "./zen";
import { runPrePublishChecks } from "./prePublish";
import { PrePublishDialog } from "./PrePublishDialog";
import styles from "./ContentEditor.module.css";

const REMOTE_AUTOSAVE_MS = 60 * 1000;
const OUTLINE_W = { def: 256, min: 160, max: 420 };
const DETAILS_W = { def: 320, min: 260, max: 560 };
const PAGE_W = 816;

function readPref(key, fallback) {
  try { return window.localStorage.getItem(key) || fallback; } catch { return fallback; }
}
function writePref(key, value) {
  try { window.localStorage.setItem(key, String(value)); } catch { /* storage unavailable */ }
}
const DRAFTLIKE = ["draft", "pending", "auto-draft"];

function emptySettings() {
  return { slug: "", excerpt: "", categories: [], tags: [], featured: null, parent: 0, scheduleAt: null, template: "", seo: null };
}

function settingsFrom(post) {
  return {
    slug: post.slug || "",
    excerpt: post.excerpt || "",
    categories: post.categories || [],
    tags: post.tags || [],
    featured: post.featured_media || null,
    parent: post.parent || 0,
    scheduleAt: post.status === "future" ? fromWpGmt(post.date_gmt) : null,
    template: post.template || "",
    seo: post.seo || null,
  };
}

function FindReplace({ editor, onClose }) {
  const { t } = useI18n();
  const [find, setFind] = useState("");
  const [replace, setReplace] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [done, setDone] = useState(null);
  const count = useMemo(() => (editor ? findMatches(editor.state.doc, find, { caseSensitive }).length : 0), [editor, find, caseSensitive, done]); // eslint-disable-line react-hooks/exhaustive-deps
  const next = () => {
    const matches = findMatches(editor.state.doc, find, { caseSensitive });
    if (!matches.length) return;
    const after = matches.find(m => m.from > editor.state.selection.from) || matches[0];
    editor.chain().focus().setTextSelection(after).scrollIntoView().run();
  };
  const close = () => { onClose(); editor.commands.focus(); };   // the caret goes back to the page, where the last match is selected
  useEffect(() => {
    return pushDismiss(close);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className={styles.findFloat} role="search" onKeyDown={e => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); } }}>
      <input autoFocus className={styles.subbarInput} value={find} onChange={e => { setFind(e.target.value); setDone(null); }} placeholder={t("editor.find.find")} aria-label={t("editor.find.find")}
        onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); next(); } }} />
      <input className={styles.subbarInput} value={replace} onChange={e => setReplace(e.target.value)} placeholder={t("editor.find.replace")} aria-label={t("editor.find.replace")} />
      <label className={styles.check}><input type="checkbox" checked={caseSensitive} onChange={e => setCaseSensitive(e.target.checked)} /> {t("editor.find.matchCase")}</label>
      <span className={styles.muted}>{find ? t("editor.find.count", { count }) : ""}</span>
      <button type="button" className={styles.smallBtn} disabled={!count} onClick={next}>{t("editor.find.next")}</button>
      <button type="button" className={styles.smallBtn} disabled={!count || !editor.isEditable} onClick={() => setDone(replaceAll(editor, find, replace, { caseSensitive }))}>{t("editor.find.replaceAll")}</button>
      {done !== null && <span className={styles.muted}>{t("editor.find.replaced", { count: done })}</span>}
      <button type="button" className={styles.smallBtn} onClick={close} aria-label={t("editor.find.close")} title={t("editor.find.close")}>
        <Icon name="close" size={14} />
      </button>
    </div>
  );
}

export default function EditorScreen({ client, postId, type, me, onBack, themeStyles, onPostCreated }) {
  const { t, locale } = useI18n();
  const caps = (me && me.capabilities && me.capabilities[type]) || {};
  // Markup differs between WordPress versions: save in the form this site's block editor expects.
  const profile = useMemo(() => profileFor(me && me.wp_version), [me]);
  const canInteractiveTables = !!(me && me.features && me.features.interactive_tables >= 1);
  const [post, setPost] = useState(postId ? null : { id: null, type, status: "draft", can_publish: !!caps.publish });
  const [title, setTitle] = useState("");
  const [settings, setSettings] = useState(emptySettings());
  const [taxonomies, setTaxonomies] = useState({ categories: [], tags: [], pages: [], can_create_tags: false });
  const [loadError, setLoadError] = useState(null);
  const [readOnly, setReadOnly] = useState(null); // null | reason
  const [opaqueCount, setOpaqueCount] = useState(0);
  const [classicHtml, setClassicHtml] = useState(false); // older non-block HTML opened as one classic block
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(null);
  const [message, setMessage] = useState(null); // { kind: 'ok'|'error', text }
  const onPostCreatedRef = useRef(onPostCreated);
  useEffect(() => { onPostCreatedRef.current = onPostCreated; }, [onPostCreated]);
  // A success banner clears itself; errors stay until dismissed.
  useEffect(() => {
    if (!message || message.kind !== "ok") return undefined;
    const timer = setTimeout(() => setMessage(m => (m === message ? null : m)), 3500);
    return () => clearTimeout(timer);
  }, [message]);
  const [conflict, setConflict] = useState(null); // last action that hit 409
  const [restore, setRestore] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [uploadingFeatured, setUploadingFeatured] = useState(false);
  const [showFind, setShowFind] = useState(false);
  const [words, setWords] = useState(0);
  const brandSupport = useMemo(() => readSupport(), []);
  const [supportOpen, setSupportOpen] = useState(false);
  const [dialog, setDialog] = useState(null); // 'link' | 'video' | 'words' | 'shortcuts'
  const [preview, setPreview] = useState(null); // null | { url, busy, error }
  const wide = typeof window !== "undefined" && window.innerWidth >= 1100;
  const [showOutline, setShowOutline] = useState(() => readPref("pax_editor_outline", wide ? "1" : "0") === "1");
  const [showDetails, setShowDetails] = useState(false);
  const [zoom, setZoom] = useState(() => { const z = Number(readPref("pax_editor_zoom", "100")); return z === 0 || ZOOMS.includes(z) ? z : 100; }); // 0 = fit width
  const paneNumber = (key, def, min, max) => { const n = Number(readPref(key, String(def))); return n >= min && n <= max ? n : def; };
  const [outlineW, setOutlineW] = useState(() => paneNumber("pax_editor_outline_w", OUTLINE_W.def, OUTLINE_W.min, OUTLINE_W.max));
  const [detailsW, setDetailsW] = useState(() => paneNumber("pax_editor_details_w", DETAILS_W.def, DETAILS_W.min, DETAILS_W.max));
  const [compact, setCompact] = useState(() => readPref("pax_editor_compact", "0") === "1");
  const [zen, setZen] = useState(false);
  const [zenPinned, setZenPinned] = useState(() => { try { return window.localStorage.getItem("pax_editor_zen_pin") === "1"; } catch { return false; } });
  const toggleZenPin = useCallback(() => {
    setZenPinned((v) => { const n = !v; try { window.localStorage.setItem("pax_editor_zen_pin", n ? "1" : "0"); } catch {} return n; });
  }, []);
  const [prepublishResult, setPrepublishResult] = useState(null);
  const [pendingPublishAction, setPendingPublishAction] = useState(null);
  const [paneWidth, setPaneWidth] = useState(1000);
  const canvasRef = useRef(null);
  const [showRuler, setShowRuler] = useState(() => readPref("pax_editor_ruler", "1") === "1");
  const [rulerUnit, setRulerUnit] = useState(() => (readPref("pax_editor_ruler_unit", "in") === "cm" ? "cm" : "in"));
  const [pageWidth, setPageWidth] = useState(816);
  const pageRef = useRef(null);
  const [showGuides, setShowGuides] = useState(() => readPref("pax_editor_guides_show", "1") === "1");
  const { guides, addGuide, moveGuide, commitGuide, removeGuide, clearGuides } = useGuides(post && post.id ? post.id : null);
  const tableApi = useRef(null);
  const imageInput = useRef(null);
  const importInputRef = useRef(null);
  const coverInput = useRef(null);
  const rootRef = useRef(null);
  const chromeRef = useRef(null);

  const loadedRef = useRef(false);
  const [now, setNow] = useState(() => Date.now());
  const postRef = useRef(post);
  const stateRef = useRef({ title, settings, dirty, saving });
  useEffect(() => { postRef.current = post; }, [post]);
  useEffect(() => { stateRef.current = { title, settings, dirty, saving }; }, [title, settings, dirty, saving]);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30 * 1000);
    return () => clearInterval(id);
  }, []);

  const key = useMemo(() => draftKey(post && post.id ? post.id : postId, type), [post, postId, type]);

  const extensions = useMemo(() => [
    ...baseExtensions({ views: nodeViews, placeholder: t("editor.placeholder") }),
    WritingAssistBridge,
    ...(TableFormulas ? [TableFormulas] : []),
    ZenFocus.configure({ active: false }),
    ImageIngest.configure({
      client,
      getPostId: () => (postRef.current && postRef.current.id) || postId,
      onUploadStart: () => setUploading(true),
      onUploadEnd: () => setUploading(false),
      onError: (err) => setMessage({ kind: "error", text: errorText(t, err) }),
    }),
  ], []); // eslint-disable-line react-hooks/exhaustive-deps
  // Options are built once: passing new objects every render makes Tiptap re-apply them, which can
  // move focus back into the editor while the user types in the settings panel.
  const editorOptions = useMemo(() => ({
    extensions,
    immediatelyRender: false,
    editable: false,
    editorProps: {
      transformPastedHTML: cleanPastedHtml,
      attributes: { class: styles.prose, "aria-label": t("editor.contentLabel") },
    },
    onUpdate: ({ editor: e }) => {
      if (!loadedRef.current) return;
      setDirty(true);
      setWords(e.storage.characterCount.words());
    },
  }), [extensions]); // eslint-disable-line react-hooks/exhaustive-deps
  const editor = useEditor(editorOptions);

  useEffect(() => {
    if (!showDetails) return undefined;
    return pushDismiss(() => {
      setShowDetails(false);
      if (editor) editor.commands.focus();
    });
  }, [showDetails, editor]);

  const markDirty = useCallback(() => { if (loadedRef.current) setDirty(true); }, []);

  const toggleZen = useCallback((targetState) => {
    setZen(cur => {
      const next = typeof targetState === "boolean" ? targetState : !cur;
      if (editor && editor.commands.setZen) {
        editor.commands.setZen(next, canvasRef.current);
      }
      return next;
    });
  }, [editor]);

  useEffect(() => {
    if (!zen) return undefined;
    return pushDismiss(() => {
      toggleZen(false);
    });
  }, [zen, toggleZen]);

  // ---------------------------------------------------------------- load
  useEffect(() => {
    if (!editor) return undefined;
    let cancelled = false;
    (async () => {
      try {
        let p = postRef.current;
        if (postId) {
          p = await client.getPost(postId);
          if (cancelled) return;
          postRef.current = p;
          setPost(p);
          setTitle(p.title || "");
          setSettings(settingsFrom(p));
        }
        let ro = null;
        if (p.builder) {
          ro = "builder";
        } else if (p.content) {
          const loaded = loadContent(p.content, profile);
          editor.commands.setContent(loaded.doc, { emitUpdate: false });
          setOpaqueCount(loaded.opaqueCount);
          setClassicHtml(loaded.reason === "classic_html");
          if (loaded.readOnly) ro = loaded.reason || "classic_lossy";
        }
        setReadOnly(ro);
        editor.setEditable(!ro);
        setWords(editor.storage.characterCount.words());
        const draft = readDraft(draftKey(postId, type));
        const serverTime = p.modified_gmt ? fromWpGmt(p.modified_gmt) : null;
        if (!ro && draft && draft.doc && (!serverTime || draft.saved_at > serverTime.getTime())) setRestore(draft);
        loadedRef.current = true;
      } catch (err) {
        if (!cancelled) setLoadError(err);
      }
    })();
    client.taxonomies().then(tx => { if (!cancelled) setTaxonomies(tx); }).catch(() => {});
    return () => { cancelled = true; };
  }, [editor, client, postId, type, profile]);

  // ---------------------------------------------------------------- local autosave
  useEffect(() => {
    if (!editor || !dirty || readOnly) return undefined;
    const id = setTimeout(() => {
      const p = postRef.current || {};
      writeDraft(key, { title, doc: editor.getJSON(), settings: { ...settings, scheduleAt: settings.scheduleAt ? settings.scheduleAt.toISOString() : null }, base_modified: p.modified_gmt || null });
    }, 800);
    return () => clearTimeout(id);
  });

  // Leaving with unsaved changes.
  useEffect(() => {
    const h = e => { if (stateRef.current.dirty) { e.preventDefault(); e.returnValue = ""; } };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, []);

  // ---------------------------------------------------------------- save
  const save = useCallback(async (action, { force = false } = {}) => {
    if (!editor || readOnly) return;
    const { title: curTitle, settings: cur, saving: busy } = stateRef.current;
    if (busy && action === "autosave") return;
    setSaving(action);
    setMessage(null);
    try {
      const content = saveContent(editor.getJSON(), profile);
      let p = postRef.current;
      if (!p.id) {
        p = await client.createPost({ type, title: curTitle, content });
        if (onPostCreatedRef.current) onPostCreatedRef.current(p.id);   // host tracks the new id; props stay stable so the editor never remounts
        clearDraft(draftKey(null, type));
      }
      const body = {
        title: curTitle,
        content,
        excerpt: cur.excerpt,
        slug: cur.slug,
        featured_media: cur.featured ? cur.featured.id : 0,
        expected_modified_gmt: p.modified_gmt,
        expected_version: p.version,
      };
      if (p.type === "post") { body.categories = cur.categories; body.tags = cur.tags; }
      if (p.type === "page") { body.parent = cur.parent || 0; body.template = cur.template || ""; }
      if (action === "draft") body.status = "draft";
      if (action === "pending") body.status = "pending";
      if (action === "publish") body.status = "publish";
      addSaveExtras(body, { action, cur, p });   // SEO fields and scheduling (not in the Copyroom free plugin)
      if (["publish", "schedule", "update"].includes(action)) {
        const v = await client.validate(content);
        if (!v.round_trip) throw Object.assign(new Error("validation"), { code: "editor_invalid_markup" });
      }
      if (force) {
        const latest = await client.getPost(p.id);
        body.expected_modified_gmt = latest.modified_gmt;
        body.expected_version = latest.version;
      }
      const saved = await client.updatePost(p.id, body);
      postRef.current = saved;
      setPost(saved);
      setSettings(s => ({ ...s, featured: saved.featured_media || null }));
      setConflict(null);
      // Nothing typed since the request started: the copy on the site is current.
      if (editor.isEditable && saveContent(editor.getJSON(), profile) === content && stateRef.current.title === curTitle) {
        setDirty(false);
        clearDraft(draftKey(saved.id, type));
      }
      if (action !== "autosave") setMessage({ kind: "ok", text: t(`editor.saved.${action}`) });
      return true;
    } catch (err) {
      if (err.code === "editor_conflict") setConflict(action);
      else if (action !== "autosave" || err.code !== "site_unreachable") setMessage({ kind: "error", text: errorText(t, err) });
      return false;
    } finally {
      setSaving(null);
    }
  }, [editor, readOnly, client, type, t, profile]);

  // Agency review gate: save what the reviewer changed, then publish through the site's approve route.
  const approve = useCallback(async () => {
    if (!editor || readOnly) return;
    if (!(await save("update"))) return;
    setSaving("approve");
    try {
      const id = postRef.current.id;
      await client.approvePost(id);
      const fresh = await client.getPost(id);
      postRef.current = fresh;
      setPost(fresh);
      setMessage({ kind: "ok", text: t("editor.workflow.approved") });
    } catch (err) {
      setMessage({ kind: "error", text: errorText(t, err) });
    } finally {
      setSaving(null);
    }
  }, [editor, readOnly, client, save, t]);

  const handlePrimarySave = useCallback((action, opts) => {
    if (action === "approve") { approve(); return; }
    if ((action === "publish" || action === "schedule") && !readOnly) {
      const result = runPrePublishChecks({
        title,
        settings,
        doc: editor ? editor.state.doc : null,
        type,
        taxonomies,
        uploading,
      });
      if (!result.allPass) {
        setPrepublishResult(result);
        setPendingPublishAction({ action, opts });
        return;
      }
    }
    save(action, opts);
  }, [save, approve, readOnly, title, settings, editor, type, taxonomies, uploading]);

  // Writing checks read the page as it is now. Recomputed shortly after typing stops, and only while the Details panel is open.
  const [seoHtml, setSeoHtml] = useState("");
  useEffect(() => {
    if (!editor || !showDetails) return undefined;
    let timer;
    const read = () => setSeoHtml(editor.getHTML());
    read();
    const onUpdate = () => { clearTimeout(timer); timer = setTimeout(read, 800); };
    editor.on("update", onUpdate);
    return () => { editor.off("update", onUpdate); clearTimeout(timer); };
  }, [editor, showDetails]);

  // Remote autosave for drafts only. A host can switch it off (`features.autosave === 0`, the Copyroom free plugin); without that flag it stays on. `copyroom-flush` (sent by the host just before an idle sign-out) saves a draft right away, same rules.
  const autosaveOn = timedAutosave(me);
  useEffect(() => {
    const run = () => {
      const p = postRef.current;
      const { dirty: d, saving: busy, title: tt } = stateRef.current;
      if (!d || busy || readOnly || conflict || !editor) return;
      if (p && p.id && !DRAFTLIKE.includes(p.status)) return;
      if (!p.id && !tt.trim() && editor.isEmpty) return;
      save("autosave");
    };
    const id = process.env.COPYROOM_EDITION !== "free" && autosaveOn ? setInterval(run, REMOTE_AUTOSAVE_MS) : null; // timed autosave is a Pro plugin feature
    window.addEventListener("copyroom-flush", run);
    return () => { if (id) clearInterval(id); window.removeEventListener("copyroom-flush", run); };
  }, [save, readOnly, conflict, editor, autosaveOn]);

  // ---------------------------------------------------------------- uploads
  const uploadImage = async file => {
    setUploading(true);
    setMessage(null);
    try {
      const m = await client.uploadMedia(file, { postId: post && post.id });
      run.image(editor, m);
    } catch (err) {
      setMessage({ kind: "error", text: errorText(t, err) });
    } finally {
      setUploading(false);
    }
  };
  const uploadCover = async file => {
    setUploading(true);
    setMessage(null);
    try {
      return await client.uploadMedia(file, { postId: post && post.id });
    } catch (err) {
      setMessage({ kind: "error", text: errorText(t, err) });
      return null;
    } finally {
      setUploading(false);
    }
  };
  const loadRevision = async id => {
    if (dirty && !window.confirm(t("editor.revisions.confirmLoad"))) return;
    try {
      const rev = await client.revision(id);
      const loaded = loadContent(rev.content, profile);
      editor.commands.setContent(loaded.doc, { emitUpdate: false });
      setOpaqueCount(loaded.opaqueCount);
      setClassicHtml(loaded.reason === "classic_html");
      setTitle(rev.title || "");
      setDirty(true);
      setMessage({ kind: "ok", text: t("editor.revisions.loaded") });
    } catch (err) {
      setMessage({ kind: "error", text: errorText(t, err) });
    }
  };
  const themeCss = useMemo(() => buildThemeCss(themeStyles, `.${styles.themeScope}`), [themeStyles]);
  const palette = (themeStyles && themeStyles.palette) || [];

  const uploadFeatured = async file => {
    setUploadingFeatured(true);
    try {
      const m = await client.uploadMedia(file, { postId: post && post.id });
      setSettings(s => ({ ...s, featured: { id: m.id, url: m.url } }));
      markDirty();
    } catch (err) {
      setMessage({ kind: "error", text: errorText(t, err) });
    } finally {
      setUploadingFeatured(false);
    }
  };

  // Review mode: render the current content on the real site. A brand new post is saved as a
  // draft first (it needs an id); an existing post is never changed by previewing.
  const openPreview = useCallback(async () => {
    if (!editor || readOnly) return;
    setPreview({ url: null, busy: true, error: null });
    try {
      if (!postRef.current || !postRef.current.id) {
        await save("draft");
        if (!postRef.current || !postRef.current.id) throw Object.assign(new Error("save failed"), { code: "editor_save_failed" });
      }
      const cur = stateRef.current;
      const r = await client.preview({ post_id: postRef.current.id, title: cur.title, content: saveContent(editor.getJSON(), profile), excerpt: cur.settings.excerpt });
      setPreview({ url: r.url, busy: false, error: null });
    } catch (err) {
      setPreview({ url: null, busy: false, error: errorText(t, err) });
    }
  }, [editor, readOnly, save, client, profile, t]);

  const onTagSearch = useCallback(q => {
    client.taxonomies(q).then(tx => setTaxonomies(prev => ({ ...prev, tags: tx.tags }))).catch(() => {});
  }, [client]);

  const goBack = () => {
    if (dirty && !window.confirm(t("editor.confirmLeave"))) return;
    onBack();
  };

  // ---------------------------------------------------------------- layout helpers
  const fmt = useFormatState(editor);
  const activeBlockName = useActiveBlockName(editor);

  // ---------------------------------------------------------------- writing help (AI): see useWritingHelp.js
  const wh = useWritingHelp({ t, locale, editor, readOnly, conflict, postRef, stateRef, type, setMessage, setSettings, setShowDetails, markDirty, taxonomies, seoAvailable: !!(settings.seo || taxonomies.seo_plugin) });
  const { aiOn, aiBusyReason, aiStatusReason } = wh;
  // Node views are created once and read this through the bridge.
  useEffect(() => {
    setBridge(editor, { suggestAlt: wh.suggestAlt, altReason: aiBusyReason || aiStatusReason, validate: client && client.validate ? (c => client.validate(c)) : null, profile });
  });

  // Publish the height of the sticky header block so the side panels can stick below it.
  useEffect(() => {
    const el = chromeRef.current;
    const root = rootRef.current;
    if (!el || !root || typeof ResizeObserver === "undefined") return undefined;
    const set = () => root.style.setProperty("--ce-chrome-h", `${el.offsetHeight}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => ro.disconnect();
  });

  const proToolsRef = useRef(null);
  const openImagePicker = useCallback(() => {
    openMediaLibrary({
      title: t("editor.media.selectImage") || "Select or Upload Image",
      buttonText: t("editor.media.useImage") || "Insert into post",
      multiple: false,
      onSelect: (item) => { run.image(editor, { id: item.id, url: item.url, alt: item.alt, title: item.title }); },
      onFallback: () => { if (imageInput.current) imageInput.current.click(); },
    });
  }, [editor, t]);
  const openCoverPicker = useCallback(() => {
    openMediaLibrary({
      title: t("editor.media.selectCover") || "Select Cover Image",
      buttonText: t("editor.media.useCover") || "Set Cover",
      multiple: false,
      onSelect: (item) => {
        run.cover(editor, { id: item.id, url: item.url, alt: item.alt, title: item.title }, t("editor.blocks.coverDefault"));
        setSettings(s => ({ ...s, featured: { id: item.id, url: item.thumbUrl || item.url } }));
        setShowDetails(true);
      },
      onFallback: () => { if (coverInput.current) coverInput.current.click(); },
    });
  }, [editor, t]);
  // Document-wide shortcuts, as in a word processor: they work wherever the focus is on this screen.
  useEffect(() => {
    if (!editor) return undefined;
    const h = e => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.altKey && !e.shiftKey && e.code === "KeyJ") {
        if (aiMenuOpen.current) { e.preventDefault(); aiMenuOpen.current(); }
        return;
      }
      if (mod && e.altKey && !e.shiftKey && (e.code === "KeyF" || e.key.toLowerCase() === "f")) {
        e.preventDefault();
        toggleZen();
        return;
      }
      if (mod && e.altKey && e.shiftKey && (e.code === "KeyD" || e.key.toLowerCase() === "d")) {
        e.preventDefault();
        if (proToolsRef.current && proToolsRef.current.comfort) {
          proToolsRef.current.comfort.cycle();
        }
        return;
      }
      if (!mod || e.altKey) return;
      const k = e.key.toLowerCase();
      const p = postRef.current;
      const draftLikeNow = !p || !p.id || DRAFTLIKE.includes(p.status);
      if (k === "s" && !e.shiftKey) {
        e.preventDefault();
        if (readOnly) return;
        if (draftLikeNow) save("draft"); else setMessage({ kind: "ok", text: t("editor.saveHint") });
      } else if (k === "f" && !e.shiftKey) { e.preventDefault(); setShowFind(true); }
      else if (k === "h" && e.shiftKey) { e.preventDefault(); setShowFind(true); }
      else if (k === "k" && !e.shiftKey && !readOnly) { e.preventDefault(); setDialog("link"); }
      else if (k === "c" && e.shiftKey) { e.preventDefault(); setDialog("words"); }
      else if (k === "f" && e.shiftKey) { e.preventDefault(); setCompact(v => { writePref("pax_editor_compact", v ? "0" : "1"); return !v; }); }
      else if (k === "p" && e.shiftKey && !readOnly) { e.preventDefault(); openPreview(); }
      else if (k === "/") { e.preventDefault(); setDialog("shortcuts"); }
      else if (k === "\\" && !readOnly) { e.preventDefault(); run.clearFormatting(editor); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [editor, readOnly, save, t, openPreview]);

  // Width available to the page, for "Fit width" zoom.
  useEffect(() => {
    const el = canvasRef.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(() => setPaneWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  });

  // Keep the ruler exactly as wide as the page, whatever the zoom or panel sizes.
  useEffect(() => {
    const el = pageRef.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(() => setPageWidth(el.offsetWidth));
    ro.observe(el);
    return () => ro.disconnect();
  });

  const toggleOutline = open => setShowOutline(v => { const n = typeof open === "boolean" ? open : !v; writePref("pax_editor_outline", n ? "1" : "0"); return n; });
  const toggleDetails = open => setShowDetails(v => (typeof open === "boolean" ? open : !v));
  const changeZoom = z => { setZoom(z); writePref("pax_editor_zoom", z); };
  const fitZoom = Math.min(2, Math.max(0.5, (paneWidth - 32) / PAGE_W));
  const zoomFactor = zoom === 0 ? fitZoom : zoom / 100;
  const toggleCompact = () => setCompact(v => { writePref("pax_editor_compact", v ? "0" : "1"); return !v; });
  const resizeOutline = w => { setOutlineW(w); writePref("pax_editor_outline_w", w); };
  const resizeDetails = w => { setDetailsW(w); writePref("pax_editor_details_w", w); };
  const toggleRuler = () => setShowRuler(v => { writePref("pax_editor_ruler", v ? "0" : "1"); return !v; });
  const changeRulerUnit = u => { setRulerUnit(u); writePref("pax_editor_ruler_unit", u); };
  // Guide drag tools (Pro only: guide drag from horizontal ruler and vertical ruler)
  const hDrag = useRulerDragGuide({ axis: 'h', pageRef, zoom: zoomFactor, addGuide, moveGuide, commitGuide, removeGuide });
  const vDrag = useRulerDragGuide({ axis: 'v', pageRef, zoom: zoomFactor, addGuide, moveGuide, commitGuide, removeGuide });
  const guideTools = showGuides ? { hDrag, vDrag } : null;

  // The Pro plugin's design tools (second toolbar row, fonts, copy style, charts, equations, symbols, vertical ruler); empty elsewhere.
  const proTools = useProDesign({
    editor, me, pageRef, unit: rulerUnit, themeCss, canUpload: !!(me && me.upload_files), readOnly: !!readOnly, readPref, writePref,
    onImage: openImagePicker, onCover: openCoverPicker, onVideo: () => setDialog("video"), onDetails: () => setShowDetails(true),
    guideTools, client,
  });
  proToolsRef.current = proTools;

  // ---------------------------------------------------------------- render
  if (loadError) {
    return (
      <div className={styles.screenMessage}>
        <p>{errorText(t, loadError)}</p>
        <button type="button" className={styles.smallBtn} onClick={onBack}>{t("editor.backToList")}</button>
      </div>
    );
  }
  if (!post || !editor || !fmt) return <div className={styles.screenMessage}>{t("editor.loading")}</div>;

  const canPublish = !!post.can_publish;
  const status = post.status || "draft";
  const future = settings.scheduleAt && settings.scheduleAt.getTime() > now + 60 * 1000;
  const busy = !!saving;
  const draftLike = !post.id || DRAFTLIKE.includes(status);

  // Agency review gate (the Pro plugin): the site hands over an approve URL only when the Pro workflow is active.
  const workflow = typeof window !== "undefined" && window.CopyroomEditor && window.CopyroomEditor.workflow ? window.CopyroomEditor.workflow : null;
  const inReview = !!(workflow && post.id && status === "pending");
  const approver = !!(inReview && workflow.canApprove && canPublish);

  let primary;
  if (approver) primary = { action: "approve", label: t("editor.workflow.approve") };
  else if (!canPublish) {
    if (status === "publish" || status === "future") primary = { action: "draft_only_blocked", label: t("editor.actions.readOnly") || "Draft Only (Published)", disabled: true };
    else primary = { action: "pending", label: status === "pending" ? t("editor.actions.update") : t("editor.actions.submit") };
  }
  else if (status === "publish") primary = { action: "update", label: t("editor.actions.update") };
  else if (status === "future") primary = { action: "update", label: t("editor.actions.updateSchedule") };
  else if (future) primary = { action: "schedule", label: t("editor.actions.schedule") };
  else primary = { action: "publish", label: t("editor.actions.publish") };

  const seoAvailable = !!(settings.seo || taxonomies.seo_plugin);
  // The handlers below only run on user events, never during render.
  // eslint-disable-next-line react-hooks/refs
  const secondary = [
    { label: t("editor.actions.saveDraft"), shortcut: "Mod+S", hidden: !draftLike, onSelect: () => save("draft") },
    { label: t("editor.actions.switchToDraft"), hidden: !(canPublish && (status === "publish" || status === "future")), onSelect: () => save("draft") },
  ].filter(x => !x.hidden);

  const on = {
    save: handlePrimarySave,
    back: goBack,
    find: () => setShowFind(true),
    outline: toggleOutline,
    details: toggleDetails,
    zoom: changeZoom,
    ruler: toggleRuler,
    guides: () => setShowGuides(v => { writePref("pax_editor_guides_show", v ? "0" : "1"); return !v; }),
    clearGuides,
    compact: toggleCompact,
    rulerUnit: changeRulerUnit,
    image: openImagePicker,
    cover: openCoverPicker,
    link: () => setDialog("link"),
    video: () => setDialog("video"),
    wordCount: () => setDialog("words"),
    shortcuts: () => setDialog("shortcuts"),
    support: brandSupport ? () => setSupportOpen(true) : undefined,
    preview: openPreview,
    importDoc: () => { if (importInputRef.current) importInputRef.current.click(); },
    history: () => { setShowDetails(true); setTimeout(() => { const el = document.getElementById("ce-revisions"); if (el) el.scrollIntoView({ block: "center" }); }, 50); },
    tableProps: () => { if (tableApi.current) tableApi.current.openProperties(); },
    viewSite: () => { if (post.link) window.open(post.link, "_blank", "noopener,noreferrer"); },
    zen: () => toggleZen(),
  };
  // eslint-disable-next-line react-hooks/refs
  const menus = buildMenus({
    t, editor, f: fmt, readOnly: !!readOnly, post, primary, canPublish, busy, canUpload: !!(me && me.upload_files),
    showOutline, showDetails, showRuler, rulerUnit, zoom, compact, zen, draftLike, on, rtl: !!(me && me.rtl),
    ai: wh.menuAi,
    brandSupport,
    pro: proTools.enabled ? proTools : null,
  });

  const pickImage = async e => {
    const f = e.target.files && e.target.files[0];
    e.target.value = "";
    if (f) uploadImage(f);
  };
  const handleImportFile = async e => {
    const f = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!f || !editor) return;
    if (!editor.isEmpty && !window.confirm(t("editor.import.confirmReplace"))) return;
    setMessage(null);
    try {
      const { html, title: docTitle } = await parseDocumentFile(f, client);
      editor.commands.setContent(html);
      if (docTitle && !String(title || "").trim()) setTitle(docTitle);
      setMessage({ kind: "ok", text: t("editor.import.done") });
    } catch (err) {
      setMessage({ kind: "error", text: t(err && err.message === "unsupported_type" ? "editor.import.unsupported" : err && err.message === "docx_pro" ? "editor.import.docxPro" : "editor.import.failed") });
    }
  };
  const pickCover = async e => {
    const f = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!f) return;
    const m = await uploadCover(f);
    if (m) { run.cover(editor, m, t("editor.blocks.coverDefault")); setShowDetails(true); }
  };

  const saveText = saving ? t("editor.saving") : dirty ? t("editor.unsaved") : post.id ? t("editor.allSaved") : "";

  return (
    <div ref={rootRef} className={`${styles.docs} wp-exclude-emoji`} data-copyroom-root="true" {...(proTools.comfort ? proTools.comfort.attrs : {})}>
      {proTools.comfort && proTools.comfort.css && <style>{proTools.comfort.css}</style>}
      <div ref={chromeRef} className={styles.chrome} data-copyroom-chrome="true">
        {!zen && (
          <EditorHeader
            rtl={!!(me && me.rtl)} title={title} onTitle={v => { setTitle(v); markDirty(); }} onTitleEnter={() => editor.commands.focus("start")}
            placeholder={t(type === "page" ? "editor.header.untitledPage" : "editor.header.untitledPost")}
            readOnly={!!readOnly} status={status} saveText={saveText} onBack={goBack}
            review={inReview}
            compact={compact} onToggleCompact={toggleCompact}
            words={words} onWordCount={on.wordCount} showDetails={showDetails} onToggleDetails={() => toggleDetails()}
            primary={primary} onSave={handlePrimarySave} secondary={secondary} busy={busy}
            onPreview={openPreview} previewBusy={!!(preview && preview.busy)}
          />
        )}
        {!zen && !compact && (
          <div className={styles.menubarRow}>
            <MenuBar menus={menus} label={t("editor.menu.label")} />
          </div>
        )}
        {!zen && !readOnly && !compact && (
          <Toolbar rtl={!!(me && me.rtl)} editor={editor} palette={palette} canUpload={!!(me && me.upload_files)} uploading={uploading}
            onPickImage={on.image} onPickCover={on.cover} onOpenLink={on.link} onOpenVideo={on.video} onToggleFind={on.find}
            zoom={zoom} zoomFactor={zoomFactor} onZoom={changeZoom} onOpenDetails={() => setShowDetails(true)}
            blockChip={activeBlockName && !showDetails ? { label: t("editor.block.openSettings", { name: t(`editor.block.title_${activeBlockName}`) }), onClick: () => setShowDetails(true) } : null}
            ai={wh.toolbarAi} hideMore={!!proTools.hideMore} extraMoreItems={proTools.moreItems} fontControl={proTools.fontControl} appearanceControl={proTools.appearanceControl} timerControl={proTools.timerControl} />
        )}
        {!zen && !readOnly && !compact && proTools.row}

        {message && <div className={message.kind === "error" ? styles.bannerError : styles.bannerOk} role={message.kind === "error" ? "alert" : "status"}>{message.text}</div>}
        {conflict && (
          <div className={styles.bannerError} role="alert">
            {t("editor.conflict.text")}
            <button type="button" className={styles.smallBtn} onClick={() => { loadedRef.current = false; setConflict(null); setDirty(false); onBack(postRef.current.id); }}>{t("editor.conflict.loadLatest")}</button>
            <button type="button" className={styles.smallBtn} onClick={() => save(conflict, { force: true })}>{t("editor.conflict.overwrite")}</button>
          </div>
        )}
        {restore && (
          <div className={styles.bannerInfo} role="status">
            {t("editor.restore.text")}
            <button type="button" className={styles.smallBtn} onClick={() => {
              editor.commands.setContent(restore.doc, { emitUpdate: false });
              setTitle(restore.title || "");
              if (restore.settings) setSettings({ ...emptySettings(), ...restore.settings, scheduleAt: restore.settings.scheduleAt ? new Date(restore.settings.scheduleAt) : null });
              setDirty(true);
              setRestore(null);
            }}>{t("editor.restore.restore")}</button>
            <button type="button" className={styles.smallBtn} onClick={() => { clearDraft(key); setRestore(null); }}>{t("editor.restore.discard")}</button>
          </div>
        )}
        {readOnly && <div className={styles.bannerInfo} role="status">{t(`editor.readOnly.${readOnly}`)}</div>}
        {!readOnly && classicHtml && <div className={styles.bannerInfo}>{t("editor.classicHtml.notice")}</div>}
        {!readOnly && opaqueCount > 0 && <div className={styles.bannerInfo}>{t("editor.opaque.notice", { count: opaqueCount })}</div>}
      </div>

      <div className={styles.workspace}>
        {showOutline && (
          <>
            <aside className={styles.outlinePane} data-copyroom-chrome="true" style={{ "--pane-w": `${outlineW}px` }}><Outline editor={editor} onClose={() => toggleOutline(false)} /></aside>
            <Splitter side="start" value={outlineW} min={OUTLINE_W.min} max={OUTLINE_W.max} onChange={resizeOutline} onReset={() => resizeOutline(OUTLINE_W.def)} label={t("editor.panes.resizeOutline")} />
          </>
        )}
        {!showOutline && (
          <button type="button" className={styles.outlineOpen} onClick={() => toggleOutline(true)} aria-label={t("editor.outline.show")} title={t("editor.outline.show")}>
            <Icon name="outline" size={20} />
          </button>
        )}

        <main ref={canvasRef} className={styles.canvasPane} data-copyroom-canvas="true">
          {themeCss && <style>{themeCss}</style>}
          {proTools.enabled && <style>{DESIGN_CSS}</style>}
          {showFind && <FindReplace editor={editor} onClose={() => setShowFind(false)} />}
          {!zen && showRuler && !readOnly && (
            <div className={styles.rulerRow} data-copyroom-ruler-row="true">
              <div style={{ zoom: zoomFactor }}>
                <Ruler editor={editor} pageRef={pageRef} width={pageWidth} unit={rulerUnit} contentWidth={parseFloat(themeStyles && themeStyles.layout && themeStyles.layout.content) || 0} guideDrag={proTools.enabled && showGuides ? guideTools && guideTools.hDrag : null} />
              </div>
            </div>
          )}
          <div className={styles.pageWrap}>
            <div style={{ position: 'relative', zoom: zoomFactor }}>
              {proTools.enabled && showGuides && !readOnly && (
                <GuideLayer guides={guides} pageRef={pageRef} zoom={zoomFactor} onMove={moveGuide} onCommit={commitGuide} onRemove={removeGuide} />
              )}
            <div ref={pageRef} className={styles.page} data-copyroom-sheet="true" dir={me && me.rtl ? "rtl" : "ltr"} aria-label={t("editor.page.label")}>
              {/* The theme's body styles apply to this inner box, so they cannot override the page margins. */}
              <div className={themeCss ? styles.themeScope : undefined}>
                <EditorContent editor={editor} />
              </div>
              {!zen && showRuler && !readOnly && proTools.verticalRuler}
              {editor && !readOnly && (
                <>
                  <TableTools editor={editor} pageRef={pageRef} zoom={zoomFactor} apiRef={tableApi} proDesign={!!proTools.enabled} />
                  <ColumnsTools editor={editor} pageRef={pageRef} zoom={zoomFactor} />
                </>
              )}
            </div>
            </div>
          </div>
        </main>

        {!zen && showDetails && (
          <>
          <Splitter side="end" value={detailsW} min={DETAILS_W.min} max={DETAILS_W.max} onChange={resizeDetails} onReset={() => resizeDetails(DETAILS_W.def)} label={t("editor.panes.resizeDetails")} />
          <aside className={styles.detailsPane} style={{ "--pane-w": `${detailsW}px` }} aria-label={t("editor.settings.label")}
            onKeyDown={e => {
              // Escape (or Enter in a one-line field) in the panel goes back to the page, so the writer is never left in a settings field.
              if (!editor || e.defaultPrevented) return;
              const el = e.target;
              const oneLine = el.tagName === "INPUT" && ["text", "number", "url", "search"].includes(el.type);
              if (e.key === "Escape" && (oneLine || el.tagName === "TEXTAREA" || el.tagName === "SELECT")) { e.preventDefault(); el.blur(); editor.commands.focus(); }
              else if (e.key === "Enter" && oneLine) { e.preventDefault(); el.blur(); editor.commands.focus(); }
            }}>
            <div className={styles.paneHead}>
              <h2 className={styles.paneTitle}>{t("editor.header.details")}</h2>
              <button type="button" className={styles.headerIcon} onClick={() => setShowDetails(false)} aria-label={t("editor.header.detailsClose")} title={t("editor.header.detailsClose")}><Icon name="close" size={18} /></button>
            </div>
            {!readOnly && <BlockSettings editor={editor} palette={palette} canUpload={!!(me && me.upload_files)} onUploadCoverImage={uploadCover} uploading={uploading} canInteractiveTables={canInteractiveTables} proDesign={!!proTools.enabled} />}
            <PostSettings post={post} settings={settings} onChange={v => { setSettings(v); markDirty(); }} taxonomies={taxonomies} onTagSearch={onTagSearch}
              canUpload={!!(me && me.upload_files)} onUploadFeatured={uploadFeatured} uploadingFeatured={uploadingFeatured} readOnly={!!readOnly}
              client={client} onLoadRevision={loadRevision}
              aiSeo={wh.settingsAi}
              seoContext={{ title, html: seoHtml, isPost: type === "post", siteHost: (() => { try { return me && me.site && me.site.url ? new URL(me.site.url).host : ""; } catch { return ""; } })() }} />
          </aside>
          </>
        )}
      </div>

      <input ref={imageInput} type="file" accept="image/jpeg,image/png,image/gif,image/webp,image/avif" hidden onChange={pickImage} data-testid="image-input" />
      <input ref={importInputRef} type="file" accept={IMPORT_ACCEPT} onChange={handleImportFile} style={{ display: "none" }} data-testid="import-input" />
      <input ref={coverInput} type="file" accept="image/jpeg,image/png,image/gif,image/webp,image/avif" hidden onChange={pickCover} data-testid="cover-input" />

      {preview && <PreviewScreen state={preview} title={title} status={status} onClose={() => { setPreview(null); if (editor) setTimeout(() => editor.commands.focus(), 0); }} onReload={openPreview} />}
      {dialog === "link" && <LinkDialog text={editor && !editor.state.selection.empty ? editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to, " ") : ""} href={fmt.href} target={fmt.linkTarget} hasLink={fmt.link} client={client} onApply={v => run.link(editor, v)} onRemove={() => run.link(editor, "")} onClose={() => { setDialog(null); editor.commands.focus(); }} />}
      {dialog === "video" && <VideoDialog onInsert={url => run.video(editor, url)} onClose={() => setDialog(null)} />}
      {dialog === "words" && <WordCountDialog stats={documentStats(editor)} onClose={() => setDialog(null)} />}
      {dialog === "shortcuts" && <ShortcutsDialog onClose={() => setDialog(null)} />}
      {supportOpen && brandSupport && <SupportDrawer support={brandSupport} onClose={() => setSupportOpen(false)} />}
      {wh.panel}
      {wh.setupModal}
      {proTools.dialogs}
      {prepublishResult && (
        <PrePublishDialog
          checks={prepublishResult.checks}
          canPublish={prepublishResult.canPublish}
          allPass={prepublishResult.allPass}
          scheduling={!!future}
          onPublish={() => {
            const p = pendingPublishAction;
            setPrepublishResult(null);
            setPendingPublishAction(null);
            if (p) save(p.action, p.opts);
          }}
          onFix={(target) => {
            setPrepublishResult(null);
            setPendingPublishAction(null);
            if (target === "title") {
              if (editor) editor.commands.focus("start");
            } else if (target === "featured" || target === "excerpt" || target === "categories" || target === "seo") {
              setShowDetails(true);
            } else if (target === "alt") {
              if (editor) {
                editor.state.doc.descendants((node, pos) => {
                  if (node.type.name === "wpImage") {
                    const attrs = (node.attrs && node.attrs.attributes) || {};
                    const alt = attrs.alt || node.attrs.alt || "";
                    if (!String(alt).trim()) {
                      editor.commands.setNodeSelection(pos);
                      return false;
                    }
                  }
                });
              }
            }
          }}
          onClose={() => {
            setPrepublishResult(null);
            setPendingPublishAction(null);
          }}
        />
      )}
      {zen && (
        <div className={`${styles.zenHud} ${zenPinned ? styles.zenHudPinned : ""}`} data-testid="zen-hud">
          <button type="button" className={styles.zenHudToggle} aria-label={t("editor.zen.hud")} title={t("editor.zen.hud")}>
            <Icon name="doc" size={14} />
          </button>
          <div className={styles.zenHudBody}>
            <span>{t("editor.zen.words", { count: new Intl.NumberFormat(locale).format(words) })}</span>
            <span className={styles.zenHudDot} aria-hidden="true">•</span>
            <span>{(() => {
              const m = readingTime(words);
              return m < 1 ? t("editor.zen.readTimeUnder") : t("editor.zen.readTime", { minutes: new Intl.NumberFormat(locale).format(m) });
            })()}</span>
            <span className={styles.zenHudActions}>
              <button type="button" className={styles.zenPinBtn} aria-pressed={zenPinned} onClick={() => toggleZenPin()} aria-label={t(zenPinned ? "editor.zen.unpin" : "editor.zen.pin")} title={t(zenPinned ? "editor.zen.unpin" : "editor.zen.pin")}>
                <Icon name="pin" size={13} />
              </button>
              <button type="button" className={styles.zenExitBtn} onClick={() => toggleZen(false)} aria-label={t("editor.zen.exit")} title={t("editor.zen.exit")}>
                <Icon name="close" size={13} />
              </button>
            </span>
          </div>
        </div>
      )}
    </div>
  );
}


export function errorText(t, err) {
  const code = (err && err.code) || "site_error";
  const key = `editor.errors.${code}`;
  const text = t(key);
  return text === key ? t("editor.errors.generic", { message: (err && err.message) || code }) : text;
}
