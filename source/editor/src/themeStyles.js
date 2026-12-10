/**
 * The site's own CSS (theme.json global styles, font faces, core block styles, a classic theme's
 * editor stylesheet) scoped to the editor canvas, so posts look like they will on the site
 * without the theme restyling the editor around it.
 *
 * scopeCss() prefixes every selector with the canvas selector; html, body and :root become the
 * canvas itself (so theme variables and base typography apply there). Relative url()s are made
 * absolute against the stylesheet's own URL. @import is dropped: everything is sent inline.
 *
 * The page itself is not the theme's to paint. A theme sets its page colour, texture or gradient on html, body or a
 * page wrapper (.site, #page, .wp-site-blocks ...); scoped, those rules would land on the writing surface and could not be
 * removed, and in a dark mode the text would turn light on the theme's light background. So every background declaration
 * of a page-level rule is dropped (see isPageLevel / stripBackground). Blocks keep theirs: a group, cover or button with a
 * colour is content, and so are the theme's rules for nested selectors.
 */

function splitTopLevel(text, sep) {
  const out = [];
  let depth = 0;
  let quote = null;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth--;
    else if (ch === sep && depth === 0) {
      out.push(text.slice(start, i));
      start = i + 1;
    }
  }
  out.push(text.slice(start));
  return out;
}

const ROOT = /^(?::root|html|body|:where\(body\)|\.editor-styles-wrapper|\.wp-site-blocks)(?=$|[\s.:#[>+~])/i;

function scopeSelector(sel, scope) {
  const s = sel.trim();
  if (!s) return '';
  if (ROOT.test(s)) {
    // "body .foo" -> "scope .foo"; "html body" -> "scope"
    let rest = s.replace(ROOT, '');
    while (ROOT.test(rest.trim())) rest = rest.trim().replace(ROOT, '');
    // ":root" is a pseudo-class and adds (0,1,0) on the site, so ":root :where(.x)" ties with a core
    // block rule ".x" there and theme.json wins by source order. Scoped, ":root" would become the
    // scope class itself and the rule would lose to ".scope .x" (one class more than on the site).
    // Doubling the scope class for a ":root <something>" rule restores the same relation.
    if (/^:root/i.test(s) && rest.trim()) return `${scope}${scope}${rest}`;
    return `${scope}${rest}`;
  }
  return `${scope} ${s}`;
}

// Page wrappers a theme paints besides html/body. Matched on the selector as written (before scoping); a selector is
// page-level when every compound in it is one of these (".site", "#page .site-content", "main#primary"), so ".site p" is not.
const WRAPPER = '(?:main|article|#(?:page|content|main|primary|secondary|wrapper|site-content|site-main|masthead)|\\.(?:site|site-content|site-main|content-area|wp-site-blocks|hentry|entry-content|post-content|wp-block-post-content|is-root-container|block-editor-block-list__layout|editor-styles-wrapper|mce-content-body))';
const PSEUDO = '(?::{1,2}[a-z-]+(?:\\([^)]*\\))?|\\[[^\\]]*\\])*';
const WRAPPER_COMPOUND = new RegExp(`^(?:${WRAPPER})+${PSEUDO}$`, 'i');
const ROOT_COMPOUND = /^(?::root|html|body|:where\(body\))(?::[a-z-]+(?:\([^)]*\))?|\[[^\]]*\])*$/i;

/** True for a selector that styles the page rather than a block: html, body, :root and the usual page wrappers. */
export function isPageLevel(sel) {
  const s = String(sel || '').trim();
  if (!s) return false;
  const compounds = s.split(/\s*[>+~]\s*|\s+/).filter(Boolean);
  return compounds.length > 0 && compounds.every(c => ROOT_COMPOUND.test(c) || WRAPPER_COMPOUND.test(c));
}

/** The declarations of a rule body without any background property (background, background-color, -image, -attachment ...). */
export function stripBackground(body) {
  if (body.includes('{')) return body; // nested rules: left alone (the editor stylesheet also resets the wrapper itself)
  return splitTopLevel(body, ';')
    .filter(d => !/^\s*background(?:-[a-z-]+)?\s*:/i.test(d))
    .join(';');
}

function absolutize(css, base) {
  if (!base) return css;
  return css.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (m, q, u) => {
    if (/^(data:|https?:|\/\/|#)/i.test(u)) return m;
    try {
      return `url(${q}${new URL(u, base).href}${q})`;
    } catch {
      return m;
    }
  });
}

/** Find the index of the brace that closes the block opened at `open`. */
function closingBrace(css, open) {
  let depth = 0;
  let quote = null;
  for (let i = open; i < css.length; i++) {
    const ch = css[i];
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return css.length - 1;
}

function scopeRules(css, scope) {
  let out = '';
  let i = 0;
  while (i < css.length) {
    const open = css.indexOf('{', i);
    const semi = css.indexOf(';', i);
    if (open === -1) break;
    // A statement at-rule (@import, @charset, @layer a, b;) before the next block.
    if (semi !== -1 && semi < open && /^\s*@/.test(css.slice(i, semi))) {
      const stmt = css.slice(i, semi + 1).trim();
      if (!/^@import/i.test(stmt)) out += stmt;
      i = semi + 1;
      continue;
    }
    const prelude = css.slice(i, open).trim();
    const close = closingBrace(css, open);
    const body = css.slice(open + 1, close);
    if (/^@(media|supports|container|layer|document)/i.test(prelude)) {
      out += `${prelude}{${scopeRules(body, scope)}}`;
    } else if (prelude.startsWith('@')) {
      // @font-face, @keyframes, @property, @page: global by nature, kept as they are.
      out += `${prelude}{${body}}`;
    } else if (prelude) {
      const raw = splitTopLevel(prelude, ',').map(x => x.trim()).filter(Boolean);
      const page = raw.filter(isPageLevel).map(x => scopeSelector(x, scope));
      const rest = raw.filter(x => !isPageLevel(x)).map(x => scopeSelector(x, scope));
      const bare = page.length ? stripBackground(body) : body;
      if (page.length && bare.trim()) out += `${page.join(',')}{${bare}}`;
      if (rest.length) out += `${rest.join(',')}{${body}}`;
    }
    i = close + 1;
  }
  return out;
}

export function scopeCss(css, scope, base) {
  const clean = String(css || '').replace(/\/\*[\s\S]*?\*\//g, '');
  return scopeRules(absolutize(clean, base), scope);
}

// Source order on the site: core block styles first, theme.json global styles after them (the
// global stylesheet is printed later in the page), classic editor stylesheets last. The plugin
// returns global first; order it here so equal-specificity rules resolve as they do on the site.
const SHEET_RANK = { blocks: 0, fonts: 1, global: 2 };

export function orderSheets(sheets) {
  const rank = s => (s && s.id in SHEET_RANK ? SHEET_RANK[s.id] : 3);
  return sheets
    .map((s, i) => [s, i])
    .sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1])
    .map(x => x[0]);
}

/** All sheets from the plugin's /editor/styles, scoped and joined. */
export function buildThemeCss(styles, scope) {
  if (!styles || !Array.isArray(styles.sheets)) return '';
  return orderSheets(styles.sheets).map(s => scopeCss(s.css, scope, s.base)).join('\n');
}
