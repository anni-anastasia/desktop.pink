export default {
  icon: '✶',
  window: { title: 'LINKS.LNK', width: 400, height: 280, x: 230, y: 300 },
  strings: {
    en: { label: 'Links', empty: 'No links yet.' },
    de: { label: 'Links', empty: 'Noch keine Links.' },
  },
  settings: {
    items: {
      type: 'list',
      of: {
        type: 'map',
        fields: {
          name: { type: 'text', required: true },
          url: { type: 'link', required: true },
          label: { type: 'text' },
          icon: { type: 'icon' },
        },
      },
    },
  },
  load({ settings: { items }, markup }) {
    const short = (url) => url.replace(/^(https?:\/\/(www\.)?|mailto:|tel:)/, '').replace(/\/$/, '');
    return {
      data: items.map((s) => s.label ?? short(s.url)),
      fallback: markup.list(items.map((s) => markup.link(s.url, s.name))),
      // rel="me" lets Mastodon and others verify the link to this website.
      homeHead: items.filter((s) => s.url.startsWith('https:')).map((s) => ['link', { rel: 'me', href: s.url }]),
    };
  },
};
