// How the panel shows this module, see MODULES.md.
export default ({ settings }) => ({
  description: { en: 'Your pictures, with a slideshow.', de: 'Deine Bilder, mit Diashow.' },
  sections: [
    {
      title: { en: 'Slideshow', de: 'Diashow' },
      fields: { slideshow_seconds: { widget: 'slider', unit: 's', label: { en: 'Time for each picture', de: 'Zeit pro Bild' } } },
    },
    {
      title: { en: 'Quality', de: 'Qualität' },
      help: { en: 'Visitors get smaller copies without camera data and location.', de: 'Besucher bekommen kleinere Kopien ohne Kameradaten und Aufnahmeort.' },
      fields: {
        size: { step: 10, unit: 'px', label: { en: 'Longest edge', de: 'Längste Seite' } },
        quality: { widget: 'slider', label: { en: 'Picture quality', de: 'Bildqualität' }, help: { en: 'More looks better, but loads slower.', de: 'Mehr sieht besser aus, lädt aber langsamer.' } },
        originals: {
          label: { en: 'Offer the originals as a download', de: 'Originale zum Herunterladen anbieten' },
          help: settings.originals
            ? { en: 'Careful: originals of a phone or camera can contain the place where they were taken, for example your home.', de: 'Vorsicht: Originale von Handy oder Kamera können den Aufnahmeort enthalten, zum Beispiel dein Zuhause.' }
            : { en: 'Originals can contain the place where they were taken.', de: 'Originale können den Aufnahmeort enthalten.' },
        },
      },
    },
  ],
  files: [{
    folder: 'files',
    title: { en: 'Pictures', de: 'Bilder' },
    help: { en: 'Folders become folders in the gallery.', de: 'Ordner werden zu Ordnern in der Galerie.' },
    accept: ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif'],
    view: 'grid',
  }],
});
