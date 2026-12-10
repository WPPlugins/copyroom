/**
 * Document import: turns an uploaded .md / .txt / .html / .docx file into clean editor HTML.
 * Markdown, text and HTML are read in the browser; .docx goes to the site (client.importDocx),
 * which reads word/document.xml with ZipArchive. Pure helpers, no React.
 */
import { cleanPastedHtml } from './editorUtils';
import { FREE } from './edition';

export const IMPORT_ACCEPT = FREE ? '.md,.markdown,.html,.htm,.txt' : '.md,.markdown,.html,.htm,.txt,.docx';

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function inline(src) {
  const codes = [];
  let s = String(src).replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
  s = esc(s);
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, text, url) => (/^(https?:|mailto:|\/|#)/i.test(url) ? `<a href="${url}">${text}</a>` : text));
  s = s.replace(/\*\*([^*]+)\*\*|__([^_]+)__/g, (m, a, b) => `<strong>${a || b}</strong>`);
  s = s.replace(/~~([^~]+)~~/g, '<s>$1</s>');
  s = s.replace(/\*([^*\s][^*]*)\*/g, '<em>$1</em>');
  s = s.replace(/(^|[^\w])_([^_\s][^_]*)_(?!\w)/g, '$1<em>$2</em>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${esc(codes[Number(i)])}</code>`);
}

const isTableSep = l => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l);
const cells = l => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim());

export function markdownToHtml(md) {
  const lines = String(md || '').replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    const fence = line.match(/^\s*```/);
    if (fence) {
      const buf = [];
      i++;
      while (i < lines.length && !/^\s*```/.test(lines[i])) buf.push(lines[i++]);
      i++;
      out.push(`<pre><code>${esc(buf.join('\n'))}</code></pre>`);
      continue;
    }
    const h = line.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/);
    if (h) { out.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`); i++; continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { out.push('<hr>'); i++; continue; }
    if (/^\s*>/.test(line)) {
      const buf = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) buf.push(lines[i++].replace(/^\s*>\s?/, ''));
      out.push(`<blockquote><p>${inline(buf.join(' '))}</p></blockquote>`);
      continue;
    }
    if (line.includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1])) {
      const head = cells(line);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) rows.push(cells(lines[i++]));
      out.push(`<table><thead><tr>${head.map(c => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`);
      continue;
    }
    const ul = /^\s*[-*+]\s+/;
    const ol = /^\s*\d+[.)]\s+/;
    if (ul.test(line) || ol.test(line)) {
      const ordered = ol.test(line);
      const re = ordered ? ol : ul;
      const items = [];
      while (i < lines.length && re.test(lines[i])) items.push(lines[i++].replace(re, ''));
      const task = !ordered && items.every(x => /^\[[ xX]\]\s/.test(x));
      if (task) {
        out.push(`<ul data-type="taskList">${items.map(x => `<li data-type="taskItem" data-checked="${/^\[[xX]\]/.test(x) ? 'true' : 'false'}"><p>${inline(x.replace(/^\[[ xX]\]\s/, ''))}</p></li>`).join('')}</ul>`);
      } else {
        const tag = ordered ? 'ol' : 'ul';
        out.push(`<${tag}>${items.map(x => `<li><p>${inline(x)}</p></li>`).join('')}</${tag}>`);
      }
      continue;
    }
    const buf = [];
    while (i < lines.length && lines[i].trim() && !/^\s*(#{1,6}\s|```|>|[-*+]\s|\d+[.)]\s)/.test(lines[i])) buf.push(lines[i++].trim());
    if (!buf.length) { buf.push(line.trim()); i++; }
    out.push(`<p>${inline(buf.join(' '))}</p>`);
  }
  return out.join('\n');
}

export function textToHtml(text) {
  return String(text || '').replace(/\r\n?/g, '\n').split(/\n{2,}/).map(p => p.trim()).filter(Boolean)
    .map(p => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('\n');
}

function firstHeading(html) {
  const m = String(html).match(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/i);
  return m ? m[1].replace(/<[^>]+>/g, '').trim() : '';
}

const baseName = name => String(name || '').replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim();

function readText(file) {
  if (typeof file.text === 'function') return file.text();
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || ''));
    r.onerror = () => reject(new Error('read_failed'));
    r.readAsText(file);
  });
}

// Word (.docx) import is a Pro plugin feature. The free build removes the marked lines, so it has no code for it (see stripPro in build/build.mjs).
const importDocxFile = null;

/** Returns { html, title }. Throws Error('unsupported_type') for other file types. */
export async function parseDocumentFile(file, client) {
  const name = String((file && file.name) || '');
  const ext = (name.match(/\.([a-z0-9]+)$/i) || [])[1];
  const kind = String(ext || '').toLowerCase();
  let html;
  let title = '';
  if (kind === 'md' || kind === 'markdown') {
    html = markdownToHtml(await readText(file));
  } else if (kind === 'html' || kind === 'htm') {
    const raw = await readText(file);
    const t = raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    title = t ? t[1].trim() : '';
    const body = raw.match(/<body[^>]*>([\s\S]*)<\/body>/i);
    html = cleanPastedHtml(body ? body[1] : raw);
  } else if (kind === 'txt') {
    html = textToHtml(await readText(file));
  } else if (kind === 'docx') {
    if (!importDocxFile) throw new Error('docx_pro'); // Word import is a Pro plugin feature: the free build has no code for it
    const res = await importDocxFile(client, file);
    html = (res && res.html) || '';
    title = (res && res.title) || '';
  } else {
    throw new Error('unsupported_type');
  }
  return { html, title: title || firstHeading(html) || baseName(name) };
}
