import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, messageOf, useApi } from '../api';
import { confirmDialog } from '../dialog';
import { useLang, useTexts } from '../lang';
import { remember, remembered } from '../state';
import { toast } from '../toast';
import type { FileArea, FileEntry } from '../types';
import { Button, Field, Loaded, Notice, Panel } from '../ui';
import { cleanName, extension, formatSize, isImage, join } from './logic.mjs';
import { Modal } from './Modal';
import { fileUrl, Thumb } from './Thumb';
import { droppedFiles, folderUrl, Limits, UploadButton, UploadList, useDrop, useUploads, type Folder } from './uploads';
import './files.css';

export interface FilesProps {
  /** Folder in configs/ that contains area.folder, for example "music". '' for configs/ itself. */
  root: string;
  area: FileArea;
}

const texts = {
  en: {
    upload: 'Upload', newFolder: 'New folder', list: 'List', grid: 'Images', view: 'View', search: 'Search files', empty: 'No files yet.',
    emptyDrop: 'No files yet. Drop some here, or use "Upload".', none: 'Nothing found.', drop: 'Drop to upload', readOnly: 'Files cannot be uploaded to this folder.',
    count: (n: number) => `${n} ${n === 1 ? 'file' : 'files'}`, path: 'Folder', options: 'Options', name: 'Name', create: 'Create', rename: 'Rename', move: 'Move', moveTo: 'Move to',
    remove: 'Delete', copy: 'Copy address', copied: 'Address copied:', copyFailed: 'Copying is not possible here. The address is:', open: 'Open', download: 'Download', back: 'Cancel',
    deleteTitle: (n: string) => `Delete "${n}"?`, deleteText: 'It stays in the trash for 30 days, see "History".', deleteFolder: 'The folder is deleted with everything in it. It stays in the trash for 30 days, see "History".',
    renameHelp: 'The website and the settings may still use the old name.', deleted: 'Deleted. You find it in the trash under "History".', renamed: 'Renamed.', moved: 'Moved.', created: 'Folder created.',
    top: 'Top folder', type: (e: string) => `The name has to end with ${e}.`,
  },
  de: {
    upload: 'Hochladen', newFolder: 'Neuer Ordner', list: 'Liste', grid: 'Bilder', view: 'Ansicht', search: 'Dateien suchen', empty: 'Noch keine Dateien.',
    emptyDrop: 'Noch keine Dateien. Zieh welche hierher oder nimm „Hochladen“.', none: 'Nichts gefunden.', drop: 'Zum Hochladen loslassen', readOnly: 'In diesen Ordner kann nichts hochgeladen werden.',
    count: (n: number) => `${n} ${n === 1 ? 'Datei' : 'Dateien'}`, path: 'Ordner', options: 'Optionen', name: 'Name', create: 'Anlegen', rename: 'Umbenennen', move: 'Verschieben', moveTo: 'Verschieben nach',
    remove: 'Löschen', copy: 'Adresse kopieren', copied: 'Adresse kopiert:', copyFailed: 'Kopieren geht hier nicht. Die Adresse ist:', open: 'Öffnen', download: 'Herunterladen', back: 'Abbrechen',
    deleteTitle: (n: string) => `„${n}“ löschen?`, deleteText: 'Die Datei bleibt 30 Tage im Papierkorb, siehe „Verlauf“.', deleteFolder: 'Der Ordner wird mit allem darin gelöscht. Er bleibt 30 Tage im Papierkorb, siehe „Verlauf“.',
    renameHelp: 'Die Website und die Einstellungen benutzen vielleicht noch den alten Namen.', deleted: 'Gelöscht. Du findest es im Papierkorb unter „Verlauf“.', renamed: 'Umbenannt.', moved: 'Verschoben.', created: 'Ordner angelegt.',
    top: 'Oberster Ordner', type: (e: string) => `Der Name muss mit ${e} enden.`,
  },
};

/** File manager for one folder. */
export function Files({ root, area }: FilesProps) {
  const t = useTexts(texts);
  const lang = useLang();
  const base = join(root, area.folder);
  const [sub, setSub] = useState('');
  const [search, setSearch] = useState('');
  const [chosen, setChosen] = useState<FileEntry | null>(null);
  const [creating, setCreating] = useState(false);
  const key = `files:${base}`;
  const [view, setView] = useState(() => { const v = remembered(key); return v === 'list' || v === 'grid' ? v : area.view; });
  const here = join(base, sub);
  const files = useApi<Folder>(folderUrl(here));
  const uploads = useUploads();
  const accept = area.accept.length ? area.accept : files.data?.upload?.accept ?? null;
  const canUpload = !!files.data?.upload;
  const title = useRef<HTMLDivElement>(null);

  const upload = (list: File[]) => { void uploads.add(list, here, { accept, onUploaded: files.reload }); };
  const drop = useDrop(canUpload ? (data) => {
    const { files: list, problem } = droppedFiles(data);
    if (problem) toast(problem, 'error');
    if (list.length) upload(list);
  } : null);
  const open = (folder: string) => { setSub(folder); setSearch(''); title.current?.focus(); };
  const finish = (text: string) => { setChosen(null); setCreating(false); files.reload(); toast(text, 'ok'); };
  const parts = sub ? sub.split('/') : [];

  return (
    <Panel
      title={area.title} help={area.help} className="files"
      actions={(
        <>
          {area.folders && canUpload && <Button onClick={() => setCreating(true)}>+ {t.newFolder}</Button>}
          {canUpload && <UploadButton label={t.upload} accept={accept} multiple onFiles={upload} />}
        </>
      )}
    >
      <div className={`files-area ${drop.over ? 'over' : ''}`} {...drop.props} ref={title} tabIndex={-1}>
        <UploadList uploads={uploads} />
        {drop.over && <p className="files-drop" aria-hidden="true">{t.drop}</p>}
        <div className="files-bar">
          <nav aria-label={t.path} className="files-crumbs">
            {parts.length ? <button type="button" onClick={() => open('')}>{area.folder || t.top}</button> : <span>{area.folder || t.top}</span>}
            {parts.map((p, i) => (
              <span key={i}><span aria-hidden="true">/</span>{i < parts.length - 1 ? <button type="button" onClick={() => open(parts.slice(0, i + 1).join('/'))}>{p}</button> : <span aria-current="true">{p}</span>}</span>
            ))}
          </nav>
          <input className="input files-search" type="search" aria-label={t.search} placeholder={t.search} value={search} onChange={(e) => setSearch(e.target.value)} />
          <div className="files-views" role="group" aria-label={t.view}>
            {(['list', 'grid'] as const).map((v) => (
              <Button key={v} aria-pressed={view === v} onClick={() => { setView(v); remember(key, v); }}>{t[v]}</Button>
            ))}
          </div>
        </div>
        <Loaded from={files}>
          {({ entries }) => {
            const text = search.trim().toLowerCase();
            const shown = entries.filter((e) => e.name.toLowerCase().includes(text));
            const count = entries.filter((e) => !e.dir);
            return (
              <>
                {shown.length ? (
                  <ul className={view === 'grid' ? 'files-grid' : 'files-list'}>
                    {shown.map((e) => (
                      <li key={e.path}>
                        <button type="button" className="files-pick" title={e.name} onClick={() => (e.dir ? open(e.path.slice(base.length + 1)) : setChosen(e))}>
                          <Thumb entry={e} />
                          <span className="files-name">{e.name}{e.dir && '/'}</span>
                          {!e.dir && <span className="files-info muted">{formatSize(e.size, lang)}<span className="files-date"> · {new Date(e.mtime).toLocaleDateString(lang)}</span></span>}
                        </button>
                        <button type="button" className="tbtn files-more" aria-haspopup="dialog" aria-label={`${t.options}: ${e.name}`} onClick={() => setChosen(e)}>⋯</button>
                      </li>
                    ))}
                  </ul>
                ) : <p className="muted files-empty">{text ? t.none : canUpload ? t.emptyDrop : t.empty}</p>}
                <p className="muted files-count" role="status">{count.length > 0 && `${t.count(count.length)}, ${formatSize(count.reduce((n, e) => n + e.size, 0), lang)}`}</p>
              </>
            );
          }}
        </Loaded>
        {canUpload ? <Limits accept={accept} limit={files.data!.upload!.limit} /> : files.data && <p className="help">{t.readOnly}</p>}
      </div>
      {creating && <NewFolder here={here} onClose={() => setCreating(false)} onDone={() => finish(t.created)} />}
      {chosen && <Details entry={chosen} root={root} base={base} here={here} folders={area.folders} accept={accept} onClose={() => setChosen(null)} onDone={finish} onOpen={() => { setChosen(null); open(chosen.path.slice(base.length + 1)); }} />}
    </Panel>
  );
}

function NewFolder({ here, onClose, onDone }: { here: string; onClose: () => void; onDone: () => void }) {
  const t = useTexts(texts);
  const [name, setName] = useState('');
  const form = useSubmit(async () => {
    await api.post('/api/files/mkdir', { path: join(here, cleanName(name)) });
    onDone();
  });
  return (
    <Modal title={t.newFolder} onClose={onClose}>
      <form onSubmit={form.submit}>
        <Field label={t.name} error={form.error}>{(c) => <input {...c} className="input" autoFocus autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />}</Field>
        <div className="buttons end">
          <Button onClick={onClose}>{t.back}</Button>
          <Button type="submit" kind="primary" busy={form.busy} disabled={!name.trim()}>{t.create}</Button>
        </div>
      </form>
    </Modal>
  );
}

/** Sending a small form: busy, error of the server, and never twice at once. */
export function useSubmit(send: () => Promise<unknown>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try { await send(); } catch (x) { setError(messageOf(x)); } finally { setBusy(false); }
  };
  return { busy, error, submit, setError };
}

interface DetailsProps {
  entry: FileEntry; root: string; base: string; here: string; folders: boolean; accept: string[] | null;
  onClose: () => void; onDone: (text: string) => void; onOpen: () => void;
}

// Everything that can be done with one file. A window of its own, so that it is the same with mouse, touch and keyboard.
function Details({ entry, root, base, here, folders, accept, onClose, onDone, onOpen }: DetailsProps) {
  const t = useTexts(texts);
  const lang = useLang();
  const [mode, setMode] = useState<'rename' | 'move' | null>(null);
  const [name, setName] = useState(entry.name);
  const [target, setTarget] = useState('');
  const url = fileUrl(entry.path);
  // Relative to the folder of the icon, like in its settings and texts.
  const address = root ? entry.path.slice(root.length + 1) : entry.path;
  const ext = extension(entry.name);

  const move = useSubmit(async () => {
    const next = mode === 'rename' ? cleanName(name) : entry.name;
    if (mode === 'rename' && !entry.dir && accept && !accept.includes(extension(next))) return move.setError(t.type(ext));
    const to = mode === 'rename' ? join(here, next) : join(base, target, entry.name);
    if (to !== entry.path) await api.post('/api/files/move', { from: entry.path, to });
    onDone(mode === 'rename' ? t.renamed : t.moved);
  });
  const remove = async () => {
    if (!await confirmDialog({ title: t.deleteTitle(entry.name), text: entry.dir ? t.deleteFolder : t.deleteText, confirm: t.remove, danger: true })) return;
    try { await api.post('/api/files/delete', { path: entry.path }); onDone(t.deleted); } catch (e) { toast(messageOf(e), 'error'); }
  };
  const copy = async () => {
    // Without HTTPS there is no clipboard.
    try { await navigator.clipboard.writeText(address); toast(`${t.copied} ${address}`, 'ok'); } catch { toast(`${t.copyFailed} ${address}`); }
  };
  const start = (next: 'rename' | 'move') => { move.setError(''); setMode(mode === next ? null : next); };

  return (
    <Modal title={entry.name} onClose={onClose}>
      {!entry.dir && (
        <>
          {isImage(entry.name) && <div className="files-large"><img src={`${url}&t=${entry.mtime}`} alt="" /></div>}
          {/\.(mp3|ogg|oga|opus|m4a|aac|flac|wav)$/i.test(entry.name) && <audio className="files-player" controls preload="none" src={url} />}
          {/\.(mp4|webm)$/i.test(entry.name) && <video className="files-player" controls preload="metadata" src={url} />}
          <p className="muted">{formatSize(entry.size, lang)} · {new Date(entry.mtime).toLocaleString(lang, { dateStyle: 'medium', timeStyle: 'short' })}</p>
        </>
      )}
      <p><code>{address}</code></p>
      <div className="buttons files-actions">
        {entry.dir ? <Button autoFocus onClick={onOpen}>{t.open}</Button> : <a className="btn" href={url} download={entry.name}>{t.download}</a>}
        <Button onClick={copy}>{t.copy}</Button>
        <Button aria-expanded={mode === 'rename'} onClick={() => start('rename')}>{t.rename}</Button>
        {folders && <Button aria-expanded={mode === 'move'} onClick={() => start('move')}>{t.move}</Button>}
        <Button kind="danger" onClick={remove}>{t.remove}</Button>
      </div>
      {mode && (
        <form className="files-form" onSubmit={move.submit}>
          {mode === 'rename' ? (
            <Field label={t.name} help={t.renameHelp} error={move.error}>
              {(c) => (
                <input
                  {...c} className="input" autoFocus autoComplete="off" value={name} onChange={(e) => setName(e.target.value)}
                  onFocus={(e) => e.target.setSelectionRange(0, entry.dir ? entry.name.length : entry.name.length - ext.length)}
                />
              )}
            </Field>
          ) : <Field label={t.moveTo} help={t.renameHelp} error={move.error}>{(c) => <FolderSelect {...c} base={base} without={entry.dir ? entry.path : ''} value={target} onChange={setTarget} />}</Field>}
          <div className="buttons end">
            <Button onClick={() => setMode(null)}>{t.back}</Button>
            <Button type="submit" kind="primary" busy={move.busy} disabled={mode === 'rename' && !name.trim()}>{mode === 'rename' ? t.rename : t.move}</Button>
          </div>
        </form>
      )}
    </Modal>
  );
}

const MAX_FOLDERS = 300;
function FolderSelect({ base, without, value, onChange, ...rest }: { base: string; without: string; value: string; onChange: (folder: string) => void }) {
  const t = useTexts(texts);
  const [folders, setFolders] = useState<string[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let gone = false;
    (async () => {
      const found: string[] = [];
      const waiting = [base];
      while (waiting.length && found.length < MAX_FOLDERS && !gone) {
        const { entries } = await api.get<Folder>(folderUrl(waiting.shift()!));
        for (const e of entries) if (e.dir && e.path !== without) { found.push(e.path.slice(base.length + 1)); waiting.push(e.path); }
      }
      if (!gone) setFolders(found.sort((a, b) => a.localeCompare(b)));
    })().catch((e) => { if (!gone) setError(messageOf(e)); });
    return () => { gone = true; };
  }, [base, without]);
  if (error) return <Notice kind="error">{error}</Notice>;
  return (
    <select className="input" {...rest} disabled={!folders} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{t.top}</option>
      {folders?.map((f) => <option key={f} value={f}>{f}/</option>)}
    </select>
  );
}
