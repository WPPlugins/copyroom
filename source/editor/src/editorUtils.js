/**
 * Small editor helpers kept out of the React components so they can be unit tested:
 * paste cleanup, find/replace, local draft storage and WordPress date handling.
 */

/**
 * Word writes a list as plain paragraphs (class MsoListParagraph, style "mso-list:l0 level2 lfo1") that start with a marker span
 * (mso-list:Ignore). Turn each run of them into real <ul>/<ol> lists, nested by "levelN", and drop the marker text.
 */
function wordListsToLists(root) {
  const isItem = el => el.nodeType === 1 && el.tagName === 'P' && (/mso-list\s*:\s*l\d+/i.test(el.getAttribute('style') || '') || /^MsoListParagraph/i.test(el.className || ''));
  const parents = new Set([...root.querySelectorAll('p')].filter(isItem).map(el => el.parentNode));
  parents.forEach(parent => {
    const kids = [...parent.childNodes];
    for (let i = 0; i < kids.length;) {
      if (!isItem(kids[i])) { i++; continue; }
      const run = [];
      while (i < kids.length && (isItem(kids[i]) || (kids[i].nodeType === 3 && !kids[i].textContent.trim()))) { if (isItem(kids[i])) run.push(kids[i]); i++; }
      const frag = document.createDocumentFragment();
      const stack = [];
      run.forEach(par => {
        const level = parseInt(((par.getAttribute('style') || '').match(/level(\d+)/i) || [0, 1])[1], 10) || 1;
        const marker = par.querySelector('span[style*="mso-list:Ignore"], span[style*="mso-list: Ignore"]');
        const mark = marker ? marker.textContent.replace(/\u00a0/g, ' ').trim() : '';
        const ordered = /^\(?(\d+|[a-z]|[ivxlcdm]+)[.)]$/i.test(mark);
        if (marker) marker.remove();
        while (stack.length && stack[stack.length - 1].level > level) stack.pop();
        let cur = stack[stack.length - 1];
        if (!cur || cur.level < level || cur.ordered !== ordered) {
          if (cur && cur.level === level) stack.pop();
          const list = document.createElement(ordered ? 'ol' : 'ul');
          const outer = stack[stack.length - 1];
          if (outer && outer.list.lastElementChild) outer.list.lastElementChild.appendChild(list); else frag.appendChild(list);
          cur = { level, ordered, list };
          stack.push(cur);
        }
        const li = document.createElement('li');
        li.innerHTML = par.innerHTML.replace(/^(\s|&nbsp;)+/, '');
        cur.list.appendChild(li);
      });
      parent.insertBefore(frag, run[0]);
      run.forEach(el => el.remove());
    }
  });
}

/**
 * Strip what Word and Google Docs add to copied HTML. The schema drops anything it has no node or
 * mark for; this removes the noise that would otherwise survive as styles or empty spans.
 */
export function cleanPastedHtml(html) {
  const t = document.createElement('template');
  t.innerHTML = String(html || '')
    .replace(/<!--\[if[\s\S]*?<!\[endif\]-->/gi, '')
    .replace(/<\/?o:p[^>]*>/gi, '')
    .replace(/<\/?(?:w|m|v):[^>]*>/gi, '');
  t.content.querySelectorAll('style,meta,link,script,title,xml').forEach(n => n.remove());
  wordListsToLists(t.content);
  // Google Docs wraps everything in <b style="font-weight:normal" id="docs-internal-guid-...">.
  t.content.querySelectorAll('b[id^="docs-internal-guid"]').forEach(b => b.replaceWith(...b.childNodes));
  t.content.querySelectorAll('*').forEach(el => {
    const style = el.getAttribute('style') || '';
    // Keep bold/italic/underline that Docs expresses as styles on spans.
    if (el.tagName === 'SPAN') {
      const wrap = [];
      if (/font-weight\s*:\s*(bold|[6-9]00)/i.test(style)) wrap.push('strong');
      if (/font-style\s*:\s*italic/i.test(style)) wrap.push('em');
      if (/text-decoration[^;]*underline/i.test(style)) wrap.push('u');
      if (/text-decoration[^;]*line-through/i.test(style)) wrap.push('s');
      let inner = [...el.childNodes];
      for (const tag of wrap) {
        const w = document.createElement(tag);
        w.append(...inner);
        inner = [w];
      }
      el.replaceWith(...inner);
      return;
    }
    for (const a of [...el.attributes]) {
      if (!['href', 'src', 'alt', 'colspan', 'rowspan'].includes(a.name)) el.removeAttribute(a.name);
    }
  });
  return t.innerHTML;
}

/**
 * Insert a block the way the block editor does: an empty paragraph at the cursor is replaced;
 * otherwise the block goes after the current block (never splitting text), climbing out of
 * containers that cannot hold it (table cells, buttons, list items).
 */
export function insertBlock(editor, content) {
  const { state } = editor;
  const { selection } = state;
  const node = state.schema.nodeFromJSON(content);
  const $from = selection.$from;
  // Focus synchronously: Tiptap's focus command focuses on the next animation frame, which can
  // steal the cursor from a settings field the user moved to in the meantime.
  editor.view.focus();
  const parent = $from.parent;
  if (!selection.node && parent.type.name === 'paragraph' && parent.content.size === 0 && $from.depth >= 1) {
    const d = $from.depth;
    const container = $from.node(d - 1);
    const idx = $from.index(d - 1);
    if (container.canReplaceWith(idx, idx + 1, node.type)) {
      return editor.chain().insertContentAt({ from: $from.before(d), to: $from.after(d) }, content).run();
    }
  }
  const top = selection.node ? $from.depth + 1 : $from.depth;
  for (let d = top; d >= 1; d--) {
    const selected = d === $from.depth + 1;
    const container = $from.node(d - 1);
    const index = (selected ? $from.index($from.depth) : $from.index(d - 1)) + 1;
    if (container.canReplaceWith(index, index, node.type)) {
      return editor.chain().insertContentAt(selected ? selection.to : $from.after(d), content).run();
    }
  }
  return editor.chain().insertContent(content).run();
}

/**
 * Core-table-shaped empty table: a header row (when `header`) and `bodyRows` body rows.
 * A one-row table has no header row: core/table needs a body.
 */
export function emptyTable(cols = 3, bodyRows = 2, header = true) {
  const cell = type => ({ type, content: [{ type: 'paragraph' }] });
  const row = type => ({ type: 'tableRow', content: Array.from({ length: cols }, () => cell(type)) });
  const body = Array.from({ length: bodyRows }, () => row('tableCell'));
  return { type: 'table', attrs: { attributes: {} }, content: header ? [row('tableHeader'), ...body] : body };
}

export function emptyColumns(count) {
  return {
    type: 'wpColumns',
    attrs: { attributes: {} },
    content: Array.from({ length: count }, () => ({ type: 'wpColumn', attrs: { attributes: {} }, content: [{ type: 'paragraph' }] })),
  };
}

/** Every match of `term` in the editor document, as { from, to } positions. */
export function findMatches(doc, term, { caseSensitive = false } = {}) {
  if (!term) return [];
  const needle = caseSensitive ? term : term.toLowerCase();
  const out = [];
  doc.descendants((node, pos) => {
    if (!node.isText) return true;
    const text = caseSensitive ? node.text : node.text.toLowerCase();
    let i = text.indexOf(needle);
    while (i !== -1) {
      out.push({ from: pos + i, to: pos + i + needle.length });
      i = text.indexOf(needle, i + needle.length);
    }
    return false;
  });
  return out;
}

/** Replace every match in one transaction (last first, so earlier positions stay valid). */
export function replaceAll(editor, term, replacement, opts) {
  const matches = findMatches(editor.state.doc, term, opts);
  if (!matches.length) return 0;
  const { tr } = editor.state;
  for (const m of [...matches].reverse()) {
    if (replacement) tr.insertText(replacement, m.from, m.to);
    else tr.delete(m.from, m.to);
  }
  editor.view.dispatch(tr);
  return matches.length;
}

// ---------------------------------------------------------------- local drafts

// The editor always runs inside one WordPress site, so every key carries the fixed scope "local" (the same text earlier versions
// wrote as the site id: drafts typed before an update are still found).
const PREFIX = 'pax_editor_draft:local:';

export function draftKey(postId, type) {
  return `${PREFIX}${postId || `new-${type}`}`;
}

export function readDraft(key) {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function writeDraft(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify({ ...value, saved_at: Date.now() }));
    return true;
  } catch {
    return false;
  }
}

export function clearDraft(key) {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Storage unavailable: nothing to clear.
  }
}

// ---------------------------------------------------------------- dates

/** WordPress GMT "YYYY-MM-DD HH:MM:SS" -> Date. */
export function fromWpGmt(s) {
  if (!s || s.startsWith('0000')) return null;
  const d = new Date(`${s.replace(' ', 'T')}Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Date -> WordPress GMT "YYYY-MM-DD HH:MM:SS". */
export function toWpGmt(d) {
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

/** Value for <input type="datetime-local"> in the browser's own timezone. */
export function toLocalInput(d) {
  if (!d) return '';
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Escape plain text for a rich text attribute (captions). */
export function textToRich(text) {
  return String(text || '').replace(/&/g, '&amp;').replace(/</g, '&lt;');
}

/** Plain text of rich text HTML. */
export function richToText(html) {
  const t = document.createElement('template');
  t.innerHTML = html || '';
  return t.content.textContent || '';
}

// ---------------------------------------------------------------- video embeds

const PROVIDERS = [
  { slug: 'youtube', re: /^https?:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{6,20})/i, player: id => `https://www.youtube-nocookie.com/embed/${id}` },
  { slug: 'vimeo', re: /^https?:\/\/(?:www\.|player\.)?vimeo\.com\/(?:video\/)?(\d{3,15})/i, player: id => `https://player.vimeo.com/video/${id}` },
];

/** core/embed attributes for a YouTube or Vimeo link, or null for anything else. */
export function embedFromUrl(url) {
  const u = String(url || '').trim();
  const p = PROVIDERS.find(x => x.re.test(u));
  if (!p) return null;
  return { url: u, type: 'video', providerNameSlug: p.slug, responsive: true, className: 'wp-embed-aspect-16-9 wp-has-aspect-ratio' };
}

/** Player URL used only for the preview inside the editor. */
export function embedPreviewUrl(attrs) {
  const p = PROVIDERS.find(x => x.slug === (attrs && attrs.providerNameSlug));
  const m = p && p.re.exec((attrs && attrs.url) || '');
  return m ? p.player(m[1]) : null;
}
