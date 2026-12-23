export default {
  icon: '🐍',
  window: { title: 'SNAKE.EXE', width: 400, height: 470, x: 340, y: 60 },
  strings: {
    en: {
      label: 'Snake', score: 'Score', best: 'Best', board: 'Snake, playing field',
      keys: 'Arrow keys or WASD, Space pauses', touch: 'Swipe or use the buttons',
      ready: 'Ready?', paused: 'Paused', over: 'Game over',
      start: 'Start', resume: 'Continue', again: 'Play again', pause: 'Pause',
      up: 'Up', down: 'Down', left: 'Left', right: 'Right',
    },
    de: {
      label: 'Snake', score: 'Punkte', best: 'Rekord', board: 'Snake, Spielfeld',
      keys: 'Pfeiltasten oder WASD, Leertaste pausiert', touch: 'Wischen oder die Knöpfe benutzen',
      ready: 'Bereit?', paused: 'Pause', over: 'Spiel vorbei',
      start: 'Start', resume: 'Weiter', again: 'Nochmal', pause: 'Pause',
      up: 'Hoch', down: 'Runter', left: 'Links', right: 'Rechts',
    },
  },
  settings: {
    speed: { type: 'number', min: 1, max: 10, default: 5 },
    grid: { type: 'number', min: 10, max: 30, default: 17 },
    walls: { type: 'bool', default: true },
  },
};
