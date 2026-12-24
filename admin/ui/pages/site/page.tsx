import './site.css';
import { useState } from 'react';
import {
  Button, Field, href, Input, LinkInput, ListInput, Loaded, Panel, Radio, SaveBar, Select, setAt, useDraft, useTexts, Textarea,
  type IconEntry, type Path, type Values,
} from '@admin';
import { Background } from './Background';
import { Blocklist } from './Blocklist';
import { Favicon } from './Favicon';
import { Strings } from './Strings';
import { Theme } from './Theme';

export interface Options {
  keys: string[];
  presets: Record<string, Record<string, string>>;
  tokens: string[];
  strings: Record<string, Record<string, string>>;
  backgroundTypes: string[];
  backgroundLimits: Record<string, { min: number; max: number; default: number }>;
  icons: (Pick<IconEntry, 'id' | 'label' | 'icon' | 'state'> & { window: boolean })[];
}
/** What each part of the page gets. set(path, undefined) removes the value. */
export interface PartProps {
  values: Values;
  set: (path: Path, value: unknown) => void;
  options: Options;
  /** All messages at this place and below it. exact: only at this place. */
  error: (path: Path, exact?: boolean) => string | undefined;
}

const texts = {
  en: {
    general: 'General', title: 'Title', titleHelp: 'In the browser tab, the start menu and link previews.', url: 'Address of the website', urlHelp: 'Like https://example.org, without the name of a page.',
    lang: 'Language of the website', other: 'Another language', code: 'Language code', codeHelp: 'For example fr or pt-BR. The texts stay English until you change them under “Texts of the website”.',
    description: 'Description', descriptionHelp: 'One or two sentences for search engines and link previews.',
    start: 'At the start', windows: 'Open windows', windowsHelp: 'The first one is on top. Phones open only the first one.', first: 'The first icon with a window', own: 'My choice', addWindow: 'Open another window …', noWindow: 'Nothing is open at the start.', gone: 'not available',
    dont: '“Do not click” in the start menu', dontHelp: 'With several answers, a random one is shown.', standard: 'Standard answer', answers: 'My answers', off: 'Remove it from the menu', answer: 'Answer', addAnswer: 'Add answer',
    icons: 'Order and visibility of the icons', other2: 'Unknown entries', otherHelp: 'The website ignores these entries of site.yaml. They stay unless you remove them.', remove: 'Remove', iconsHelp: 'has its own page:', iconsLink: 'Icons',
    protection: 'Blocklist', protectionHelp: 'Words that must never appear on the website, for example your street. If one is found, the website is not published.', active: 'The blocklist is active.', inactive: 'The blocklist is switched off.', edit: 'Edit blocklist',
  },
  de: {
    general: 'Allgemein', title: 'Titel', titleHelp: 'Im Browser-Tab, im Startmenü und in der Linkvorschau.', url: 'Adresse der Website', urlHelp: 'Wie https://example.org, ohne den Namen einer Seite.',
    lang: 'Sprache der Website', other: 'Eine andere Sprache', code: 'Sprachkürzel', codeHelp: 'Zum Beispiel fr oder pt-BR. Die Texte bleiben englisch, bis du sie unter „Texte der Website“ änderst.',
    description: 'Beschreibung', descriptionHelp: 'Ein oder zwei Sätze für Suchmaschinen und Linkvorschau.',
    start: 'Beim Start', windows: 'Offene Fenster', windowsHelp: 'Das erste liegt oben. Handys öffnen nur das erste.', first: 'Das erste Icon mit einem Fenster', own: 'Eigene Auswahl', addWindow: 'Noch ein Fenster öffnen …', noWindow: 'Beim Start ist nichts offen.', gone: 'nicht verfügbar',
    dont: '„Nicht klicken“ im Startmenü', dontHelp: 'Bei mehreren Antworten kommt eine zufällige.', standard: 'Normale Antwort', answers: 'Eigene Antworten', off: 'Aus dem Menü entfernen', answer: 'Antwort', addAnswer: 'Antwort hinzufügen',
    icons: 'Reihenfolge und Sichtbarkeit der Icons', other2: 'Unbekannte Einträge', otherHelp: 'Die Website ignoriert diese Einträge in site.yaml. Sie bleiben, bis du sie entfernst.', remove: 'Entfernen', iconsHelp: 'haben eine eigene Seite:', iconsLink: 'Icons',
    protection: 'Sperrliste', protectionHelp: 'Wörter, die nie auf der Website stehen dürfen, zum Beispiel deine Straße. Wird eins gefunden, wird die Website nicht veröffentlicht.', active: 'Die Sperrliste ist aktiv.', inactive: 'Die Sperrliste ist ausgeschaltet.', edit: 'Sperrliste bearbeiten',
  },
};
const text = (v: unknown) => (v == null ? undefined : typeof v === 'object' ? JSON.stringify(v) : String(v));

function Site({ rest }: { rest: string[] }) {
  return rest[0] === 'blocklist' ? <Blocklist /> : <Settings />;
}

function Settings() {
  const t = useTexts(texts);
  const draft = useDraft<{ version: string; values: Values; options: Options }>('/api/site');
  const { values, setValues, problems } = draft;
  const set = (path: Path, value: unknown) => setValues(setAt(values, path, value));
  const error = (path: Path, exact = false) => problems
    .filter((p) => path.every((k, i) => String(k) === String(p.path[i])) && (!exact || p.path.length === path.length))
    .map((p) => p.message).join(' ') || undefined;
  return (
    <Loaded from={draft}>
      {({ options }) => {
        const part: PartProps = { values, set, options, error };
        const unknown = Object.keys(values).filter((k) => !options.keys.includes(k));
        return (
          <>
            <Panel title={t.general}>
              <Field label={t.title} help={t.titleHelp} required error={error(['title'])}>
                {(c) => <Input {...c} value={text(values.title)} onChange={(v) => set(['title'], v || undefined)} />}
              </Field>
              <Field label={t.url} help={t.urlHelp} required error={error(['url'])}>
                {(c) => <LinkInput {...c} value={text(values.url)} onChange={(v) => set(['url'], v || undefined)} />}
              </Field>
              <Language {...part} />
              <Field label={t.description} help={t.descriptionHelp} error={error(['description'])}>
                {(c) => <Textarea {...c} rows={2} value={text(values.description)} onChange={(v) => set(['description'], v || undefined)} />}
              </Field>
              <p className="muted">{t.icons} {t.iconsHelp} <a href={href('desktop')}>{t.iconsLink}</a></p>
            </Panel>
            <Theme {...part} />
            <Background {...part} />
            <Panel title={t.start}>
              <StartWindows {...part} />
              <DontClick {...part} />
            </Panel>
            <Strings {...part} />
            <Favicon />
            <Panel title={t.protection} help={t.protectionHelp}>
              <p>{values.blocklist == null ? t.inactive : t.active}</p>
              <a className="btn site-link" href={href('site', 'blocklist')}>{t.edit}</a>
              {error(['blocklist']) && <p className="field-error">{error(['blocklist'])}</p>}
            </Panel>
            {unknown.length > 0 && (
              <Panel title={t.other2} help={t.otherHelp}>
                <ul className="site-unknown">
                  {unknown.map((k) => <li key={k}><code>{k}: {JSON.stringify(values[k])}</code><Button aria-label={`${t.remove}: ${k}`} onClick={() => set([k], undefined)}>{t.remove}</Button></li>)}
                </ul>
              </Panel>
            )}
            <SaveBar {...draft} />
          </>
        );
      }}
    </Loaded>
  );
}

function Language({ values, set, error }: PartProps) {
  const t = useTexts(texts);
  const lang = text(values.lang);
  const known = lang === undefined || lang === 'en' || lang === 'de';
  const [other, setOther] = useState(!known);
  const own = other || !known;
  return (
    <>
      <Field label={t.lang} error={own ? undefined : error(['lang'])}>
        {(c) => (
          <Select
            {...c} value={own ? 'other' : lang} fallback="en" options={[{ value: 'en', label: 'English' }, { value: 'de', label: 'Deutsch' }, { value: 'other', label: t.other }]}
            onChange={(v) => { setOther(v === 'other'); set(['lang'], v === 'other' ? undefined : v); }}
          />
        )}
      </Field>
      {own && (
        <Field label={t.code} help={t.codeHelp} error={error(['lang'])}>
          {(c) => <Input {...c} autoComplete="off" value={lang} onChange={(v) => { setOther(true); set(['lang'], v || undefined); }} />}
        </Field>
      )}
    </>
  );
}

function StartWindows({ values, set, options, error }: PartProps) {
  const t = useTexts(texts);
  const own = values.start_windows != null;
  const list = Array.isArray(values.start_windows) ? values.start_windows as unknown[] : [];
  const windows = options.icons.filter((i) => i.window && i.state !== 'off');
  const free = windows.filter((i) => !list.includes(i.id));
  const nameOf = (id: unknown) => windows.find((i) => i.id === id)?.label ?? `${text(id)} (${t.gone})`;
  // The first window is a good start for an own choice.
  const first = windows.find((i) => i.state === 'shown');
  return (
    <Field label={t.windows} help={t.windowsHelp} group error={error(['start_windows'], true)}>
      {(c) => (
        <>
          <Radio
            id={c.id} aria-labelledby={c['aria-labelledby']} value={own ? 'own' : 'first'} options={[{ value: 'first', label: t.first }, { value: 'own', label: t.own }]}
            onChange={(v) => set(['start_windows'], v === 'own' ? first ? [first.id] : [] : undefined)}
          />
          {own && (
            <div className="site-sub">
              {list.length ? (
                <ListInput items={list} title={nameOf} problem={(i) => error(['start_windows', i])} onChange={(v) => set(['start_windows'], v)}>
                  {(id) => <span>{nameOf(id)}</span>}
                </ListInput>
              ) : <p className="muted">{t.noWindow}</p>}
              {free.length > 0 && (
                <Select
                  aria-label={t.addWindow} placeholder={t.addWindow} value={undefined} options={free.map((i) => ({ value: i.id, label: i.label }))}
                  onChange={(v) => { if (v) set(['start_windows'], [...list, v]); }}
                />
              )}
            </div>
          )}
        </>
      )}
    </Field>
  );
}

function DontClick({ values, set, error, options }: PartProps) {
  const t = useTexts(texts);
  const v = values.dont_click;
  const kind = v === false || (Array.isArray(v) && !v.length) ? 'off' : Array.isArray(v) || (v != null && v !== true && typeof v !== 'object') ? 'own' : 'standard';
  const list = Array.isArray(v) ? v : [v];
  const lang = /^de\b/i.test(String(values.lang ?? '')) ? 'de' : 'en';
  return (
    <Field label={t.dont} help={kind === 'own' ? t.dontHelp : undefined} group error={error(['dont_click'], true)}>
      {(c) => (
        <>
          <Radio
            id={c.id} aria-labelledby={c['aria-labelledby']} value={kind} options={[{ value: 'standard', label: t.standard }, { value: 'own', label: t.answers }, { value: 'off', label: t.off }]}
            onChange={(k) => set(['dont_click'], k === 'off' ? false : k === 'own' ? [options.strings[lang].dont_click_answer] : undefined)}
          />
          {kind === 'own' && (
            <div className="site-sub">
              <ListInput items={list} create={() => ''} addLabel={t.addAnswer} title={(x) => text(x) ?? ''} problem={(i) => error(['dont_click', i])} onChange={(next) => set(['dont_click'], next.length ? next : false)}>
                {(x, i) => <Input aria-label={`${t.answer} ${i + 1}`} value={text(x)} onChange={(y) => set(['dont_click'], list.map((old, j) => (j === i ? y ?? '' : old)))} />}
              </ListInput>
            </div>
          )}
        </>
      )}
    </Field>
  );
}

export default { path: 'site', label: { en: 'Website', de: 'Website' }, group: 'main', order: 20, icon: '☰', component: Site };
