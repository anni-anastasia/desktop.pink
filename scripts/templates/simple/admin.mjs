// How the admin panel shows the settings of module.mjs. Without this file they still appear, only plainer.
export default {
  description: { en: 'One sentence about this window.', de: 'Ein Satz über dieses Fenster.' },
  sections: [{
    title: { en: 'Settings', de: 'Einstellungen' },
    fields: {
      intro: { widget: 'textarea', label: { en: 'Introduction', de: 'Einleitung' }, help: { en: 'Shown above the list.', de: 'Steht über der Liste.' } },
    },
  }],
  // Files to upload into configs/__NAME__/files, load() finds them with ctx.listFiles('files'):
  // files: [{ folder: 'files', title: { en: 'Files', de: 'Dateien' }, accept: ['.jpg', '.png'] }],
};
