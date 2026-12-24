// How the panel shows this module, see MODULES.md.
export default {
  description: { en: 'A shelf with books that visitors read in the browser.', de: 'Ein Regal mit Büchern, die Besucher im Browser lesen.' },
  files: [{
    folder: 'files',
    title: { en: 'Books', de: 'Bücher' },
    help: {
      en: 'EPUB files without copy protection. Folders become folders on the shelf. The complete text is public, so only use books you are allowed to share.',
      de: 'EPUB-Dateien ohne Kopierschutz. Ordner werden zu Ordnern im Regal. Der ganze Text ist öffentlich, also nimm nur Bücher, die du weitergeben darfst.',
    },
    accept: ['.epub'],
  }],
};
