// A window with a text: configs/<name>/content.md
export default {
  icon: '▣',
  strings: { en: { label: 'Text' }, de: { label: 'Text' } },

  async load(ctx) {
    const text = await ctx.readText('content.md');
    if (text === null) ctx.error({ en: 'content.md is missing', de: 'content.md fehlt' });
    const html = ctx.markdown(text ?? '', '', `${ctx.id}/content.md`);
    await ctx.publishFolder('');
    return { data: { html }, fallback: html, description: ctx.shorten(ctx.plainText(html)) };
  },
};
