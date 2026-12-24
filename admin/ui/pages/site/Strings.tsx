import { useState } from 'react';
import { Field, Input, Panel, useTexts, type Values } from '@admin';
import type { PartProps } from './page';

const texts = {
  en: {
    title: 'Texts of the website', help: 'Buttons and messages of the website. An empty field uses the default text, which is shown in it.', search: 'Search texts', only: 'Only changed ones', none: 'No text found.',
    reset: 'Reset', default: 'Default', unknown: 'Unknown entry, the website ignores it.', remove: 'Remove', count: (n: number) => `${n} changed`,
  },
  de: {
    title: 'Texte der Website', help: 'Knöpfe und Meldungen der Website. Ein leeres Feld nutzt den normalen Text, der darin steht.', search: 'Texte suchen', only: 'Nur geänderte', none: 'Kein Text gefunden.',
    reset: 'Zurücksetzen', default: 'Normal', unknown: 'Unbekannter Eintrag, die Website ignoriert ihn.', remove: 'Entfernen', count: (n: number) => `${n} geändert`,
  },
};

export function Strings({ values, set, options, error }: PartProps) {
  const t = useTexts(texts);
  const [query, setQuery] = useState('');
  const [only, setOnly] = useState(false);
  const own = (values.strings != null && typeof values.strings === 'object' && !Array.isArray(values.strings) ? values.strings : {}) as Values;
  const defaults = options.strings[/^de\b/i.test(String(values.lang ?? '')) ? 'de' : 'en'];
  const isSet = (k: string) => own[k] != null;
  const all = [...Object.keys(defaults), ...Object.keys(own).filter((k) => !Object.hasOwn(defaults, k))];
  const q = query.trim().toLowerCase();
  const shown = all.filter((k) => (!only || isSet(k)) && (!q || [k, defaults[k], own[k]].some((s) => String(s ?? '').toLowerCase().includes(q))));
  const count = all.filter(isSet).length;
  const write = (k: string, v?: string) => {
    const next = { ...own };
    if (v === undefined) delete next[k]; else next[k] = v;
    set(['strings'], Object.keys(next).length ? next : undefined);
  };
  return (
    <Panel title={`${t.title}${count ? ` (${t.count(count)})` : ''}`} help={t.help} collapsed forceOpen={!!error(['strings'])}>
      {error(['strings'], true) && <p className="field-error">{error(['strings'], true)}</p>}
      <div className="site-search">
        <Input type="search" aria-label={t.search} placeholder={t.search} value={query} onChange={(v) => setQuery(v ?? '')} />
        <label className="check"><input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} />{t.only}</label>
      </div>
      <p className="muted" role="status">{shown.length ? '' : t.none}</p>
      <div className="site-strings">
        {shown.map((k) => {
          const known = Object.hasOwn(defaults, k);
          return (
            <Field
              key={k} label={<code>{k}</code>} error={error(['strings', k])} help={!known ? t.unknown : isSet(k) ? `${t.default}: ${defaults[k]}` : undefined}
              action={isSet(k) && <button type="button" className="reset" aria-label={`${known ? t.reset : t.remove}: ${k}`} onClick={() => write(k)}>{known ? `↺ ${t.reset}` : t.remove}</button>}
            >
              {(c) => <Input {...c} value={isSet(k) ? String(own[k]) : undefined} fallback={defaults[k]} onChange={(v) => write(k, v || undefined)} />}
            </Field>
          );
        })}
      </div>
    </Panel>
  );
}
