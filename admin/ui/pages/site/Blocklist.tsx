import { useEffect, useState } from 'react';
import { api, ApiError, conflictDialog, Field, href, Loaded, messageOf, Notice, Panel, SaveBar, Switch, Textarea, toast, useApi, useTexts, useUnsaved } from '@admin';

const texts = {
  en: {
    back: 'Website', title: 'Blocklist', help: 'Before publishing, the whole website is searched for these words. If one is found, the previous version stays online, and the overview says where it is.',
    active: 'Check every time', words: 'Words', wordsHelp: 'One per line. Upper and lower case do not matter. The list itself is never published.', empty: 'The list is active but empty, so nothing is found.',
    other: (f: string) => `site.yaml uses the file ${f}. It cannot be edited here. Saving switches to this list.`,
  },
  de: {
    back: 'Website', title: 'Sperrliste', help: 'Vor dem Veröffentlichen wird die ganze Website nach diesen Wörtern durchsucht. Wird eins gefunden, bleibt die vorige Version online, und die Übersicht sagt, wo es steht.',
    active: 'Jedes Mal prüfen', words: 'Wörter', wordsHelp: 'Eins pro Zeile. Groß- und Kleinschreibung ist egal. Die Liste selbst wird nie veröffentlicht.', empty: 'Die Liste ist aktiv, aber leer. So wird nichts gefunden.',
    other: (f: string) => `site.yaml nutzt die Datei ${f}. Sie lässt sich hier nicht bearbeiten. Speichern wechselt zu dieser Liste.`,
  },
};
interface List { text: string; version: string | null; active: boolean; other?: string }

export function Blocklist() {
  const t = useTexts(texts);
  const loaded = useApi<List>('/api/blocklist');
  const [base, setBase] = useState<List | null>(null);
  const [draft, setDraft] = useState({ text: '', active: false });
  const [saving, setSaving] = useState(false);
  const dirty = !!base && (base.text !== draft.text || base.active !== draft.active);
  const start = (list: List) => { setBase(list); setDraft({ text: list.text, active: list.active }); };
  useEffect(() => { if (loaded.data && !dirty) start(loaded.data); }, [loaded.data]);

  const save = async () => {
    if (!base || !dirty || saving) return;
    const put = async (version: string | null) => start(await api.put<List>('/api/blocklist', { ...draft, version }));
    setSaving(true);
    try {
      try {
        await put(base.version);
      } catch (e) {
        if (!(e instanceof ApiError) || e.code !== 'conflict') throw e;
        const answer = await conflictDialog();
        if (!answer) return;
        const fresh = await api.get<List>('/api/blocklist');
        if (answer === 'overwrite') await put(fresh.version); else start(fresh);
      }
    } catch (e) {
      toast(messageOf(e), 'error');
    } finally {
      setSaving(false);
    }
  };
  useUnsaved(dirty, save);

  return (
    <>
      <p className="site-back"><a href={href('site')}>← {t.back}</a></p>
      <Loaded from={loaded}>
        {() => (
          <>
            <Panel title={t.title} help={t.help}>
              {base?.other && <Notice kind="warning"><p>{t.other(base.other)}</p></Notice>}
              <Field label={t.active}>{(c) => <Switch {...c} value={draft.active} onChange={(v) => setDraft((d) => ({ ...d, active: !!v }))} />}</Field>
              <Field label={t.words} help={t.wordsHelp}>
                {(c) => <Textarea {...c} rows={10} value={draft.text} onChange={(v) => setDraft((d) => ({ ...d, text: v ?? '' }))} />}
              </Field>
              {draft.active && !draft.text.trim() && <Notice><p>{t.empty}</p></Notice>}
            </Panel>
            <SaveBar dirty={dirty} saving={saving} save={save} discard={() => start(base!)} />
          </>
        )}
      </Loaded>
    </>
  );
}
