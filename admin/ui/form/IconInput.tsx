import './IconInput.css';
import { useEffect, useId, useRef, useState } from 'react';
import { api, ApiError, messageOf, useApi } from '../api';
import { confirmDialog } from '../dialog';
import { getLang, useTexts } from '../lang';
import { toast } from '../toast';
import type { FileEntry, IconValue } from '../types';
import { Button, Glyph, Notice } from '../ui';
import { Picture } from './Picture';
import { Input, str, type TextProps } from './widgets';

const texts = {
  en: {
    preview: 'Preview', choose: 'Choose …', close: 'Close', kind: 'Kind of icon', text: 'Character', brand: 'Brand', image: 'Image',
    iconHelp: 'A character like ♪, the name of a brand like github, or your own image.',
    unknown: 'There is no icon with this name. The website shows the icon of the module instead.',
    textHelp: 'You can also type any other character or emoji into the field above.',
    search: 'Search brands', none: 'No brand found.', more: 'There are more. Type a longer name to find them.',
    images: 'Images', empty: 'No images yet.', upload: 'Upload image', uploading: 'Uploading …', loading: 'Loading …', retry: 'Try again',
    exists: 'Replace the image?', existsText: (name: string) => `“${name}” already exists. The old version stays in the history.`, replace: 'Replace',
  },
  de: {
    preview: 'Vorschau', choose: 'Auswählen …', close: 'Schließen', kind: 'Art des Icons', text: 'Zeichen', brand: 'Marke', image: 'Bild',
    iconHelp: 'Ein Zeichen wie ♪, der Name einer Marke wie github oder ein eigenes Bild.',
    unknown: 'Ein Icon mit diesem Namen gibt es nicht. Die Website zeigt dann das Icon des Moduls.',
    textHelp: 'Du kannst oben auch jedes andere Zeichen oder Emoji eintippen.',
    search: 'Marken suchen', none: 'Keine Marke gefunden.', more: 'Es gibt noch mehr. Tippe mehr vom Namen, um sie zu finden.',
    images: 'Bilder', empty: 'Noch keine Bilder.', upload: 'Bild hochladen', uploading: 'Lädt hoch …', loading: 'Lädt …', retry: 'Nochmal versuchen',
    exists: 'Bild ersetzen?', existsText: (name: string) => `„${name}“ gibt es schon. Die alte Version bleibt im Verlauf.`, replace: 'Ersetzen',
  },
};

const CHARACTERS = [...'★☆♥♦♣♠♪♫☼☾☁☂☕✉✎✂✓✗⚙⚠⚡⌂⌘⌛☎☺☻♞⚑⚓✈❄❖◆●■▲▶◉▣▤▦☰∞§€'];
const IMAGE = /\.(png|jpe?g|webp|gif|svg|avif)$/i;
type Kind = 'text' | 'brand' | 'image';
const kindOf = (v: string): Kind => (IMAGE.test(v) ? 'image' : /^[a-z0-9]{2,}$/.test(v) ? 'brand' : 'text');

/** The value, as soon as it has not changed for a moment. */
export function useLater<T>(value: T, ms = 250) {
  const [later, setLater] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setLater(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return later;
}

const isCharacter = (v: string) => [...new Intl.Segmenter().segment(v)].length <= 2 && kindOf(v) === 'text';

/** What the website will show. null: there is no such icon, undefined: not known yet. */
function useIcon(value: string): IconValue | null | undefined {
  const name = value.trim();
  const known = !name || isCharacter(name);
  const asked = useLater(name);
  const found = useApi<{ icon: IconValue | null }>(!known && asked === name ? `/api/icon?value=${encodeURIComponent(name)}` : null);
  if (!name) return { text: '▣' };
  return known ? { text: name } : found.data?.icon;
}

export function IconInput({ value, onChange, fallback, ...rest }: TextProps) {
  const t = useTexts(texts);
  // Without a value the website shows the icon of the module, which comes as fallback or placeholder.
  const shown = str(value || fallback || rest.placeholder);
  const icon = useIcon(shown);
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<Kind>('text');
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();
  const choose = (v: string) => { onChange(v); setOpen(false); button.current?.focus(); };
  return (
    <>
      <div className="row">
        <span className="icon-preview" role="img" aria-label={t.preview}><Glyph icon={icon ?? { text: icon === null ? '?' : '…' }} /></span>
        <Input {...rest} value={value} fallback={fallback} onChange={onChange} autoComplete="off" />
        <button
          type="button" className="btn" ref={button} aria-expanded={open} aria-controls={id} disabled={rest.disabled}
          onClick={() => { setKind(kindOf(shown)); setOpen(!open); }}
        >
          {open ? t.close : t.choose}
        </button>
      </div>
      {icon === null && <p className="iconpick-unknown" role="status">{t.unknown}</p>}
      {open && (
        <div className="iconpick" id={id} role="group" aria-label={t.choose} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); button.current?.focus(); } }}>
          <div className="buttons" role="group" aria-label={t.kind}>
            {(['text', 'brand', 'image'] as const).map((k) => <Button key={k} aria-pressed={kind === k} className="iconpick-kind" onClick={() => setKind(k)}>{t[k]}</Button>)}
          </div>
          {kind === 'text' && (
            <>
              <ul className="iconpick-grid">
                {CHARACTERS.map((c) => <li key={c}><button type="button" className="iconpick-item" aria-label={c} aria-pressed={shown === c} onClick={() => choose(c)}><Glyph icon={{ text: c }} /></button></li>)}
              </ul>
              <p className="help">{t.textHelp}</p>
            </>
          )}
          {kind === 'brand' && <Brands value={shown} choose={choose} />}
          {kind === 'image' && <ImagePicker folder="icons" value={shown} onChoose={choose} />}
        </div>
      )}
      <p className="help">{t.iconHelp}</p>
    </>
  );
}

function Brands({ value, choose }: { value: string; choose: (name: string) => void }) {
  const t = useTexts(texts);
  const [query, setQuery] = useState('');
  const { data, error, reload } = useApi<{ brands: { name: string; icon: IconValue }[]; more: boolean }>(`/api/brands?q=${encodeURIComponent(useLater(query.trim()))}`);
  const last = useRef(data);
  last.current = data ?? last.current;
  const found = last.current;
  return (
    <>
      <Input type="search" aria-label={t.search} placeholder={t.search} autoComplete="off" value={query} onChange={(v) => setQuery(v ?? '')} />
      {error && <Notice kind="error"><p>{error.message}</p><Button onClick={reload}>{t.retry}</Button></Notice>}
      {!found && !error && <p className="muted" role="status">{t.loading}</p>}
      {found && (
        <ul className="iconpick-grid named">
          {found.brands.map((b) => (
            <li key={b.name}>
              <button type="button" className="iconpick-item" aria-pressed={value === b.name} onClick={() => choose(b.name)}>
                <Glyph icon={b.icon} /><span className="iconpick-name">{b.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="help" role="status">{found && !found.brands.length ? t.none : found?.more && query ? t.more : ''}</p>
    </>
  );
}

/** Images directly in a folder of configs/, with an upload. onChoose gets the name without the folder. */
export function ImagePicker({ folder, value, onChoose }: { folder: string; value?: string; onChoose: (name: string) => void }) {
  const t = useTexts(texts);
  const files = useApi<{ entries: FileEntry[] }>(`/api/files?path=${encodeURIComponent(folder)}`);
  const input = useRef<HTMLInputElement>(null);
  const [part, setPart] = useState<number | null>(null);
  const cancel = useRef<AbortController>(null);
  useEffect(() => () => cancel.current?.abort(), []);

  const upload = async (file: File) => {
    const path = folder ? `${folder}/${file.name}` : file.name;
    const signal = (cancel.current = new AbortController()).signal;
    const send = (overwrite: boolean) => api.upload(path, file, { overwrite, signal, onProgress: setPart });
    setPart(0);
    try {
      try {
        await send(false);
      } catch (e) {
        if (!(e instanceof ApiError) || e.code !== 'exists') throw e;
        const now = texts[getLang()];
        if (!await confirmDialog({ title: now.exists, text: now.existsText(file.name), confirm: now.replace })) return;
        await send(true);
      }
      onChoose(file.name);
      files.reload();
    } catch (e) {
      if (!signal.aborted) toast(messageOf(e), 'error');
    } finally {
      setPart(null);
    }
  };

  // The folder does not exist before the first upload.
  const missing = files.error?.status === 404;
  const images = files.data?.entries.filter((e) => !e.dir && IMAGE.test(e.name) && !/^favicon\./.test(e.name)) ?? [];
  return (
    <div role="group" aria-label={t.images}>
      {files.error && !missing && <Notice kind="error"><p>{files.error.message}</p><Button onClick={files.reload}>{t.retry}</Button></Notice>}
      {files.loading && !files.data && <p className="muted" role="status">{t.loading}</p>}
      {(files.data || missing) && !images.length && <p className="muted">{t.empty}</p>}
      <ul className="iconpick-grid named">
        {images.map((e) => (
          <li key={e.path}>
            <button type="button" className="iconpick-item" aria-pressed={value === e.name} onClick={() => onChoose(e.name)}>
              <Picture key={e.mtime} path={e.path} /><span className="iconpick-name">{e.name}</span>
            </button>
          </li>
        ))}
      </ul>
      <input
        ref={input} type="file" hidden accept=".png,.jpg,.jpeg,.webp,.gif,.svg,.avif"
        onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) upload(file); }}
      />
      <Button busy={part !== null} onClick={() => input.current?.click()}>{part === null ? `+ ${t.upload}` : `${t.uploading} ${Math.round(part * 100)} %`}</Button>
    </div>
  );
}
