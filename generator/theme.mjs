// Themes: a preset plus optional overrides from site.yaml.

export const PRESETS = {
  pink: {
    desktop: '#05020c', surface: '#0a0512', panel: '#16102a', raised: '#251a3d',
    bevel_light: '#5c4a78', bevel_dark: '#04020a', line: '#3a2b52',
    text: '#f2ecff', muted: '#b7a6d9', soft: '#c99dff',
    accent: '#ff00e1', accent_light: '#ff6bfb', accent_dark: '#9700e8', title_text: '#ffffff',
  },
  classic: {
    desktop: '#00262b', surface: '#ffffff', panel: '#c0c0c0', raised: '#cdcdcd',
    bevel_light: '#f4f4f4', bevel_dark: '#404040', line: '#a8a8a8',
    text: '#111111', muted: '#444444', soft: '#5a2a82',
    accent: '#000080', accent_light: '#2020c0', accent_dark: '#0a5fa8', title_text: '#ffffff',
    star_1: '#a8e6e6', star_2: '#5fd0d8', star_3: '#1f8f9c',
  },
  amber: {
    desktop: '#080401', surface: '#100902', panel: '#1c1206', raised: '#2b1c0a',
    bevel_light: '#7a5520', bevel_dark: '#050300', line: '#4a3313',
    text: '#ffe3b0', muted: '#cc9f5e', soft: '#ffc46b',
    accent: '#ffb000', accent_light: '#ffd166', accent_dark: '#a04e00', title_text: '#fff3dc',
    titlebar_1: '#a04e00', titlebar_2: '#5c2e00',
  },
  mint: {
    desktop: '#020c0a', surface: '#04140f', panel: '#0b231c', raised: '#123529',
    bevel_light: '#3f7a66', bevel_dark: '#020a07', line: '#1f4a3c',
    text: '#e6fff5', muted: '#9ccbb9', soft: '#7fe0ff',
    accent: '#2dffb0', accent_light: '#8affd4', accent_dark: '#00735a', title_text: '#ffffff',
    titlebar_1: '#00805f', titlebar_2: '#00594a',
  },
};

const REQUIRED = Object.keys(PRESETS.pink);
// Optional colors and where they come from if they are not set.
const DERIVED = { titlebar_1: 'accent', titlebar_2: 'accent_dark', star_1: 'soft', star_2: 'accent', star_3: 'accent_dark' };
export const TOKENS = [...REQUIRED, ...Object.keys(DERIVED)];

export const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const rgb = (hex) => {
  const h = hex.length === 4 ? [...hex.slice(1)].map((c) => c + c).join('') : hex.slice(1);
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
};
const mix = (a, b, t) => rgb(a).map((v, i) => Math.round(v + (rgb(b)[i] - v) * t));
const css = (c) => `rgb(${c.join(',')})`;

function luminance(hex) {
  const [r, g, b] = rgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const PAIRS = [['text', 'surface'], ['text', 'panel'], ['muted', 'surface'], ['muted', 'raised'], ['accent', 'surface'], ['soft', 'surface']];

export function loadTheme(input, { t, problems, warnings }) {
  const raw = typeof input === 'string' ? { preset: input } : input ?? {};
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    problems.push(t.mapping('site.yaml: theme'));
    return null;
  }
  const { preset = 'pink', ...overrides } = raw;
  if (!Object.hasOwn(PRESETS, preset)) {
    problems.push(t.oneOf('site.yaml: theme', preset, Object.keys(PRESETS)));
    return null;
  }
  const colors = { ...PRESETS[preset] };
  let valid = true;
  for (const [key, value] of Object.entries(overrides)) {
    if (!TOKENS.includes(key)) warnings.push(t.unknownKey('site.yaml: theme', key));
    else if (!HEX.test(String(value))) {
      problems.push(t.color(`site.yaml: theme: ${key}`, value));
      valid = false;
    } else colors[key] = String(value).toLowerCase();
  }
  if (!valid) return null;
  for (const [key, source] of Object.entries(DERIVED)) colors[key] ??= colors[source];
  for (const [a, b] of PAIRS) {
    const c = contrast(colors[a], colors[b]);
    if (c < 4.5) warnings.push(t.contrast(a, b, c.toFixed(1)));
  }
  return colors;
}

export function themeCss(colors) {
  const vars = TOKENS.map((k) => `  --${k.replaceAll('_', '-')}: ${colors[k]};`);
  const shadow = luminance(colors.title_text) > 0.4 ? '0 1px 0 rgba(0,0,0,.7)' : 'none';
  // Doubled selector: wins over the defaults regardless of the file order.
  return `:root:root {\n${vars.join('\n')}\n  --title-shadow: ${shadow};\n}\n`;
}

// Colors for the canvas sky (src/Sky.tsx), from dark to bright.
export const skyColors = (c) => ({
  nebula: [0, 0.08, 0.18, 0.32, 0.5].map((t) => mix(c.desktop, c.star_3, t)),
  tones: [
    [css(mix(c.desktop, c.star_1, 0.35)), css(mix(c.desktop, c.star_1, 0.65)), c.star_1, css(mix(c.star_1, '#ffffff', 0.8))],
    [css(mix(c.desktop, c.star_2, 0.35)), css(mix(c.desktop, c.star_2, 0.62)), c.star_2, css(mix(c.star_2, '#ffffff', 0.62))],
    [css(mix(c.desktop, c.star_3, 0.38)), css(mix(c.desktop, c.star_3, 0.7)), c.star_3, c.star_1],
  ],
});

export const favicon = (c) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" shape-rendering="crispEdges"><path fill="${c.desktop}" d="M0 0h16v16H0z"/><path fill="${c.star_2}" d="M2 2h5v5H2zM9 9h5v5H9z"/><path fill="${c.star_3}" d="M9 2h5v5H9zM2 9h5v5H2z"/></svg>\n`;
