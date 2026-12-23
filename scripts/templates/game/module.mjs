// Runs while the website is built. The game itself is in view.tsx.
export default {
  icon: '▶',
  window: { title: '__FILE__.EXE', width: 400, height: 330 },
  strings: {
    en: { label: '__LABEL__', help: 'Stop the bar inside the field.', start: 'Start', stop: 'Stop', score: 'Score', best: 'Best' },
    de: { label: '__LABEL__', help: 'Halte den Balken im Feld an.', start: 'Start', stop: 'Stopp', score: 'Punkte', best: 'Rekord' },
  },
  settings: {
    speed: { type: 'number', min: 1, max: 10, default: 5 },
  },
};
