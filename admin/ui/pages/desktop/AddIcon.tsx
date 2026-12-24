import { useState, type FormEvent } from 'react';
import {
  api, ApiError, Button, Field, focusFirstError, Glyph, Input, Loaded, messageOf, Notice, Panel, problemsBelow, SchemaForm, toast, useApi, useTexts,
  type FieldInfo, type IconValue, type Problem, type Values,
} from '@admin';
import { freeName, slug } from './logic.mjs';

const texts = {
  en: {
    title: 'Add icon', what: '1. What should it be?', name: '2. Name', nameHelp: 'Shown below the icon.', address: 'Address', needed: '3. Needed for the start',
    addressHelp: (id: string) => `The website shows it at /${id || '…'}. The folder in configs/ gets the same name. Only a-z, 0-9 and hyphens. It cannot be changed here later.`,
    later: 'Everything else can be set after adding it.', add: 'Add', cancel: 'Cancel', link: 'opens a website',
  },
  de: {
    title: 'Icon hinzufügen', what: '1. Was soll es sein?', name: '2. Name', nameHelp: 'Steht unter dem Icon.', address: 'Adresse', needed: '3. Für den Anfang nötig',
    addressHelp: (id: string) => `Die Website zeigt es unter /${id || '…'}. Der Ordner in configs/ heißt genauso. Nur a-z, 0-9 und Bindestriche. Das lässt sich hier später nicht ändern.`,
    later: 'Alles andere kannst du nach dem Hinzufügen einstellen.', add: 'Hinzufügen', cancel: 'Abbrechen', link: 'öffnet eine Website',
  },
};
interface Module { name: string; label: string; icon: IconValue; window: boolean; needs: FieldInfo[]; problem?: string }

export function AddIcon({ used, done, cancel }: { used: string[]; done: (id: string) => void; cancel: () => void }) {
  const t = useTexts(texts);
  const modules = useApi<{ modules: Module[] }>('/api/modules');
  const [use, setUse] = useState<Module | null>(null);
  const [label, setLabel] = useState<string>();
  const [ownId, setOwnId] = useState<string>();
  const [settings, setSettings] = useState<Values>({});
  const [problems, setProblems] = useState<Problem[]>([]);
  const [busy, setBusy] = useState(false);
  const name = label ?? use?.label ?? '';
  const id = ownId ?? freeName(label === undefined ? use?.name ?? '' : slug(label) || use?.name || '', used);
  const error = (key: string) => problems.filter((p) => p.path[0] === key).map((p) => p.message).join(' ') || undefined;
  const clear = (key: string) => setProblems((list) => list.filter((p) => p.path[0] !== key));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!use || busy) return;
    setBusy(true);
    try {
      // Without an own name, the one of the module stays and follows the language of the website.
      await api.post('/api/icons', { id, use: use.name, ...(name.trim() && (label !== undefined || id !== use.name) ? { label: name } : {}), settings });
      done(id);
    } catch (err) {
      const found = err instanceof ApiError && Array.isArray(err.details?.problems) ? err.details.problems as Problem[]
        : err instanceof ApiError && err.code === 'exists' ? [{ path: ['id'], message: err.message }] : [];
      setProblems(found);
      setBusy(false);
      if (found.length) focusFirstError(); else toast(messageOf(err), 'error');
    }
  };

  return (
    <Panel title={t.title}>
      <Loaded from={modules}>
        {(data) => (
          <form onSubmit={submit} noValidate>
            <Field label={t.what} group error={error('use')}>
              {({ id: name2 }) => (
                <div className="desktop-modules">
                  {data.modules.map((m) => (
                    <label key={m.name} className={`desktop-module ${use?.name === m.name ? 'chosen' : ''}`}>
                      <input
                        type="radio" name={name2} className="sr-only" checked={use?.name === m.name} disabled={!!m.problem}
                        onChange={() => { setUse(m); setSettings({}); setProblems([]); }}
                      />
                      <Glyph icon={m.icon} />
                      <span><strong>{m.label}</strong><span className="muted">{m.problem ?? `${m.name}${m.window ? '' : ` · ${t.link}`}`}</span></span>
                    </label>
                  ))}
                </div>
              )}
            </Field>
            {use && (
              <>
                <Field label={t.name} help={t.nameHelp} error={error('label')}>
                  {(c) => <Input {...c} value={name} maxLength={100} autoComplete="off" onChange={(v) => { setLabel(v ?? ''); clear('label'); clear('id'); }} />}
                </Field>
                <Field label={t.address} help={t.addressHelp(id)} error={error('id')}>
                  {(c) => <Input {...c} value={id} maxLength={60} autoComplete="off" onChange={(v) => { setOwnId(v ?? ''); clear('id'); }} />}
                </Field>
                {use.needs.length > 0 && (
                  <SchemaForm
                    sections={[{ title: t.needed, fields: use.needs }]} values={settings} errors={problemsBelow(problems, ['settings'])}
                    onChange={(v) => { setSettings(v); clear('settings'); }}
                  />
                )}
                {error('desktop') && <Notice kind="error"><p>{error('desktop')}</p></Notice>}
                <p className="muted">{t.later}</p>
              </>
            )}
            <div className="buttons end">
              <Button onClick={cancel}>{t.cancel}</Button>
              <Button kind="primary" type="submit" busy={busy} disabled={!use}>{t.add}</Button>
            </div>
          </form>
        )}
      </Loaded>
    </Panel>
  );
}
