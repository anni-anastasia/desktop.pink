// Markdown to clean HTML. Scripts, event handlers and unsafe links are removed.
import { Marked } from 'marked';
import sanitizeHtml from 'sanitize-html';

// Relative paths point to the folder of the document, "/x" to the website root.
export function resolvePath(src, dir, base = '') {
  if (!src || /^([a-z][a-z0-9+.-]*:|\/\/|#)/i.test(src)) return src;
  if (src.startsWith('/')) return base + src;
  return `${dir}/${src.replace(/^\.\//, '')}`;
}

// For example a few thousand quotes inside of each other.
export class MarkdownError extends Error {}

function parse(md) {
  try {
    return new Marked({ gfm: true }).parse(md);
  } catch (e) {
    throw new MarkdownError('This Markdown text cannot be converted', { cause: e });
  }
}

export function renderMarkdown(md, dir = '', base = '') {
  const media = (extra) => (tagName, a) => ({ tagName, attribs: { ...a, src: resolvePath(a.src, dir, base) ?? '', ...extra } });
  return sanitizeHtml(parse(md), {
    allowedTags: [...sanitizeHtml.defaults.allowedTags, 'img', 'del', 'ins', 'details', 'summary', 'input', 'video', 'audio'],
    allowedAttributes: {
      a: ['href', 'title', 'target', 'rel'],
      img: ['src', 'alt', 'title', 'width', 'height', 'loading'],
      video: ['src', 'controls', 'width', 'height'],
      audio: ['src', 'controls'],
      input: ['type', 'checked', 'disabled'],
      code: ['class'],
      ol: ['start'],
      th: ['align'],
      td: ['align'],
    },
    allowedSchemes: ['http', 'https', 'mailto'],
    transformTags: {
      a: (tagName, a) => {
        const href = resolvePath(a.href, dir, base);
        const external = /^(https?:)?\/\//i.test(href ?? '');
        return { tagName, attribs: { ...a, ...(href ? { href } : {}), ...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {}) } };
      },
      img: media({ loading: 'lazy' }),
      video: media({ controls: '' }),
      audio: media({ controls: '' }),
      input: (tagName, a) => ({ tagName, attribs: { ...a, type: 'checkbox', disabled: '' } }),
    },
  });
}

export const plainText = (html) =>
  sanitizeHtml(html, { allowedTags: [], allowedAttributes: {} })
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
