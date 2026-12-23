// Browse files in folders. Used by music, gallery and books, and by your own modules.
import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { Glyph } from './Glyph';
import type { Icon, Site } from './types';

interface Props<T extends { path: string }> {
  site: Site;
  /** "path" uses "/" between folders, for example "jazz/song.mp3". */
  files: T[];
  /** Current folder, '' is the root. */
  folder: string;
  onFolder: (folder: string) => void;
  onOpen: (file: T) => void;
  /** 'list' shows rows, 'grid' shows tiles with pictures. */
  layout?: 'list' | 'grid';
  icon?: Icon;
  /** Name to show, otherwise the file name. */
  name?: (file: T) => string;
  /** Second line, for example artist or author. */
  detail?: (file: T) => ReactNode;
  /** Right side of a row, for example the duration. */
  extra?: (file: T) => ReactNode;
  /** Address of a picture. Tiles without one show the icon. */
  thumb?: (file: T) => string | null | undefined;
  /** Path of the highlighted file. */
  current?: string | null;
}

const FOLDER: Icon = { text: '▸' };
export const baseName = (path: string) => path.slice(path.lastIndexOf('/') + 1);
export const folderOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')));

/** Folders and files directly in "folder", in the order of "files". */
export function listFolder<T extends { path: string }>(files: T[], folder: string) {
  const prefix = folder ? `${folder}/` : '';
  const inside = files.filter((f) => f.path.startsWith(prefix));
  const folders = [...new Set(inside.map((f) => f.path.slice(prefix.length)).filter((p) => p.includes('/')).map((p) => p.slice(0, p.indexOf('/'))))];
  return { folders, files: inside.filter((f) => folderOf(f.path) === folder) };
}

export function FileBrowser<T extends { path: string }>({
  site: { strings }, files, folder, onFolder: setFolder, onOpen, layout = 'list', icon = { text: '▤' }, name, detail, extra, thumb, current,
}: Props<T>) {
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const moved = useRef(false);
  const onFolder = (next: string) => {
    moved.current = next !== folder;
    setFolder(next);
  };
  // The clicked folder is gone after opening it. Without a new focus the keyboard would stop working.
  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    (list.current?.querySelector('button') ?? root.current?.querySelector<HTMLElement>('.crumb'))?.focus({ preventScroll: true });
  }, [folder]);

  const here = listFolder(files, folder);
  const crumbs = folder ? folder.split('/') : [];

  // Arrow keys move between entries, Backspace goes up.
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Backspace' && folder) {
      e.preventDefault();
      onFolder(folderOf(folder));
      return;
    }
    const buttons = [...(list.current?.querySelectorAll('button') ?? [])];
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const top = buttons[0]?.offsetTop;
    const columns = layout === 'grid' ? Math.max(1, buttons.filter((b) => b.offsetTop === top).length) : 1;
    const step = { ArrowDown: columns, ArrowUp: -columns, ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (i < 0 || !step || (layout === 'list' && Math.abs(step) === 1 && /Left|Right/.test(e.key))) return;
    e.preventDefault();
    buttons[Math.max(0, Math.min(buttons.length - 1, i + step))]?.focus();
  };

  return (
    <div className="files" ref={root} onKeyDown={onKey}>
      <nav className="files-path" aria-label={strings.folder}>
        <button className="btn" disabled={!folder} aria-label={strings.folder_up} onClick={() => onFolder(folderOf(folder))}>↑</button>
        <button className="crumb" onClick={() => onFolder('')}>C:</button>
        {crumbs.map((c, i) => (
          <button className="crumb" key={i} onClick={() => onFolder(crumbs.slice(0, i + 1).join('/'))}>\{c}</button>
        ))}
      </nav>
      {!here.folders.length && !here.files.length && <p className="empty">{strings.folder_empty}</p>}
      <ul className={`files-${layout}`} ref={list}>
        {here.folders.map((f) => (
          <li key={`/${f}`}>
            <button className="entry" onClick={() => onFolder(folder ? `${folder}/${f}` : f)}>
              <Glyph icon={FOLDER} /><span className="entry-main"><span className="name">{f}</span></span>
            </button>
          </li>
        ))}
        {here.files.map((f) => {
          const src = thumb?.(f);
          return (
            <li key={f.path}>
              <button className={`entry${current === f.path ? ' current' : ''}`} aria-current={current === f.path || undefined} onClick={() => onOpen(f)}>
                {src ? <img src={src} alt="" loading="lazy" draggable={false} /> : <Glyph icon={icon} />}
                <span className="entry-main">
                  <span className="name">{name?.(f) ?? baseName(f.path)}</span>
                  {detail && <span className="desc">{detail(f)}</span>}
                </span>
                {extra && <span className="entry-extra">{extra(f)}</span>}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
