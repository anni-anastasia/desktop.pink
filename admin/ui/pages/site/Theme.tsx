import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { api, ColorInput, Field, isAborted, Notice, Panel, useLang, useTexts, type Values } from '@admin';
import type { PartProps } from './page';

const texts = {
  en: {
    title: 'Colors', preset: 'Theme', presets: { pink: 'Pink', classic: 'Classic', amber: 'Amber', mint: 'Mint' } as Record<string, string>,
    own: 'Change single colors', changed: (n: number) => `${n} changed`, reset: 'Reset', from: 'From the theme', preview: 'Preview', window: 'Window', text: 'Normal text', muted: 'secondary text', link: 'a link', button: 'Button', icon: 'Icon', warnings: 'Hard to read',
    unknown: 'Unknown colors', unknownHelp: (names: string) => `The website ignores these entries: ${names}`,
    groups: { base: 'Areas', edges: 'Edges', text: 'Text', accent: 'Accent', bar: 'Title bar', stars: 'Stars' } as Record<string, string>,
    names: {
      desktop: 'Background of the desktop', surface: 'Content of windows', panel: 'Frames and taskbar', raised: 'Buttons', bevel_light: 'Light edge', bevel_dark: 'Dark edge', line: 'Lines',
      text: 'Text', muted: 'Secondary text', soft: 'Soft accent', accent: 'Accent', accent_light: 'Light accent (hover)', accent_dark: 'Dark accent', title_text: 'Text in title bars',
      titlebar_1: 'Title bar, left', titlebar_2: 'Title bar, right', star_1: 'Stars 1', star_2: 'Stars 2', star_3: 'Stars 3 and nebula',
    } as Record<string, string>,
  },
  de: {
    title: 'Farben', preset: 'Farbschema', presets: { pink: 'Pink', classic: 'Klassisch', amber: 'Bernstein', mint: 'Minze' } as Record<string, string>,
    own: 'Einzelne Farben ändern', changed: (n: number) => `${n} geändert`, reset: 'Zurücksetzen', from: 'Aus dem Farbschema', preview: 'Vorschau', window: 'Fenster', text: 'Normaler Text', muted: 'Nebentext', link: 'ein Link', button: 'Knopf', icon: 'Icon', warnings: 'Schlecht lesbar',
    unknown: 'Unbekannte Farben', unknownHelp: (names: string) => `Die Website ignoriert diese Einträge: ${names}`,
    groups: { base: 'Flächen', edges: 'Kanten', text: 'Text', accent: 'Akzent', bar: 'Titelleiste', stars: 'Sterne' } as Record<string, string>,
    names: {
      desktop: 'Hintergrund des Desktops', surface: 'Inhalt der Fenster', panel: 'Rahmen und Taskleiste', raised: 'Knöpfe', bevel_light: 'Helle Kante', bevel_dark: 'Dunkle Kante', line: 'Linien',
      text: 'Text', muted: 'Nebentext', soft: 'Sanfter Akzent', accent: 'Akzent', accent_light: 'Heller Akzent (Hover)', accent_dark: 'Dunkler Akzent', title_text: 'Text in Titelleisten',
      titlebar_1: 'Titelleiste links', titlebar_2: 'Titelleiste rechts', star_1: 'Sterne 1', star_2: 'Sterne 2', star_3: 'Sterne 3 und Nebel',
    } as Record<string, string>,
  },
};
const GROUPS: Record<string, string[]> = {
  base: ['desktop', 'surface', 'panel', 'raised'], edges: ['bevel_light', 'bevel_dark', 'line'], text: ['text', 'muted', 'title_text'],
  accent: ['accent', 'accent_light', 'accent_dark', 'soft'], bar: ['titlebar_1', 'titlebar_2'], stars: ['star_1', 'star_2', 'star_3'],
};
type Colors = Record<string, string>;
interface Checked { colors: Colors | null; warnings: string[]; problems: { path: string[]; message: string }[] }

export function Theme({ values, set, options, error }: PartProps) {
  const t = useTexts(texts);
  const lang = useLang();
  const isPlain = values.theme == null || typeof values.theme !== 'object' || Array.isArray(values.theme);
  const map = (isPlain ? {} : values.theme) as Values;
  const preset = String((isPlain ? values.theme : map.preset) ?? 'pink');
  const { preset: _, ...own } = map;
  const changed = options.tokens.filter((k) => own[k] != null);
  const unknown = Object.keys(own).filter((k) => !options.tokens.includes(k));

  // The server knows how colors depend on each other and which ones are hard to read.
  const [checked, setChecked] = useState<Checked | null>(null);
  const key = JSON.stringify(values.theme ?? null);
  const latest = useRef('');
  useEffect(() => {
    latest.current = key;
    const timer = setTimeout(async () => {
      try {
        const answer = await api.post<Checked>('/api/theme', { theme: JSON.parse(key) });
        if (latest.current === key) setChecked(answer);
      } catch (e) {
        if (!isAborted(e)) console.warn(e); // only the preview is missing
      }
    }, 200);
    return () => clearTimeout(timer);
  }, [key, lang]);

  // A theme without own colors is just a name, like in the example.
  const write = (name: string, colors: Values) => set(['theme'], Object.keys(colors).length ? { ...(name === 'pink' && map.preset == null ? {} : { preset: name }), ...colors } : name);
  const setColor = (token: string, value?: string) => {
    const next = { ...own };
    if (value) next[token] = value; else delete next[token];
    write(preset, next);
  };
  const colors = checked?.colors ?? options.presets[preset] ?? options.presets.pink;
  const base = { ...options.presets[preset] };
  const others = options.tokens.filter((k) => !Object.values(GROUPS).flat().includes(k));
  const groups = [...Object.entries(GROUPS), ...(others.length ? [['', others] as const] : [])];

  return (
    <Panel title={t.title}>
      <Field label={t.preset} group error={error(['theme'], true) ?? error(['theme', 'preset'])}>
        {(c) => (
          <div className="site-presets">
            {Object.entries(options.presets).map(([name, p]) => (
              <label key={name} className={`site-preset ${name === preset ? 'chosen' : ''}`}>
                <input type="radio" className="sr-only" name={c.id} checked={name === preset} onChange={() => write(name, own)} />
                <span className="site-swatches" aria-hidden="true">{['desktop', 'panel', 'text', 'accent', 'accent_dark'].map((k) => <span key={k} style={{ background: p[k] }} />)}</span>
                {t.presets[name] ?? name}
              </label>
            ))}
          </div>
        )}
      </Field>
      <Preview colors={colors} />
      {!!checked?.warnings.length && <Notice kind="warning" title={t.warnings}><ul>{checked.warnings.map((w) => <li key={w}>{w}</li>)}</ul></Notice>}
      <Panel title={`${t.own}${changed.length ? ` (${t.changed(changed.length)})` : ''}`} collapsed forceOpen={options.tokens.some((k) => error(['theme', k]))} className="site-inner">
        {groups.map(([group, tokens]) => (
          <fieldset key={group} className="site-colors">
            <legend>{t.groups[group] ?? '…'}</legend>
            {tokens.filter((k) => options.tokens.includes(k)).map((k) => (
              <Field
                key={k} label={t.names[k] ?? k} error={error(['theme', k]) ?? checked?.problems.find((p) => p.path[0] === k)?.message}
                action={own[k] != null && <button type="button" className="reset" aria-label={`${t.reset}: ${t.names[k] ?? k}`} onClick={() => setColor(k)}>↺ {t.reset}</button>}
              >
                {(c) => <ColorInput {...c} value={own[k] == null ? undefined : String(own[k])} fallback={own[k] == null ? colors[k] : base[k]} onChange={(v) => setColor(k, v)} />}
              </Field>
            ))}
          </fieldset>
        ))}
      </Panel>
      {unknown.length > 0 && <Notice title={t.unknown}><p>{t.unknownHelp(unknown.join(', '))}</p></Notice>}
    </Panel>
  );
}

function Preview({ colors: c }: { colors: Colors }) {
  const t = useTexts(texts);
  // Presets leave some colors out, see DERIVED in generator/theme.mjs.
  const all: Colors = { titlebar_1: c.accent, titlebar_2: c.accent_dark, star_1: c.soft, star_2: c.accent, star_3: c.accent_dark, ...c };
  const style = Object.fromEntries(Object.entries(all).map(([k, v]) => [`--site-${k.replaceAll('_', '-')}`, v])) as CSSProperties;
  return (
    <div className="site-preview" role="img" aria-label={t.preview} style={style}>
      <span className="site-star a" /><span className="site-star b" /><span className="site-star c" />
      <span className="site-preview-icon"><span>★</span><small>{t.icon}</small></span>
      <div className="site-preview-window">
        <div className="site-preview-title">{t.window}</div>
        <div className="site-preview-content">
          <p>{t.text}, <span className="m">{t.muted}</span>, <span className="l">{t.link}</span></p>
          <span className="site-preview-button">{t.button}</span>
        </div>
      </div>
    </div>
  );
}
