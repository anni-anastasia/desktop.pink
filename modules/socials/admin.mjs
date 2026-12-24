// How the panel shows this module, see MODULES.md.
export default {
  description: { en: 'Where else to find you.', de: 'Wo man dich sonst noch findet.' },
  sections: [{
    title: 'Links',
    fields: {
      items: { label: { en: 'Your links', de: 'Deine Links' }, help: { en: 'Shown in this order.', de: 'Erscheinen in dieser Reihenfolge.' } },
      'items.*.name': { label: 'Name', placeholder: 'Mastodon' },
      'items.*.url': { label: { en: 'Address', de: 'Adresse' }, help: { en: 'Starts with https:// or mailto:', de: 'Beginnt mit https:// oder mailto:' } },
      'items.*.label': { label: { en: 'Shown text', de: 'Angezeigter Text' }, placeholder: '@you@mastodon.example', help: { en: 'Empty: the address.', de: 'Leer: die Adresse.' } },
      'items.*.icon': { label: 'Icon' },
    },
  }],
};
