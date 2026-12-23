export default {
  icon: '▤',
  window: { width: 510, height: 370, x: 470, y: 160 },
  strings: {
    en: { label: 'Projects', empty: 'No projects yet.' },
    de: { label: 'Projekte', empty: 'Noch keine Projekte.' },
  },
  settings: {
    items: {
      type: 'list',
      of: {
        type: 'map',
        fields: {
          name: { type: 'text', required: true },
          url: { type: 'link' },
          description: { type: 'text', default: '' },
          tags: { type: 'list', of: { type: 'text' } },
          icon: { type: 'icon' },
        },
      },
    },
  },
  load: ({ settings, markup }) => ({
    fallback: markup.list(settings.items.map((p) =>
      [p.url ? markup.link(p.url, p.name) : markup.esc(p.name), markup.esc(p.description)].filter(Boolean).join(' – '))),
  }),
};
