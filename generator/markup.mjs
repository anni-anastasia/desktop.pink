// Small helpers for safe HTML.
export const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const link = (href, text) => `<a href="${esc(href)}">${esc(text)}</a>`;
export const list = (list) => `<ul>${list.map((i) => `<li>${i}</li>`).join('')}</ul>`;
