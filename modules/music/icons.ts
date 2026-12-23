// Drawn as shapes, because phones show the characters for play and pause as colored emoji.
const SPEAKER = 'M2 9h4l6-5v16l-6-5H2z';
const REPEAT = 'M4 11V6h12V3l5 4-5 4V8H6v3zM20 13v5H8v3l-5-4 5-4v3h10v-3z';

export const ICONS = {
  play: { path: 'M6 3v18l15-9z' },
  pause: { path: 'M5 4h5v16H5zM14 4h5v16h-5z' },
  previous: { path: 'M4 4h3v16H4zM20 4v16L8 12z' },
  next: { path: 'M17 4h3v16h-3zM4 4v16l12-8z' },
  shuffle: { path: 'M2 6h5l9 11h2v-3l5 4-5 4v-3h-3L6 8H2zM2 17h4l2.6-3.2 1.3 1.6L7 19H2zM13 9.7 15 7h3V4l5 4-5 4V9h-2l-1.7 2.3z' },
  repeat: { path: REPEAT },
  sound: { path: `${SPEAKER}M15 8h2v8h-2zM19 5h2v14h-2z` },
  muted: { path: `${SPEAKER}M14 9.5 15.5 8 18 10.5 20.5 8 22 9.5 19.5 12 22 14.5 20.5 16 18 13.5 15.5 16 14 14.5 16.5 12z` },
};
