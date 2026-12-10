/**
 * What to tell the user about a block the editor keeps as it is: a readable name, why it is not
 * editable here, and whether it is a site layout block (header, menu, post title, query...) that is
 * managed in the site editor rather than being post content.
 */

const TEMPLATE_PREFIXES = [
  'core/template-part', 'core/navigation', 'core/site-', 'core/post-', 'core/query', 'core/loginout', 'core/home-link', 'core/page-list',
  'core/comments', 'core/comment-', 'core/term-', 'core/read-more', 'core/avatar', 'core/pattern', 'core/block', 'core/widget-group',
  'core/legacy-widget', 'core/breadcrumbs', 'core/terms-query',
];

/** Blocks the site's theme or the site editor owns. */
export function isTemplateBlock(name) {
  return !!name && TEMPLATE_PREFIXES.some(p => name === p || name.startsWith(p));
}

/** "core/template-part" -> "Template part", "woocommerce/product-grid" -> "Product grid". */
export function blockTitle(name) {
  if (!name) return '';
  const base = name.includes('/') ? name.split('/')[1] : name;
  const words = base.replace(/[-_]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function isCoreBlock(name) {
  return !!name && name.startsWith('core/');
}

/** Reasons the loader gives (blocks/index.js, convert.js) -> translation key suffix. */
export function whyKey(name, reason) {
  if (isTemplateBlock(name)) return 'template';
  if (reason === 'unsupported_block') return isCoreBlock(name) ? 'coreUnsupported' : 'plugin';
  if (reason === 'unsupported_children') return 'children';
  if (reason === 'parse_error') return 'parse';
  if (reason === 'unsupported_attributes' || reason === 'no_round_trip' || reason === 'editor_round_trip') return 'roundTrip';
  return 'generic';
}

/** Raw block markup -> HTML worth showing (block delimiters removed). */
export function visibleHtml(raw) {
  return String(raw || '').replace(/<!--[\s\S]*?-->/g, '');
}
