// The page of an icon: what admin.mjs and the settings of its module say about it. Placeholder, agent 5 replaces it.

// Returns { use, version, values, page }: "values" is config.yaml as written, "page" is PageInfo from admin/ui/types.ts.
// "values" (only "settings") replaces what is saved. 404 if there is no such icon.
export async function describeIcon({ config, store }, id, { lang = 'en', values } = {}) {
  void config; void lang; void values;
  const file = await store.readYaml(`${id}/config.yaml`);
  return { use: file?.values.use ?? id, version: file?.version ?? null, values: file?.values ?? {}, page: { sections: [], files: [], documents: [], texts: [], custom: false } };
}
