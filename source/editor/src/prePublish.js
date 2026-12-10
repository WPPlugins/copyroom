"use client";

/**
 * Pure evaluation rules for the Pre-Publish Sanity Checklist.
 * Verifies that solo writers have covered their metadata, SEO, and accessibility
 * before publishing live to WordPress.
 */

export function runPrePublishChecks({ title, settings, doc, type, taxonomies, uploading }) {
  const isPost = type === "post";
  const checks = [];

  // 1. Pending Uploads (Blocking)
  if (uploading) {
    checks.push({
      id: "uploading",
      labelKey: "editor.prepublish.uploading",
      defaultLabel: "Image Uploads",
      ok: false,
      blocking: true,
      messageKey: "editor.prepublish.uploadingMsg",
      defaultMessage: "Images are still uploading to the Media Library.",
    });
  }

  // 2. Title
  const hasTitle = !!String(title || "").trim();
  checks.push({
    id: "title",
    labelKey: "editor.prepublish.title",
    defaultLabel: "Post Title",
    ok: hasTitle,
    blocking: true,
    target: "title",
    messageKey: hasTitle ? "editor.prepublish.titleOk" : "editor.prepublish.titleMissing",
    defaultMessage: hasTitle ? "Title is set" : "Please enter a title before publishing.",
  });

  // 3. Featured Image (Posts)
  if (isPost) {
    const hasFeatured = !!(settings && ((settings.featured && settings.featured.id) || (settings.featuredImage && settings.featuredImage.id)));
    checks.push({
      id: "featured",
      labelKey: "editor.prepublish.featured",
      defaultLabel: "Featured Image",
      ok: hasFeatured,
      blocking: false,
      target: "featured",
      messageKey: hasFeatured ? "editor.prepublish.featuredOk" : "editor.prepublish.featuredMissing",
      defaultMessage: hasFeatured ? "Featured image set" : "No featured image selected for social sharing.",
    });
  }

  // 4. Image Alt Text
  let totalImages = 0;
  let missingAlt = 0;
  if (doc) {
    doc.descendants((node) => {
      if (node.type.name === "wpImage") {
        totalImages++;
        const attrs = (node.attrs && node.attrs.attributes) || {};
        const alt = attrs.alt || node.attrs.alt || "";
        if (!String(alt).trim()) {
          missingAlt++;
        }
      }
    });
  }
  const altOk = missingAlt === 0;
  checks.push({
    id: "alt",
    labelKey: "editor.prepublish.alt",
    defaultLabel: "Image Alt Text",
    ok: altOk,
    blocking: false,
    target: "alt",
    count: missingAlt,
    messageKey: altOk ? (totalImages > 0 ? "editor.prepublish.allAltOk" : "editor.prepublish.noImages") : "editor.prepublish.altMissing",
    defaultMessage: altOk
      ? (totalImages > 0 ? "All images have alt text" : "No images in post")
      : `${missingAlt} image${missingAlt > 1 ? "s" : ""} missing descriptive alt text for SEO.`,
  });

  // 5. Excerpt (Posts)
  if (isPost) {
    const hasExcerpt = !!String((settings && settings.excerpt) || "").trim();
    checks.push({
      id: "excerpt",
      labelKey: "editor.prepublish.excerpt",
      defaultLabel: "Post Excerpt",
      ok: hasExcerpt,
      blocking: false,
      target: "excerpt",
      messageKey: hasExcerpt ? "editor.prepublish.excerptOk" : "editor.prepublish.excerptMissing",
      defaultMessage: hasExcerpt ? "Excerpt provided" : "No summary excerpt written.",
    });
  }

  // 6. Category (Posts)
  if (isPost) {
    const catIds = (settings && settings.categories) || [];
    const defaultCatId = taxonomies && taxonomies.default_category ? Number(taxonomies.default_category) : 1;
    const hasCategory = catIds.length > 0 && !catIds.every(id => Number(id) === defaultCatId);
    checks.push({
      id: "category",
      labelKey: "editor.prepublish.category",
      defaultLabel: "Category",
      ok: hasCategory,
      blocking: false,
      target: "categories",
      messageKey: hasCategory ? "editor.prepublish.categoryOk" : "editor.prepublish.categoryDefault",
      defaultMessage: hasCategory ? "Category assigned" : "Still set to default category or none assigned.",
    });
  }

  // 7. SEO Meta Length
  const seo = (settings && settings.seo) || {};
  const seoTitle = seo.title || "";
  const seoDesc = seo.description || "";
  const seoTitleOk = !seoTitle || seoTitle.length <= 60;
  const seoDescOk = !seoDesc || seoDesc.length <= 155;
  const seoOk = seoTitleOk && seoDescOk;
  checks.push({
    id: "seo",
    labelKey: "editor.prepublish.seo",
    defaultLabel: "SEO Snippet Length",
    ok: seoOk,
    blocking: false,
    target: "seo",
    messageKey: seoOk ? "editor.prepublish.seoOk" : "editor.prepublish.seoLimits",
    defaultMessage: seoOk ? "SEO snippet within limits" : "SEO title (>60 chars) or description (>155 chars) may be truncated on Google.",
  });

  const canPublish = !checks.some(c => c.blocking && !c.ok);
  const allPass = checks.every(c => c.ok);

  return { checks, canPublish, allPass };
}
