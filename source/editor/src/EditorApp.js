"use client";

/**
 * Editor shell: list the site's posts and pages, open one or start a new one. The Copyroom host (build/entry.jsx) passes `renderHome`
 * and shows its own dashboard instead of the built-in list.
 */
import { useEffect, useMemo, useState } from "react";
import { useI18n } from "../lib/i18n";
import { createSiteClient } from "./siteClient";
import EditorScreen, { errorText } from "./EditorScreen";
import ElementorTextScreen from "./ElementorTextScreen";
import ContentTable from "./ContentTable";
import { fromWpGmt } from "./editorUtils";
import styles from "./ContentEditor.module.css";

function PostList({ client, type, setType, onOpen, onNew, me }) {
  const { t, formatDate } = useI18n();
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const reqKey = `${type}|${query}|${page}`;
  const [result, setResult] = useState({ key: null, data: null, error: null });
  const data = result.key === reqKey ? result.data : null;
  const error = result.key === reqKey ? result.error : null;

  useEffect(() => {
    const id = setTimeout(() => { setQuery(search.trim()); setPage(1); }, 300);
    return () => clearTimeout(id);
  }, [search]);

  useEffect(() => {
    let cancelled = false;
    const k = `${type}|${query}|${page}`;
    client.listPosts({ type, search: query, page })
      .then(d => { if (!cancelled) setResult({ key: k, data: d, error: null }); })
      .catch(err => { if (!cancelled) setResult({ key: k, data: null, error: err }); });
    return () => { cancelled = true; };
  }, [client, type, query, page]);

  const caps = (me && me.capabilities && me.capabilities[type]) || {};
  const textMode = elementorTextMode(me);
  const posts = data ? [...data.posts].sort((a, b) => (a.status === "draft" ? 0 : 1) - (b.status === "draft" ? 0 : 1)) : [];

  return (
    <div className={styles.list}>
      <div className={styles.listHead}>
        <div className={styles.tabs} role="tablist">
          {/* Only content types this WordPress account can write (an Author cannot create pages). A site may offer more
              types than posts and pages (Copyroom lists every editable type in `me.types`). */}
          {contentTypes(me).filter(ct => ct.name === type || (me && me.capabilities && me.capabilities[ct.name] && me.capabilities[ct.name].create)).map(ct => (
            <button key={ct.name} type="button" role="tab" aria-selected={type === ct.name} className={`${styles.tab} ${type === ct.name ? styles.tabActive : ""}`} onClick={() => { setType(ct.name); setPage(1); }}>
              {ct.name === "post" ? t("editor.list.posts") : ct.name === "page" ? t("editor.list.pages") : ct.label}
            </button>
          ))}
        </div>
        <input className={styles.input} value={search} onChange={e => setSearch(e.target.value)} placeholder={t("editor.list.search")} aria-label={t("editor.list.search")} />
        {caps.create && <button type="button" className={styles.primaryBtn} onClick={onNew}>{type === "post" ? t("editor.list.newPost") : type === "page" ? t("editor.list.newPage") : t("editor.list.newItem", { label: (contentTypes(me).find(ct => ct.name === type) || {}).singular || type })}</button>}
      </div>
      {error && <div className={styles.bannerError} role="alert">{errorText(t, error)}</div>}
      {!data && !error && <p className={styles.muted}>{t("editor.loading")}</p>}
      {data && !posts.length && <p className={styles.muted}>{t(query ? "editor.list.noResults" : "editor.list.empty")}</p>}
      {posts.length > 0 && (
        <ul className={styles.rows}>
          {posts.map(p => (
            <li key={p.id}>
              <button type="button" className={styles.row} onClick={() => onOpen(p)}>
                <span className={styles.rowTitle}>{p.title || t("editor.untitled")}</span>
                <span className={styles.statusPill} data-status={p.status}>{t(`editor.status.${p.status}`)}</span>
                {p.builder && <span className={styles.builderTag}>{t("editor.list.builder", { name: p.builder === "elementor" ? "Elementor" : "Divi" })}</span>}
                {p.builder === "elementor" && (textMode && p.elementor_text
                  ? <span className={styles.elTextTag}>{t("editor.elementor.listTextMode")}</span>
                  : <span className={styles.muted}>{t("editor.elementor.editWithElementor")}</span>)}
                {fromWpGmt(p.modified_gmt) && <span className={styles.muted}>{t("editor.list.modified", { date: formatDate(fromWpGmt(p.modified_gmt)) })}</span>}
                {p.author && <span className={styles.muted}>{p.author}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {data && data.pages > 1 && (
        <div className={styles.pager}>
          <button type="button" className={styles.smallBtn} disabled={page <= 1} onClick={() => setPage(p => p - 1)}>{t("editor.list.prev")}</button>
          <span className={styles.muted}>{t("editor.list.pageOf", { page, pages: data.pages })}</span>
          <button type="button" className={styles.smallBtn} disabled={page >= data.pages} onClick={() => setPage(p => p + 1)}>{t("editor.list.next")}</button>
        </div>
      )}
    </div>
  );
}

/** The content types the list offers: the site's own list when it sends one, else posts and pages. */
function contentTypes(me) {
  const own = me && Array.isArray(me.types) ? me.types.filter(ct => ct && ct.name) : [];
  return own.length ? own : [{ name: "post" }, { name: "page" }];
}

/** The site's plugin can edit Elementor texts (plugin 1.22.0+ with Elementor active). */
function elementorTextMode(me) {
  return !!(me && me.features && me.features.elementor_text >= 1);
}

// `renderHome` (optional, used by the Copyroom plugin) replaces the post list screen with the host's own dashboard.
export default function EditorApp({ backHref, initialOpen = null, renderHome = null }) {
  const { t } = useI18n();
  const [type, setType] = useState((initialOpen && initialOpen.type) || "post");
  // { id, elementor? } | { new: true }. `initialOpen` ({ post, type, new }) is used by hosts that link straight to one item (Copyroom);
  // without it the editor starts at the list.
  const [open, setOpen] = useState(initialOpen && initialOpen.new ? { new: true } : null);
  const [pendingOpen, setPendingOpen] = useState(initialOpen && initialOpen.post && !initialOpen.new ? initialOpen.post : null);
  const [openKey, setOpenKey] = useState(0);
  const [meState, setMeState] = useState({ me: null, error: null });
  const { me, error: meError } = meState;

  const client = useMemo(() => createSiteClient(), []);

  useEffect(() => {
    let cancelled = false;
    client.me()
      .then(m => { if (!cancelled) setMeState({ me: m, error: null }); })
      .catch(err => { if (!cancelled) setMeState({ me: null, error: err }); });
    return () => { cancelled = true; };
  }, [client]);

  // A direct link to one item: ask the site what it is (an Elementor page opens in text mode) and open it.
  useEffect(() => {
    if (!me || !pendingOpen) return undefined;
    let cancelled = false;
    client.getPost(pendingOpen)
      .then(p => { if (!cancelled) { setType(p.type || "post"); setOpen({ id: pendingOpen, elementor: p.builder === "elementor" && !!p.elementor_text && elementorTextMode(me) }); setPendingOpen(null); } })
      .catch(() => { if (!cancelled) setPendingOpen(null); });
    return () => { cancelled = true; };
  }, [client, me, pendingOpen]);

  // The site's own styles for the canvas; the editor works without them if they fail to load.
  const [themeStyles, setThemeStyles] = useState(null);
  useEffect(() => {
    let cancelled = false;
    client.styles().then(st => { if (!cancelled) setThemeStyles(st); }).catch(() => {});
    return () => { cancelled = true; };
  }, [client]);

  // Keep the address in step with the open document so a refresh reopens it (the Copyroom host reads ?post= / ?new= on load).
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const u = new URL(window.location.href);
      if (open && open.id) { u.searchParams.set("post", String(open.id)); u.searchParams.delete("new"); }
      else if (open && open.new) { u.searchParams.set("new", "1"); u.searchParams.delete("post"); }
      else { u.searchParams.delete("post"); u.searchParams.delete("new"); }
      if (type && type !== "post") u.searchParams.set("type", type); else u.searchParams.delete("type");
      const next = u.toString();
      if (next !== window.location.href) window.history.replaceState(null, "", next);
    } catch { /* ignore */ }
  }, [open, type]);

  // The editor takes the whole window, like a document.
  if (me && open && open.elementor) {
    return (
      <ElementorTextScreen
        key={`el:${open.id}:${openKey}`}
        client={client}
        postId={open.id}
        type={type}
        me={me}
        onBack={() => setOpen(null)}
      />
    );
  }
  if (me && open) {
    return (
          <EditorScreen
      key={`${(open.created ? null : open.id) || "new"}:${type}:${openKey}`}
      client={client}
      postId={(open.created ? null : open.id) || null}
      onPostCreated={newId => setOpen(o => (o && !o.id ? { ...o, id: newId, created: true } : o))}
      type={type}
      me={me}
      themeStyles={themeStyles}
      onBack={reopenId => {
        if (reopenId) { setOpen({ id: reopenId }); setOpenKey(k => k + 1); } else setOpen(null);
      }}
    />
    );
  }

  if (renderHome && me && !open) {
    return renderHome({
      client, me, type, setType,
      onOpen: p => setOpen({ id: p.id, elementor: p.builder === "elementor" && !!p.elementor_text && elementorTextMode(me) }),
      onNew: () => setOpen({ new: true }),
    });
  }

  return (
    <div className={styles.app}>
      <header className={styles.appHeader}>
        <a className={styles.smallBtn} href={backHref}>{t("editor.backToPortal")}</a>
        <h1 className={styles.appTitle}>{t("editor.title")}</h1>
        {me && <span className={styles.muted}>{t("editor.writingAs", { name: me.user.display_name, site: me.site.name })}</span>}
      </header>

      {meError && <div className={styles.screenMessage}><p>{errorText(t, meError)}</p></div>}
      {!me && !meError && <div className={styles.screenMessage}>{t("editor.connecting")}</div>}

      {/* Editor plugin 1.23+ sends `features.content_table`: the sortable, filterable table with status and category changes. Older plugins keep the simple list. */}
      {me && !open && me.features && me.features.content_table >= 1 && (
        <div className="crd crd-embed" data-theme="light">
          <ContentTable client={client} me={me} type={type} setType={setType} onOpen={p => setOpen({ id: p.id, elementor: p.builder === "elementor" && !!p.elementor_text && elementorTextMode(me) })} onNew={() => setOpen({ new: true })} />
        </div>
      )}
      {me && !open && !(me.features && me.features.content_table >= 1) && (
        <PostList client={client} type={type} setType={setType} me={me} onOpen={p => setOpen({ id: p.id, elementor: p.builder === "elementor" && !!p.elementor_text && elementorTextMode(me) })} onNew={() => setOpen({ new: true })} />
      )}
    </div>
  );
}
