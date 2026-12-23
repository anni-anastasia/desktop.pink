export function rss(ctx, posts) {
  const { site, markup: { esc } } = ctx;
  const origin = new URL(site.url).origin;
  const abs = (html) => html.replace(/(src|href)="\/(?!\/)/g, (_, a) => `${a}="${origin}/`);
  const cdata = (s) => `<![CDATA[${s.replace(/]]>/g, ']]]]><![CDATA[>')}]]>`;
  const entries = posts.map((p) => `  <item>
    <title>${esc(p.title)}</title>
    <link>${esc(`${site.url}/${ctx.id}/${p.slug}`)}</link>
    <guid>${esc(`${site.url}/${ctx.id}/${p.slug}`)}</guid>
    <pubDate>${new Date(`${p.date}T12:00:00Z`).toUTCString()}</pubDate>
${p.tags.map((tag) => `    <category>${esc(tag)}</category>\n`).join('')}    <description>${esc(p.description)}</description>
    <content:encoded>${cdata(abs(p.html))}</content:encoded>
  </item>`);
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/">
<channel>
  <title>${esc(site.title)}</title>
  <link>${esc(site.url)}/</link>
  <description>${esc(site.description || site.title)}</description>
  <language>${esc(ctx.lang)}</language>
${entries.join('\n')}
</channel>
</rss>
`;
}
