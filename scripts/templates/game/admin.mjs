// How the admin panel shows the settings of module.mjs. Without this file they still appear, only plainer.
export default {
  description: { en: 'One sentence about this window.', de: 'Ein Satz über dieses Fenster.' },
  sections: [{
    title: { en: 'Settings', de: 'Einstellungen' },
    fields: {
      speed: { widget: 'slider', label: { en: 'Speed', de: 'Tempo' }, help: { en: '1 is slow, 10 is fast.', de: '1 ist langsam, 10 ist schnell.' } },
    },
  }],
  // Files to upload into configs/__NAME__/files, load() finds them with ctx.listFiles('files'):
  // files: [{ folder: 'files', title: { en: 'Files', de: 'Dateien' }, accept: ['.jpg', '.png'] }],
};
