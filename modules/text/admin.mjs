// How the panel shows this module, see MODULES.md.
export default {
  description: { en: 'A window with a text.', de: 'Ein Fenster mit einem Text.' },
  texts: [{ file: 'content.md', title: 'Text' }],
  files: [{
    folder: '', // next to content.md
    title: { en: 'Pictures and downloads', de: 'Bilder und Downloads' },
    help: { en: 'For this text, for example ![My cat](cat.jpg) or [Download](file.pdf).', de: 'Für diesen Text, zum Beispiel ![Meine Katze](katze.jpg) oder [Download](datei.pdf).' },
    view: 'grid',
  }],
};
