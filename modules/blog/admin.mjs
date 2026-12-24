// How the panel shows this module, see MODULES.md.
export default {
  description: { en: 'Your posts, newest first. Each one has its own address.', de: 'Deine Beiträge, der neueste zuerst. Jeder hat eine eigene Adresse.' },
  documents: [{
    folder: 'posts',
    title: { en: 'Posts', de: 'Beiträge' },
    header: {
      title: { type: 'text', required: true, label: { en: 'Title', de: 'Titel' } },
      date: { type: 'date', required: true, label: { en: 'Date', de: 'Datum' }, help: { en: 'Only for the order. A date in the future is published right away.', de: 'Nur für die Reihenfolge. Auch ein Datum in der Zukunft erscheint sofort.' } },
      draft: { type: 'bool', label: { en: 'Draft', de: 'Entwurf' }, help: { en: 'Drafts are not on the website.', de: 'Entwürfe sind nicht auf der Website.' } },
      tags: { type: 'list', of: { type: 'text' }, label: { en: 'Tags', de: 'Schlagwörter' } },
      description: { type: 'text', widget: 'textarea', label: { en: 'Summary', de: 'Zusammenfassung' }, help: { en: 'For search engines and previews. Empty: the start of the post.', de: 'Für Suchmaschinen und Vorschauen. Leer: der Anfang des Beitrags.' } },
      cover: { type: 'text', label: { en: 'Preview picture', de: 'Vorschaubild' }, help: { en: 'Name of a picture next to the post, for example photo.jpg. Shown when somebody shares the link.', de: 'Name eines Bildes neben dem Beitrag, zum Beispiel foto.jpg. Erscheint, wenn jemand den Link teilt.' } },
    },
  }],
};
