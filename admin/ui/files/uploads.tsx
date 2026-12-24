// Uploads one file after the other. Used by the file manager, the choosers in forms and the editor.
import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react';
import { api, ApiError, isAborted, messageOf } from '../api';
import { chooseDialog } from '../dialog';
import { getLang, useLang, useTexts } from '../lang';
import { useUnsaved } from '../router';
import type { FileEntry } from '../types';
import { Button } from '../ui';
import { accepts, cleanName, findName, formatSize, freeName, join } from './logic.mjs';
import './files.css';

const texts = {
  en: {
    exists: 'Replace existing files?', existsText: (names: string) => `Already there: ${names}. A replaced file stays in the trash for 30 days.`,
    replace: 'Replace', both: 'Keep both', type: 'This type of file is not possible here.', large: (max: string) => `Too large, at most ${max} are possible.`,
    folder: 'Folders cannot be uploaded, only files.', leave: 'The upload is not finished yet and will be cancelled.',
    waiting: 'Waiting', cancel: 'Cancel', cancelAll: 'Cancel all', hide: 'Hide', done: 'Done', uploads: 'Uploads', of: (name: string) => `Upload: ${name}`,
  },
  de: {
    exists: 'Vorhandene Dateien ersetzen?', existsText: (names: string) => `Schon da: ${names}. Eine ersetzte Datei bleibt 30 Tage im Papierkorb.`,
    replace: 'Ersetzen', both: 'Beide behalten', type: 'Diese Art von Datei ist hier nicht möglich.', large: (max: string) => `Zu groß, möglich sind höchstens ${max}.`,
    folder: 'Ordner können nicht hochgeladen werden, nur Dateien.', leave: 'Der Upload ist noch nicht fertig und wird abgebrochen.',
    waiting: 'Wartet', cancel: 'Abbrechen', cancelAll: 'Alle abbrechen', hide: 'Ausblenden', done: 'Fertig', uploads: 'Uploads', of: (name: string) => `Upload: ${name}`,
  },
};

export interface Folder { entries: FileEntry[]; upload?: { accept: string[] | null; limit: number | null } | null }
export const folderUrl = (path: string) => `/api/files?path=${encodeURIComponent(path)}`;

export interface Upload { id: number; name: string; part: number; state: 'waiting' | 'running' | 'done' | 'error'; error?: string }
interface Job { id: number; file: File; name: string; overwrite: boolean; abort: AbortController }
export interface AddOptions {
  /** More narrow than what the server allows. */
  accept?: string[] | null;
  /** Never asks, takes a free name instead. */
  keepBoth?: boolean;
  onUploaded?: (path: string, index: number) => void;
}

let last = 0;

export function useUploads() {
  const [items, setItems] = useState<Upload[]>([]);
  const jobs = useRef(new Map<number, Job>());
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const gone = useRef(false);
  const update = (id: number, change: Partial<Upload>) => setItems((list) => list.map((i) => (i.id === id ? { ...i, ...change } : i)));
  const drop = (id: number) => setItems((list) => list.filter((i) => i.id !== id));
  const running = items.some((i) => i.state === 'waiting' || i.state === 'running');

  useUnsaved(running, undefined, texts[getLang()].leave);
  useEffect(() => {
    gone.current = false;
    return () => { gone.current = true; for (const j of jobs.current.values()) j.abort.abort(); };
  }, []);

  /** Uploads into a folder in configs/. Returns the new paths, null for each one that failed. */
  const add = useCallback(async (files: File[], folder: string, { accept, keepBoth, onUploaded }: AddOptions = {}) => {
    const t = texts[getLang()];
    const paths: (string | null)[] = files.map(() => null);
    const fail = (name: string, error: string) => setItems((l) => [...l, { id: ++last, name, part: 0, state: 'error', error }]);
    let here: Folder;
    try {
      here = await api.get<Folder>(folderUrl(folder));
    } catch (e) {
      for (const f of files) fail(f.name, messageOf(e));
      return paths;
    }
    const allowed = files.map((f) => {
      const name = cleanName(f.name);
      const max = here.upload?.limit;
      if (!accepts(here.upload?.accept, name) || !accepts(accept, name)) fail(f.name, t.type);
      else if (max != null && f.size > max) fail(f.name, t.large(formatSize(max, getLang())));
      else return name;
      return null;
    });
    const names = here.entries.map((e) => e.name);
    const twins = allowed.filter((n) => n !== null).map((n) => findName(names, n)).filter((n) => n !== undefined);
    let answer: string | null = 'both';
    if (twins.length && !keepBoth) {
      const list = twins.slice(0, 5).join(', ') + (twins.length > 5 ? ' …' : '');
      answer = await chooseDialog({ title: t.exists, text: t.existsText(list), choices: [{ value: 'both', label: t.both }, { value: 'replace', label: t.replace, kind: 'danger' }] });
      if (!answer) return paths;
    }
    if (gone.current) return paths;
    const taken = [...names];
    const mine = allowed.flatMap((name, index) => {
      if (name === null) return [];
      const twin = answer === 'replace' ? here.entries.find((e) => !e.dir && e.name === findName(names, name)) : undefined;
      const final = twin?.name ?? freeName(taken, name);
      taken.push(final);
      const job: Job = { id: ++last, file: files[index], name: final, overwrite: !!twin, abort: new AbortController() };
      jobs.current.set(job.id, job);
      return [{ job, index }];
    });
    setItems((l) => [...l.filter((i) => i.state !== 'done'), ...mine.map(({ job }) => ({ id: job.id, name: job.name, part: 0, state: 'waiting' as const }))]);

    const work = async () => {
      for (const { job, index } of mine) {
        if (job.abort.signal.aborted) continue;
        update(job.id, { state: 'running' });
        try {
          const { path } = await api.upload<{ path: string }>(join(folder, job.name), job.file, {
            overwrite: job.overwrite, signal: job.abort.signal, onProgress: (part) => update(job.id, { part }),
          });
          paths[index] = path;
          update(job.id, { state: 'done', part: 1 });
          setTimeout(() => drop(job.id), 4000);
          if (!gone.current) onUploaded?.(path, index);
        } catch (e) {
          if (isAborted(e)) drop(job.id);
          else update(job.id, { state: 'error', error: e instanceof ApiError && e.code === 'too_large' && e.details?.limit ? t.large(formatSize(e.details.limit, getLang())) : messageOf(e) });
        } finally {
          jobs.current.delete(job.id);
        }
      }
    };
    const turn = queue.current.then(work);
    queue.current = turn.catch(() => {});
    await turn;
    return paths;
  }, []);

  /** Stops an upload, or takes a finished one from the list. */
  const cancel = useCallback((id: number) => {
    jobs.current.get(id)?.abort.abort();
    jobs.current.delete(id);
    drop(id);
  }, []);
  return { items, add, cancel, running };
}
export type Uploads = ReturnType<typeof useUploads>;

export function UploadList({ uploads: { items, cancel, running } }: { uploads: Uploads }) {
  const t = useTexts(texts);
  if (!items.length) return null;
  return (
    <div className="files-uploads" role="group" aria-label={t.uploads}>
      <ul>
        {items.map((i) => (
          <li key={i.id} className={i.state}>
            <span className="files-upload-name">{i.name}</span>
            {i.state === 'error' ? <span className="files-upload-error" role="alert">{i.error}</span>
              : i.state === 'waiting' ? <span className="muted">{t.waiting}</span>
              : i.state === 'done' ? <span role="status">✓ {t.done}</span>
              : <><progress max={1} value={i.part} aria-label={t.of(i.name)} /><span className="files-part">{Math.floor(i.part * 100)} %</span></>}
            {i.state !== 'done' && (
              <button type="button" className="tbtn" aria-label={`${i.state === 'error' ? t.hide : t.cancel}: ${i.name}`} onClick={() => cancel(i.id)}>×</button>
            )}
          </li>
        ))}
      </ul>
      {running && items.length > 1 && <Button onClick={() => items.forEach((i) => i.state !== 'error' && cancel(i.id))}>{t.cancelAll}</Button>}
    </div>
  );
}

/** Button that opens the file dialog of the system. */
export function UploadButton({ label, accept, multiple, disabled, onFiles }: { label: string; accept?: string[] | null; multiple?: boolean; disabled?: boolean; onFiles: (files: File[]) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button disabled={disabled} onClick={() => input.current!.click()}>↑ {label}</Button>
      <input
        ref={input} type="file" hidden multiple={multiple} accept={accept?.length ? accept.join(',') : undefined}
        onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; if (files.length) onFiles(files); }}
      />
    </>
  );
}

export const hasFiles = (data: DataTransfer | null) => !!data?.types.includes('Files');

/** The files of a drop without folders, which look like files but cannot be read. */
export function droppedFiles(data: DataTransfer) {
  const items = [...data.items].filter((i) => i.kind === 'file');
  const folders = items.filter((i) => i.webkitGetAsEntry?.()?.isDirectory).length;
  const files = items.filter((i) => !i.webkitGetAsEntry?.()?.isDirectory).map((i) => i.getAsFile()).filter((f) => f !== null);
  return { files, problem: folders ? texts[getLang()].folder : null };
}

/** Props for an element that files can be dropped on. "over" is true while files are above it. */
export function useDrop(onDrop: ((data: DataTransfer) => void) | null) {
  const [over, setOver] = useState(false);
  const depth = useRef(0); // every child element reports its own enter and leave
  const end = () => { depth.current = 0; setOver(false); };
  const props = {
    onDragEnter: (e: DragEvent) => { if (hasFiles(e.dataTransfer)) { depth.current += 1; setOver(true); } },
    onDragLeave: (e: DragEvent) => { if (hasFiles(e.dataTransfer) && (depth.current -= 1) <= 0) end(); },
    onDragOver: (e: DragEvent) => {
      if (!hasFiles(e.dataTransfer)) return;
      e.preventDefault(); // also without onDrop, otherwise the browser would open the file and leave the panel
      e.dataTransfer.dropEffect = onDrop ? 'copy' : 'none';
    },
    onDrop: (e: DragEvent) => {
      if (!hasFiles(e.dataTransfer)) return;
      e.preventDefault();
      e.stopPropagation();
      end();
      onDrop?.(e.dataTransfer);
    },
  };
  return { over: over && !!onDrop, props };
}

const limits = {
  en: { all: 'All types of files', max: (s: string) => `up to ${s} each` },
  de: { all: 'Alle Arten von Dateien', max: (s: string) => `je bis ${s}` },
};
export function Limits({ accept, limit }: { accept?: string[] | null; limit?: number | null }) {
  const t = useTexts(limits);
  const lang = useLang();
  return <p className="help">{accept?.length ? accept.map((a) => a.slice(1).toUpperCase()).join(', ') : t.all}{limit != null && `, ${t.max(formatSize(limit, lang))}`}</p>;
}
