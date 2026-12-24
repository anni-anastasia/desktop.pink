import { useEffect, useState } from 'react';
import { api, getAt, same, useLang, type PageInfo, type Problem, type Values } from '@admin';

interface Saved { values: Values; page: PageInfo; problems: Problem[] }

/** The description of the page. It can depend on the values, so it is asked for again when they have changed. */
export function usePage(id: string, data: Saved | undefined, settings: Values | undefined): PageInfo | undefined {
  const lang = useLang();
  const [live, setLive] = useState<PageInfo | null>(null);
  useEffect(() => {
    if (!data) return;
    if (same(settings ?? {}, data.values.settings ?? {})) { setLive(null); return; }
    let outdated = false;
    // If this fails, the form stays as it is. Saving reports what is wrong.
    const timer = setTimeout(() => {
      api.post<{ page: PageInfo }>(`/api/icons/${encodeURIComponent(id)}/page`, { values: settings ?? {} })
        .then((answer) => { if (!outdated) setLive(answer.page); }, () => {});
    }, 250);
    return () => { outdated = true; clearTimeout(timer); };
  }, [id, data, settings, lang]);
  return live ?? data?.page;
}

/** Problems of the last attempt to save, and those that are already in the file and were not touched yet. */
export function openProblems(fresh: Problem[], data: Saved, values: Values): Problem[] {
  const known = new Set(fresh.map((p) => JSON.stringify(p.path)));
  const old = data.problems.filter((p) => !known.has(JSON.stringify(p.path)) && same(getAt(values, p.path), getAt(data.values, p.path)));
  return [...fresh, ...old];
}
