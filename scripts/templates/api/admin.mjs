// How the admin panel shows the settings of module.mjs. Without this file they still appear, only plainer.
export default {
  description: { en: 'One sentence about this window.', de: 'Ein Satz über dieses Fenster.' },
  sections: [{
    title: { en: 'Settings', de: 'Einstellungen' },
    fields: {
      latitude: { label: { en: 'Latitude', de: 'Breitengrad' }, unit: '°', step: 0.01 },
      longitude: { label: { en: 'Longitude', de: 'Längengrad' }, unit: '°', step: 0.01 },
    },
  }],
  // Files to upload into configs/__NAME__/files, load() finds them with ctx.listFiles('files'):
  // files: [{ folder: 'files', title: { en: 'Files', de: 'Dateien' }, accept: ['.jpg', '.png'] }],
};
