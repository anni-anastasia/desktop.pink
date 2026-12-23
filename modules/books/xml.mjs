// A small tree for the XML files of an EPUB. Prefixes like "dc:" are removed from the names of tags.
import { Parser } from 'htmlparser2';

const VOID = /^(area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/i;
const local = (name) => name.slice(name.indexOf(':') + 1).toLowerCase();

// XHTML allows <a id="x"/>, but HTML parsers ignore the slash and would never close the tag.
export const closeTags = (html) =>
  html.replace(/<([a-z][\w:-]*)(\s[^<>]*)?\/>/gi, (all, name, attrs = '') => (VOID.test(name) ? all : `<${name}${attrs}></${name}>`));

export function parseTree(source, { html = false } = {}) {
  const root = { name: '', attrs: {}, children: [] };
  const stack = [root];
  const parser = new Parser({
    onopentag(name, attrs) {
      const node = { name: local(name), attrs, children: [] };
      stack.at(-1).children.push(node);
      stack.push(node);
    },
    ontext(text) { stack.at(-1).children.push(text); },
    onclosetag() { if (stack.length > 1) stack.pop(); },
  }, { xmlMode: !html, decodeEntities: true });
  parser.end(html ? closeTags(source) : source);
  return root;
}

// All tags with this name, at any depth.
export function all(node, name, found = []) {
  for (const c of node?.children ?? []) {
    if (typeof c === 'string') continue;
    if (c.name === name) found.push(c);
    all(c, name, found);
  }
  return found;
}
export const kids = (node, name) => (node?.children ?? []).filter((c) => c.name === name);

export const tidy = (text) => text.replace(/\s+/g, ' ').trim().slice(0, 300);
const raw = (node) => (typeof node === 'string' ? node : (node?.children ?? []).map(raw).join(''));
export const textOf = (node) => tidy(raw(node));
