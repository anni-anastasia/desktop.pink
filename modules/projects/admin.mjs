// How the panel shows this module, see MODULES.md.
export default {
  description: { en: 'A list of things you have made.', de: 'Eine Liste mit Dingen, die du gemacht hast.' },
  sections: [{
    title: { en: 'Projects', de: 'Projekte' },
    fields: {
      items: { label: { en: 'Your projects', de: 'Deine Projekte' }, help: { en: 'Shown in this order.', de: 'Erscheinen in dieser Reihenfolge.' } },
      'items.*.name': { label: 'Name' },
      'items.*.url': { label: 'Link' },
      'items.*.description': { widget: 'textarea', label: { en: 'Description', de: 'Beschreibung' }, placeholder: { en: 'One sentence about what it does', de: 'Ein Satz, was es kann' } },
      'items.*.tags': { label: { en: 'Tags', de: 'Schlagwörter' } },
      'items.*.icon': { label: 'Icon' },
    },
  }],
};
