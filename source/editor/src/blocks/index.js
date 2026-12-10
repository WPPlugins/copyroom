/**
 * Post content <-> editor blocks.
 *
 * markupToBlocks() turns post_content into block objects. A block becomes editable only when
 * re-saving it gives the same markup (compared the way the block editor compares: attribute and
 * class order, entity spelling and void-tag style do not matter). Anything else (plugin blocks,
 * shortcodes, classic HTML, core blocks with colors or spacing the editor does not model) becomes
 * an opaque block that is written back byte for byte, so loading and saving never damages content.
 *
 * blocksToMarkup() writes block objects back with the block editor's own spacing.
 */
import { parseBlocks, serializeParsed, wrapBlock } from './grammar';
import { BLOCKS, LATEST, profileFor } from './registry';

export const OPAQUE = 'opaque';

// ---------------------------------------------------------------- extras (attributes the editor does not model)

/**
 * A block can carry attributes the editor has no control for (anchor, className, custom colours,
 * font size, borders...). They live in block.attributes.__extra, never edited, and are written back
 * with the block: { comment: {leftover attributes}, order: [original key order],
 * wrapper: { class, style, attrs } } where wrapper is whatever the block's root element has beyond
 * what the editor's own attributes generate. Unknown attributes therefore never force a lock.
 */
export const EXTRA = '__extra';

const isObj = v => v && typeof v === 'object' && !Array.isArray(v);

function deepSubtract(orig, modeled) {
  const out = {};
  for (const [k, v] of Object.entries(orig || {})) {
    const m = modeled ? modeled[k] : undefined;
    if (m === undefined) out[k] = v;
    else if (isObj(v) && isObj(m)) {
      const sub = deepSubtract(v, m);
      if (Object.keys(sub).length) out[k] = sub;
    } else if (JSON.stringify(v) !== JSON.stringify(m)) out[k] = v;
  }
  return out;
}

function deepMerge(base, extra) {
  const out = { ...base };
  for (const [k, v] of Object.entries(extra || {})) out[k] = isObj(v) && isObj(out[k]) ? deepMerge(out[k], v) : v;
  return out;
}

/** Split a style attribute on ";" outside parentheses and quotes. */
function styleDecls(css) {
  const out = [];
  let depth = 0;
  let quote = null;
  let cur = '';
  for (const ch of String(css || '')) {
    if (quote) { cur += ch; if (ch === quote) quote = null; continue; }
    if (ch === '"' || ch === "'") { quote = ch; cur += ch; } else if (ch === '(') { depth++; cur += ch; } else if (ch === ')') { depth--; cur += ch; } else if (ch === ';' && depth === 0) { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur);
  return out.map(d => d.trim()).filter(Boolean).map(d => {
    const i = d.indexOf(':');
    return i < 0 ? [d, ''] : [d.slice(0, i).trim().toLowerCase(), d.slice(i + 1).trim()];
  });
}

const escAttr = v => String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** An element's own attributes: { class: [], style: [[prop, value]], attrs: {name: value}, order: [names in source order] }. */
function elWrapper(el) {
  const w = { class: (el.getAttribute('class') || '').split(/\s+/).filter(Boolean), style: styleDecls(el.getAttribute('style')), attrs: {}, order: [...el.attributes].map(a => a.name) };
  for (const a of el.attributes) if (a.name !== 'class' && a.name !== 'style') w.attrs[a.name] = a.value;
  return w;
}

/** Root element of a block's saved HTML, or null when it does not start with an element. */
function rootEl(html) {
  if (!/^\s*</.test(String(html || '')) || /^\s*<!--/.test(String(html))) return null;
  const t = document.createElement('template');
  t.innerHTML = String(html).trim();
  return [...t.content.childNodes].find(n => n.nodeType === 1) || null;
}

/** What `o` has beyond what `m` (the same element as the editor's own attributes generate it) has. */
function diffWrapper(o, m) {
  const out = {};
  // Values are kept HTML-escaped: they are written straight back into an opening tag.
  const cls = o.class.filter(c => !m.class.includes(c));
  if (cls.length) out.class = escAttr(cls.join(' '));
  const sty = o.style.filter(([k, v]) => !m.style.some(([mk, mv]) => mk === k && mv === v));
  if (sty.length) out.style = escAttr(sty.map(([k, v]) => `${k}:${v}`).join(';'));
  const at = Object.entries(o.attrs).filter(([k, v]) => m.attrs[k] !== v);
  if (at.length) out.attrs = Object.fromEntries(at.map(([k, v]) => [k, escAttr(v)]));
  if (!Object.keys(out).length) return null;
  // The source spelling, so an untouched element is written back in the same order.
  out.orig = { class: escAttr(o.class.join(' ')), style: escAttr(o.style.map(([k, v]) => `${k}:${v}`).join(';')), order: o.order };
  return out;
}

function captureExtra(def, p, attributes, ctx) {
  let modeled;
  try { modeled = def.save(attributes, '', ctx); } catch { return null; }
  const out = {};
  const comment = deepSubtract(p.attrs || {}, modeled.comment || {});
  if (Object.keys(comment).length) out.comment = comment;
  const oRoot = def.noWrapperExtra ? null : rootEl(p.innerHTML);
  const mRoot = def.noWrapperExtra ? null : rootEl(modeled.html);
  if (oRoot && mRoot) {
    const root = diffWrapper(elWrapper(oRoot), elWrapper(mRoot));
    if (root) out.wrapper = root;
    if (def.innerTag) {
      const oi = oRoot.querySelector(def.innerTag);
      const mi = mRoot.querySelector(def.innerTag);
      const inner = oi && mi ? diffWrapper(elWrapper(oi), elWrapper(mi)) : null;
      if (inner) { out.inner = inner; out.innerTag = def.innerTag; }
    }
  }
  if (!Object.keys(out).length) return null;
  out.order = Object.keys(p.attrs || {});
  out.origComment = p.attrs || {};
  return out;
}

const OPEN_TAG = /^(\s*<[a-zA-Z][a-zA-Z0-9-]*)((?:\s+[^\s=>/]+(?:="[^"]*")?)*)(\s*\/?>)/;

const sameSet = (a, b) => a.length === b.length && [...a].sort().join('\u0000') === [...b].sort().join('\u0000');

/** Add an element's extras (class tokens, style declarations, other attributes) to its opening tag at `at`. */
function patchTag(html, at, w) {
  const m = OPEN_TAG.exec(html.slice(at));
  if (!m) return html;
  const attrs = [];
  const re = /\s+([^\s=>/]+)(?:="([^"]*)")?/g;
  let x;
  while ((x = re.exec(m[2]))) attrs.push([x[1], x[2]]);
  const find = n => attrs.find(a => a[0] === n);
  const orig = w.orig || {};
  if (w.class) {
    const c = find('class');
    const merged = [c ? c[1] : '', w.class].filter(Boolean).join(' ');
    const use = orig.class && sameSet(merged.split(/\s+/), orig.class.split(/\s+/)) ? orig.class : merged;
    if (c) c[1] = use; else attrs.unshift(['class', use]);
  }
  if (w.style) {
    const s = find('style');
    const merged = [s ? s[1] : '', w.style].filter(Boolean).join(';');
    const key = css => styleDecls(css).map(([k, v]) => `${k}:${v}`);
    const use = orig.style && sameSet(key(merged), key(orig.style)) ? orig.style : merged;
    if (s) s[1] = use; else attrs.push(['style', use]);
  }
  for (const [k, v] of Object.entries(w.attrs || {})) if (!find(k)) attrs.push([k, v]);
  // Back to the source's attribute order when the same attributes are present.
  if (orig.order && sameSet(attrs.map(a => a[0]), orig.order)) attrs.sort((a, b) => orig.order.indexOf(a[0]) - orig.order.indexOf(b[0]));
  const open = attrs.map(([k, v]) => (v === undefined ? ` ${k}` : ` ${k}="${v}"`)).join('');
  const head = html.slice(0, at) + m[1] + open + m[3];
  return head + html.slice(at + m[0].length);
}

function applyExtra(out, extra) {
  let comment = out.comment || {};
  if (extra.comment) {
    comment = deepMerge(comment, extra.comment);
    // The source's key order (also inside nested objects) when nothing was changed.
    if (extra.origComment && JSON.stringify(sortKeysDeep(comment)) === JSON.stringify(sortKeysDeep(extra.origComment))) comment = extra.origComment;
    else {
      // Attributes that were not in the source (a changed level, a new colour) go first, as block attributes do.
      const rank = k => (extra.order || []).indexOf(k);
      comment = Object.fromEntries(Object.entries(comment).sort((a, b) => rank(a[0]) - rank(b[0])));
    }
  }
  let html = out.html;
  if (extra.inner) {
    const m = OPEN_TAG.exec(html);
    const tagRe = new RegExp(`<${extra.innerTag}\\b`);
    const rest = m ? html.slice(m[0].length) : html;
    const found = tagRe.exec(rest);
    if (found) html = patchTag(html, (m ? m[0].length : 0) + found.index, extra.inner);
  }
  if (extra.wrapper) html = patchTag(html, 0, extra.wrapper);
  return { comment, html };
}

function sortKeysDeep(v) {
  if (Array.isArray(v)) return v.map(sortKeysDeep);
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map(k => [k, sortKeysDeep(v[k])]));
  return v;
}

// Tokens WordPress added to its own markup over time. A block saved without them is the same block
// (the block editor accepts it through its deprecations and writes the modern markup on save), so
// the identity check ignores them and the editor saves the current form.
const MODERN_CLASSES = new Set(['wp-block-heading', 'wp-block-list', 'has-alpha-channel-opacity', 'wp-element-caption']);

/** Serialize one block object (known or opaque). */
export function serializeBlock(block, ctx = LATEST) {
  if (block.name === OPAQUE) return block.raw;
  const def = BLOCKS[block.name];
  if (!def) throw new Error(`Unknown block ${block.name}`);
  const inner = (block.innerBlocks || []).map(b => serializeBlock(b, ctx)).join(def.joiner === undefined ? '\n\n' : def.joiner);
  const { [EXTRA]: extra, ...attrs } = block.attributes || {};
  let out = def.save(attrs, inner, ctx);
  if (extra) out = applyExtra(out, extra);
  if (def.bare) return out.html;
  return wrapBlock(block.name, out.comment, out.html);
}

/** @param ctx WordPress version profile (profileFor(version)); defaults to the latest. */
export function blocksToMarkup(blocks, ctx = LATEST) {
  return blocks.map(b => serializeBlock(b, ctx)).join('\n\n');
}

// ---------------------------------------------------------------- semantic comparison

function canonicalStyle(s) {
  return s.split(';').map(x => x.trim().replace(/\s*:\s*/, ':')).filter(Boolean).sort().join(';');
}

let LENIENT = false;

function canonicalNode(n) {
  if (n.nodeType === 3) return n.textContent.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  if (n.nodeType === 8) return `<!--${n.data}-->`;
  if (n.nodeType !== 1) return '';
  const tag = n.tagName.toLowerCase();
  const attrs = [...n.attributes].map(a => {
    let v = a.value;
    if (a.name === 'class') v = v.split(/\s+/).filter(c => c && !(LENIENT && MODERN_CLASSES.has(c))).sort().join(' ');
    else if (a.name === 'style') v = canonicalStyle(v);
    if (a.name === 'class' && !v) return '';
    return `${a.name}="${v.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`;
  }).filter(Boolean).sort();
  const kids = [...n.childNodes].map(canonicalNode).join('');
  return `<${tag}${attrs.length ? ` ${attrs.join(' ')}` : ''}>${kids}</${tag}>`;
}

/** Canonical form of a parsed block: name, attributes, and normalized HTML with inner-block slots. */
function canonicalBlock(p) {
  if (p.blockName === null) return { name: null, html: p.innerHTML.trim() };
  let i = 0;
  const html = p.innerContent.map(c => (typeof c === 'string' ? c : `<!--slot${i++}-->`)).join('').trim();
  const t = document.createElement('template');
  t.innerHTML = html;
  return {
    name: p.blockName,
    attrs: sortKeys(p.attrs || {}),
    html: [...t.content.childNodes].map(canonicalNode).join('').replace(/>\s+</g, '><').trim(),
    inner: p.innerBlocks.map(canonicalBlock),
  };
}

function sortKeys(v) {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map(k => [k, sortKeys(v[k])]));
  return v;
}

/**
 * True when two markup strings are the same blocks for the block editor's purposes.
 * With `lenient`, class tokens WordPress added in later versions (MODERN_CLASSES) are ignored.
 * With `flat`, block delimiters are ignored too (legacy markup that WordPress's own deprecations
 * restructure, such as list items that were plain <li> before they became blocks).
 */
export function sameBlocks(a, b, { lenient = false, flat = false } = {}) {
  const pa = parseBlocks(a);
  const pb = parseBlocks(b);
  if (pa.errors.length || pb.errors.length) return false;
  const strip = list => list.filter(x => x.blockName !== null || x.innerHTML.trim());
  LENIENT = lenient;
  try {
    if (flat) {
      const one = list => {
        const walk = p => (p.blockName === null ? p.innerHTML : p.innerContent.map((c, i) => (typeof c === 'string' ? c : walk(p.innerBlocks[p.innerContent.slice(0, i).filter(x => x === null).length]))).join(''));
        const t = document.createElement('template');
        t.innerHTML = strip(list).map(walk).join('');
        return [...t.content.childNodes].map(canonicalNode).join('').replace(/>\s+</g, '><').replace(/\s*\n\s*</g, '<').trim();
      };
      return one(pa.blocks) === one(pb.blocks);
    }
    return JSON.stringify(strip(pa.blocks).map(canonicalBlock)) === JSON.stringify(strip(pb.blocks).map(canonicalBlock));
  } finally {
    LENIENT = false;
  }
}

// ---------------------------------------------------------------- markup -> blocks

function opaque(p, source, reason) {
  return { name: OPAQUE, raw: source.slice(p.start, p.end), blockName: p.blockName, reason };
}

function toBlock(p, source, parentDef, ctx) {
  if (p.blockName === null) return rawFreeform(p, source);
  const def = BLOCKS[p.blockName];
  if (!def) return opaque(p, source, 'unsupported_block');
  const read = def.read(p, ctx);
  if (!read) return opaque(p, source, 'unsupported_attributes');
  const innerBlocks = read.innerBlocks || p.innerBlocks.map(c => toBlock(c, source, def, ctx));
  if (def.allowedChildren && innerBlocks.some(c => c.name === OPAQUE)) return opaque(p, source, 'unsupported_children');
  if (parentDef && parentDef.allowedChildren && !parentDef.allowedChildren.includes(p.blockName)) return opaque(p, source, 'unsupported_children');
  // `source` is the original markup, used if the editor later has to keep this block opaque.
  const block = { name: p.blockName, attributes: read.attributes, innerBlocks, source: source.slice(p.start, p.end) };
  if (!def.noExtra) {
    const extra = captureExtra(def, p, read.attributes, ctx);
    if (extra) block.attributes = { ...read.attributes, [EXTRA]: extra };
  }
  // Identity check: re-saving must give the same block, or the block stays opaque.
  if (!sameBlocks(serializeBlock(block, ctx), source.slice(p.start, p.end), { lenient: true, flat: !!read.legacy })) return opaque(p, source, 'no_round_trip');
  return block;
}

/** Loose HTML between top-level blocks is a classic (freeform) block. */
function rawFreeform(p, source) {
  const html = p.innerHTML.trim();
  const block = { name: 'core/freeform', attributes: { content: html }, innerBlocks: [], source: source.slice(p.start, p.end) };
  return block;
}

/**
 * @returns {{ blocks: object[], opaqueCount: number, errors: object[] }}
 * Whitespace between top-level blocks is dropped; any other freeform text is kept as opaque.
 */
export function markupToBlocks(markup, ctx = LATEST) {
  const { blocks: parsed, errors } = parseBlocks(markup || '');
  if (errors.length) {
    // Broken delimiters: keep the whole document as one opaque block rather than guess.
    return { blocks: markup && markup.trim() ? [{ name: OPAQUE, raw: markup, blockName: null, reason: 'parse_error' }] : [], opaqueCount: 1, errors };
  }
  const blocks = parsed.filter(p => p.blockName !== null || p.innerHTML.trim()).map(p => toBlock(p, markup, null, ctx));
  const count = list => list.reduce((n, b) => n + (b.name === OPAQUE ? 1 : count(b.innerBlocks || [])), 0);
  return { blocks, opaqueCount: count(blocks), errors };
}

export { parseBlocks, serializeParsed, profileFor, LATEST };
