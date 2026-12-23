// An icon that opens another website. It has no window, so there is no view.tsx.
export default {
  icon: '↗',
  strings: { en: { label: 'Link' }, de: { label: 'Link' } },
  settings: { url: { type: 'link', required: true } },
  load: (ctx) => ({ link: ctx.settings.url }),
};
