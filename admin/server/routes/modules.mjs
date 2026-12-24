// The page of an icon: its description, and changes in its config.yaml.
import { CONFIG_KEYS } from '../../../generator/content.mjs';
import { isMap } from '../../../generator/settings.mjs';
import { ApiError } from '../errors.mjs';
import { problemsOf, splitProblems } from '../modules/check.mjs';
import { describeIcon, inspectIcon, readModule } from '../modules/describe.mjs';
import { applyChanges } from '../yaml-edit.mjs';

export default (deps) => {
  const { config, store } = deps;

  // More than the contract asks for: "frame" are the sections for everything outside of "settings",
  // "problems" what is wrong in the file as it is now.
  async function answer(id, lang) {
    const { use, version, values, page, frame, label, icon, found } = await inspectIcon(deps, id, { lang });
    return { id, use, version, values, page, frame, label, icon, problems: await problemsOf({ config, id, values, found, lang }) };
  }

  function checkChanges(changes, before) {
    if (!Array.isArray(changes)) throw new ApiError(400, 'bad_request', '"changes" must be a list');
    for (const c of changes) {
      const key = c?.path?.[0];
      // An unknown key can only be removed.
      if (!CONFIG_KEYS.includes(key) && !(c?.path?.length === 1 && c.value == null && Object.hasOwn(before, key))) {
        throw new ApiError(400, 'bad_request', `config.yaml has no "${String(key).slice(0, 50)}"`);
      }
    }
  }

  return [
    { method: 'GET', path: '/api/icons/:id', handler: ({ params, lang }) => answer(params.id, lang) },
    {
      method: 'POST',
      path: '/api/icons/:id/page',
      async handler({ params, body, lang }) {
        if (!isMap(body?.values)) throw new ApiError(400, 'bad_request', '"values" is missing');
        return { page: (await describeIcon(deps, params.id, { lang, values: body.values })).page };
      },
    },
    {
      method: 'PUT',
      path: '/api/icons/:id',
      async handler({ params: { id }, body, lang }) {
        const { changes, version } = body ?? {};
        const { change } = await store.transaction(async () => {
          const now = await inspectIcon(deps, id, { lang }); // 404 if there is no such icon
          if (version === undefined) throw new ApiError(400, 'bad_request', '"version" is missing');
          // Before the check, because its result would be about another file.
          if (version !== now.version) throw new ApiError(409, 'conflict', 'The file has been changed in the meantime', { version: now.version });
          checkChanges(changes, now.values);
          const after = applyChanges(now.values, changes);
          const use = String(after.use ?? id);
          const found = use === now.use ? now.found : await readModule(config, use, lang);
          const problems = await problemsOf({ config, id, values: after, found, lang });
          const { added } = splitProblems(now.values, await problemsOf({ config, id, values: now.values, found: now.found, lang }), after, problems);
          // Nobody can say what is allowed there.
          if (!found.module && changes.some((c) => c.path[0] === 'settings')) added.push({ path: ['settings'], message: found.error });
          if (added.length) throw new ApiError(422, 'invalid', 'Some values are not possible', { problems: added });
          return store.editYaml(`${id}/config.yaml`, changes, { version });
        });
        return { ...await answer(id, lang), change };
      },
    },
  ];
};
