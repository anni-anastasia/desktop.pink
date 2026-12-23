// The controls of the forms. All of them take the same props, so they can also be used alone inside a <Field>.
// onChange(undefined) means: not set.
import { useEffect, useRef, useState, type HTMLInputTypeAttribute, type KeyboardEvent } from 'react';
import { useApi } from '../api';
import { useTexts } from '../lang';
import type { FileEntry } from '../types';
import { Button, Glyph, Loaded, type ControlProps } from '../ui';
import { parseNumber } from './logic.mjs';

const texts = {
  en: {
    on: 'On', off: 'Off', none: 'Nothing chosen', standard: 'Default', choose: 'Choose …', close: 'Close list', pick: 'Pick a color',
    up: 'Back', empty: 'No files here.', folder: 'Use this folder', files: 'Files', add: 'Add', remove: 'Remove', tag: 'New entry',
    preview: 'Preview', iconHelp: 'A character like ♪, the name of a brand like github, or an image from configs/icons.', noNumber: 'This is not a number.',
  },
  de: {
    on: 'An', off: 'Aus', none: 'Nichts gewählt', standard: 'Standard', choose: 'Auswählen …', close: 'Liste schließen', pick: 'Farbe wählen',
    up: 'Zurück', empty: 'Hier sind keine Dateien.', folder: 'Diesen Ordner nehmen', files: 'Dateien', add: 'Hinzufügen', remove: 'Entfernen', tag: 'Neuer Eintrag',
    preview: 'Vorschau', iconHelp: 'Ein Zeichen wie ♪, der Name einer Marke wie github oder ein Bild aus configs/icons.', noNumber: 'Das ist keine Zahl.',
  },
};

export interface WidgetProps<T = unknown> extends ControlProps {
  value: T | undefined;
  onChange: (value: T | undefined) => void;
  /** Shown while there is no value. */
  fallback?: T;
  placeholder?: string;
}
type TextProps = WidgetProps<string>;
const str = (v: unknown) => (v == null || typeof v === 'object' ? '' : String(v));
const hint = ({ placeholder, fallback }: { placeholder?: string; fallback?: unknown }) => placeholder ?? (str(fallback) || undefined);

export interface InputProps extends TextProps { type?: HTMLInputTypeAttribute; autoComplete?: string; inputMode?: 'text' | 'numeric' | 'decimal' | 'url' | 'search'; maxLength?: number; name?: string; autoFocus?: boolean }
export function Input({ value, onChange, fallback, placeholder, type = 'text', ...rest }: InputProps) {
  return <input className="input" type={type} {...rest} value={str(value)} placeholder={hint({ placeholder, fallback })} onChange={(e) => onChange(e.target.value)} />;
}

export function Textarea({ value, onChange, fallback, placeholder, rows = 4, ...rest }: TextProps & { rows?: number }) {
  return <textarea className="input" rows={rows} {...rest} value={str(value)} placeholder={hint({ placeholder, fallback })} onChange={(e) => onChange(e.target.value)} />;
}

export function LinkInput(props: TextProps) {
  return <Input {...props} placeholder={props.placeholder ?? (str(props.fallback) || 'https://')} inputMode="url" autoComplete="off" />;
}

export function DateInput({ value, onChange, fallback, placeholder, ...rest }: TextProps) {
  // The browser would show an empty field for any other text, and saving would lose it.
  if (value && !/^\d{4}-\d{2}-\d{2}$/.test(value)) return <Input {...rest} value={value} onChange={onChange} placeholder="2026-12-31" />;
  return (
    <div className="row">
      <input className="input short" type="date" {...rest} value={str(value)} onChange={(e) => onChange(e.target.value || undefined)} />
      {!value && hint({ placeholder, fallback }) && <span className="muted">{hint({ placeholder, fallback })}</span>}
    </div>
  );
}

export interface NumberProps extends WidgetProps<number | string> { min?: number; max?: number; step?: number; unit?: string }

/** A text that is not a number is passed on as it is. So the server can complain and nothing gets lost. */
export function NumberInput({ value, onChange, fallback, placeholder, min, max, step = 1, unit, ...rest }: NumberProps) {
  const t = useTexts(texts);
  const [text, setText] = useState(str(value));
  // Another value from outside, for example after "Discard". "5." is still 5 and must stay as typed.
  useEffect(() => { if (parseNumber(text) !== value) setText(str(value)); }, [value]);
  const change = (next: string) => { setText(next); onChange(parseNumber(next)); };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    const old = parseNumber(text) ?? fallback ?? min ?? 0;
    if (typeof old !== 'number') return;
    // Without rounding, 0.1 + 0.2 would be 0.30000000000000004.
    const next = Number((old + (e.key === 'ArrowUp' ? step : -step)).toFixed(6));
    change(String(Math.max(min ?? -Infinity, Math.min(max ?? Infinity, next))));
  };
  const wrong = typeof parseNumber(text) === 'string';
  return (
    <>
      <div className="row">
        <input
          className="input short" type="text" inputMode="decimal" autoComplete="off" {...rest} aria-invalid={wrong || rest['aria-invalid']}
          value={text} placeholder={hint({ placeholder, fallback })} onChange={(e) => change(e.target.value)} onKeyDown={onKeyDown}
        />
        {unit && <span className="muted">{unit}</span>}
        {(min !== undefined || max !== undefined) && <span className="muted">({min ?? '…'} – {max ?? '…'})</span>}
      </div>
      {wrong && <p className="field-error" role="status">{t.noNumber}</p>}
    </>
  );
}

export function Slider({ value, onChange, fallback, placeholder: _, min = 0, max = 100, step, unit, ...rest }: NumberProps) {
  const steps = step ?? (max - min <= 2 ? 0.05 : 1);
  const shown = Number(value ?? fallback ?? min);
  return (
    <div className="row">
      <input
        className="slider" type="range" {...rest} aria-required={undefined} min={min} max={max} step={steps} value={Number.isFinite(shown) ? shown : min}
        aria-valuetext={`${shown}${unit ? ` ${unit}` : ''}`} onChange={(e) => onChange(Number(e.target.value))}
      />
      <output className="slider-value">{shown}{unit && ` ${unit}`}</output>
    </div>
  );
}

export function Switch({ value, onChange, fallback, placeholder: _, ...rest }: WidgetProps<boolean>) {
  const t = useTexts(texts);
  const on = value ?? fallback ?? false;
  return (
    <span className="row">
      <button type="button" role="switch" className="switch" {...rest} aria-required={undefined} aria-checked={on === true} onClick={() => onChange(!on)}>
        <span className="switch-track" aria-hidden="true"><span className="switch-knob" /></span>
        <span aria-hidden="true">{on ? t.on : t.off}</span>
      </button>
    </span>
  );
}

export interface OptionProps extends WidgetProps<string> { options: { value: string; label: string }[] }
const labelOf = (options: OptionProps['options'], value: unknown) => options.find((o) => o.value === value)?.label ?? str(value);

export function Select({ value, onChange, fallback, placeholder, options, ...rest }: OptionProps) {
  const t = useTexts(texts);
  const known = value === undefined || options.some((o) => o.value === value);
  return (
    <select className="input" {...rest} value={str(value)} onChange={(e) => onChange(e.target.value || undefined)}>
      {!options.some((o) => o.value === '') && <option value="">{fallback ? `${t.standard}: ${labelOf(options, fallback)}` : placeholder ?? t.none}</option>}
      {!known && <option value={str(value)}>{str(value)} (?)</option>}
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}

export function Radio({ value, onChange, fallback, options, id, disabled, placeholder: _, ...rest }: OptionProps) {
  return (
    <div className="radios" role="radiogroup" {...rest}>
      {options.map((o, i) => (
        <label key={o.value} className="radio">
          <input type="radio" name={id} id={i ? undefined : id} disabled={disabled} checked={(value ?? fallback) === o.value} onChange={() => onChange(o.value)} />
          <span>{o.label}</span>
        </label>
      ))}
    </div>
  );
}

const HEX = /^#[0-9a-f]{6}$/i;
const longHex = (v: string) => (/^#[0-9a-f]{3}$/i.test(v) ? `#${[...v.slice(1)].map((c) => c + c).join('')}` : v);
export function ColorInput({ value, onChange, fallback, placeholder, ...rest }: TextProps) {
  const t = useTexts(texts);
  const shown = longHex(value ?? fallback ?? '');
  return (
    <div className="row">
      <input className="swatch" type="color" aria-label={t.pick} disabled={rest.disabled} value={HEX.test(shown) ? shown : '#000000'} onChange={(e) => onChange(e.target.value)} />
      <Input {...rest} value={value} fallback={fallback} placeholder={placeholder ?? fallback ?? '#rrggbb'} onChange={onChange} autoComplete="off" />
    </div>
  );
}

// Everything that is short enough is shown as a character. Names of brands and images are only checked by the server.
const isCharacter = (v: string) => [...new Intl.Segmenter().segment(v)].length <= 2;
export function IconInput({ value, onChange, fallback, ...rest }: TextProps) {
  const t = useTexts(texts);
  const shown = str(value || fallback);
  const image = /\.(png|jpe?g|webp|gif|svg|avif)$/i.test(shown);
  return (
    <>
      <div className="row">
        <span className="icon-preview" role="img" aria-label={t.preview}>
          {image ? <Picture path={`icons/${shown}`} /> : <Glyph icon={{ text: !shown ? '▣' : isCharacter(shown) ? shown : '…' }} />}
        </span>
        <Input {...rest} value={value} fallback={fallback} onChange={onChange} autoComplete="off" />
      </div>
      <p className="help">{t.iconHelp}</p>
    </>
  );
}

const fileUrl = (path: string) => `/api/file?path=${encodeURIComponent(path)}`;
function Picture({ path }: { path: string }) {
  const [broken, setBroken] = useState('');
  return broken === path ? <Glyph icon={{ text: '?' }} /> : <img src={fileUrl(path)} alt="" onError={() => setBroken(path)} />;
}

export interface FileProps extends TextProps {
  /** Folder of the icon in configs/, for example "music". Without it, only a name can be typed. */
  fileRoot?: string;
  /** Folder below it, for example "files". */
  folder?: string;
}
interface ChooserProps extends FileProps { base?: string; start?: string; images?: boolean }

/** The value is relative to "folder", like in the settings of the module music. It can also be a folder. */
export function FileInput({ fileRoot, folder, ...rest }: FileProps) {
  return <Chooser {...rest} base={fileRoot && folder ? `${fileRoot}/${folder}` : undefined} />;
}

/** The value is relative to the folder of the icon, because the type "image" is read like this. "folder" is only opened first. */
export function ImageInput({ fileRoot, folder, ...rest }: FileProps) {
  return <Chooser {...rest} base={fileRoot} start={folder} images />;
}

function Chooser({ value, onChange, fallback, base, start = '', images, fileRoot: _, folder: _f, ...rest }: ChooserProps) {
  const t = useTexts(texts);
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const choose = (path: string) => { onChange(path); setOpen(false); button.current?.focus(); };
  return (
    <div className="chooser">
      <div className="row">
        {images && base && value && <span className="icon-preview"><Picture path={`${base}/${value}`} /></span>}
        <Input {...rest} value={value} fallback={fallback} onChange={onChange} autoComplete="off" />
        {base && (
          <button type="button" className="btn" ref={button} aria-expanded={open} disabled={rest.disabled} onClick={() => setOpen(!open)}>{open ? t.close : t.choose}</button>
        )}
      </div>
      {open && base && <Browser base={base} start={start} images={images} choose={choose} />}
    </div>
  );
}

const IMAGE = /\.(png|jpe?g|webp|gif|svg|avif)$/i;
function Browser({ base, start, images, choose }: { base: string; start: string; images?: boolean; choose: (path: string) => void }) {
  const t = useTexts(texts);
  const [folder, setFolder] = useState(start);
  const files = useApi<{ entries: FileEntry[] }>(`/api/files?path=${encodeURIComponent([base, folder].filter(Boolean).join('/'))}`);
  const below = (path: string) => path.slice(base.length + 1);
  return (
    <div className="chooser-list" role="group" aria-label={t.files}>
      {folder && (
        <div className="row">
          <Button onClick={() => setFolder(folder.split('/').slice(0, -1).join('/'))}>← {t.up}</Button>
          <span className="muted grow">{folder}/</span>
          {!images && <Button onClick={() => choose(folder)}>{t.folder}</Button>}
        </div>
      )}
      <Loaded from={files}>
        {({ entries }) => {
          const shown = entries.filter((e) => e.dir || !images || IMAGE.test(e.name));
          return shown.length ? (
            <ul>
              {shown.map((e) => (
                <li key={e.path}>
                  <button type="button" className="entry" onClick={() => (e.dir ? setFolder(below(e.path)) : choose(below(e.path)))}>
                    {images && !e.dir ? <span className="icon-preview"><Picture path={e.path} /></span> : <Glyph icon={{ text: e.dir ? '▸' : '▪' }} />}
                    <span>{e.name}{e.dir && '/'}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : <p className="muted">{t.empty}</p>;
        }}
      </Loaded>
    </div>
  );
}

export function TagsInput({ value, onChange, fallback, placeholder, id, disabled, ...rest }: WidgetProps<(string | number)[]>) {
  const t = useTexts(texts);
  const [text, setText] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const tags = Array.isArray(value ?? fallback) ? (value ?? fallback)! : [];
  // A comma separates, so that a list can be pasted.
  const add = (typed: string) => {
    const next = typed.split(',').map((s) => s.trim()).filter((s, i, all) => s && all.indexOf(s) === i && !tags.map(String).includes(s));
    if (next.length) onChange([...tags, ...next]);
    setText('');
  };
  return (
    <div className="tags">
      {tags.length > 0 && (
        <ul>
          {tags.map((tag, i) => (
            <li key={`${i}-${tag}`} className="tag">
              {String(tag)}
              <button type="button" aria-label={`${t.remove}: ${tag}`} disabled={disabled} onClick={() => { onChange(tags.filter((_, j) => j !== i)); input.current?.focus(); }}>×</button>
            </li>
          ))}
        </ul>
      )}
      <div className="row">
        <input
          ref={input} className="input" type="text" id={id} disabled={disabled} {...rest} value={text} placeholder={placeholder ?? t.tag}
          // Without this, a typed tag would be missing after a click on "Save".
          onBlur={() => add(text)}
          onChange={(e) => (e.target.value.includes(',') ? add(e.target.value) : setText(e.target.value))}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); add(text); }
            if (e.key === 'Backspace' && !text && tags.length) onChange(tags.slice(0, -1));
          }}
        />
        <Button disabled={disabled} onClick={() => { add(text); input.current?.focus(); }}>{t.add}</Button>
      </div>
    </div>
  );
}

