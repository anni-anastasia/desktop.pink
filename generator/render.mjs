// Turns the loaded content into HTML pages, RSS and sitemap.
import { esc, link, list as items } from './markup.mjs';

const absolute = (url, site) => new URL(url, site.url).href;

// Tags of modules: [['link', { rel: 'me', href: '…' }]]
const tag = ([name, attrs]) => `<${name}${Object.entries(attrs).map(([k, v]) => ` ${k}="${esc(v)}"`).join('')}>`;

function page(shell, { site, theme, extra, themeVersion, faviconPath, title, description, route, image, type = 'website', page: current, notFound, fallback }) {
  const { base } = site;
  const url = site.url + route;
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
    image ? `<meta property="og:image" content="${esc(absolute(image, site))}">` : '',
    ...extra,
  ].filter(Boolean).join('\n');
  const data = JSON.stringify({ site, page: current, notFound })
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
  const { site, apps, theme } = content;
  const { base, strings } = site;
  const extra = apps.flatMap((a) => a.head).map(tag);
  const make = (o) => page(shell, {
    site, theme, themeVersion, faviconPath, description: site.description, ...o, extra: [...extra, ...(o.extra ?? [])],
  });
  const files = [];

  const fallback = (a) => `<h1>${esc(a.label)}</h1>${a.fallback || `<p>${esc(a.description)}</p>`}`;
  const nav = items(apps.filter((a) => !a.hidden).map((a) => link(a.url ?? `${base}/${a.id}`, a.label)));
  const windows = apps.filter((a) => !a.url);

  const first = apps.find((a) => a.id === site.startWindows[0]);
  files.push(['index.html', make({
    title: site.title, route: '/', fallback: `${nav}${first ? fallback(first) : ''}`, extra: apps.flatMap((a) => a.homeHead).map(tag),
  })]);
  for (const a of windows) {
    files.push([`${a.id}/index.html`, make({
      title: `${a.label} – ${site.title}`, route: `/${a.id}`, description: a.description || site.description, fallback: nav + fallback(a),
    })]);
    for (const r of a.routes) {
      files.push([`${a.id}/${r.path}/data.json`, JSON.stringify(r.data ?? null)]);
      files.push([`${a.id}/${r.path}/index.html`, make({
        title: `${r.title} – ${site.title}`, route: `/${a.id}/${r.path}`, description: r.description || site.description,
        image: r.image, type: r.type, page: { id: `${a.id}/${r.path}`, data: r.data ?? null },
        fallback: `${r.fallback ?? `<h1>${esc(r.title)}</h1>`}<p>${link(`${base}/${a.id}`, a.label)}</p>`,
      })]);
    }
  }
  files.push(['404.html', make({
    title: `404 – ${site.title}`, route: '/404', notFound: true,
    fallback: `<h1>${esc(strings.not_found)}</h1><p>${link(`${base}/`, strings.back)}</p>`,
  })]);

  const routes = ['/', ...windows.filter((a) => !a.hidden).flatMap((a) => [`/${a.id}`, ...a.routes.map((r) => `/${a.id}/${r.path}`)])];
  files.push(['sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${routes.map((r) => `  <url><loc>${esc(site.url + r)}</loc></url>`).join('\n')}
</urlset>
`]);
  files.push(['robots.txt', `User-agent: *\nAllow: /\nSitemap: ${site.url}/sitemap.xml\n`]);
  return files;
}
