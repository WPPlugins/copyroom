/**
 * Helpers for Elementor text mode (ElementorTextScreen): field grouping, labels and reasons,
 * change tracking, local drafts, and the rich text round-trip guard. Kept free of React so they
 * can be unit tested.
 *
 * The site sends every editable text of an Elementor page as a flat field list in page order
 * (GET /editor/elementor/{id}); only changed fields are sent back with the version they were
 * loaded at (PUT), and the plugin swaps those string leaves in _elementor_data.
 */
import { Editor, Extension, Node } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import Link from '@tiptap/extension-link';

// ---------------------------------------------------------------- labels and reasons

const WIDGETS = {
  heading: 'heading',
  'text-editor': 'textEditor',
  button: 'button',
  image: 'image',
  'icon-box': 'iconBox',
  'image-box': 'imageBox',
  'icon-list': 'iconList',
  'nested-accordion': 'accordion',
  accordion: 'accordion',
  'nested-tabs': 'tabs',
  tabs: 'tabs',
  toggle: 'accordion',
  testimonial: 'testimonial',
  form: 'form',
  'nav-menu': 'navMenu',
  'theme-site-logo': 'siteLogo',
  'site-logo': 'siteLogo',
  html: 'html',
  shortcode: 'shortcode',
  video: 'video',
  google_maps: 'map',
  'image-carousel': 'imageCarousel',
  'image-gallery': 'gallery',
  gallery: 'gallery',
  posts: 'posts',
  'social-icons': 'socialIcons',
  slides: 'slides',
  template: 'template',
  global: 'global',
};

/** i18n key suffix for an Elementor widget type, or null when there is no translated name. */
export function widgetKey(widget) {
  return WIDGETS[widget] || null;
}

/** Translated widget name; the site's own label (or the raw type) for widgets we do not know. */
export function widgetName(t, widget, fallback) {
  const k = widgetKey(widget);
  return k ? t(`editor.elementor.widget.${k}`) : (fallback || widget || t('editor.elementor.widget.unknown'));
}

const REASONS = {
  unsupported_widget: 'unsupported_widget',
  unsupported_element: 'unsupported_widget',
  dynamic: 'dynamic',
  dynamic_tag: 'dynamic',
  global: 'global',
  global_widget: 'global',
  atomic: 'atomic',
  atomic_element: 'atomic',
  alt_from_attachment: 'alt_from_attachment',
  alt_from_media: 'alt_from_attachment',
  block_markup: 'block_markup',
  embedded_code: 'embedded_code',
  script: 'embedded_code',
  html: 'html',
  shortcode: 'shortcode',
  custom_code: 'html',
  duplicate_id: 'duplicate_id',
  complex_formatting: 'complex_formatting',
};

/** i18n key for a lock or skip reason; unknown reasons get a general "edit in Elementor". */
export function reasonKey(reason, widget) {
  // The site sends one reason for all code widgets; the shortcode widget has its own text.
  if (reason === 'custom_code' && widget === 'shortcode') return 'editor.elementor.reason.shortcode';
  return `editor.elementor.reason.${REASONS[reason] || 'other'}`;
}

/** The reason a field is locked: the contract sends `locked: reason`; older builds `locked: true, reason`. */
export function lockReason(field) {
  if (!field || !field.locked) return null;
  return typeof field.locked === 'string' ? field.locked : (field.reason || 'other');
}

const SETTINGS = {
  title_text: 'title',
  description_text: 'description',
  alt: 'alt',
  item_title: 'item',
  tab_title: 'tab',
  testimonial_content: 'quote',
  testimonial_name: 'name',
  testimonial_job: 'job',
};

/**
 * Which part of a widget a field is, from its id ("<element>:<setting>[:<item>]:<subkey>"):
 * { key, number } where number counts repeater items within the same widget setting.
 */
export function settingPart(field, all) {
  const parts = String(field.id).split(':');
  const last = parts[parts.length - 1];
  const repeater = parts.length >= 4;
  let key = SETTINGS[last] || null;
  if (!key && repeater) key = 'item';
  if (!key) return null;
  if (!repeater) return { key, number: null };
  const prefix = `${parts[0]}:${parts[1]}:`;
  const siblings = (all || [field]).filter(f => String(f.id).startsWith(prefix) && String(f.id).split(':').length >= 4);
  return { key, number: siblings.findIndex(f => f.id === field.id) + 1 };
}

// ---------------------------------------------------------------- grouping

/**
 * Sections in page order. A section starts wherever the field's group changes, so the same
 * container split by another group shows twice rather than reordering the page. Skipped items
 * that carry a group join that section; the rest are listed at the end.
 */
export function groupFields(fields, skipped) {
  const sections = [];
  let cur = null;
  for (const f of fields || []) {
    const gid = f.group ? String(f.group.id) : '';
    if (!cur || cur.id !== gid) {
      cur = { id: gid, label: f.group ? f.group.label || '' : '', kind: f.group ? f.group.kind || 'section' : 'section', index: f.group ? f.group.index || null : null, fields: [], skipped: [] };
      sections.push(cur);
    }
    cur.fields.push(f);
  }
  const rest = [];
  for (const s of skipped || []) {
    const gid = s.group ? String(s.group.id) : null;
    const target = gid !== null ? [...sections].reverse().find(x => x.id === gid) : null;
    if (target) target.skipped.push(s); else rest.push(s);
  }
  return { sections, rest };
}

// ---------------------------------------------------------------- values

/** Plain fields are one line in Elementor's storage: the site turns line breaks into spaces. */
export function cleanPlain(v) {
  return String(v == null ? '' : v).replace(/\r\n|[\r\n]/g, ' ');
}

export function isChanged(field, value, base) {
  if (value === undefined || value === base) return false;
  if (field && field.kind === 'rich') return normalizeHtml(value) !== normalizeHtml(base);
  return true;
}

/** { fieldId: value } for every field whose value differs from what was loaded. */
export function changedFields(fields, values, base) {
  const out = {};
  for (const f of fields || []) {
    if (lockReason(f)) continue;
    if (isChanged(f, values[f.id], base[f.id])) out[f.id] = values[f.id];
  }
  return out;
}

/**
 * Put my changes on top of the latest copy of the page. A change survives only when its field
 * still exists, is still editable and has the same kind; everything else is reported back.
 */
export function reapplyChanges(latestFields, changes) {
  const byId = new Map((latestFields || []).map(f => [f.id, f]));
  const values = {};
  for (const f of latestFields || []) values[f.id] = f.value;
  const kept = [];
  const dropped = [];
  for (const [id, v] of Object.entries(changes || {})) {
    const f = byId.get(id);
    if (f && !lockReason(f)) { values[id] = v; kept.push(id); } else dropped.push(id);
  }
  return { values, kept, dropped };
}

export function baseValues(fields) {
  const out = {};
  for (const f of fields || []) out[f.id] = f.value;
  return out;
}

/** Text of a value for counting and for showing locked rich fields (never rendered as HTML). */
export function valueText(field, value) {
  if (!field || field.kind !== 'rich') return String(value || '');
  const tpl = document.createElement('template');
  tpl.innerHTML = String(value || '');
  return tpl.content.textContent || '';
}

export function textStats(fields, values) {
  let text = '';
  let paragraphs = 0;
  for (const f of fields || []) {
    const s = valueText(f, values[f.id] !== undefined ? values[f.id] : f.value).trim();
    if (!s) continue;
    paragraphs += 1;
    text += `${s}\n`;
  }
  const words = (text.match(/[^\s]+/g) || []).length;
  const chars = text.replace(/\n/g, '').length;
  return { words, chars, charsNoSpaces: text.replace(/\s/g, '').length, paragraphs };
}

// ---------------------------------------------------------------- local drafts

/**
 * Keyed by version as well as post: a draft typed against an older copy of the page is not
 * offered on a newer one (its fields may have moved or changed meaning).
 */
export function elementorDraftKey(postId, version) {
  return `pax_editor_draft:local:el-${postId}:${version || ''}`;
}

// ---------------------------------------------------------------- rich text

const BLOCK_TAGS = new Set(['P', 'UL', 'OL', 'LI', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'TABLE', 'PRE', 'FIGURE', 'HR']);

/** 'block' when the value holds paragraphs or lists at the top level, otherwise 'inline'. */
export function richMode(html) {
  const tpl = document.createElement('template');
  tpl.innerHTML = String(html || '');
  return [...tpl.content.children].some(el => BLOCK_TAGS.has(el.tagName)) ? 'block' : 'inline';
}

/**
 * Serialised form for comparing two HTML strings: differences the browser and WordPress render
 * the same way are removed (entity spelling, attribute quoting and order, whitespace runs and
 * whitespace between blocks). Anything else, including dropped tags or attributes, still differs.
 */
export function normalizeHtml(html) {
  const tpl = document.createElement('template');
  tpl.innerHTML = String(html || '');
  const isBlock = n => n && n.nodeType === 1 && (BLOCK_TAGS.has(n.tagName) || n.tagName === 'BR');
  const walk = (node, container) => {
    for (const child of [...node.childNodes]) {
      if (child.nodeType === 3) {
        let s = child.data.replace(/[ \t\n\r\f]+/g, ' ');
        const prev = child.previousSibling;
        const next = child.nextSibling;
        if (container && (!prev || isBlock(prev))) s = s.replace(/^ /, '');
        if (container && (!next || isBlock(next))) s = s.replace(/ $/, '');
        if (!s) child.remove(); else child.data = s;
      } else if (child.nodeType === 1) {
        const attrs = [...child.attributes].map(a => [a.name, a.value]).sort((a, b) => (a[0] < b[0] ? -1 : 1));
        for (const [n] of attrs) child.removeAttribute(n);
        for (const [n, v] of attrs) child.setAttribute(n, n === 'style' ? v.trim().replace(/;$/, '').replace(/\s*([:;])\s*/g, '$1') : v);
        walk(child, BLOCK_TAGS.has(child.tagName));
      }
    }
  };
  walk(tpl.content, true);
  return tpl.innerHTML;
}

// ProseMirror writes a style attribute through CSSOM, which rewrites it (#6D8392 becomes
// rgb(109, 131, 146) and unknown properties vanish). Kept styles are rendered under this name
// and put back verbatim by richHtml().
const STYLE_ATTR = 'data-pax-style';

/** Keeps style and class exactly as written (text-align from TinyMCE, inline colours). */
const KeepAttributes = Extension.create({
  name: 'elementorKeepAttributes',
  addGlobalAttributes() {
    const keep = name => ({
      default: null,
      parseHTML: el => el.getAttribute(name),
      renderHTML: a => (a[name] ? { [name === 'style' ? STYLE_ATTR : name]: a[name] } : {}),
    });
    return [
      { types: ['paragraph', 'heading'], attributes: { style: keep('style'), class: keep('class') } },
      // Elementor sites often colour one word of a heading: <em style="color:...">.
      { types: ['bold', 'italic', 'link'], attributes: { style: keep('style') } },
    ];
  },
});

/** TinyMCE (Elementor's text editor) writes underline as a styled span, like the block editor. */
const SpanUnderline = Underline.extend({
  renderHTML() {
    return ['span', { style: 'text-decoration: underline;' }, 0];
  },
});

export function richExtensions(mode) {
  const inline = mode === 'inline';
  return [
    Node.create({ name: 'doc', topNode: true, content: inline ? 'paragraph' : 'block+' }),
    StarterKit.configure({
      document: false,
      blockquote: false,
      codeBlock: false,
      code: false,
      horizontalRule: false,
      strike: false,
      underline: false,
      link: false,
      trailingNode: false,
      heading: inline ? false : { levels: [1, 2, 3, 4, 5, 6] },
      bulletList: inline ? false : undefined,
      orderedList: inline ? false : undefined,
      listItem: inline ? false : undefined,
      listKeymap: inline ? false : undefined,
    }),
    KeepAttributes,
    SpanUnderline,
    Link.configure({ openOnClick: false, autolink: false, HTMLAttributes: { target: null, rel: null, class: null } }),
  ];
}

/** Initial editor content for a stored value. */
export function richContent(html, mode) {
  return mode === 'inline' ? `<p>${html || ''}</p>` : (html || '');
}

/** Stored form of the editor's content: inline fields lose the wrapping paragraph again. */
export function richHtml(editor, mode) {
  let html = editor.getHTML();
  if (html.includes(STYLE_ATTR) || html.includes('<li>')) {
    const tpl = document.createElement('template');
    tpl.innerHTML = html;
    tpl.content.querySelectorAll(`[${STYLE_ATTR}]`).forEach(el => {
      el.setAttribute('style', el.getAttribute(STYLE_ATTR));
      el.removeAttribute(STYLE_ATTR);
    });
    // The schema needs a paragraph inside each list item; TinyMCE writes <li>text</li>.
    tpl.content.querySelectorAll('li').forEach(li => {
      const only = li.childNodes.length === 1 ? li.firstChild : null;
      if (only && only.nodeName === 'P' && !only.attributes.length) li.replaceChildren(...only.childNodes);
    });
    html = tpl.innerHTML;
  }
  if (mode !== 'inline') return html;
  const m = /^<p>([\s\S]*)<\/p>$/.exec(html);
  return m ? m[1] : html;
}

const roundTripCache = new Map();

/**
 * True when loading the value into the small rich editor and saving it again gives the same
 * HTML. Fields that fail are shown locked: editing them here would silently drop formatting.
 */
export function richRoundTrips(html) {
  const key = String(html || '');
  if (roundTripCache.has(key)) return roundTripCache.get(key);
  let ok = false;
  let editor = null;
  try {
    const mode = richMode(key);
    editor = new Editor({ extensions: richExtensions(mode), content: richContent(key, mode) });
    ok = normalizeHtml(richHtml(editor, mode)) === normalizeHtml(key);
  } catch {
    ok = false;
  } finally {
    if (editor) editor.destroy();
  }
  if (roundTripCache.size > 500) roundTripCache.clear();
  roundTripCache.set(key, ok);
  return ok;
}

// ---------------------------------------------------------------- blockers

/** Save errors that mean "you cannot save right now" rather than "try again". */
export const BLOCKER_CODES = {
  elementor_autosave: 'autosave',
  elementor_locked: 'locked',
  elementor_inactive: 'inactive',
};
