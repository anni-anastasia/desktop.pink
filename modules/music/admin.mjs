// How the panel shows this module, see MODULES.md.
export default ({ settings: { background } }) => ({
  description: { en: 'A player for your music. Title, artist and cover come from the files.', de: 'Ein Player für deine Musik. Titel, Interpret und Cover stehen in den Dateien.' },
  sections: [{
    title: { en: 'Background music', de: 'Hintergrundmusik' },
    fields: {
      'background.enabled': {
        label: { en: 'Play music in the background', de: 'Musik im Hintergrund abspielen' },
        help: { en: 'Starts with the first click of a visitor. They can switch it off in the taskbar.', de: 'Startet mit dem ersten Klick eines Besuchers. In der Taskleiste lässt sie sich ausschalten.' },
      },
      'background.play': {
        widget: 'file', folder: 'files', show: background.enabled,
        label: { en: 'What to play', de: 'Was läuft' },
        help: { en: 'A file or a folder, for example chill. Empty: everything.', de: 'Eine Datei oder ein Ordner, zum Beispiel chill. Leer: alles.' },
      },
      'background.volume': {
        widget: 'slider', step: 0.05, show: background.enabled,
        label: { en: 'Volume', de: 'Lautstärke' },
        help: { en: 'From 0 to 1. iPhones and iPads ignore it.', de: 'Von 0 bis 1. iPhones und iPads ignorieren sie.' },
      },
      'background.shuffle': { show: background.enabled, label: { en: 'Random order', de: 'Zufällige Reihenfolge' } },
    },
  }],
  files: [{
    folder: 'files',
    title: { en: 'Music', de: 'Musik' },
    help: { en: 'Folders become folders in the player.', de: 'Ordner werden zu Ordnern im Player.' },
    accept: ['.mp3', '.m4a', '.ogg', '.opus', '.flac', '.wav'],
  }],
});
