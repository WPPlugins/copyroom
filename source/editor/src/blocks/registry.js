/**
 * Core blocks the content editor can edit, each with a save() that writes exactly the markup the
 * block editor (WordPress 7.1) saves, and a read() that turns parsed markup back into attributes.
 *
 * A block object is { name, attributes, innerBlocks } using the same attribute names as WordPress,
 * so golden tests can create the same block with the real block library and compare output.
 *
 * read() returns null when the block uses anything the editor does not model (colors, spacing,
 * custom classes, unknown attributes). The caller then keeps the block opaque, and the identity
 * check in index.js catches anything read() missed.
 */

import { parseTableOptions } from './tableOptions';
import { FREE } from '../edition';
import { cleanChart } from '../pro/chart';
import { latexToMathml, MAX_LATEX } from '../pro/mathml';

// ---------------------------------------------------------------- escaping (same as @wordpress/escape-html)

const AMP = /&(?!([a-z0-9]+|#[0-9]+|#x[a-f0-9]+);)/gi;

export function escapeAttribute(v) {
  return String(v).replace(AMP, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function attr(name, value) {
  if (value === undefined || value === null || value === false) return '';
  if (value === true) return ` ${name}`;
  return ` ${name}="${escapeAttribute(value)}"`;
}

function classes(...list) {
  const c = list.filter(Boolean).join(' ');
  return c ? ` class="${c}"` : '';
}

// ---------------------------------------------------------------- WordPress version profiles

/**
 * Saved markup differs between WordPress versions. A profile names the differences:
 *   legacyTextAlign  before 7.0: paragraph alignment is the `align` attribute, heading alignment
 *                    the `textAlign` attribute (7.0 moved both to style.typography.textAlign)
 *   imageHeightAuto  7.1+: a resized image with only a width also gets height:auto
 *   legacyAttrOrder  before 7.0: block supports attributes are ordered align first, then colours
 *   coverOverlayFirst before 6.8: a cover's overlay <span> comes before its background <img>
 * Verified by goldens generated from WordPress 6.6, 6.7, 6.8, 6.9, 7.0 and 7.1.
 */
export function profileFor(wpVersion) {
  const [maj, min] = String(wpVersion || '').split('.').map(n => parseInt(n, 10) || 0);
  const v = maj * 100 + min;
  if (!maj) return LATEST;
  return { legacyTextAlign: v < 700, imageHeightAuto: v >= 701, legacyAttrOrder: v < 700, coverOverlayFirst: v < 608 };
}
export const LATEST = { legacyTextAlign: false, imageHeightAuto: true, legacyAttrOrder: false, coverOverlayFirst: false };

/** Attribute order in the block comment, as each WordPress version registers them. */
const ORDER = {
  modern: {
    'core/group': ['tagName', 'templateLock', 'backgroundColor', 'textColor', 'gradient', 'align', 'allowedBlocks', 'ariaLabel', 'style', 'settings', 'layout', 'className'],
    'core/cover': ['url', 'useFeaturedImage', 'id', 'alt', 'hasParallax', 'isRepeated', 'dimRatio', 'overlayColor', 'customOverlayColor', 'isUserOverlayColor', 'backgroundType', 'focalPoint', 'minHeight', 'minHeightUnit', 'gradient', 'customGradient', 'contentPosition', 'isDark', 'templateLock', 'tagName', 'sizeSlug', 'backgroundColor', 'textColor', 'align', 'allowedBlocks', 'style', 'layout', 'className'],
    'core/buttons': ['backgroundColor', 'textColor', 'gradient', 'align', 'style', 'layout', 'className'],
    'core/button': ['backgroundColor', 'textColor', 'gradient', 'style', 'className'],
    'core/embed': ['url', 'type', 'providerNameSlug', 'allowResponsive', 'responsive', 'previewable', 'align', 'style', 'className'],
  },
  legacy: {
    'core/group': ['tagName', 'templateLock', 'allowedBlocks', 'align', 'ariaLabel', 'backgroundColor', 'textColor', 'gradient', 'style', 'settings', 'layout', 'className'],
    'core/cover': ['url', 'useFeaturedImage', 'id', 'alt', 'hasParallax', 'isRepeated', 'dimRatio', 'overlayColor', 'customOverlayColor', 'isUserOverlayColor', 'backgroundType', 'focalPoint', 'minHeight', 'minHeightUnit', 'gradient', 'customGradient', 'contentPosition', 'isDark', 'allowedBlocks', 'templateLock', 'tagName', 'align', 'backgroundColor', 'textColor', 'style', 'layout', 'className'],
    'core/buttons': ['align', 'style', 'layout', 'className'],
    'core/button': ['backgroundColor', 'textColor', 'gradient', 'style', 'className'],
    'core/embed': ['url', 'type', 'providerNameSlug', 'allowResponsive', 'responsive', 'previewable', 'align', 'style', 'className'],
  },
};

function ordered(name, obj, ctx) {
  const list = ORDER[ctx.legacyAttrOrder ? 'legacy' : 'modern'][name] || [];
  const rank = k => (list.includes(k) ? list.indexOf(k) : list.length);
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined && v !== null).sort((x, y) => rank(x[0]) - rank(y[0])));
}

// ---------------------------------------------------------------- colours (block supports)

const SLUG = /^[a-z0-9][a-z0-9-]*$/;
const COLOR_VALUE = /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|var\(--wp--preset--color--[a-z0-9-]+\))$/i;

/** style holds nothing but style.color.{text,background} (valid values). */
function colorStyleOk(style) {
  if (style === undefined) return true;
  if (!style || typeof style !== 'object' || Object.keys(style).length !== 1 || !style.color) return false;
  const c = style.color;
  return Object.keys(c).length > 0 && Object.entries(c).every(([k, v]) => ['text', 'background'].includes(k) && COLOR_VALUE.test(v));
}
function slugsOk(a) {
  return ['textColor', 'backgroundColor'].every(k => a[k] === undefined || SLUG.test(a[k]));
}
export function colorClasses(a) {
  const sc = (a.style && a.style.color) || {};
  return [
    a.textColor && `has-${a.textColor}-color`,
    a.backgroundColor && `has-${a.backgroundColor}-background-color`,
    (a.textColor || sc.text) && 'has-text-color',
    (a.backgroundColor || sc.background) && 'has-background',
  ];
}
export function colorStyleValue(a) {
  const sc = (a.style && a.style.color) || {};
  return [sc.text && `color:${sc.text}`, sc.background && `background-color:${sc.background}`].filter(Boolean).join(';');
}
function colorStyleAttr(a) {
  const s = colorStyleValue(a);
  return s ? ` style="${escapeAttribute(s)}"` : '';
}

// ---------------------------------------------------------------- shared attribute helpers

/** Text alignment lives in style.typography.textAlign since WordPress 7.0. */
function textAlignOf(a) {
  return a && a.style && a.style.typography && a.style.typography.textAlign;
}
function textAlignStyle(t) {
  return t ? { style: { typography: { textAlign: t } } } : {};
}

// Left/right indent of a paragraph or heading is core's spacing.padding support.
const LENGTH = /^\d+(\.\d+)?(px|em|rem|%)$/;
export function paddingOf(a) {
  return (a && a.style && a.style.spacing && a.style.spacing.padding) || null;
}
/** Text block style attribute: only typography.textAlign and spacing.padding left/right. */
function buildTextStyle(textAlign, padding) {
  const st = {};
  if (textAlign) st.typography = { textAlign };
  if (padding && Object.keys(padding).length) st.spacing = { padding };
  return Object.keys(st).length ? { style: st } : {};
}
/** { textAlign?, padding? }: the parts of a text block's style the editor models (the rest is kept as extras). */
function textStyleOf(style) {
  const out = {};
  if (!style || typeof style !== 'object' || Array.isArray(style)) return out;
  const ta = style.typography && style.typography.textAlign;
  if (TEXT_ALIGNS.includes(ta)) out.textAlign = ta;
  const pd = style.spacing && style.spacing.padding;
  if (pd && typeof pd === 'object' && !Array.isArray(pd)) {
    const keep = Object.fromEntries(Object.keys(pd).filter(k => ['left', 'right'].includes(k) && typeof pd[k] === 'string' && LENGTH.test(pd[k])).map(k => [k, pd[k]]));
    if (Object.keys(keep).length) out.padding = keep;
  }
  return out;
}
function paddingStyleAttr(a) {
  const pd = paddingOf(a);
  const css = pd ? [pd.right && `padding-right:${pd.right}`, pd.left && `padding-left:${pd.left}`].filter(Boolean).join(';') : '';
  return css ? ` style="${escapeAttribute(css)}"` : '';
}
const TEXT_ALIGNS = ['left', 'center', 'right', 'justify'];
const BLOCK_ALIGNS = ['left', 'center', 'right', 'wide', 'full'];

/**
 * Comment attributes: own attributes in block.json order, then supports (align, style).
 * `legacyAlignKey` is where text alignment goes before WordPress 7.0 ('align' or 'textAlign').
 */
function commentAttrs(a, own, defaults = {}, ctx = LATEST, legacyAlignKey = null) {
  const out = {};
  const t = textAlignOf(a);
  if (ctx.legacyTextAlign && legacyAlignKey === 'textAlign' && t) out.textAlign = t;
  for (const k of own) {
    if (a[k] === undefined || a[k] === null || a[k] === '') continue;
    if (defaults[k] !== undefined && a[k] === defaults[k]) continue;
    out[k] = a[k];
  }
  if (ctx.legacyTextAlign && legacyAlignKey === 'align' && t) out.align = t;
  else if (a.align) out.align = a.align;
  // Text blocks (legacyAlignKey set) may also carry a left/right indent (spacing.padding).
  const pad = legacyAlignKey ? paddingOf(a) : null;
  const style = {};
  if (t && !(ctx.legacyTextAlign && legacyAlignKey)) style.typography = { textAlign: t };
  if (pad) style.spacing = { padding: { ...(pad.left ? { left: pad.left } : {}), ...(pad.right ? { right: pad.right } : {}) } };
  if (Object.keys(style).length) out.style = style;
  return out;
}

/** True when `attrs` only has keys from `allowed`, and style holds nothing but typography.textAlign. */
function onlyKnown(attrs, allowed) {
  for (const k of Object.keys(attrs || {})) {
    if (k === 'style') {
      const s = attrs.style;
      if (!s || Object.keys(s).length !== 1 || !s.typography || Object.keys(s.typography).length !== 1 || !TEXT_ALIGNS.includes(s.typography.textAlign)) return false;
      continue;
    }
    if (!allowed.includes(k)) return false;
  }
  return true;
}

// ---------------------------------------------------------------- DOM helpers for read()

function fragment(html) {
  const t = document.createElement('template');
  t.innerHTML = html;
  return t.content;
}

/** The single element in `html` (ignoring whitespace), or null. */
function single(html, tag) {
  const f = fragment(html.trim());
  const els = [...f.childNodes].filter(n => !(n.nodeType === 3 && !n.textContent.trim()));
  if (els.length !== 1 || els[0].nodeType !== 1 || els[0].tagName.toLowerCase() !== tag) return null;
  return els[0];
}

const VOID = new Set(['br', 'img', 'hr', 'wbr', 'input', 'source']);

/** Rich text HTML of an element's children, escaped like the block editor (only & and < in text). */
export function richHtml(el) {
  return [...el.childNodes].map(n => {
    if (n.nodeType === 3) return n.textContent.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    if (n.nodeType === 8) return `<!--${n.data}-->`;
    if (n.nodeType !== 1) return '';
    const tag = n.tagName.toLowerCase();
    const attrs = [...n.attributes].map(a => ` ${a.name}="${escapeAttribute(a.value)}"`).join('');
    return VOID.has(tag) ? `<${tag}${attrs}>` : `<${tag}${attrs}>${richHtml(n)}</${tag}>`;
  }).join('');
}

// ---------------------------------------------------------------- blocks

const paragraph = {
  name: 'core/paragraph',
  save(a, _inner, ctx) {
    const t = textAlignOf(a);
    return { comment: commentAttrs(a, [], {}, ctx, 'align'), html: `<p${classes(t && `has-text-align-${t}`)}${paddingStyleAttr(a)}>${a.content || ''}</p>` };
  },
  read(p, ctx = LATEST) {
    const st = textStyleOf(p.attrs.style);
    // Before 7.0, `align` on a paragraph was its text alignment.
    const legacy = ctx.legacyTextAlign && TEXT_ALIGNS.includes(p.attrs.align) && !st.textAlign ? p.attrs.align : null;
    const el = single(p.innerHTML, 'p');
    if (!el) return null;
    return { attributes: { content: richHtml(el), ...buildTextStyle(st.textAlign || legacy, st.padding) } };
  },
};

const heading = {
  name: 'core/heading',
  save(a, _inner, ctx) {
    const level = a.level || 2;
    const t = textAlignOf(a);
    return {
      comment: commentAttrs(a, ['level'], { level: 2 }, ctx, 'textAlign'),
      html: `<h${level}${classes('wp-block-heading', t && `has-text-align-${t}`)}${paddingStyleAttr(a)}>${a.content || ''}</h${level}>`,
    };
  },
  read(p, ctx = LATEST) {
    const st = textStyleOf(p.attrs.style);
    const legacy = ctx.legacyTextAlign && TEXT_ALIGNS.includes(p.attrs.textAlign) && !st.textAlign ? p.attrs.textAlign : null;
    const level = p.attrs.level || 2;
    if (!(level >= 1 && level <= 6)) return null;
    const el = single(p.innerHTML, `h${level}`);
    if (!el) return null;
    return { attributes: { content: richHtml(el), level, ...buildTextStyle(st.textAlign || legacy, st.padding) } };
  },
};

/** <li> children as list-item blocks (the list markup before items became blocks). */
function legacyItems(listEl) {
  const items = [];
  for (const li of listEl.children) {
    if (li.tagName !== 'LI') return null;
    const nested = [...li.children].filter(c => c.tagName === 'UL' || c.tagName === 'OL');
    const text = [...li.childNodes].filter(n => !nested.includes(n)).map(n => richHtml({ childNodes: [n] })).join('').trim();
    const lists = [];
    for (const n of nested) {
      const kids = legacyItems(n);
      if (!kids) return null;
      lists.push({ name: 'core/list', attributes: { ordered: n.tagName === 'OL' }, innerBlocks: kids });
    }
    items.push({ name: 'core/list-item', attributes: { content: text }, innerBlocks: lists });
  }
  return items;
}

/** A list written before list items were blocks: WordPress upgrades it (deprecation) on save. */
function readLegacyList(p) {
  const f = fragment(p.innerHTML.trim());
  const els = [...f.childNodes].filter(n => !(n.nodeType === 3 && !n.textContent.trim()));
  if (els.length !== 1 || els[0].nodeType !== 1 || !['UL', 'OL'].includes(els[0].tagName)) return null;
  const el = els[0];
  const items = legacyItems(el);
  if (!items || !items.length) return null;
  const out = { ordered: el.tagName === 'OL' };
  if (out.ordered && typeof p.attrs.start === 'number') out.start = p.attrs.start;
  if (out.ordered && p.attrs.reversed === true) out.reversed = true;
  return { attributes: out, innerBlocks: items, legacy: true };
}

/** Task list tokens (checklist as plain core/list + core/list-item, drawn by CSS): only these exact values are modeled. */
const TASK_LIST_CLASS = /^wpwarden-tasklist$/;
const TASK_ITEM_CLASS = /^wpwarden-task( is-checked)?$/;
const taskClass = (re, v) => (typeof v === 'string' && re.test(v) ? { className: v } : {});

const list = {
  name: 'core/list',
  container: true,
  save(a, inner) {
    const tag = a.ordered ? 'ol' : 'ul';
    return {
      comment: { ...commentAttrs(a, ['ordered', 'start', 'reversed'], { ordered: false }), ...taskClass(TASK_LIST_CLASS, a.className) },
      html: `<${tag}${attr('reversed', !!a.reversed)}${attr('start', a.start)}${classes('wp-block-list', taskClass(TASK_LIST_CLASS, a.className).className)}>${inner}</${tag}>`,
    };
  },
  read(p) {
    if (p.innerBlocks.some(b => b.blockName !== 'core/list-item')) return null;
    if (!p.innerBlocks.length) return readLegacyList(p);
    // An <ol> saved without "ordered": true is invalid for WordPress itself (its editor offers
    // "attempt recovery"); the tag is what the author meant, so the list is recovered as ordered.
    const root = single(p.innerHTML, 'ol') || single(p.innerHTML, 'ul');
    const ordered = root ? root.tagName === 'OL' : !!p.attrs.ordered;
    const out = { ordered };
    if (ordered && typeof p.attrs.start === 'number') out.start = p.attrs.start;
    if (ordered && p.attrs.reversed === true) out.reversed = true;
    if (!ordered) Object.assign(out, taskClass(TASK_LIST_CLASS, p.attrs.className));
    return { attributes: out, ...(ordered !== !!p.attrs.ordered ? { legacy: true } : {}) };
  },
  allowedChildren: ['core/list-item'],
};

const listItem = {
  name: 'core/list-item',
  container: true,
  save(a, inner) {
    const tc = taskClass(TASK_ITEM_CLASS, a.className);
    return { comment: { ...commentAttrs(a, []), ...tc }, html: `<li${classes(tc.className)}>${a.content || ''}${inner}</li>` };
  },
  read(p) {
    if (p.innerBlocks.some(b => b.blockName !== 'core/list')) return null;
    // innerContent is ["<li>text", null, "</li>"] when a nested list follows the text.
    const first = typeof p.innerContent[0] === 'string' ? p.innerContent[0] : '';
    const tc = taskClass(TASK_ITEM_CLASS, p.attrs.className);
    const m = (tc.className ? /^\s*<li class="[^"]*">([\s\S]*?)(<\/li>\s*)?$/ : /^\s*<li>([\s\S]*?)(<\/li>\s*)?$/).exec(first);
    if (!m) return null;
    return { attributes: { content: m[1], ...tc } };
  },
  allowedChildren: ['core/list'],
};

/** A quote written before its paragraphs were blocks: <blockquote><p>..</p><cite>..</cite></blockquote>. */
function readLegacyQuote(p) {
  const bq = single(p.innerHTML, 'blockquote');
  if (!bq) return null;
  const inner = [];
  let citation = null;
  for (const c of bq.children) {
    if (c.tagName === 'P' && !c.attributes.length) inner.push({ name: 'core/paragraph', attributes: { content: richHtml(c) }, innerBlocks: [] });
    else if (c.tagName === 'CITE' && !c.attributes.length && c === bq.lastElementChild) citation = richHtml(c);
    else return null;
  }
  if (!inner.length) return null;
  return { attributes: citation ? { citation } : {}, innerBlocks: inner, legacy: true };
}

const quote = {
  name: 'core/quote',
  container: true,
  save(a, inner) {
    return {
      comment: commentAttrs(a, []),
      html: `<blockquote class="wp-block-quote">${inner}${a.citation ? `<cite>${a.citation}</cite>` : ''}</blockquote>`,
    };
  },
  read(p) {
    if (!p.innerBlocks.length) return readLegacyQuote(p);
    const last = p.innerContent[p.innerContent.length - 1];
    const m = typeof last === 'string' ? /<cite>([\s\S]*)<\/cite><\/blockquote>\s*$/.exec(last) : null;
    return { attributes: m ? { citation: m[1] } : {} };
  },
};

const separator = {
  name: 'core/separator',
  save(a) {
    return { comment: commentAttrs(a, []), html: '<hr class="wp-block-separator has-alpha-channel-opacity"/>' };
  },
  read(p) {
    return { attributes: {} };
  },
};

const pick = (o, keys) => Object.fromEntries(keys.filter(k => o[k] !== undefined).map(k => [k, o[k]]));
const IMAGE_OWN = ['id', 'width', 'height', 'aspectRatio', 'scale', 'sizeSlug', 'linkDestination'];
const image = {
  name: 'core/image',
  innerTag: 'img',
  save(a, _inner, ctx = LATEST) {
    const resized = a.width || a.height;
    const style = [
      a.aspectRatio && `aspect-ratio:${a.aspectRatio}`,
      a.scale && `object-fit:${a.scale}`,
      a.width && `width:${a.width}`,
      (a.height || (a.width && ctx.imageHeightAuto)) && `height:${a.height || 'auto'}`,
    ].filter(Boolean).join(';');
    const img = `<img src="${escapeAttribute(a.url || '')}" alt="${escapeAttribute(a.alt || '')}"${a.id ? ` class="wp-image-${a.id}"` : ''}${style ? ` style="${style}"` : ''}${attr('title', a.title)}/>`;
    const linked = a.href ? `<a href="${escapeAttribute(a.href)}"${attr('target', a.linkTarget)}${attr('rel', a.rel)}>${img}</a>` : img;
    const cap = a.caption ? `<figcaption class="wp-element-caption">${a.caption}</figcaption>` : '';
    return {
      comment: commentAttrs(a, IMAGE_OWN),
      html: `<figure${classes('wp-block-image', a.align && `align${a.align}`, a.sizeSlug && `size-${a.sizeSlug}`, resized && 'is-resized')}>${linked}${cap}</figure>`,
    };
  },
  read(p) {
    const fig = single(p.innerHTML, 'figure');
    if (!fig) return null;
    const img = fig.querySelector('img');
    if (!img) return null;
    const a = img.parentElement && img.parentElement.tagName === 'A' ? img.parentElement : null;
    const cap = fig.querySelector('figcaption');
    const out = { ...pick(p.attrs, IMAGE_OWN), url: img.getAttribute('src') || '', alt: img.getAttribute('alt') || '' };
    if (BLOCK_ALIGNS.includes(p.attrs.align)) out.align = p.attrs.align;
    if (img.getAttribute('title')) out.title = img.getAttribute('title');
    if (a) {
      out.href = a.getAttribute('href') || '';
      if (a.getAttribute('target')) out.linkTarget = a.getAttribute('target');
      if (a.getAttribute('rel')) out.rel = a.getAttribute('rel');
    }
    if (cap) out.caption = richHtml(cap);
    return { attributes: out };
  },
};

function cellHtml(c) {
  const tag = c.tag === 'th' ? 'th' : 'td';
  const al = c.align;
  return `<${tag}${al ? ` class="has-text-align-${al}" data-align="${al}"` : ''}${attr('scope', c.scope)}${attr('colspan', c.colspan)}${attr('rowspan', c.rowspan)}>${c.content || ''}</${tag}>`;
}
function sectionHtml(tag, rows) {
  if (!rows || !rows.length) return '';
  return `<${tag}>${rows.map(r => `<tr>${r.cells.map(cellHtml).join('')}</tr>`).join('')}</${tag}>`;
}
function readSection(sec) {
  if (!sec) return [];
  return [...sec.querySelectorAll(':scope > tr')].map(tr => ({
    cells: [...tr.children].map(td => {
      const c = { content: richHtml(td), tag: td.tagName.toLowerCase() };
      if (td.getAttribute('data-align')) c.align = td.getAttribute('data-align');
      if (td.getAttribute('scope')) c.scope = td.getAttribute('scope');
      if (td.getAttribute('colspan')) c.colspan = td.getAttribute('colspan');
      if (td.getAttribute('rowspan')) c.rowspan = td.getAttribute('rowspan');
      return c;
    }),
  }));
}

const table = {
  name: 'core/table',
  // The table script keys off the figure's classes and data attributes: only attributes in the
  // comment may ride along, never extra markup on the figure.
  noWrapperExtra: true,
  save(a) {
    const fixed = a.hasFixedLayout !== false;
    const t = `<table${fixed ? ' class="has-fixed-layout"' : ''}>${sectionHtml('thead', a.head)}${sectionHtml('tbody', a.body)}${sectionHtml('tfoot', a.foot)}</table>`;
    const cap = a.caption ? `<figcaption class="wp-element-caption">${a.caption}</figcaption>` : '';
    return {
      comment: { ...commentAttrs(a, ['hasFixedLayout'], { hasFixedLayout: true }), ...(a.className ? { className: a.className } : {}) },
      html: `<figure${classes('wp-block-table', a.align && `align${a.align}`, a.className)}>${t}${cap}</figure>`,
    };
  },
  read(p) {
    if (textAlignOf(p.attrs) || (p.attrs.align && !BLOCK_ALIGNS.includes(p.attrs.align))) return null;
    if ('className' in p.attrs && !parseTableOptions(p.attrs.className).valid) return null;
    const fig = single(p.innerHTML, 'figure');
    const tbl = fig && fig.querySelector(':scope > table');
    if (!tbl) return null;
    const cap = fig.querySelector(':scope > figcaption');
    const out = {
      hasFixedLayout: p.attrs.hasFixedLayout !== false,
      head: readSection(tbl.querySelector(':scope > thead')),
      body: readSection(tbl.querySelector(':scope > tbody')),
      foot: readSection(tbl.querySelector(':scope > tfoot')),
    };
    if (p.attrs.align) out.align = p.attrs.align;
    if (cap) out.caption = richHtml(cap);
    if ('className' in p.attrs) out.className = p.attrs.className;
    return { attributes: out };
  },
};

const columns = {
  name: 'core/columns',
  container: true,
  save(a, inner) {
    const gap = a.style && a.style.spacing && a.style.spacing.blockGap && a.style.spacing.blockGap.left;
    const comment = commentAttrs(a, ['verticalAlignment', 'isStackedOnMobile'], { isStackedOnMobile: true });
    if (a.style && Object.keys(a.style).length) comment.style = a.style;
    return {
      comment,
      html: `<div${classes('wp-block-columns', a.align && `align${a.align}`, a.verticalAlignment && `are-vertically-aligned-${a.verticalAlignment}`, a.isStackedOnMobile === false && 'is-not-stacked-on-mobile')}${gap ? ` style="column-gap:${escapeAttribute(gap)}"` : ''}>${inner}</div>`,
    };
  },
  read(p) {
    if (p.innerBlocks.some(b => b.blockName !== 'core/column')) return null;
    const out = pick(p.attrs, ['verticalAlignment', 'isStackedOnMobile', 'style']);
    if (BLOCK_ALIGNS.includes(p.attrs.align)) out.align = p.attrs.align;
    return { attributes: out };
  },
  allowedChildren: ['core/column'],
};

const column = {
  name: 'core/column',
  container: true,
  save(a, inner) {
    return {
      comment: commentAttrs(a, ['verticalAlignment', 'width']),
      html: `<div${classes('wp-block-column', a.verticalAlignment && `is-vertically-aligned-${a.verticalAlignment}`)}${a.width ? ` style="flex-basis:${a.width}"` : ''}>${inner}</div>`,
    };
  },
  read(p) {
    return { attributes: pick(p.attrs, ['verticalAlignment', 'width']) };
  },
};

const LAYOUT_OK = v => v === undefined || (v && typeof v === 'object' && !Array.isArray(v) && JSON.stringify(v).length < 500);
const WIDE = ['wide', 'full'];

const SECTION_TAGS = ['div', 'section', 'header', 'footer', 'main', 'article', 'aside'];

/** The group/cover attributes the editor models, only when their values are valid. */
function readBoxAttrs(a, keys) {
  const out = {};
  if (keys.includes('backgroundColor') && a.backgroundColor && SLUG.test(a.backgroundColor)) out.backgroundColor = a.backgroundColor;
  if (keys.includes('textColor') && a.textColor && SLUG.test(a.textColor)) out.textColor = a.textColor;
  if (keys.includes('align') && WIDE.includes(a.align)) out.align = a.align;
  if (keys.includes('layout') && a.layout !== undefined && LAYOUT_OK(a.layout)) out.layout = a.layout;
  if (keys.includes('tagName') && SECTION_TAGS.includes(a.tagName) && a.tagName !== 'div') out.tagName = a.tagName;
  const c = a.style && a.style.color;
  if (c && typeof c === 'object') {
    const keep = Object.fromEntries(Object.keys(c).filter(k => ['text', 'background'].includes(k) && typeof c[k] === 'string' && COLOR_VALUE.test(c[k])).map(k => [k, c[k]]));
    if (Object.keys(keep).length) out.style = { color: keep };
  }
  return out;
}

const group = {
  name: 'core/group',
  container: true,
  save(a, inner, ctx = LATEST) {
    const tag = SECTION_TAGS.includes(a.tagName) ? a.tagName : 'div';
    const comment = ordered('core/group', { tagName: tag === 'div' ? undefined : tag, backgroundColor: a.backgroundColor, textColor: a.textColor, align: a.align, style: a.style, layout: a.layout }, ctx);
    return { comment, html: `<${tag}${classes('wp-block-group', a.align && `align${a.align}`, ...colorClasses(a))}${colorStyleAttr(a)}>${inner}</${tag}>` };
  },
  read(p) {
    return { attributes: readBoxAttrs(p.attrs, ['backgroundColor', 'textColor', 'align', 'layout', 'tagName']) };
  },
};

/** A cover image's focal point ({x, y} from 0 to 1) as core writes it: "37% 62%". Null for none or an invalid value. */
export function focalPosition(fp) {
  if (!fp || typeof fp !== 'object' || typeof fp.x !== 'number' || typeof fp.y !== 'number') return null;
  if (!(fp.x >= 0 && fp.x <= 1 && fp.y >= 0 && fp.y <= 1)) return null;
  return `${Math.round(fp.x * 100)}% ${Math.round(fp.y * 100)}%`;
}

const COVER_KEYS = ['url', 'id', 'alt', 'dimRatio', 'overlayColor', 'customOverlayColor', 'isUserOverlayColor', 'minHeight', 'minHeightUnit', 'isDark', 'align', 'layout'];
const cover = {
  name: 'core/cover',
  container: true,
  save(a, inner, ctx = LATEST) {
    const dim = a.dimRatio === undefined ? 100 : a.dimRatio;
    const tag = SECTION_TAGS.includes(a.tagName) ? a.tagName : 'div';
    const comment = ordered('core/cover', {
      url: a.url || undefined, id: a.id, alt: a.alt || undefined, dimRatio: dim === 100 ? undefined : dim, focalPoint: focalPosition(a.focalPoint) ? a.focalPoint : undefined,
      overlayColor: a.overlayColor, customOverlayColor: a.customOverlayColor, isUserOverlayColor: a.isUserOverlayColor,
      minHeight: a.minHeight, minHeightUnit: a.minHeightUnit, isDark: a.isDark === false ? false : undefined, align: a.align, layout: a.layout,
      tagName: tag === 'div' ? undefined : tag,
    }, ctx);
    const style = a.minHeight ? ` style="min-height:${escapeAttribute(a.minHeight)}${escapeAttribute(a.minHeightUnit || 'px')}"` : '';
    const pos = focalPosition(a.focalPoint);
    const img = a.url ? `<img${classes('wp-block-cover__image-background', a.id && `wp-image-${a.id}`)} alt="${escapeAttribute(a.alt || '')}" src="${escapeAttribute(a.url)}"${pos ? ` style="object-position:${pos}"` : ''} data-object-fit="cover"${pos ? ` data-object-position="${pos}"` : ''}/>` : '';
    const span = `<span aria-hidden="true"${classes('wp-block-cover__background', a.overlayColor && `has-${a.overlayColor}-background-color`, dim !== 50 && `has-background-dim-${10 * Math.round(dim / 10)}`, 'has-background-dim')}${a.customOverlayColor ? ` style="background-color:${escapeAttribute(a.customOverlayColor)}"` : ''}></span>`;
    const media = ctx.coverOverlayFirst ? span + img : img + span;
    return {
      comment,
      html: `<${tag}${classes('wp-block-cover', a.align && `align${a.align}`, a.isDark === false && 'is-light')}${style}>${media}<div class="wp-block-cover__inner-container">${inner}</div></${tag}>`,
    };
  },
  read(p) {
    const a = p.attrs;
    const out = {};
    if (typeof a.url === 'string' && a.url) out.url = a.url;
    if (typeof a.id === 'number') out.id = a.id;
    if (typeof a.alt === 'string') out.alt = a.alt;
    if (typeof a.dimRatio === 'number' && a.dimRatio >= 0 && a.dimRatio <= 100) out.dimRatio = a.dimRatio;
    if (focalPosition(a.focalPoint)) out.focalPoint = { x: a.focalPoint.x, y: a.focalPoint.y };
    if (a.overlayColor && SLUG.test(a.overlayColor)) out.overlayColor = a.overlayColor;
    if (a.customOverlayColor && COLOR_VALUE.test(a.customOverlayColor)) out.customOverlayColor = a.customOverlayColor;
    if (a.isUserOverlayColor === true) out.isUserOverlayColor = true;
    if (a.isDark === false) out.isDark = false;
    if (a.minHeight !== undefined && Number(a.minHeight) >= 0 && /^(px|vh|vw|em|rem|%)$/.test(a.minHeightUnit || 'px')) {
      out.minHeight = a.minHeight;
      if (a.minHeightUnit) out.minHeightUnit = a.minHeightUnit;
    }
    if (BLOCK_ALIGNS.includes(a.align)) out.align = a.align;
    if (a.layout !== undefined && LAYOUT_OK(a.layout)) out.layout = a.layout;
    if (SECTION_TAGS.includes(a.tagName) && a.tagName !== 'div') out.tagName = a.tagName;
    return { attributes: out };
  },
};

const buttons = {
  name: 'core/buttons',
  container: true,
  save(a, inner, ctx = LATEST) {
    return { comment: ordered('core/buttons', { layout: a.layout }, ctx), html: `<div class="wp-block-buttons">${inner}</div>` };
  },
  read(p) {
    if (p.innerBlocks.some(b => b.blockName !== 'core/button')) return null;
    return { attributes: p.attrs.layout !== undefined && LAYOUT_OK(p.attrs.layout) ? { layout: p.attrs.layout } : {} };
  },
  allowedChildren: ['core/button'],
};

const button = {
  name: 'core/button',
  innerTag: 'a',
  save(a, _inner, ctx = LATEST) {
    const comment = ordered('core/button', { backgroundColor: a.backgroundColor, textColor: a.textColor, style: a.style }, ctx);
    const link = `<a${classes('wp-block-button__link', ...colorClasses(a), 'wp-element-button')}${attr('href', a.url)}${attr('target', a.linkTarget)}${attr('rel', a.rel)}${colorStyleAttr(a)}>${a.text || ''}</a>`;
    return { comment, html: `<div class="wp-block-button">${link}</div>` };
  },
  read(p) {
    const wrap = single(p.innerHTML, 'div');
    const link = wrap && wrap.querySelector(':scope > a');
    if (!link) return null;
    const out = { ...readBoxAttrs(p.attrs, ['backgroundColor', 'textColor']), text: richHtml(link) };
    if (link.getAttribute('href') !== null) out.url = link.getAttribute('href');
    if (link.getAttribute('target')) out.linkTarget = link.getAttribute('target');
    if (link.getAttribute('rel')) out.rel = link.getAttribute('rel');
    return { attributes: out };
  },
};

const EMBED_CLASS = /^(wp-embed-aspect-\d+-\d+|wp-has-aspect-ratio)$/;
const embed = {
  name: 'core/embed',
  save(a, _inner, ctx = LATEST) {
    const comment = ordered('core/embed', { url: a.url, type: a.type, providerNameSlug: a.providerNameSlug, responsive: a.responsive || undefined, align: a.align, className: a.className }, ctx);
    const cls = classes('wp-block-embed', a.align && `align${a.align}`, a.type && `is-type-${a.type}`, a.providerNameSlug && `is-provider-${a.providerNameSlug}`, a.providerNameSlug && `wp-block-embed-${a.providerNameSlug}`, a.className);
    const cap = a.caption ? `<figcaption class="wp-element-caption">${a.caption}</figcaption>` : '';
    return { comment, html: `<figure${cls}><div class="wp-block-embed__wrapper">\n${escapeHtmlText(a.url || '')}\n</div>${cap}</figure>` };
  },
  read(p) {
    const a = p.attrs;
    if (!/^https?:\/\//.test(a.url || '') || (a.type && !SLUG.test(a.type)) || (a.providerNameSlug && !SLUG.test(a.providerNameSlug))) return null;
    const fig = single(p.innerHTML, 'figure');
    if (!fig) return null;
    const cap = fig.querySelector(':scope > figcaption');
    const out = pick(a, ['url', 'type', 'providerNameSlug', 'responsive']);
    if (WIDE.includes(a.align) || ['left', 'center', 'right'].includes(a.align)) out.align = a.align;
    if (typeof a.className === 'string' && a.className && a.className.split(/\s+/).every(c => EMBED_CLASS.test(c))) out.className = a.className;
    if (cap) out.caption = richHtml(cap);
    return { attributes: out };
  },
};

function escapeHtmlText(t) {
  return String(t).replace(AMP, '&amp;').replace(/</g, '&lt;');
}

// ---------------------------------------------------------------- raw, text and layout blocks

/** Loose HTML between blocks (the classic editor's content): written back without block delimiters. */
const freeform = {
  name: 'core/freeform',
  bare: true,
  noExtra: true,
  save(a) {
    return { comment: {}, html: a.content || '' };
  },
  read(p) {
    return { attributes: { content: p.innerHTML.trim() }, legacy: true };
  },
};

/** core/html and core/shortcode keep their text exactly as typed between the delimiters. */
const rawBlock = (name, key) => ({
  name,
  save(a) {
    return { comment: {}, html: a[key] || '' };
  },
  read(p) {
    return { attributes: { [key]: p.innerHTML.trim() } };
  },
});

const code = {
  name: 'core/code',
  save(a) {
    return { comment: {}, html: `<pre class="wp-block-code"><code>${a.content || ''}</code></pre>` };
  },
  read(p) {
    const pre = single(p.innerHTML, 'pre');
    const c = pre && pre.childNodes.length === 1 && pre.firstElementChild && pre.firstElementChild.tagName === 'CODE' && !pre.firstElementChild.attributes.length ? pre.firstElementChild : null;
    if (!c) return null;
    return { attributes: { content: richHtml(c) } };
  },
};

const preBlock = (name, cls) => ({
  name,
  save(a) {
    return { comment: {}, html: `<pre class="wp-block-${cls}">${a.content || ''}</pre>` };
  },
  read(p) {
    const el = single(p.innerHTML, 'pre');
    if (!el) return null;
    return { attributes: { content: richHtml(el) } };
  },
});

const pullquote = {
  name: 'core/pullquote',
  save(a) {
    return { comment: {}, html: `<figure class="wp-block-pullquote"><blockquote><p>${a.value || ''}</p>${a.citation ? `<cite>${a.citation}</cite>` : ''}</blockquote></figure>` };
  },
  read(p) {
    const fig = single(p.innerHTML, 'figure');
    const bq = fig && fig.children.length === 1 && fig.firstElementChild.tagName === 'BLOCKQUOTE' ? fig.firstElementChild : null;
    if (!bq) return null;
    const ps = [...bq.children].filter(c => c.tagName === 'P' && !c.attributes.length);
    const cites = [...bq.children].filter(c => c.tagName === 'CITE' && !c.attributes.length);
    if (ps.length !== 1 || cites.length > 1 || bq.children.length !== ps.length + cites.length) return null;
    const out = { value: richHtml(ps[0]) };
    if (cites.length) out.citation = richHtml(cites[0]);
    return { attributes: out };
  },
};

const details = {
  name: 'core/details',
  container: true,
  save(a, inner) {
    return {
      comment: a.showContent ? { showContent: true } : {},
      html: `<details class="wp-block-details"${a.showContent ? ' open' : ''}><summary>${a.summary || ''}</summary>${inner}</details>`,
    };
  },
  read(p) {
    const d = single(p.innerHTML, 'details');
    const sum = d && d.querySelector(':scope > summary');
    if (!sum) return null;
    return { attributes: { summary: richHtml(sum), ...(p.attrs.showContent === true ? { showContent: true } : {}) } };
  },
};

const SPACER_HEIGHT = /^\d+(\.\d+)?(px|em|rem|vh|vw|%)$/;
export const spacerHeight = a => (a.height === undefined ? '100px' : typeof a.height === 'number' ? `${a.height}px` : a.height);
const spacer = {
  name: 'core/spacer',
  save(a) {
    return {
      comment: a.height !== undefined && a.height !== '100px' ? { height: a.height } : {},
      html: `<div style="height:${escapeAttribute(spacerHeight(a))}" aria-hidden="true" class="wp-block-spacer"></div>`,
    };
  },
  read(p) {
    const h = p.attrs.height;
    if (h !== undefined && !(typeof h === 'number' || (typeof h === 'string' && SPACER_HEIGHT.test(h)))) return null;
    return { attributes: h === undefined ? {} : { height: h } };
  },
};

const more = {
  name: 'core/more',
  save(a) {
    const text = a.customText ? `<!--more ${a.customText}-->` : '<!--more-->';
    return { comment: { ...(a.customText ? { customText: a.customText } : {}), ...(a.noTeaser ? { noTeaser: true } : {}) }, html: a.noTeaser ? `${text}\n<!--noteaser-->` : text };
  },
  read(p) {
    const out = {};
    if (typeof p.attrs.customText === 'string' && p.attrs.customText) out.customText = p.attrs.customText;
    if (p.attrs.noTeaser === true) out.noTeaser = true;
    return { attributes: out };
  },
};

const nextpage = {
  name: 'core/nextpage',
  save() {
    return { comment: {}, html: '<!--nextpage-->' };
  },
  read() {
    return { attributes: {} };
  },
};

const gallery = {
  name: 'core/gallery',
  container: true,
  allowedChildren: ['core/image'],
  save(a, inner) {
    const cap = a.caption ? `<figcaption class="blocks-gallery-caption wp-element-caption">${a.caption}</figcaption>` : '';
    return {
      comment: commentAttrs(a, ['columns', 'imageCrop'], { imageCrop: true }),
      html: `<figure${classes('wp-block-gallery', a.align && `align${a.align}`, 'has-nested-images', a.columns ? `columns-${a.columns}` : 'columns-default', a.imageCrop !== false && 'is-cropped')}>${inner}${cap}</figure>`,
    };
  },
  read(p) {
    const fig = single(p.innerHTML, 'figure');
    if (!fig || !fig.classList.contains('has-nested-images')) return null;
    if (!p.innerBlocks.length || p.innerBlocks.some(b => b.blockName !== 'core/image')) return null;
    const out = {};
    if (Number.isInteger(p.attrs.columns) && p.attrs.columns >= 1 && p.attrs.columns <= 8) out.columns = p.attrs.columns;
    if (p.attrs.imageCrop === false) out.imageCrop = false;
    if (BLOCK_ALIGNS.includes(p.attrs.align)) out.align = p.attrs.align;
    const cap = fig.querySelector(':scope > figcaption.blocks-gallery-caption');
    if (cap) out.caption = richHtml(cap);
    return { attributes: out };
  },
};

// Chart and equation blocks. Saved as WordPress "dynamic" blocks (an attribute comment, no HTML): the Pro plugin draws
// them on the site. The FREE build drops these, so such blocks open there as locked blocks kept byte for byte.
const proChart = {
  name: 'copyroom/chart',
  noExtra: true,
  save(a) {
    const c = cleanChart(a);
    return { comment: { chartType: c.chartType, ...(c.title ? { title: c.title } : {}), labels: c.labels, series: c.series, ...(c.legendPos ? { legendPos: c.legendPos } : {}), ...(c.showValues ? { showValues: true } : {}) }, html: '' };
  },
  read(p) {
    if (String(p.innerHTML || '').trim()) return null;
    return { attributes: cleanChart(p.attrs) };
  },
};

// The MathML is always made here from the formula (never taken from the post), so the editor only ever shows markup it escaped itself.
// An equation saved by an older converter that gives different MathML stays a locked block (the identity check), never altered.
const proEquation = {
  name: 'copyroom/equation',
  noExtra: true,
  save(a) {
    const latex = String(a.latex || '').slice(0, MAX_LATEX);
    return { comment: { latex, mathml: latexToMathml(latex).mathml }, html: '' };
  },
  read(p) {
    if (String(p.innerHTML || '').trim() || typeof p.attrs.latex !== 'string' || p.attrs.latex.length > MAX_LATEX) return null;
    return { attributes: { latex: p.attrs.latex, mathml: latexToMathml(p.attrs.latex).mathml } };
  },
};

export const BLOCKS = Object.fromEntries([
  paragraph, heading, list, listItem, quote, separator, image, table, columns, column, group, cover, buttons, button, embed,
  freeform, rawBlock('core/html', 'content'), rawBlock('core/shortcode', 'text'), code, preBlock('core/preformatted', 'preformatted'), preBlock('core/verse', 'verse'),
  pullquote, details, spacer, more, nextpage, gallery,
  ...(FREE ? [] : [proChart, proEquation]),
].map(b => [b.name, b]));
