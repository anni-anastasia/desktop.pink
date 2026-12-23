// Runs while the website is built. MODULES.md describes everything that is possible here.
export default {
  icon: '◆',
  window: { title: '__FILE__.EXE', width: 440, height: 330 },
  strings: {
    en: { label: '__LABEL__', empty: 'Nothing here yet.' },
    de: { label: '__LABEL__', empty: 'Noch nichts da.' },
  },
  settings: {
    intro: { type: 'text', default: '' },
  },

  async load({ settings, markup }) {
    // Your data: from ctx.settings, ctx.readText(), ctx.listFiles(), ctx.fetch() …
    const items = [
      { title: 'First entry', text: 'Change it in module.mjs' },
      { title: 'Second entry', text: 'Change the window in view.tsx' },
    ];
    return {
      data: { items },
      fallback: `<p>${markup.esc(settings.intro)}</p>${markup.list(items.map((i) => markup.esc(`${i.title}: ${i.text}`)))}`,
      description: settings.intro,
    };
  },
};
