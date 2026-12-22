// Turns the loaded content into HTML pages, RSS and sitemap.
export const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const link = (href, text) => `<a href="${esc(href)}">${esc(text)}</a>`;
const items = (list) => `<ul>${list.map((i) => `<li>${i}</li>`).join('')}</ul>`;
const absolute = (url, site) => new URL(url, site.url).href;

function page(shell, { site, theme, themeVersion, faviconPath, title, description, route, image, type = 'website', post, notFound, fallback }) {
  const { base } = site;
  const url = site.url + route;
  const hasBlog = site.apps.some((a) => a.id === 'blog');
  const head = [
    `<title>${esc(title)}</title>`,
    `<meta name="description" content="${esc(description)}">`,
    `<meta name="theme-color" content="${theme.desktop}">`,
    `<link rel="icon" href="${esc(base + faviconPath)}">`,
    `<link rel="stylesheet" href="${base}/theme.css?v=${themeVersion}">`,
    notFound ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${esc(url)}">`,
    `<meta property="og:type" content="${type}">`,
    `<meta property="og:site_name" content="${esc(site.title)}">`,
    `<meta property="og:title" content="${esc(title)}">`,
    `<meta property="og:description" content="${esc(description)}">`,
    `<meta property="og:url" content="${esc(url)}">`,
    // rel="me" lets Mastodon and others verify the link to this website.
    ...(route === '/' ? site.socials.filter((s) => s.url.startsWith('https:')).map((s) => `<link rel="me" href="${esc(s.url)}">`) : []),
    image ? `<meta property="og:image" content="${esc(absolute(image, site))}">` : '',
    hasBlog ? `<link rel="alternate" type="application/rss+xml" title="${esc(site.title)}" href="${base}/rss.xml">` : '',
  ].filter(Boolean).join('\n');
  const data = JSON.stringify({ site, post, notFound })
    .replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  // Replacements are functions, so that "$&" in a text is not treated as a pattern.
  return shell
    .replace(/<html lang="[^"]*"/, () => `<html lang="${esc(site.lang)}"`)
    .replace(/(src|href)="\.\//g, (_, attr) => `${attr}="${base}/`)
    .replace('<!--head-->', () => head)
    .replace('<!--boot-->', () => `<script type="application/json" id="boot">${data}</script>`)
    .replace('<!--fallback-->', () => `<noscript><main class="fallback">${fallback}</main></noscript>`);
}

// Returns [path, text] for every generated file.
export function renderSite({ shell, content, themeVersion, faviconPath }) {
  const { site, apps, posts, theme } = content;
  const { base, strings } = site;
  const make = (o) => page(shell, { site, theme, themeVersion, faviconPath, description: site.description, ...o });
  const files = [];

  const postList = items(site.posts.map((p) => `${esc(p.date)} ${link(`${base}/blog/${p.slug}`, p.title)}`));
  const body = {
    projects: () => items(site.projects.map((p) => [p.url ? link(p.url, p.name) : esc(p.name), esc(p.description)].filter(Boolean).join(' – '))),
    socials: () => items(site.socials.map((s) => link(s.url, s.name))),
    blog: () => postList,
  };
  const fallback = (a) => `<h1>${esc(a.label)}</h1>${a.html ?? body[a.kind]()}`;
  const nav = items(apps.map((a) => link(a.url ?? `${base}/${a.id}`, a.label)));

  const first = apps.find((a) => a.id === site.startWindows[0]);
  files.push(['index.html', make({ title: site.title, route: '/', fallback: `${nav}${first ? fallback(first) : ''}` })]);
  for (const a of apps.filter((x) => x.kind !== 'link')) {
    files.push([`${a.id}/index.html`, make({
      title: `${a.label} – ${site.title}`, route: `/${a.id}`, description: a.description || site.description, fallback: nav + fallback(a),
    })]);
  }
  for (const p of posts) {
    const post = { slug: p.slug, title: p.title, date: p.date, tags: p.tags, html: p.html };
    files.push([`blog/${p.slug}/post.json`, JSON.stringify(post)]);
    files.push([`blog/${p.slug}/index.html`, make({
      title: `${p.title} – ${site.title}`, route: `/blog/${p.slug}`, description: p.description, image: p.cover, type: 'article', post,
      fallback: `<article><h1>${esc(p.title)}</h1><p>${esc(p.date)}</p>${p.html}</article><p>${link(`${base}/blog`, strings.all_posts)}</p>`,
    })]);
  }
  files.push(['404.html', make({
    title: `404 – ${site.title}`, route: '/404', notFound: true,
    fallback: `<h1>${esc(strings.not_found)}</h1><p>${link(`${base}/`, strings.back)}</p>`,
  })]);

  const routes = ['/', ...apps.filter((a) => a.kind !== 'link').map((a) => `/${a.id}`), ...posts.map((p) => `/blog/${p.slug}`)];
  files.push(['sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${routes.map((r) => `  <url><loc>${esc(site.url + r)}</loc></url>`).join('\n')}
</urlset>
`]);
  files.push(['robots.txt', `User-agent: *\nAllow: /\nSitemap: ${site.url}/sitemap.xml\n`]);
  if (apps.some((a) => a.id === 'blog')) files.push(['rss.xml', rss(site, posts)]);
  return files;
}

function rss(site, posts) {
  const origin = new URL(site.url).origin;
  const abs = (html) => html.replace(/(src|href)="\/(?!\/)/g, (_, a) => `${a}="${origin}/`);
  const cdata = (s) => `<![CDATA[${s.replace(/]]>/g, ']]]]><![CDATA[>')}]]>`;
  const entries = posts.map((p) => `  <item>
    <title>${esc(p.title)}</title>
    <link>${esc(`${site.url}/blog/${p.slug}`)}</link>
    <guid>${esc(`${site.url}/blog/${p.slug}`)}</guid>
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
  <language>${esc(site.lang)}</language>
${entries.join('\n')}
</channel>
</rss>
`;
}
