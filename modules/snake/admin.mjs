// How the panel shows this module, see MODULES.md.
export default {
  description: { en: 'The classic game. Records stay in the browser of the visitor.', de: 'Der Klassiker. Rekorde bleiben im Browser des Besuchers.' },
  sections: [{
    title: { en: 'Game', de: 'Spiel' },
    fields: {
      speed: { widget: 'slider', label: { en: 'Speed', de: 'Tempo' }, help: { en: '1 is slow, 10 is fast.', de: '1 ist langsam, 10 ist schnell.' } },
      grid: { widget: 'slider', label: { en: 'Size of the field', de: 'Größe des Spielfelds' }, help: { en: 'Squares on each side.', de: 'Kästchen pro Seite.' } },
      walls: { label: { en: 'Walls are deadly', de: 'Wände sind tödlich' }, help: { en: 'If this is off, the snake comes out on the other side.', de: 'Wenn das aus ist, kommt die Schlange auf der anderen Seite wieder heraus.' } },
    },
  }],
};
