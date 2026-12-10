"use client";

/**
 * Post settings panel: status and schedule, slug, excerpt, categories, tags, featured image,
 * page parent. Values live in the editor screen's state and are sent with the next save.
 */
import { useEffect, useRef, useState } from "react";
import { safeHttpUrl } from "../lib/safeUrl";
import { useI18n } from "../lib/i18n";
import { toLocalInput, fromWpGmt } from "./editorUtils";
import Icon from "./Icons";
import Revisions from "./Revisions";
import ScheduleField from "./ScheduleField";
import SeoSection from "./SeoSection";
import { openMediaLibrary } from "./mediaPicker";
import styles from "./ContentEditor.module.css";

export { SEO_LIMITS } from "./seoLimits";

/** aiSeo (optional, writing help): { suggest(field), reason: '' | why Suggest is disabled }. */
export default function PostSettings({ post, settings, onChange, taxonomies, onTagSearch, canUpload, onUploadFeatured, uploadingFeatured, readOnly, client, onLoadRevision, aiSeo, seoContext }) {
  const { t, formatDate } = useI18n();
  const [tagInput, setTagInput] = useState("");
  const fileRef = useRef(null);
  const pickFeatured = () => {
    openMediaLibrary({
      title: t("editor.media.selectFeatured") || "Select Featured Image",
      buttonText: t("editor.media.useFeatured") || "Set Featured Image",
      multiple: false,
      onSelect: (item) => { set({ featured: { id: item.id, url: item.thumbUrl || item.url } }); },
      onFallback: () => { if (fileRef.current) fileRef.current.click(); },
    });
  };
  const isPost = (post.type || "post") === "post";
  const set = patch => onChange({ ...settings, ...patch });

  useEffect(() => {
    const id = setTimeout(() => onTagSearch && onTagSearch(tagInput.trim()), 300);
    return () => clearTimeout(id);
  }, [tagInput, onTagSearch]);

  const [tagError, setTagError] = useState(false);
  const addTag = name => {
    let v = name.trim();
    if (!v || settings.tags.some(x => x.toLowerCase() === v.toLowerCase())) return;
    if (!taxonomies.can_create_tags) {
      // This account cannot create tags: WordPress would drop a new one on save, so refuse it here.
      const existing = (taxonomies.tags || []).find(x => x.toLowerCase() === v.toLowerCase());
      if (!existing) { setTagError(true); return; }
      v = existing;
    }
    setTagError(false);
    set({ tags: [...settings.tags, v] });
    setTagInput("");
  };

  const statusLabel = t(`editor.status.${post.status || "draft"}`);
  // A new post has no SEO values yet; show the fields whenever the site has a supported SEO plugin.
  const seo = settings.seo || (taxonomies.seo_plugin ? { plugin: taxonomies.seo_plugin, title: "", description: "", focus_keyword: "" } : null);
  return (
    <aside className={styles.settings} aria-label={t("editor.settings.label")}>
      <section className={styles.settingsSection}>
        <h3>{t("editor.settings.status")}</h3>
        <p className={styles.settingsValue}>{statusLabel}</p>
        {post.status === "future" && post.date_gmt && <p className={styles.muted}>{t("editor.settings.scheduledFor", { date: formatDate(fromWpGmt(post.date_gmt)) })}</p>}
        {post.can_publish && !readOnly && <ScheduleField settings={settings} set={set} />}
        {post.link && post.status === "publish" && <a className={styles.link} href={safeHttpUrl(post.link)} target="_blank" rel="noopener noreferrer">{t("editor.settings.viewLive")}</a>}
      </section>

      <section className={styles.settingsSection}>
        <h3>{t("editor.settings.featuredImage")}</h3>
        <p className={styles.muted} data-testid="featured-help">{t("editor.settings.featuredHelp")}</p>
        {settings.featured && settings.featured.url ? (
          <div className={styles.featured}>
            <img src={settings.featured.url} alt="" />
            {!readOnly && <button type="button" className={styles.dangerLink} onClick={() => set({ featured: null })}>{t("editor.settings.removeFeatured")}</button>}
          </div>
        ) : <p className={styles.muted}>{t("editor.settings.noFeatured")}</p>}
        {canUpload && !readOnly && (
          <>
            <button type="button" className={styles.smallBtn} disabled={uploadingFeatured} onClick={pickFeatured}>
              {uploadingFeatured ? t("editor.toolbar.uploading") : t("editor.settings.uploadFeatured")}
            </button>
            <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/gif,image/webp,image/avif" hidden
              onChange={e => { const f = e.target.files && e.target.files[0]; e.target.value = ""; if (f) onUploadFeatured(f); }} />
          </>
        )}
      </section>

      {isPost && (
        <section className={styles.settingsSection}>
          <h3>{t("editor.settings.categories")}</h3>
          <div className={styles.checkList}>
            {(taxonomies.categories || []).map(c => (
              <label key={c.id} className={styles.check}>
                <input type="checkbox" disabled={readOnly} checked={settings.categories.includes(c.id)}
                  onChange={e => set({ categories: e.target.checked ? [...settings.categories, c.id] : settings.categories.filter(x => x !== c.id) })} />
                <span>{c.name}</span>
              </label>
            ))}
            {!(taxonomies.categories || []).length && <p className={styles.muted}>{t("editor.settings.noCategories")}</p>}
          </div>
        </section>
      )}

      {isPost && (
        <section className={styles.settingsSection}>
          <h3>{t("editor.settings.tags")}</h3>
          <div className={styles.chips}>
            {settings.tags.map(tag => (
              <span key={tag} className={styles.chip}>
                {tag}
                {!readOnly && <button type="button" aria-label={t("editor.settings.removeTag", { tag })} onClick={() => set({ tags: settings.tags.filter(x => x !== tag) })}>×</button>}
              </span>
            ))}
          </div>
          {!readOnly && (
            <>
              <input className={styles.input} value={tagInput} placeholder={t("editor.settings.addTag")} aria-label={t("editor.settings.addTag")}
                list="ce-tag-suggestions" onChange={e => setTagInput(e.target.value)}
                onKeyDown={e => { if (e.key === "Enter" || e.key === ",") { e.preventDefault(); addTag(tagInput); } }} />
              <datalist id="ce-tag-suggestions">{(taxonomies.tags || []).map(x => <option key={x} value={x} />)}</datalist>
              {!taxonomies.can_create_tags && <small className={tagError ? styles.errorText : styles.muted} role={tagError ? "alert" : undefined}>{t("editor.settings.existingTagsOnly")}</small>}
            </>
          )}
        </section>
      )}

      {!isPost && (taxonomies.templates || []).length > 0 && (
        <section className={styles.settingsSection}>
          <h3>{t("editor.settings.template")}</h3>
          <select className={styles.input} disabled={readOnly} value={settings.template || ""} onChange={e => set({ template: e.target.value })}>
            <option value="">{t("editor.settings.defaultTemplate")}</option>
            {taxonomies.templates.map(tp => <option key={tp.slug} value={tp.slug}>{tp.name}</option>)}
          </select>
        </section>
      )}

      {!isPost && (
        <section className={styles.settingsSection}>
          <h3>{t("editor.settings.parentPage")}</h3>
          <select className={styles.input} disabled={readOnly} value={settings.parent || 0} onChange={e => set({ parent: Number(e.target.value) })}>
            <option value={0}>{t("editor.settings.noParent")}</option>
            {(taxonomies.pages || []).filter(p => p.id !== post.id).map(p => <option key={p.id} value={p.id}>{p.title || t("editor.untitled")}</option>)}
          </select>
        </section>
      )}

      <section className={styles.settingsSection}>
        <h3>{t("editor.settings.slug")}</h3>
        <input className={styles.input} disabled={readOnly} value={settings.slug} onChange={e => set({ slug: e.target.value })} placeholder={t("editor.settings.slugPlaceholder")} />
      </section>

      <section className={styles.settingsSection}>
        <h3>{t("editor.settings.excerpt")}</h3>
        <textarea className={styles.input} rows={4} disabled={readOnly} value={settings.excerpt} onChange={e => set({ excerpt: e.target.value })} placeholder={t("editor.settings.excerptPlaceholder")} />
      </section>

      <SeoSection seo={seo} settings={settings} set={set} readOnly={readOnly} aiSeo={aiSeo} seoContext={seoContext} />

      {post.id && client && <Revisions client={client} postId={post.id} onLoad={onLoadRevision} disabled={readOnly} />}
    </aside>
  );
}
