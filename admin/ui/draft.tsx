import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api, ApiError, messageOf, useApi } from './api';
import { chooseDialog } from './dialog';
import { applyChanges, changesBetween } from './form/logic.mjs';
import { getLang, useTexts } from './lang';
import { useUnsaved } from './router';
import { toast } from './toast';
import { Button, focusFirstError } from './ui';
import type { Path, Problem, Values } from './types';

const texts = {
  en: {
    conflict: 'Changed somewhere else', overwrite: 'Overwrite', load: 'Load new version',
    conflictText: 'This file was changed after you opened it. "Overwrite" writes your changes into the new version. "Load new version" drops your changes.',
    invalid: 'Not saved. Please check the marked fields.',
    unsaved: 'Unsaved changes', save: 'Save', discard: 'Discard', saving: 'Saving …',
    elsewhere: 'Not saved: the changes are in another part of this page. Please use the button "Save" there.',
  },
  de: {
    conflict: 'An anderer Stelle geändert', overwrite: 'Überschreiben', load: 'Neue Version laden',
    conflictText: 'Diese Datei wurde geändert, nachdem du sie geöffnet hast. „Überschreiben“ schreibt deine Änderungen in die neue Version. „Neue Version laden“ verwirft deine Änderungen.',
    invalid: 'Nicht gespeichert. Bitte prüfe die markierten Felder.',
    unsaved: 'Nicht gespeicherte Änderungen', save: 'Speichern', discard: 'Verwerfen', saving: 'Speichert …',
    elsewhere: 'Nicht gespeichert: Die Änderungen sind in einem anderen Teil der Seite. Bitte nimm dort den Knopf „Speichern“.',
  },
};

/** Asks after 409. null: cancelled. */
export function conflictDialog() {
  const t = texts[getLang()];
  return chooseDialog({
    title: t.conflict, text: t.conflictText,
    choices: [{ value: 'load', label: t.load }, { value: 'overwrite', label: t.overwrite, kind: 'danger' }],
  }) as Promise<'load' | 'overwrite' | null>;
}

const covers = (start: Path, path: Path) => start.every((k, i) => String(k) === String(path[i]));

export interface Draft<T> {
  /** The whole answer, for example with "page" or "options". */
  data?: T;
  error?: ApiError;
  loading: boolean;
  reload: () => void;
  /** With the changes that are not saved yet. */
  values: Values;
  setValues: (values: Values) => void;
  dirty: boolean;
  saving: boolean;
  /** From the last attempt to save. A problem disappears when its value is changed. */
  problems: Problem[];
  save: () => Promise<void>;
  discard: () => void;
}

/**
 * Everything to edit a file with settings: GET path → { version, values }, PUT path { changes, version } → the same.
 * Takes care of unsaved changes, Ctrl/Cmd+S, 409 and 422.
 */
export function useDraft<T extends { version: string; values: Values }>(path: string): Draft<T> {
  const loaded = useApi<T>(path);
  const { data, set } = loaded;
  const [base, setBase] = useState<{ path: string; version: string; values: Values } | null>(null);
  const [values, setAll] = useState<Values>({});
  const [problems, setProblems] = useState<Problem[]>([]);
  const [saving, setSaving] = useState(false);
  const now = useRef({ path, values });
  now.current = { path, values };

  const mine = base?.path === path ? base : null;
  const dirty = !!mine && changesBetween(mine.values, values).length > 0;

  // The language can load everything again. Then the input stays, with the version it is based on.
  useEffect(() => {
    if (!data || dirty) return;
    setBase({ path, version: data.version, values: data.values });
    setAll(data.values);
    if (!mine) setProblems([]);
  }, [data, path]);

  const setValues = useCallback((next: Values) => {
    const changes = changesBetween(now.current.values, next, { wholeLists: true });
    now.current.values = next;
    setAll(next);
    setProblems((list) => (list.some((p) => changes.some((c) => covers(c.path, p.path)))
      ? list.filter((p) => !changes.some((c) => covers(c.path, p.path))) : list));
  }, []);

  const start = (next: T, draft: Values) => {
    setBase({ path, version: next.version, values: next.values });
    setAll(draft);
    set(next);
  };

  const save = async () => {
    if (!mine || !data || saving || !dirty) return;
    const sent = values;
    const put = async (version: string, wholeLists: boolean) => {
      const answer = await api.put<Partial<T>>(path, { changes: changesBetween(mine.values, sent, { wholeLists }), version });
      if (now.current.path !== path) return;
      const next = { ...data, ...answer } as T;
      // What was typed while saving stays.
      start(next, applyChanges(next.values, changesBetween(sent, now.current.values, { wholeLists: true })));
      setProblems([]);
    };
    setSaving(true);
    try {
      try {
        await put(mine.version, false);
      } catch (e) {
        if (!(e instanceof ApiError) || e.code !== 'conflict') throw e;
        const answer = await conflictDialog();
        if (!answer) return;
        const fresh = await api.get<T>(path);
        if (answer === 'overwrite') await put(fresh.version, true);
        else if (now.current.path === path) { start(fresh, fresh.values); setProblems([]); }
      }
    } catch (e) {
      const found = e instanceof ApiError && e.code === 'invalid' && Array.isArray(e.details?.problems) ? e.details.problems as Problem[] : [];
      if (now.current.path !== path) return;
      setProblems(found);
      toast(found.length ? texts[getLang()].invalid : messageOf(e), 'error');
      if (found.length) focusFirstError();
    } finally {
      setSaving(false);
    }
  };
  const discard = () => {
    if (!mine || !data) return;
    setBase({ path, version: data.version, values: data.values });
    setAll(data.values);
    setProblems([]);
  };
  useUnsaved(dirty, saveHere);

  return {
    data: mine ? data : undefined, error: loaded.error, loading: loaded.loading, reload: loaded.reload,
    values: mine ? values : {}, setValues, dirty, saving, problems, save, discard,
  };
}

// A page can have several parts with their own bar. Ctrl/Cmd+S saves the part with the focus, never another one.
const bars = new Map<HTMLElement, { dirty: boolean; save: () => unknown }>();
function saveHere() {
  const focus = document.activeElement;
  // A part is the element around its bar. Of parts inside each other, the inner one counts.
  const around = [...bars.keys()].filter((bar) => bar.parentElement!.contains(focus));
  const inner = around.find((bar) => around.every((other) => other.parentElement!.contains(bar)));
  const open = [...bars.values()].filter((b) => b.dirty);
  const own = inner ? bars.get(inner)! : open.length === 1 ? open[0] : undefined;
  if (own?.dirty) own.save();
  else if (open.length) toast(texts[getLang()].elsewhere, 'error');
}

/** The bar with "Save" at the bottom of a page, or of one part of it. It belongs to the element directly around it. */
export function SaveBar({ dirty, saving, save, discard }: { dirty: boolean; saving: boolean; save: () => unknown; discard?: () => void }) {
  const t = useTexts(texts);
  const bar = useRef<HTMLDivElement>(null);
  // Without dependencies: save is a new function each time.
  useLayoutEffect(() => {
    const element = bar.current!;
    bars.set(element, { dirty, save });
    return () => { bars.delete(element); };
  });
  return (
    <div className={`savebar ${dirty ? 'dirty' : ''}`} ref={bar}>
      <span className="savebar-text" role="status">{saving ? t.saving : dirty ? t.unsaved : ''}</span>
      {discard && dirty && <Button onClick={discard} disabled={saving}>{t.discard}</Button>}
      <Button kind="primary" onClick={save} busy={saving} aria-disabled={!dirty}>{t.save}</Button>
    </div>
  );
}
