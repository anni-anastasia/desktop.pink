import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { encodeAddress, extension, isImage, pastedName } from '../files/logic.mjs';
import { Modal } from '../files/Modal';
import { Picker } from '../files/Picker';
import { droppedFiles, UploadList, useUploads } from '../files/uploads';
import { Textarea } from '../form/widgets';
import { useLang, useTexts } from '../lang';
import { remember, remembered } from '../state';
import { toast } from '../toast';
import { Notice, type ControlProps } from '../ui';
import type { Command, Editor, EditorInfo } from './codemirror';
import { Preview, type PreviewHandle } from './Preview';
import './editor.css';

export interface MarkdownEditorProps extends ControlProps {
  value: string;
  onChange: (value: string) => void;
  /** Icon the text belongs to, for the preview. */
  icon?: string;
  /** Folder in configs/ for images that are pasted or dropped, and for relative addresses. */
  folder?: string;
  /** Smaller, for a field in a form. */
  compact?: boolean;
  placeholder?: string;
  /** Without a Field around it. */
  'aria-label'?: string;
}

const texts = {
  en: {
    toolbar: 'Format', text: 'Text', heading: 'Heading', style: 'Paragraph style', bold: 'Bold', italic: 'Italic', strike: 'Strikethrough', code: 'Code', link: 'Link', image: 'Insert image',
    bullet: 'List', number: 'Numbered list', task: 'Checklist', quote: 'Quote', codeblock: 'Code block', table: 'Table', rule: 'Line', undo: 'Undo', redo: 'Redo', search: 'Search and replace', help: 'Help',
    write: 'Write', split: 'Both', preview: 'Preview', view: 'View', loading: 'Loading editor …', failed: 'The editor could not be loaded, so this is a simple text field. Everything can be saved as usual.',
    noFolder: 'Images cannot be added to this text.', chooseImage: 'Choose an image', helpTitle: 'Writing with Markdown', shortcuts: 'Shortcuts',
    tab: 'Tab leaves the editor.', indent: 'Indent more or less', images: 'Images can be pasted or dropped into the text. They are uploaded and inserted right away.',
    headings: 'Heading 1 to 4, normal text',
  },
  de: {
    toolbar: 'Formatierung', text: 'Text', heading: 'Überschrift', style: 'Absatzformat', bold: 'Fett', italic: 'Kursiv', strike: 'Durchgestrichen', code: 'Code', link: 'Link', image: 'Bild einfügen',
    bullet: 'Liste', number: 'Nummerierte Liste', task: 'Checkliste', quote: 'Zitat', codeblock: 'Codeblock', table: 'Tabelle', rule: 'Linie', undo: 'Rückgängig', redo: 'Wiederholen', search: 'Suchen und ersetzen', help: 'Hilfe',
    write: 'Schreiben', split: 'Beides', preview: 'Vorschau', view: 'Ansicht', loading: 'Editor lädt …', failed: 'Der Editor konnte nicht geladen werden, deshalb ist das hier ein einfaches Textfeld. Speichern geht wie immer.',
    noFolder: 'Zu diesem Text können keine Bilder hinzugefügt werden.', chooseImage: 'Bild auswählen', helpTitle: 'Schreiben mit Markdown', shortcuts: 'Tastenkürzel',
    tab: 'Tab verlässt den Editor.', indent: 'Weiter oder weniger einrücken', images: 'Bilder kannst du in den Text einfügen oder hineinziehen. Sie werden gleich hochgeladen und eingesetzt.',
    headings: 'Überschrift 1 bis 4, normaler Text',
  },
};

const mac = /Mac|iPhone|iPad/.test(navigator.platform);
const keys = (s: string) => (mac ? s.replace('Mod+', '⌘').replace('Shift+', '⇧').replace('Alt+', '⌥') : s.replace('Mod', 'Ctrl'));
interface Tool { name: Command | 'image' | 'help'; mark: ReactNode; keys?: string }
const TOOLS: Tool[][] = [
  [{ name: 'bold', mark: <b>B</b>, keys: 'Mod+B' }, { name: 'italic', mark: <i>I</i>, keys: 'Mod+I' }, { name: 'strike', mark: <s>S</s> }, { name: 'code', mark: '`x`', keys: 'Mod+E' }],
  [{ name: 'link', mark: '↗', keys: 'Mod+K' }, { name: 'image', mark: '▧' }],
  [{ name: 'bullet', mark: '•–', keys: 'Mod+Shift+8' }, { name: 'number', mark: '1.', keys: 'Mod+Shift+7' }, { name: 'task', mark: '☑' }, { name: 'quote', mark: '❝', keys: 'Mod+Shift+9' }],
  [{ name: 'codeblock', mark: '{ }' }, { name: 'table', mark: '▦' }, { name: 'rule', mark: '―' }],
  [{ name: 'undo', mark: '↶', keys: 'Mod+Z' }, { name: 'redo', mark: '↷', keys: mac ? 'Mod+Shift+Z' : 'Mod+Y' }, { name: 'search', mark: '⌕', keys: 'Mod+F' }, { name: 'help', mark: '?' }],
];
const WIDE = 720; // from here, text and preview fit next to each other
type View = 'write' | 'split' | 'preview';
let lastPlace = 0;

const stem = (name: string) => name.slice(0, name.length - extension(name).length).replace(/[[\]\\]/g, '');
const markup = (address: string, name: string) => `${isImage(name) ? '!' : ''}[${stem(name)}](${encodeAddress(address)})`;

export function MarkdownEditor({ value, onChange, icon, folder, compact, placeholder, id, disabled = false, ...aria }: MarkdownEditorProps) {
  const t = useTexts(texts);
  const lang = useLang();
  const root = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<Editor | null>(null);
  const preview = useRef<PreviewHandle>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [info, setInfo] = useState<EditorInfo>({ level: 0, undo: false, redo: false, search: false });
  const [wide, setWide] = useState(false);
  const [wanted, setWanted] = useState<View>(() => (compact ? 'write' : (remembered('editor') as View | null) ?? 'split'));
  const [dialog, setDialog] = useState<'image' | 'help' | null>(null);
  const uploads = useUploads();
  const view: View = wanted === 'split' && (compact || !wide) ? 'write' : wanted;

  const attributes = Object.fromEntries(Object.entries({ id, ...aria }).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)]));
  const settings = { lang, placeholder, attributes, disabled };
  // The editor lives longer than one drawing, so it always calls the newest functions.
  const now = useRef({ value, onChange, settings, files: (_: DataTransfer, _at: number, _dropped: boolean) => {}, sync: () => {} });
  now.current = { ...now.current, value, onChange, settings };

  useEffect(() => {
    let gone = false;
    import('./codemirror').then(({ createEditor }) => {
      if (gone) return;
      editor.current = createEditor({
        ...now.current.settings, parent: host.current!, value: now.current.value, onInfo: setInfo,
        onChange: (v) => { now.current.value = v; now.current.onChange(v); },
        onFiles: (...a) => now.current.files(...a), onScroll: () => now.current.sync(),
      });
      setState('ready');
    }).catch((e) => { console.error(e); if (!gone) setState('failed'); });
    return () => { gone = true; editor.current?.destroy(); editor.current = null; };
  }, []);
  useLayoutEffect(() => { editor.current?.setValue(value); }, [value, state]);
  const settingsKey = JSON.stringify(settings);
  useEffect(() => { editor.current?.configure(now.current.settings); }, [settingsKey, state]);
  useEffect(() => {
    const observer = new ResizeObserver(([e]) => setWide(e.contentRect.width >= WIDE));
    observer.observe(root.current!);
    return () => observer.disconnect();
  }, []);
  // A label only knows real form fields.
  useEffect(() => {
    if (!id) return;
    const onClick = (e: MouseEvent) => { if ((e.target as HTMLElement).closest?.('label')?.htmlFor === id) editor.current?.focus(); };
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, [id]);

  const frame = useRef(0);
  now.current.sync = useCallback(() => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => { if (editor.current && preview.current) preview.current.scroll(editor.current.blocks()); });
  }, []);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  useEffect(() => { editor.current?.measure(); }, [view]);

  now.current.files = async (data, at, dropped) => {
    // The data of the browser is only there until the end of the event.
    const { files, problem } = dropped ? droppedFiles(data) : { files: [...data.files], problem: null };
    if (problem) toast(problem, 'error');
    if (!files.length) return;
    if (disabled || folder === undefined) { toast(t.noFolder, 'error'); return; }
    const named = files.map((f) => new File([f], pastedName(dropped ? cleanDropped(f.name) : f.name, f.type), { type: f.type }));
    const ids = named.map(() => ++lastPlace);
    ids.forEach((n) => editor.current?.reserve(n, at));
    await uploads.add(named, folder, {
      keepBoth: true,
      onUploaded: (path, i) => editor.current?.insert(ids[i], markup(path.slice(folder.length + 1), path.split('/').at(-1)!)),
    });
    ids.forEach((n) => editor.current?.forget(n));
  };

  const run = (name: Tool['name']) => {
    if (name === 'help') setDialog('help');
    else if (name === 'image') { if (folder === undefined) toast(t.noFolder, 'error'); else setDialog('image'); }
    else editor.current?.run(name);
  };
  const choose = (path: string) => {
    setDialog(null);
    const alt = editor.current?.selected().replace(/\s+/g, ' ').replace(/[[\]\\]/g, '') || stem(path.split('/').at(-1)!);
    // After the window is gone, because it gives the focus back.
    setTimeout(() => editor.current?.replace(`![${alt}](${encodeAddress(path)})`, [2, 2 + alt.length]));
  };
  const show = (next: View) => { setWanted(next); if (!compact) remember('editor', next); };

  const off = state !== 'ready' || disabled || view === 'preview';
  const blocked = (name: Tool['name']) => name !== 'help' && (off || (name === 'undo' && !info.undo) || (name === 'redo' && !info.redo));
  const relative = icon && folder?.startsWith(`${icon}/`) ? folder.slice(icon.length + 1) : '';
  const views: View[] = wide && !compact ? ['write', 'split', 'preview'] : ['write', 'preview'];

  if (state === 'failed') {
    return <div ref={root}><Notice kind="warning">{t.failed}</Notice><Textarea {...aria} id={id} disabled={disabled} placeholder={placeholder} value={value} onChange={(v) => onChange(v ?? '')} rows={compact ? 8 : 24} /></div>;
  }
  return (
    <div ref={root} className={`editor ${compact ? 'editor-compact' : 'editor-full'} editor-show-${view} ${aria['aria-invalid'] ? 'invalid' : ''}`}>
      <div className="editor-head">
        <select className="editor-style" aria-label={t.style} title={t.style} disabled={off} value={Math.min(info.level, 4)} onChange={(e) => editor.current?.heading(Number(e.target.value))}>
          <option value={0}>{t.text}</option>
          {[1, 2, 3, 4].map((n) => <option key={n} value={n}>{t.heading} {n}</option>)}
        </select>
        <Toolbar label={t.toolbar}>
          {TOOLS.map((group, i) => (
            <span key={i} className="editor-group">
              {group.map(({ name, mark, keys: k }) => (
                <button
                  key={name} type="button" className="editor-tool" aria-label={t[name]} title={k ? `${t[name]} (${keys(k)})` : t[name]} aria-disabled={blocked(name) || undefined}
                  aria-pressed={name === 'search' ? info.search : undefined}
                  // Keeps the selection and, on a phone, the keyboard.
                  onMouseDown={(e) => e.preventDefault()} onClick={() => { if (!blocked(name)) run(name); }}
                >
                  <span aria-hidden="true">{mark}</span>
                </button>
              ))}
            </span>
          ))}
        </Toolbar>
        <div className="editor-views" role="group" aria-label={t.view}>
          {views.map((v) => <button key={v} type="button" aria-pressed={view === v} onClick={() => show(v)}>{t[v]}</button>)}
        </div>
      </div>
      <UploadList uploads={uploads} />
      <div className="editor-body">
        <div className="editor-write" hidden={view === 'preview'}>
          {state === 'loading' && <p className="muted editor-loading" role="status">{t.loading}</p>}
          <div className="editor-host" ref={host} />
        </div>
        {view !== 'write' && <Preview ref={preview} text={value} id={icon} folder={relative} onReady={now.current.sync} />}
      </div>
      {dialog === 'image' && folder !== undefined && (
        <Modal title={t.chooseImage} wide onClose={() => setDialog(null)}><Picker base={folder} images choose={choose} /></Modal>
      )}
      {dialog === 'help' && (
        <Modal title={t.helpTitle} onClose={() => setDialog(null)}>
          <p>{t.tab} {folder !== undefined && t.images}</p>
          <h3 className="editor-help-title">{t.shortcuts}</h3>
          <dl className="editor-help">
            {TOOLS.flat().filter((x) => x.keys).map((x) => <div key={x.name}><dt>{t[x.name]}</dt><dd><kbd>{keys(x.keys!)}</kbd></dd></div>)}
            <div><dt>{t.headings}</dt><dd><kbd>{keys('Mod+Alt+1')}</kbd> … <kbd>4</kbd>, <kbd>0</kbd></dd></div>
            <div><dt>{t.indent}</dt><dd><kbd>{keys('Mod+]')}</kbd> <kbd>{keys('Mod+[')}</kbd></dd></div>
          </dl>
        </Modal>
      )}
    </div>
  );
}

// A dropped file has a real name, even if it is "image.png".
const cleanDropped = (name: string) => name.replace(/^image(?=\.\w+$)/i, 'image-1');

/** One stop for the Tab key, the arrow keys go from button to button. */
function Toolbar({ label, children }: { label: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState(0);
  const buttons = () => [...box.current!.querySelectorAll('button')];
  useLayoutEffect(() => { buttons().forEach((b, i) => { b.tabIndex = i === current ? 0 : -1; }); });
  const onKeyDown = (e: KeyboardEvent) => {
    const all = buttons();
    const i = all.indexOf(document.activeElement as HTMLButtonElement);
    const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: all.length - 1 }[e.key];
    if (next === undefined || i < 0) return;
    e.preventDefault();
    const to = (next + all.length) % all.length;
    setCurrent(to);
    all[to].focus();
  };
  return (
    <div ref={box} className="editor-tools" role="toolbar" aria-label={label} onKeyDown={onKeyDown} onFocus={(e) => { const i = buttons().findIndex((b) => b.contains(e.target)); if (i >= 0) setCurrent(i); }}>
      {children}
    </div>
  );
}
