// Posts from configs/<name>/posts. Every post is a sub-window with its own address.
import { rss } from './rss.mjs';

const KEYS = ['title', 'date', 'tags', 'description', 'cover', 'draft'];

export default {
  icon: '✎',
  window: { title: 'C:\\BLOG', width: 580, height: 400, x: 200, y: 90 },
  subWindow: { width: 700, height: 560, x: 260, y: 40 },
  strings: {
    en: { label: 'Blog', empty: 'This folder is empty.', file: 'file', files: 'files' },
    de: { label: 'Blog', empty: 'Dieser Ordner ist leer.', file: 'Datei', files: 'Dateien' },
  },

  async load(ctx) {
    const { problems, warnings, date: badDate, list, unknownKey } = ctx.checkDocs;
    const { esc, link, list: ul } = ctx.markup;
    const posts = [];
    for (const { slug, label, meta, folder, body, title } of await ctx.readDocs('posts')) {
      for (const k of Object.keys(meta)) if (!KEYS.includes(k)) warnings.push(unknownKey(label, k));
      const date = String(meta.date ?? '');
      if (!ctx.validDate(date)) problems.push(badDate(label));
      if (meta.tags != null && !Array.isArray(meta.tags)) problems.push(list(`${label}: tags`));
      const html = ctx.markdown(body, folder ? slug : '', label);
      if (folder) await ctx.publishFolder(folder, slug);
      posts.push({
        slug, title, date, html,
        tags: Array.isArray(meta.tags) ? meta.tags.map(String) : [],
        description: meta.description ? String(meta.description) : ctx.shorten(ctx.plainText(html)),
        image: meta.cover ? ctx.resolveLink(String(meta.cover), folder ? slug : '') : null,
      });
    }
    posts.sort((a, b) => b.date.localeCompare(a.date) || a.slug.localeCompare(b.slug));

    // The main blog keeps the short address of its feed.
    const feed = problems.length ? '' : ctx.write(ctx.id === 'blog' ? '/rss.xml' : 'rss.xml', rss(ctx, posts));
    return {
      data: { feed, posts: posts.map(({ html, image, ...p }) => p) },
      fallback: ul(posts.map((p) => `${esc(p.date)} ${link(ctx.url(p.slug), p.title)}`)),
      head: [['link', { rel: 'alternate', type: 'application/rss+xml', title: ctx.site.title, href: feed }]],
      routes: posts.map(({ slug, title, date, tags, html, description, image }) => ({
        path: slug, title, windowTitle: `${slug}.md`, description, image, type: 'article',
        fallback: `<article><h1>${esc(title)}</h1><p>${esc(date)}</p>${html}</article>`,
        data: { date, tags, html },
      })),
    };
  },
};
