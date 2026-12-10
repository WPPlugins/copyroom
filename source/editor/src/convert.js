/**
 * Block objects (blocks/index.js) <-> Tiptap document JSON.
 *
 * loadContent() is the only way content enters the editor. Every editable block is converted to
 * the editor document and back; if the result is not the same block (an inline element the editor
 * has no mark for, an attribute it drops), that block stays opaque instead. So whatever the editor
 * shows as editable is guaranteed to save back without loss.
 *
 * Inline rich text is compared by formatted text runs, not bytes: <em><strong>x</strong></em> and
 * <strong><em>x</em></strong> are the same content for the block editor.
 */
import { getSchema } from '@tiptap/core';
import { DOMParser as PMDOMParser } from '@tiptap/pm/model';
import { baseExtensions } from './schema';
import { markupToBlocks, blocksToMarkup, serializeBlock, OPAQUE, LATEST, EXTRA } from './blocks';
import { parseBlocks } from './blocks/grammar';

let cachedSchema = null;
export function editorSchema() {
  if (!cachedSchema) cachedSchema = getSchema(baseExtensions());
  return cachedSchema;
}

// ---------------------------------------------------------------- inline rich text

function inlineToJSON(html, schema) {
  // <template> is inert: a detached <div> would still fetch <img src> and fire onerror handlers
  // from site-controlled markup in the editor's origin.
  const el = document.createElement('template');
  el.innerHTML = html || '';
  const node = PMDOMParser.fromSchema(schema).parse(el.content, { topNode: schema.nodes.paragraph.create(), preserveWhitespace: 'full' });
  const json = node.content.toJSON();
  return json && json.length ? json : undefined;
}

const escText = t => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const escAttr = v => String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Opening and closing tags for a mark, as the block editor's formats write them. */
function markTags(m) {
  const a = m.attrs || {};
  const open = (tag, attrs = {}) => {
    const list = Object.entries(attrs).filter(([, v]) => v !== null && v !== undefined && v !== '').map(([k, v]) => ` ${k}="${escAttr(v)}"`).join('');
    return [`<${tag}${list}>`, `</${tag}>`];
  };
  switch (m.type) {
    case 'bold': return open('strong');
    case 'italic': return open('em');
    case 'strike': return open('s');
    case 'code': return open('code');
    case 'underline': return ['<span style="text-decoration: underline;">', '</span>'];
    case 'subscript': return open('sub');
    case 'superscript': return open('sup');
    case 'inlineColor': return open('mark', { style: a.style, class: a.class || 'has-inline-color' });
    case 'inlineFont': return open('span', { class: 'copyroom-font', style: [a.family && `font-family:${a.family}`, a.size && `font-size:${a.size}`].filter(Boolean).join(';') || null });
    case 'link': return open('a', { href: a.href, target: a.target, rel: a.rel, class: a.class, title: a.title, 'data-type': a.dataType, 'data-id': a.dataId, id: a.id });
    default: throw new Error(`No HTML for mark ${m.type}`);
  }
}

/** Inline JSON -> HTML without the DOM (which would rewrite style values such as colours). */
function inlineToHtml(content, schema) {
  if (!content || !content.length) return '';
  // Normalize mark order the way the schema ranks them, so nesting is stable.
  const node = schema.nodeFromJSON({ type: 'paragraph', content });
  let out = '';
  let open = []; // [{ mark, close }]
  const same = (x, y) => x.eq(y);
  node.forEach(child => {
    const marks = child.marks;
    let keep = 0;
    while (keep < open.length && keep < marks.length && same(open[keep].mark, marks[keep])) keep++;
    while (open.length > keep) out += open.pop().close;
    for (let i = keep; i < marks.length; i++) {
      const [o, c] = markTags(marks[i].toJSON());
      out += o;
      open.push({ mark: marks[i], close: c });
    }
    if (child.isText) out += escText(child.text);
    else if (child.type.name === 'hardBreak') out += '<br>';
  });
  while (open.length) out += open.pop().close;
  return out;
}

const textAlignOf = a => (a && a.style && a.style.typography && a.style.typography.textAlign) || null;
const padOf = a => (a && a.style && a.style.spacing && a.style.spacing.padding) || {};
/** Text block style from the editor node attributes: alignment and left/right indent. */
function withTextStyle(attrs, node) {
  const st = {};
  if (node.textAlign) st.typography = { textAlign: node.textAlign };
  const padding = { ...(node.indentLeft ? { left: node.indentLeft } : {}), ...(node.indentRight ? { right: node.indentRight } : {}) };
  if (Object.keys(padding).length) st.spacing = { padding };
  return Object.keys(st).length ? { ...attrs, style: st } : attrs;
}

// ---------------------------------------------------------------- blocks -> document

function cellNode(c, schema) {
  return {
    type: c.tag === 'th' ? 'tableHeader' : 'tableCell',
    attrs: { colspan: Number(c.colspan) || 1, rowspan: Number(c.rowspan) || 1, align: c.align || null, scope: c.scope || null },
    content: [{ type: 'paragraph', content: inlineToJSON(c.content, schema) }],
  };
}

const decodeText = html => {
  const t = document.createElement('template');
  t.innerHTML = html || '';
  return t.content.textContent || '';
};
/** Code block text as WordPress stores it: & and < escaped, > left alone. */
const encodeCode = text => String(text || '').replace(/&/g, '&amp;').replace(/</g, '&lt;');
const textNodes = text => (text ? [{ type: 'text', text }] : undefined);

function toNode(b, schema) {
  if (b.name === OPAQUE) return { type: 'opaque', attrs: { raw: b.raw, blockName: b.blockName || null, reason: b.reason || null } };
  const a = b.attributes || {};
  const extra = a[EXTRA] || null;
  const kids = () => (b.innerBlocks || []).map(c => toNode(c, schema));
  switch (b.name) {
    case 'core/paragraph':
      return { type: 'paragraph', attrs: { textAlign: textAlignOf(a), indentLeft: padOf(a).left || null, indentRight: padOf(a).right || null, extra }, content: inlineToJSON(a.content, schema) };
    case 'core/heading':
      return { type: 'heading', attrs: { level: a.level || 2, textAlign: textAlignOf(a), indentLeft: padOf(a).left || null, indentRight: padOf(a).right || null, extra }, content: inlineToJSON(a.content, schema) };
    case 'core/list':
      if ((a.className || '').includes('wpwarden-tasklist')) return { type: 'taskList', attrs: { extra }, content: kids() };
      return a.ordered
        ? { type: 'orderedList', attrs: { start: a.start === undefined ? 1 : a.start, reversed: !!a.reversed, extra }, content: kids() }
        : { type: 'bulletList', attrs: { extra }, content: kids() };
    case 'core/list-item':
      if ((a.className || '').includes('wpwarden-task')) {
        return { type: 'taskItem', attrs: { checked: !!((a.className || '').includes('is-checked')), extra }, content: [{ type: 'paragraph', content: inlineToJSON(a.content, schema) }, ...kids()] };
      }
      return { type: 'listItem', attrs: { extra }, content: [{ type: 'paragraph', content: inlineToJSON(a.content, schema) }, ...kids()] };
    case 'core/quote': {
      const c = kids();
      return { type: 'blockquote', attrs: { citation: a.citation || null, extra }, content: c.length ? c : [{ type: 'paragraph' }] };
    }
    case 'core/separator':
      return { type: 'horizontalRule', attrs: { extra } };
    case 'core/freeform':
      return { type: 'wpRaw', attrs: { blockName: 'core/freeform', text: a.content || '' } };
    case 'core/html':
      return { type: 'wpRaw', attrs: { blockName: 'core/html', text: a.content || '' } };
    case 'core/shortcode':
      return { type: 'wpRaw', attrs: { blockName: 'core/shortcode', text: a.text || '' } };
    case 'core/code': {
      const { content, ...rest } = a;
      return { type: 'wpCode', attrs: { attributes: rest }, content: textNodes(decodeText(content)) };
    }
    case 'core/preformatted':
    case 'core/verse': {
      const { content, ...rest } = a;
      return { type: 'wpPre', attrs: { blockName: b.name, attributes: rest }, content: inlineToJSON(content, schema) };
    }
    case 'core/pullquote': {
      const { value, ...rest } = a;
      return { type: 'wpPullquote', attrs: { attributes: rest }, content: inlineToJSON(value, schema) };
    }
    case 'core/details': {
      const { summary, ...rest } = a;
      const c = kids();
      return { type: 'wpDetails', attrs: { attributes: rest }, content: [{ type: 'wpSummary', content: inlineToJSON(summary, schema) }, ...c] };
    }
    case 'core/spacer':
      return { type: 'wpSpacer', attrs: { attributes: { ...a } } };
    case 'copyroom/chart':
      return { type: 'wpChart', attrs: { attributes: { ...a } } };
    case 'copyroom/equation':
      return { type: 'wpEquation', attrs: { attributes: { ...a } } };
    case 'core/more':
    case 'core/nextpage':
      return { type: 'wpMore', attrs: { blockName: b.name, attributes: { ...a } } };
    case 'core/gallery':
      return { type: 'wpGallery', attrs: { attributes: { ...a } }, content: kids() };
    case 'core/image':
      return { type: 'wpImage', attrs: { attributes: { ...a } } };
    case 'core/table': {
      const rows = [...(a.head || []), ...(a.body || [])].map(r => ({ type: 'tableRow', content: r.cells.map(c => cellNode(c, schema)) }));
      const { head, body, ...rest } = a;
      return { type: 'table', attrs: { attributes: rest }, content: rows };
    }
    case 'core/columns':
      return { type: 'wpColumns', attrs: { attributes: { ...a } }, content: kids() };
    case 'core/column': {
      const c = kids();
      return { type: 'wpColumn', attrs: { attributes: { ...a } }, content: c.length ? c : [{ type: 'paragraph' }] };
    }
    case 'core/group':
    case 'core/cover': {
      const c = kids();
      return { type: b.name === 'core/group' ? 'wpGroup' : 'wpCover', attrs: { attributes: { ...a } }, content: c.length ? c : [{ type: 'paragraph' }] };
    }
    case 'core/buttons':
      return { type: 'wpButtons', attrs: { attributes: { ...a } }, content: kids() };
    case 'core/button': {
      const { text, ...rest } = a;
      return { type: 'wpButton', attrs: { attributes: rest }, content: inlineToJSON(text, schema) };
    }
    case 'core/embed':
      return { type: 'wpEmbed', attrs: { attributes: { ...a } } };
    default:
      throw new Error(`No editor node for ${b.name}`);
  }
}

export function blocksToDoc(blocks, schema = editorSchema()) {
  const content = blocks.map(b => toNode(b, schema));
  return { type: 'doc', content: content.length ? content : [{ type: 'paragraph' }] };
}

// ---------------------------------------------------------------- document -> blocks

const isEmptyParagraph = n => n.type === 'paragraph' && !(n.content && n.content.length) && !(n.attrs && (n.attrs.textAlign || n.attrs.extra));

function cellOf(n, schema) {
  const a = n.attrs || {};
  const p = (n.content || [])[0];
  const c = { content: inlineToHtml(p && p.content, schema), tag: n.type === 'tableHeader' ? 'th' : 'td' };
  if (a.align) c.align = a.align;
  if (a.scope) c.scope = a.scope;
  if (a.colspan > 1) c.colspan = String(a.colspan);
  if (a.rowspan > 1) c.rowspan = String(a.rowspan);
  return c;
}

const withExtra = (attrs, a) => (a.extra ? { ...attrs, [EXTRA]: a.extra } : attrs);

function fromNode(n, schema) {
  const a = n.attrs || {};
  const kids = () => (n.content || []).map(c => fromNode(c, schema));
  switch (n.type) {
    case 'opaque':
      return { name: OPAQUE, raw: a.raw, blockName: a.blockName, reason: a.reason };
    case 'paragraph':
      return { name: 'core/paragraph', attributes: withExtra(withTextStyle({ content: inlineToHtml(n.content, schema) }, a), a), innerBlocks: [] };
    case 'heading':
      return { name: 'core/heading', attributes: withExtra(withTextStyle({ content: inlineToHtml(n.content, schema), level: a.level || 2 }, a), a), innerBlocks: [] };
    case 'wpRaw': {
      const name = a.blockName || 'core/html';
      return { name, attributes: name === 'core/shortcode' ? { text: a.text || '' } : { content: a.text || '' }, innerBlocks: [] };
    }
    case 'wpCode':
      return { name: 'core/code', attributes: { ...(a.attributes || {}), content: encodeCode((n.content || []).map(c => c.text || '').join('')) }, innerBlocks: [] };
    case 'wpPre':
      return { name: a.blockName || 'core/preformatted', attributes: { ...(a.attributes || {}), content: inlineToHtml(n.content, schema) }, innerBlocks: [] };
    case 'wpPullquote':
      return { name: 'core/pullquote', attributes: { ...(a.attributes || {}), value: inlineToHtml(n.content, schema) }, innerBlocks: [] };
    case 'wpDetails': {
      const [sum, ...rest] = n.content || [];
      return { name: 'core/details', attributes: { ...(a.attributes || {}), summary: inlineToHtml(sum && sum.content, schema) }, innerBlocks: rest.map(x => fromNode(x, schema)) };
    }
    case 'wpSpacer':
      return { name: 'core/spacer', attributes: { ...(a.attributes || {}) }, innerBlocks: [] };
    case 'wpChart':
      return { name: 'copyroom/chart', attributes: { ...(a.attributes || {}) }, innerBlocks: [] };
    case 'wpEquation':
      return { name: 'copyroom/equation', attributes: { ...(a.attributes || {}) }, innerBlocks: [] };
    case 'wpMore':
      return { name: a.blockName || 'core/more', attributes: { ...(a.attributes || {}) }, innerBlocks: [] };
    case 'wpGallery':
      return { name: 'core/gallery', attributes: { ...(a.attributes || {}) }, innerBlocks: kids() };
    case 'bulletList':
    case 'orderedList': {
      const attributes = { ordered: n.type === 'orderedList' };
      if (attributes.ordered && a.start !== undefined && a.start !== null && Number(a.start) !== 1) attributes.start = Number(a.start);
      if (attributes.ordered && a.reversed) attributes.reversed = true;
      return { name: 'core/list', attributes: withExtra(attributes, a), innerBlocks: kids() };
    }
    case 'taskList':
      return { name: 'core/list', attributes: withExtra({ className: 'wpwarden-tasklist' }, a), innerBlocks: kids() };
    case 'taskItem': {
      const paras = (n.content || []).filter(c => c.type === 'paragraph');
      const lists = (n.content || []).filter(c => c.type === 'bulletList' || c.type === 'orderedList' || c.type === 'taskList');
      const content = paras.map(p => inlineToHtml(p.content, schema)).join('<br>');
      const cls = n.attrs?.checked ? 'wpwarden-task is-checked' : 'wpwarden-task';
      return { name: 'core/list-item', attributes: withExtra({ className: cls, content }, a), innerBlocks: lists.map(l => fromNode(l, schema)) };
    }
    case 'listItem': {
      const paras = (n.content || []).filter(c => c.type === 'paragraph');
      const lists = (n.content || []).filter(c => c.type === 'bulletList' || c.type === 'orderedList');
      // A list item holds one line of rich text; extra paragraphs become line breaks.
      const content = paras.map(p => inlineToHtml(p.content, schema)).join('<br>');
      return { name: 'core/list-item', attributes: withExtra({ content }, a), innerBlocks: lists.map(l => fromNode(l, schema)) };
    }
    case 'blockquote': {
      const attributes = a.citation ? { citation: a.citation } : {};
      return { name: 'core/quote', attributes: withExtra(attributes, a), innerBlocks: kids() };
    }
    case 'horizontalRule':
      return { name: 'core/separator', attributes: withExtra({}, a), innerBlocks: [] };
    case 'wpImage':
      return { name: 'core/image', attributes: { ...(a.attributes || {}) }, innerBlocks: [] };
    case 'table': {
      const rows = (n.content || []).map(r => ({ cells: (r.content || []).map(c => cellOf(c, schema)) }));
      const rowsAll = n.content || [];
      let headCount = 0;
      while (headCount < rowsAll.length && (rowsAll[headCount].content || []).every(c => c.type === 'tableHeader')) headCount++;
      // A table whose every row is a header row keeps them in the body (core/table needs a body).
      if (headCount === rows.length) headCount = 0;
      const attrs = { ...(a.attributes || {}) };
      return {
        name: 'core/table',
        attributes: { hasFixedLayout: attrs.hasFixedLayout !== false, ...attrs, head: rows.slice(0, headCount), body: rows.slice(headCount) },
        innerBlocks: [],
      };
    }
    case 'wpColumns':
      return { name: 'core/columns', attributes: { ...(a.attributes || {}) }, innerBlocks: kids() };
    case 'wpColumn':
    case 'wpGroup':
    case 'wpCover': {
      const c = n.content || [];
      const inner = c.length === 1 && isEmptyParagraph(c[0]) ? [] : c.map(x => fromNode(x, schema));
      const name = { wpColumn: 'core/column', wpGroup: 'core/group', wpCover: 'core/cover' }[n.type];
      return { name, attributes: { ...(a.attributes || {}) }, innerBlocks: inner };
    }
    case 'wpButtons':
      return { name: 'core/buttons', attributes: { ...(a.attributes || {}) }, innerBlocks: kids() };
    case 'wpButton':
      return { name: 'core/button', attributes: { ...(a.attributes || {}), text: inlineToHtml(n.content, schema) }, innerBlocks: [] };
    case 'wpEmbed':
      return { name: 'core/embed', attributes: { ...(a.attributes || {}) }, innerBlocks: [] };
    default:
      throw new Error(`No block for editor node ${n.type}`);
  }
}

/**
 * Splitting a block in the middle copies its attributes, anchor included; an anchor id must be
 * unique in a page, so the first block keeps it and later copies lose it.
 */
function dedupeAnchors(blocks, seen = new Set()) {
  return blocks.map(b => {
    let block = b;
    const extra = b.attributes && b.attributes[EXTRA];
    if (extra) {
      const anchor = (extra.comment && extra.comment.anchor) || (extra.wrapper && extra.wrapper.attrs && extra.wrapper.attrs.id);
      if (anchor) {
        if (seen.has(anchor)) {
          const { anchor: _a, ...comment } = extra.comment || {};
          const { id: _i, ...attrs } = (extra.wrapper && extra.wrapper.attrs) || {};
          const next = { ...extra, comment: Object.keys(comment).length ? comment : undefined, order: (extra.order || []).filter(k => k !== 'anchor') };
          if (extra.wrapper) next.wrapper = { ...extra.wrapper, attrs: Object.keys(attrs).length ? attrs : undefined, orig: undefined };
          block = { ...b, attributes: { ...b.attributes, [EXTRA]: next } };
        } else seen.add(anchor);
      }
    }
    return block.innerBlocks && block.innerBlocks.length ? { ...block, innerBlocks: dedupeAnchors(block.innerBlocks, seen) } : block;
  });
}

/** Editor document JSON -> block objects. */
export function docToBlocks(doc, schema = editorSchema()) {
  const nodes = (doc && doc.content) || [];
  // An editor with nothing typed saves as empty content, not one empty paragraph.
  if (nodes.length === 1 && isEmptyParagraph(nodes[0])) return [];
  // The empty line the editor adds below a last block so the writer can keep typing (exitBlocks.js) is not content.
  let end = nodes.length;
  while (end > 1 && isEmptyParagraph(nodes[end - 1])) end--;
  return dedupeAnchors(nodes.slice(0, end).map(n => fromNode(n, schema)));
}

/** @param profile WordPress version profile of the site being saved to (blocks/registry.js). */
export function saveContent(doc, profile = LATEST, schema = editorSchema()) {
  return blocksToMarkup(docToBlocks(doc, schema), profile);
}

// ---------------------------------------------------------------- loose comparison (formatted runs)

const STRUCTURAL = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'ul', 'ol', 'blockquote', 'cite', 'figure', 'figcaption', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'div', 'hr', 'img', 'br', 'a']);

function attrKey(el) {
  return [...el.attributes].map(x => {
    let v = x.value;
    if (x.name === 'class') v = v.split(/\s+/).filter(Boolean).sort().join(' ');
    if (x.name === 'style') v = v.split(';').map(s => s.trim().replace(/\s*:\s*/, ':')).filter(Boolean).sort().join(';');
    return `${x.name}=${v}`;
  }).sort().join(' ');
}

/** Text runs with the set of formatting around each, plus structural elements by position. */
function runs(html) {
  const t = document.createElement('template');
  t.innerHTML = html;
  const out = [];
  let id = 0;
  const walk = (node, marks, path) => {
    for (const n of node.childNodes) {
      if (n.nodeType === 3) {
        if (!n.textContent) continue;
        const key = `${path}|${[...marks].sort().join('&')}`;
        const last = out[out.length - 1];
        if (last && last.key === key) last.text += n.textContent;
        else out.push({ key, text: n.textContent });
      } else if (n.nodeType === 8) {
        out.push({ key: `${path}|comment`, text: n.data });
      } else if (n.nodeType === 1) {
        const tag = n.tagName.toLowerCase();
        if (STRUCTURAL.has(tag)) {
          const p = `${path}/${tag}#${id++}[${attrKey(n)}]`;
          out.push({ key: p, text: '' });
          walk(n, marks, p);
        } else {
          walk(n, new Set([...marks, `${tag}[${attrKey(n)}]`]), path);
        }
      }
    }
  };
  walk(t.content, new Set(), '');
  // Whitespace-only text containing a newline is source formatting between elements, not content.
  return out.filter(r => !(r.text && !r.text.trim() && r.text.includes('\n'))).map(r => `${r.key}:${r.text}`);
}

function sortKeys(v) {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map(k => [k, sortKeys(v[k])]));
  return v;
}

function looseTree(list) {
  return list.filter(p => p.blockName !== null || p.innerHTML.trim()).map(p => {
    let i = 0;
    const html = p.innerContent.map(c => (typeof c === 'string' ? c : `<!--slot${i++}-->`)).join('').trim();
    return { name: p.blockName, attrs: sortKeys(p.attrs || {}), runs: runs(html), inner: looseTree(p.innerBlocks) };
  });
}

/** Same blocks, comparing rich text by formatted runs. */
export function looseSame(a, b) {
  const pa = parseBlocks(a);
  const pb = parseBlocks(b);
  if (pa.errors.length || pb.errors.length) return false;
  return JSON.stringify(looseTree(pa.blocks)) === JSON.stringify(looseTree(pb.blocks));
}

// ---------------------------------------------------------------- load

// Containers whose children may be opaque without locking the container itself.
const OPAQUE_CHILDREN_OK = new Set(['core/column', 'core/quote', 'core/group', 'core/cover', 'core/details']);

function guard(b, schema, profile) {
  if (b.name === OPAQUE) return b;
  let block = b;
  if (OPAQUE_CHILDREN_OK.has(b.name) || b.name === 'core/columns') {
    block = { ...b, innerBlocks: (b.innerBlocks || []).map(c => guard(c, schema, profile)) };
  }
  const original = serializeBlock(block, profile);
  try {
    const node = schema.nodeFromJSON(toNode(block, schema));
    node.check();
    const back = fromNode(node.toJSON(), schema);
    if (looseSame(serializeBlock(back, profile), original)) return block;
  } catch {
    // Falls through to opaque.
  }
  return { name: OPAQUE, raw: block.source || original, blockName: block.name, reason: 'editor_round_trip' };
}

/**
 * post_content -> editor document.
 * @returns {{ doc, opaqueCount, classic: boolean, readOnly: boolean, reason?: string }}
 */
export function loadContent(markup, profile = LATEST, schema = editorSchema()) {
  const text = markup || '';
  const hasBlocks = /<!--\s+wp:/.test(text);
  if (text.trim() && !hasBlocks) return loadClassic(text, schema, profile);
  const { blocks, errors } = markupToBlocks(text, profile);
  if (errors.length) return { doc: blocksToDoc(blocks, schema), opaqueCount: blocks.length, classic: false, readOnly: true, reason: 'parse_error' };
  const guarded = blocks.map(b => guard(b, schema, profile));
  const count = list => list.reduce((n, x) => n + (x.name === OPAQUE ? 1 : count(x.innerBlocks || [])), 0);
  return { doc: blocksToDoc(guarded, schema), opaqueCount: count(guarded), classic: false, readOnly: false };
}

// ---------------------------------------------------------------- classic (non-block) posts

const BLOCK_TAGS = 'table|thead|tfoot|caption|col|colgroup|tbody|tr|td|th|div|dl|dd|dt|ul|ol|li|pre|form|map|area|blockquote|address|math|style|p|h[1-6]|hr|fieldset|legend|section|article|aside|hgroup|header|footer|nav|figure|figcaption|details|menu|summary';

/** Simplified wpautop: blank lines make paragraphs, single newlines make <br>. */
export function autop(text) {
  let t = text.replace(/\r\n?/g, '\n');
  t = t.replace(new RegExp(`(<(?:${BLOCK_TAGS})[\\s/>])`, 'gi'), '\n\n$1').replace(new RegExp(`(</(?:${BLOCK_TAGS})>)`, 'gi'), '$1\n\n');
  return t.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean).map(p => (
    new RegExp(`^</?(?:${BLOCK_TAGS})[\\s/>]`, 'i').test(p) ? p : `<p>${p.replace(/\n/g, '<br>\n')}</p>`
  )).join('\n');
}

function fingerprint(html) {
  const t = document.createElement('template');
  t.innerHTML = html.replace(/<br\s*\/?>/gi, ' ');
  const count = sel => t.content.querySelectorAll(sel).length;
  return JSON.stringify({
    text: (t.content.textContent || '').replace(/\s+/g, ' ').trim(),
    img: count('img'), a: count('a[href]'), table: count('table'), td: count('td,th'), li: count('li'),
    risky: count('iframe,script,style,object,embed,video,audio,form,input,select,textarea,button,svg'),
    // Wrappers and ids are layout the block conversion would drop.
    wrap: count('div,section,nav,header,footer,aside,article,main,[id],[style]'),
  });
}

/**
 * Classic posts are converted the way the block editor's "Convert to blocks" does. When anything
 * would be lost (embeds, captions, unknown markup) the post opens read-only instead.
 */
function loadClassic(html, schema, profile) {
  const prepared = autop(html);
  const el = document.createElement('template'); // inert, see inlineToJSON
  el.innerHTML = prepared;
  try {
    const doc = PMDOMParser.fromSchema(schema).parse(el.content).toJSON();
    const saved = saveContent(doc, profile, schema);
    const ok = fingerprint(prepared) === fingerprint(saved.replace(/<!--[\s\S]*?-->/g, ''));
    if (ok) return { doc, opaqueCount: 0, classic: true, readOnly: false };
  } catch {
    // Falls through to the single classic block below.
  }
  // Markup the editor cannot convert without loss (wrapper divs, ids, nav, embeds) opens as one
  // classic block: shown as a preview, editable as HTML, and written back exactly as it was.
  const doc = blocksToDoc([{ name: 'core/freeform', attributes: { content: html.trim() }, innerBlocks: [] }], schema);
  return { doc, opaqueCount: 0, classic: true, readOnly: false, reason: 'classic_html' };
}

export { markupToBlocks };
