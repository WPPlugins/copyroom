/**
 * WordPress block grammar: parse and serialize the comment-delimited markup stored in post_content.
 *
 * parseBlocks() follows WordPress's own parser (WP_Block_Parser): it returns a tree of
 *   { blockName, attrs, innerBlocks, innerHTML, innerContent, start, end }
 * where innerContent holds HTML strings and null markers where inner blocks sit, and start/end are
 * source offsets so an untouched block can be written back byte for byte. Text between top-level
 * blocks becomes a freeform block (blockName null).
 *
 * serializeAttributes() matches WordPress's escaping exactly (serialize_block_attributes in PHP and
 * serializeAttributes in @wordpress/blocks), so attributes never break out of the HTML comment.
 */

// One regex for openers, closers and void blocks: <!-- wp:ns/name {attrs} /-->, <!-- /wp:name -->
const TOKEN = /<!--\s+(\/)?wp:([a-z][a-z0-9_-]*\/)?([a-z][a-z0-9_-]*)\s+(\{[\s\S]*?\}\s+)?(\/)?-->/g;

function nextToken(doc, offset) {
  TOKEN.lastIndex = offset;
  const m = TOKEN.exec(doc);
  if (!m) return null;
  let attrs = {};
  if (m[4]) {
    try {
      attrs = JSON.parse(m[4].trim());
    } catch {
      attrs = null;
    }
  }
  return {
    type: m[1] ? 'closer' : m[5] ? 'void' : 'opener',
    name: (m[2] || 'core/') + m[3],
    attrs,
    start: m.index,
    length: m[0].length,
  };
}

function freeform(html, start, end) {
  return { blockName: null, attrs: {}, innerBlocks: [], innerHTML: html, innerContent: [html], start, end };
}

function newBlock(name, attrs, start) {
  return { blockName: name, attrs: attrs || {}, innerBlocks: [], innerHTML: '', innerContent: [], start, end: start };
}

function addText(block, text) {
  if (!text) return;
  block.innerHTML += text;
  const last = block.innerContent.length - 1;
  if (last >= 0 && typeof block.innerContent[last] === 'string') block.innerContent[last] += text;
  else block.innerContent.push(text);
}

/**
 * Parse post_content into a block tree.
 * Blocks with invalid attribute JSON, or a closer that does not match, are reported in `errors`;
 * callers treat any block with errors as opaque.
 */
export function parseBlocks(doc) {
  const out = [];
  const stack = [];
  const errors = [];
  let offset = 0;
  const pushTop = (text, start) => {
    if (text) out.push(freeform(text, start, start + text.length));
  };

  for (;;) {
    const tok = nextToken(doc, offset);
    if (!tok) {
      const rest = doc.slice(offset);
      if (stack.length) {
        // Unclosed blocks: WordPress closes them at the end of the document.
        errors.push({ type: 'unclosed', name: stack[stack.length - 1].blockName });
        addText(stack[stack.length - 1], rest);
        while (stack.length) {
          const b = stack.pop();
          b.end = doc.length;
          if (stack.length) {
            stack[stack.length - 1].innerBlocks.push(b);
            stack[stack.length - 1].innerContent.push(null);
          } else out.push(b);
        }
      } else pushTop(rest, offset);
      break;
    }
    const before = doc.slice(offset, tok.start);
    if (tok.attrs === null) errors.push({ type: 'bad_attrs', name: tok.name, at: tok.start });

    if (tok.type === 'void' || tok.type === 'opener') {
      const b = newBlock(tok.name, tok.attrs, tok.start);
      if (stack.length) addText(stack[stack.length - 1], before);
      else pushTop(before, offset);
      if (tok.type === 'void') {
        b.end = tok.start + tok.length;
        if (stack.length) {
          stack[stack.length - 1].innerBlocks.push(b);
          stack[stack.length - 1].innerContent.push(null);
        } else out.push(b);
      } else stack.push(b);
    } else {
      // closer
      if (!stack.length) {
        errors.push({ type: 'stray_closer', name: tok.name, at: tok.start });
        pushTop(before + doc.slice(tok.start, tok.start + tok.length), offset);
      } else {
        const b = stack.pop();
        if (b.blockName !== tok.name) errors.push({ type: 'mismatched_closer', name: b.blockName, closer: tok.name, at: tok.start });
        addText(b, before);
        b.end = tok.start + tok.length;
        if (stack.length) {
          stack[stack.length - 1].innerBlocks.push(b);
          stack[stack.length - 1].innerContent.push(null);
        } else out.push(b);
      }
    }
    offset = tok.start + tok.length;
  }
  return { blocks: out, errors };
}

/** Same escaping as WordPress: the JSON can never contain "--", "<", ">", "&" or an escaped quote. */
export function serializeAttributes(attrs) {
  return JSON.stringify(attrs)
    .replace(/--/g, '\\u002d\\u002d')
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\\"/g, '\\u0022');
}

function nameForComment(name) {
  return name.startsWith('core/') ? name.slice(5) : name;
}

/** Wrap saved HTML in block comments the way the block editor does (newline inside the delimiters). */
export function wrapBlock(name, attrs, html) {
  const n = nameForComment(name);
  const a = attrs && Object.keys(attrs).length ? `${serializeAttributes(attrs)} ` : '';
  if (!html) return `<!-- wp:${n} ${a}/-->`;
  return `<!-- wp:${n} ${a}-->\n${html}\n<!-- /wp:${n} -->`;
}

/** Re-serialize a parsed tree node unchanged (WordPress serialize_block). Used for opaque blocks. */
export function serializeParsed(block) {
  if (block.blockName === null) return block.innerHTML;
  let i = 0;
  const content = block.innerContent.map(c => (typeof c === 'string' ? c : serializeParsed(block.innerBlocks[i++]))).join('');
  const n = nameForComment(block.blockName);
  const a = block.attrs && Object.keys(block.attrs).length ? `${serializeAttributes(block.attrs)} ` : '';
  if (!content) return `<!-- wp:${n} ${a}/-->`;
  return `<!-- wp:${n} ${a}-->${content}<!-- /wp:${n} -->`;
}
