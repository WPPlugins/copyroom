/**
 * Tiptap extensions for the content editor. Every node maps to one WordPress core block
 * (see convert.js); inline marks render the same HTML the block editor's formats use, so
 * rich text written here is what WordPress would have saved.
 *
 * baseExtensions() has no React parts, so the schema can be built in tests. The editor passes
 * node views (image, opaque block) through `views`.
 */
import { Extension, Mark, Node, mergeAttributes, textblockTypeInputRule } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import Link from '@tiptap/extension-link';
import Blockquote from '@tiptap/extension-blockquote';
import OrderedList from '@tiptap/extension-ordered-list';
import ListItem from '@tiptap/extension-list-item';
import { TaskList, TaskItem } from '@tiptap/extension-list';
import { Table, TableRow, TableCell, TableHeader } from '@tiptap/extension-table';
import { ExitBlocks } from './exitBlocks';
import { Placeholder, CharacterCount } from '@tiptap/extensions';
import { colorClasses, colorStyleValue, focalPosition, spacerHeight } from './blocks/registry';
import { FREE } from './edition';
import { EmojiAutoConvert } from './pro/emojiAutoConvert';

const TEXT_ALIGNS = ['left', 'center', 'right', 'justify'];

/** text-align on paragraphs and headings (saved as style.typography.textAlign). */
const TextAlign = Extension.create({
  name: 'wpTextAlign',
  addGlobalAttributes() {
    return [{
      types: ['paragraph', 'heading'],
      attributes: {
        textAlign: {
          default: null,
          parseHTML: el => {
            const m = /(?:^|\s)has-text-align-(left|center|right|justify)(?:\s|$)/.exec(el.getAttribute('class') || '');
            return m ? m[1] : null;
          },
          renderHTML: a => (a.textAlign ? { class: `has-text-align-${a.textAlign}` } : {}),
        },
      },
    }];
  },
  addKeyboardShortcuts() {
    // The usual word-processor shortcuts.
    const set = al => () => this.editor.commands.setTextAlign(al);
    return { 'Mod-Shift-l': set('left'), 'Mod-Shift-e': set('center'), 'Mod-Shift-r': set('right'), 'Mod-Shift-j': set('justify') };
  },
  addCommands() {
    return {
      setTextAlign: align => ({ commands }) => {
        const value = TEXT_ALIGNS.includes(align) ? align : null;
        return ['paragraph', 'heading'].map(t => commands.updateAttributes(t, { textAlign: value })).some(Boolean);
      },
    };
  },
});

/**
 * Each text block picks its own direction from its content (an English paragraph on an Arabic
 * site stays left to right), like the block editor does. Editor DOM only; never saved.
 */
const BlockDirection = Extension.create({
  name: 'wpBlockDirection',
  addGlobalAttributes() {
    return [{
      types: ['paragraph', 'heading', 'listItem', 'taskItem'],
      attributes: { dirAuto: { default: true, parseHTML: () => true, renderHTML: () => ({ dir: 'auto' }) } },
    }];
  },
});

/** Left and right indent of paragraphs and headings (saved as core spacing.padding). */
const Indent = Extension.create({
  name: 'wpIndent',
  addGlobalAttributes() {
    const side = (name, css) => ({
      default: null,
      parseHTML: el => el.style[css] || null,
      renderHTML: a => (a[name] ? { style: `${css === 'paddingLeft' ? 'padding-left' : 'padding-right'}:${a[name]}` } : {}),
    });
    return [{ types: ['paragraph', 'heading'], attributes: { indentLeft: side('indentLeft', 'paddingLeft'), indentRight: side('indentRight', 'paddingRight') } }];
  },
  addCommands() {
    return {
      setIndent: ({ left, right }) => ({ commands }) => ['paragraph', 'heading'].map(t => commands.updateAttributes(t, { indentLeft: left || null, indentRight: right || null })).some(Boolean),
    };
  },
});

/**
 * Attributes of a block that the editor keeps but never edits (anchor, className, colours...), see
 * blocks/index.js. Not carried over when a block is split or turned into another type, so an
 * anchor id is never duplicated.
 */
/** Classes and inline style a block's extras add to its element, so the site's styles show in the editor. */
export function extraRender(extra) {
  const w = extra && extra.wrapper;
  if (!w) return {};
  // Stored HTML-escaped (they are written back into a tag); the DOM wants the plain value.
  const plain = v => v.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  return { ...(w.class ? { class: plain(w.class) } : {}), ...(w.style ? { style: plain(w.style) } : {}) };
}

const ExtraAttributes = Extension.create({
  name: 'wpExtra',
  addGlobalAttributes() {
    return [{
      types: ['paragraph', 'heading', 'bulletList', 'orderedList', 'listItem', 'taskList', 'taskItem', 'blockquote', 'horizontalRule'],
      attributes: { extra: { default: null, rendered: true, keepOnSplit: false, parseHTML: () => null, renderHTML: a => extraRender(a.extra) } },
    }];
  },
});

/** The block editor's underline format is a span with a style, not <u>. */
const WpUnderline = Underline.extend({
  renderHTML() {
    return ['span', { style: 'text-decoration: underline;' }, 0];
  },
});

const WpLink = Link.extend({
  addAttributes() {
    return {
      ...(this.parent ? this.parent() : {}),
      dataType: { default: null, parseHTML: el => el.getAttribute('data-type'), renderHTML: a => (a.dataType ? { 'data-type': a.dataType } : {}) },
      dataId: { default: null, parseHTML: el => el.getAttribute('data-id'), renderHTML: a => (a.dataId ? { 'data-id': a.dataId } : {}) },
      id: { default: null, parseHTML: el => el.getAttribute('id'), renderHTML: a => (a.id ? { id: a.id } : {}) },
    };
  },
}).configure({
  openOnClick: false,
  autolink: true,
  defaultProtocol: 'https',
  HTMLAttributes: { target: null, rel: null, class: null },
});

const simpleMark = (name, tag) => Mark.create({
  name,
  excludes: name === 'subscript' ? 'superscript' : name === 'superscript' ? 'subscript' : undefined,
  parseHTML: () => [{ tag }],
  renderHTML: () => [tag, 0],
});

/** Highlight / text colour: <mark style="..." class="has-inline-color ..."> like core/text-color. */
const InlineColor = Mark.create({
  name: 'inlineColor',
  addAttributes() {
    return {
      style: { default: null, parseHTML: el => el.getAttribute('style'), renderHTML: a => (a.style ? { style: a.style } : {}) },
      class: { default: 'has-inline-color', parseHTML: el => el.getAttribute('class'), renderHTML: a => ({ class: a.class || 'has-inline-color' }) },
    };
  },
  parseHTML: () => [{ tag: 'mark' }],
  renderHTML: ({ HTMLAttributes }) => ['mark', HTMLAttributes, 0],
  addCommands() {
    return {
      // Text colour and highlight share one <mark>; setting one keeps the other.
      setInlineColor: ({ color, background }) => ({ commands, editor }) => {
        const current = String(editor.getAttributes('inlineColor').style || '');
        const read = prop => {
          const m = new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`).exec(current);
          return m ? m[1].trim() : null;
        };
        const fg = color !== undefined ? color : read('color');
        let bg = background !== undefined ? background : read('background-color');
        if (bg === 'rgba(0, 0, 0, 0)') bg = null;
        if (!fg && !bg) return commands.unsetMark('inlineColor');
        const style = [`background-color:${bg || 'rgba(0, 0, 0, 0)'}`, fg && `color:${fg}`].filter(Boolean).join(';');
        return commands.setMark('inlineColor', { style, class: 'has-inline-color' });
      },
    };
  },
});

/**
 * Font (the Pro plugin): <span class="copyroom-font" style="font-family:..."> around the text. Plain inline markup that WordPress keeps
 * for every author (font-family is an allowed inline style), so it also shows on a site without the plugin.
 */
export const FONT_STACK = /^[a-zA-Z0-9 ,"'-]{1,120}$/;
export const FONT_SIZE = /^\d{1,3}(\.\d{1,2})?px$/;
const fontSizeOf = el => { const m = /font-size\s*:\s*([^;]+)/i.exec(el.getAttribute('style') || ''); return m && FONT_SIZE.test(m[1].trim()) ? m[1].trim() : null; };
const fontFamilyOf = el => { const m = /font-family\s*:\s*([^;]+)/i.exec(el.getAttribute('style') || ''); return m ? m[1].trim().replace(/&quot;/g, '"') : null; };
const InlineFont = Mark.create({
  name: 'inlineFont',
  addAttributes() {
    return {
      family: {
        default: null,
        parseHTML: fontFamilyOf,
        renderHTML: () => ({}),
      },
      size: {
        default: null,
        parseHTML: fontSizeOf,
        renderHTML: () => ({}),
      },
    };
  },
  parseHTML: () => [{ tag: 'span.copyroom-font', getAttrs: el => { const f = fontFamilyOf(el); return (f && FONT_STACK.test(f)) || fontSizeOf(el) ? null : false; } }],
  renderHTML: ({ mark }) => {
    const style = [mark.attrs.family && `font-family:${mark.attrs.family}`, mark.attrs.size && `font-size:${mark.attrs.size}`].filter(Boolean).join(';');
    return ['span', { class: 'copyroom-font', ...(style ? { style } : {}) }, 0];
  },
});

/** Attributes that only travel through the editor (block attributes kept as one object). */
const blockAttr = { default: {}, rendered: false };

const WpBlockquote = Blockquote.configure({ HTMLAttributes: { class: 'wp-block-quote' } }).extend({
  addAttributes() {
    return { citation: { default: null, rendered: false } };
  },
});

/** A core/list-item holds one line of text and nested lists only. */
const WpListItem = ListItem.extend({ content: 'paragraph+ (bulletList | orderedList)*' });

/** A task item holds one line of text and nested lists only (same shape as a core/list-item). */
const WpTaskItem = TaskItem.configure({ nested: true, HTMLAttributes: { class: 'wpwarden-task' } }).extend({ content: 'paragraph+ (bulletList | orderedList | taskList)*' });

const WpOrderedList = OrderedList.configure({ HTMLAttributes: { class: 'wp-block-list' } }).extend({
  addAttributes() {
    return { ...(this.parent ? this.parent() : {}), reversed: { default: false, parseHTML: el => el.hasAttribute('reversed'), renderHTML: a => (a.reversed ? { reversed: '' } : {}) } };
  },
});

const WpImage = Node.create({
  name: 'wpImage',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,
  addAttributes() {
    return { attributes: blockAttr };
  },
  parseHTML() {
    return [{
      tag: 'img[src]',
      getAttrs: el => ({ attributes: { url: el.getAttribute('src'), alt: el.getAttribute('alt') || '' } }),
    }];
  },
  renderHTML({ node }) {
    const a = node.attrs.attributes || {};
    return ['figure', { class: `wp-block-image${a.align ? ` align${a.align}` : ''}` }, ['img', { src: a.url || '', alt: a.alt || '' }]];
  },
});

const WpColumns = Node.create({
  name: 'wpColumns',
  group: 'block',
  content: 'wpColumn{2,6}',
  defining: true,
  isolating: true,
  addAttributes() {
    return { attributes: blockAttr };
  },
  parseHTML: () => [{ tag: 'div.wp-block-columns' }],
  renderHTML: ({ HTMLAttributes, node }) => {
    const x = extraRender((node.attrs.attributes || {}).__extra);
    const gap = node.attrs.attributes?.style?.spacing?.blockGap?.left;
    return ['div', mergeAttributes(HTMLAttributes, { class: cls('wp-block-columns ce-columns', x.class), style: [gap && `column-gap:${gap}`, x.style].filter(Boolean).join(';') || null }), 0];
  },
});

const WpColumn = Node.create({
  name: 'wpColumn',
  content: 'block+',
  isolating: true,
  addAttributes() {
    return { attributes: blockAttr };
  },
  parseHTML: () => [{ tag: 'div.wp-block-column' }],
  renderHTML: ({ node }) => {
    const w = node.attrs.attributes && node.attrs.attributes.width;
    const x = extraRender((node.attrs.attributes || {}).__extra);
    return ['div', { class: cls('wp-block-column ce-column', x.class), style: [w && `flex-basis:${w}`, x.style].filter(Boolean).join(';') || null }, 0];
  },
});

const cls = (...list) => list.filter(Boolean).join(' ');

/** core/group: a section with an optional background and text colour. */
const WpGroup = Node.create({
  name: 'wpGroup',
  group: 'block',
  content: 'block+',
  defining: true,
  addAttributes() {
    return { attributes: blockAttr };
  },
  parseHTML: () => [],
  renderHTML: ({ node }) => {
    const a = node.attrs.attributes || {};
    const x = extraRender(a.__extra);
    return ['div', { class: cls('wp-block-group', 'ce-group', a.align && `align${a.align}`, ...colorClasses(a), x.class), style: [colorStyleValue(a), x.style].filter(Boolean).join(';') || null }, 0];
  },
});

/** core/cover: background image and/or colour overlay with content on top. */
const WpCover = Node.create({
  name: 'wpCover',
  group: 'block',
  content: 'block+',
  defining: true,
  isolating: true,
  addAttributes() {
    return { attributes: blockAttr };
  },
  parseHTML: () => [],
  renderHTML: ({ node }) => {
    const a = node.attrs.attributes || {};
    const dim = a.dimRatio === undefined ? 100 : a.dimRatio;
    const parts = [];
    const pos = focalPosition(a.focalPoint);
    if (a.url) parts.push(['img', { class: 'wp-block-cover__image-background', alt: '', src: a.url, contenteditable: 'false', style: pos ? `object-position:${pos}` : null }]);
    parts.push(['span', {
      'aria-hidden': 'true',
      contenteditable: 'false',
      class: cls('wp-block-cover__background', a.overlayColor && `has-${a.overlayColor}-background-color`, dim !== 50 && `has-background-dim-${10 * Math.round(dim / 10)}`, 'has-background-dim'),
      style: a.customOverlayColor ? `background-color:${a.customOverlayColor}` : null,
    }]);
    return ['div', {
      class: cls('wp-block-cover', 'ce-cover', a.align && `align${a.align}`, a.isDark === false && 'is-light'),
      style: a.minHeight ? `min-height:${a.minHeight}${a.minHeightUnit || 'px'}` : null,
    }, ...parts, ['div', { class: 'wp-block-cover__inner-container' }, 0]];
  },
});

const WpButtons = Node.create({
  name: 'wpButtons',
  group: 'block',
  content: 'wpButton+',
  defining: true,
  addAttributes() {
    return { attributes: blockAttr };
  },
  parseHTML: () => [],
  renderHTML: ({ node }) => {
    const l = (node.attrs.attributes && node.attrs.attributes.layout) || {};
    return ['div', { class: 'wp-block-buttons ce-buttons', style: l.justifyContent ? `justify-content:${l.justifyContent === 'right' ? 'flex-end' : l.justifyContent === 'left' ? 'flex-start' : l.justifyContent}` : null }, 0];
  },
});

/** core/button: the label is rich text edited in place; link and colours live in attributes. */
const WpButton = Node.create({
  name: 'wpButton',
  content: 'inline*',
  marks: 'bold italic strike underline code subscript superscript inlineColor',
  defining: true,
  addAttributes() {
    return { attributes: blockAttr };
  },
  parseHTML: () => [],
  renderHTML: ({ node }) => {
    const a = node.attrs.attributes || {};
    return ['div', { class: 'wp-block-button ce-button' }, ['span', { class: cls('wp-block-button__link', ...colorClasses(a), 'wp-element-button'), style: colorStyleValue(a) || null }, 0]];
  },
});

/** core/embed (YouTube, Vimeo): an atom with a preview node view. */
const WpEmbed = Node.create({
  name: 'wpEmbed',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,
  addAttributes() {
    return { attributes: blockAttr };
  },
  parseHTML: () => [],
  renderHTML: ({ node }) => ['figure', { class: 'wp-block-embed' }, ['a', { href: (node.attrs.attributes || {}).url || '' }, (node.attrs.attributes || {}).url || '']],
});

/** A block the editor does not edit: kept byte for byte, can be moved or deleted. */
const Opaque = Node.create({
  name: 'opaque',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,
  addAttributes() {
    return {
      raw: { default: '', rendered: false },
      blockName: { default: null, rendered: false },
      reason: { default: null, rendered: false },
    };
  },
  parseHTML: () => [],
  renderHTML: ({ node }) => ['div', { class: 'ce-opaque', 'data-block': node.attrs.blockName || 'html' }],
});

/** Raw text blocks (Custom HTML, shortcode, classic content): the text is edited in a code field. */
const WpRaw = Node.create({
  name: 'wpRaw',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,
  addAttributes() {
    return {
      blockName: { default: 'core/html', rendered: false },
      text: { default: '', rendered: false },
    };
  },
  parseHTML: () => [],
  renderHTML: ({ node }) => ['div', { class: 'ce-raw', 'data-block': node.attrs.blockName }],
});

/** core/code: plain text, whitespace kept. */
const WpCode = Node.create({
  name: 'wpCode',
  group: 'block',
  content: 'text*',
  marks: '',
  code: true,
  defining: true,
  whitespace: 'pre',
  addAttributes() {
    return { attributes: blockAttr };
  },
  parseHTML: () => [],
  renderHTML: () => ['pre', { class: 'wp-block-code ce-code' }, ['code', 0]],
  // As in WordPress: three backticks then a space (or Enter) at the start of an empty line make a code block.
  addInputRules() {
    return [textblockTypeInputRule({ find: /^```\s$/, type: this.type })];
  },
  addKeyboardShortcuts() {
    return {
      Enter: ({ editor }) => {
        const { $from, empty } = editor.state.selection;
        if (!empty || $from.parent.type.name !== 'paragraph' || $from.parent.textContent !== '```') return false;
        return editor.chain().deleteRange({ from: $from.start(), to: $from.end() }).setNode(this.name).run();
      },
    };
  },
});

/** core/preformatted and core/verse: rich text, whitespace kept. */
const WpPre = Node.create({
  name: 'wpPre',
  group: 'block',
  content: 'inline*',
  code: true,
  defining: true,
  whitespace: 'pre',
  addAttributes() {
    return { blockName: { default: 'core/preformatted', rendered: false }, attributes: blockAttr };
  },
  parseHTML: () => [],
  renderHTML: ({ node }) => ['pre', { class: `ce-pre ${node.attrs.blockName === 'core/verse' ? 'wp-block-verse' : 'wp-block-preformatted'}` }, 0],
});

/** core/pullquote: one rich-text paragraph; the citation is an attribute shown under it. */
const WpPullquote = Node.create({
  name: 'wpPullquote',
  group: 'block',
  content: 'inline*',
  defining: true,
  addAttributes() {
    return { attributes: blockAttr };
  },
  parseHTML: () => [],
  renderHTML: () => ['figure', { class: 'wp-block-pullquote ce-pullquote' }, ['blockquote', ['p', 0]]],
});

const WpSummary = Node.create({
  name: 'wpSummary',
  content: 'inline*',
  defining: true,
  isolating: true,
  parseHTML: () => [],
  renderHTML: () => ['div', { class: 'ce-summary' }, 0],
});

/** core/details: a title line and the blocks that expand under it. */
const WpDetails = Node.create({
  name: 'wpDetails',
  group: 'block',
  content: 'wpSummary block*',
  defining: true,
  isolating: true,
  addAttributes() {
    return { attributes: blockAttr };
  },
  parseHTML: () => [],
  renderHTML: () => ['div', { class: 'wp-block-details ce-details' }, 0],
});

/** core/spacer: shown as an empty band of its height. */
const WpSpacer = Node.create({
  name: 'wpSpacer',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,
  addAttributes() {
    return { attributes: blockAttr };
  },
  parseHTML: () => [],
  renderHTML: ({ node }) => ['div', { class: 'wp-block-spacer ce-spacer', style: `height:${spacerHeight(node.attrs.attributes || {})}`, 'aria-hidden': 'true' }],
});

/** The Pro plugin's chart and equation blocks: drawn by their node views (NodeViews.js), saved as dynamic blocks. */
const proAtom = name => Node.create({
  name,
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,
  addAttributes() {
    return { attributes: blockAttr };
  },
  parseHTML: () => [],
  renderHTML: () => ['div', { class: `ce-${name}` }],
});
const WpChart = proAtom('wpChart');
const WpEquation = proAtom('wpEquation');

/** core/more and core/nextpage: a labelled divider. */
const WpMore = Node.create({
  name: 'wpMore',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,
  addAttributes() {
    return { blockName: { default: 'core/more', rendered: false }, attributes: blockAttr };
  },
  parseHTML: () => [],
  renderHTML: ({ node }) => ['div', { class: 'ce-more', 'data-block': node.attrs.blockName, 'data-label': (node.attrs.attributes || {}).customText || '' }],
});

/** core/gallery: images laid out in a grid; each image keeps its own caption. */
const WpGallery = Node.create({
  name: 'wpGallery',
  group: 'block',
  content: 'wpImage+',
  defining: true,
  isolating: true,
  addAttributes() {
    return { attributes: blockAttr };
  },
  parseHTML: () => [],
  renderHTML: ({ node }) => ['div', { class: 'wp-block-gallery ce-gallery', 'data-columns': (node.attrs.attributes || {}).columns || '' }, 0],
});

const cellAlign = {
  align: {
    default: null,
    parseHTML: el => el.getAttribute('data-align'),
    renderHTML: a => (a.align ? { 'data-align': a.align, style: `text-align:${a.align}` } : {}),
  },
};

/** Table cells hold inline text only, like core/table. */
const WpTableCell = TableCell.extend({
  content: 'paragraph',
  addAttributes() {
    return { ...(this.parent ? this.parent() : {}), ...cellAlign, scope: { default: null, rendered: false } };
  },
});
const WpTableHeader = TableHeader.extend({
  content: 'paragraph',
  addAttributes() {
    return { ...(this.parent ? this.parent() : {}), ...cellAlign, scope: { default: null, rendered: false } };
  },
});
/** Editor-only cue: never saved, the serializer works from the doc JSON. */
const INTERACTIVE = 'data-wpwarden-interactive';
const isInteractive = attributes => /(^|\s)wpwarden-table(\s|$)/.test((attributes && typeof attributes.className === 'string' && attributes.className) || '');

const WpTable = Table.extend({
  addAttributes() {
    return {
      ...(this.parent ? this.parent() : {}),
      attributes: { ...blockAttr, rendered: true, renderHTML: a => (isInteractive(a.attributes) ? { [INTERACTIVE]: '' } : {}) },
    };
  },
  // While editable, Tiptap draws tables with its TableView (not renderHTML), so mark its wrapper too.
  addNodeView() {
    const base = this.parent ? this.parent() : null;
    if (!base) return null;
    return props => {
      const view = base(props);
      const mark = n => {
        const at = n.attrs.attributes || {};
        if (isInteractive(at)) view.dom.setAttribute(INTERACTIVE, ''); else view.dom.removeAttribute(INTERACTIVE);
        // Editor-only cues for layout, stripes and alignment (never saved: the serializer reads the doc JSON).
        view.dom.setAttribute('data-ce-layout', at.hasFixedLayout === false ? 'auto' : 'fixed');
        if (/(^|\s)is-style-stripes(\s|$)/.test(at.className || '')) view.dom.setAttribute('data-ce-stripes', ''); else view.dom.removeAttribute('data-ce-stripes');
        if (at.align) view.dom.setAttribute('data-ce-align', at.align); else view.dom.removeAttribute('data-ce-align');
        const w = /(^|\s)wpwarden-w-(25|33|50|66|75)(\s|$)/.exec(at.className || '');
        if (w) view.dom.setAttribute('data-ce-width', w[2]); else view.dom.removeAttribute('data-ce-width');
        // table style class names (from the Pro plugin: header colour, borders, spacing, first column), so the same CSS styles the canvas
        [...view.dom.classList].filter(c => /^wpwarden-(head-|border-|cells-|firstcol$)/.test(c)).forEach(c => view.dom.classList.remove(c));
        String(at.className || '').split(/\s+/).filter(c => /^wpwarden-(head-|border-|cells-|firstcol$)/.test(c)).forEach(c => view.dom.classList.add(c));
        // the same classes WordPress puts on the saved table, so the site's own table styles (scoped into the canvas) apply here too
        view.dom.classList.add('wp-block-table');
        if (view.table) view.table.classList.toggle('has-fixed-layout', at.hasFixedLayout !== false);
      };
      mark(props.node);
      const update = view.update.bind(view);
      view.update = n => { const ok = update(n); if (ok) mark(n); return ok; };
      return view;
    };
  },
}).configure({ resizable: false });

/**
 * @param {{ views?: { wpImage?, opaque? }, placeholder?: string }} opts
 */
export function baseExtensions({ views = {}, placeholder = '' } = {}) {
  const withView = (ext, view) => (view ? ext.extend({ addNodeView: () => view }) : ext);
  return [
    StarterKit.configure({
      codeBlock: false,
      underline: false,
      link: false,
      blockquote: false,
      orderedList: false,
      listItem: false,
      trailingNode: false,
      heading: { levels: [1, 2, 3, 4, 5, 6], HTMLAttributes: { class: 'wp-block-heading' } },
      bulletList: { HTMLAttributes: { class: 'wp-block-list' } },
      horizontalRule: { HTMLAttributes: { class: 'wp-block-separator has-alpha-channel-opacity' } },
    }),
    WpBlockquote,
    WpOrderedList,
    WpListItem,
    TaskList.configure({ HTMLAttributes: { class: 'wp-block-list wpwarden-tasklist' } }),
    WpTaskItem,
    WpUnderline,
    WpLink,
    simpleMark('subscript', 'sub'),
    simpleMark('superscript', 'sup'),
    InlineColor,
    InlineFont,
    ExitBlocks,
    TextAlign,
    Indent,
    BlockDirection,
    withView(WpImage, views.wpImage),
    WpColumns,
    WpColumn,
    withView(Opaque, views.opaque),
    ExtraAttributes,
    withView(WpRaw, views.wpRaw),
    WpCode,
    WpPre,
    withView(WpPullquote, views.wpPullquote),
    WpSummary,
    WpDetails,
    withView(WpSpacer, views.wpSpacer),
    // The Pro plugin's chart and equation blocks (the FREE build keeps such blocks as locked blocks instead)
    ...(FREE ? [] : [withView(WpChart, views.wpChart), withView(WpEquation, views.wpEquation), EmojiAutoConvert]),
    withView(WpMore, views.wpMore),
    WpGallery,
    WpGroup,
    WpCover,
    WpButtons,
    WpButton,
    withView(WpEmbed, views.wpEmbed),
    WpTable,
    TableRow,
    WpTableHeader,
    WpTableCell,
    Placeholder.configure({ placeholder }),
    CharacterCount,
  ];
}

export { TEXT_ALIGNS };
