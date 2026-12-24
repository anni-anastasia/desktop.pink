import { useState } from 'react';
import { useApi } from '../api';
import { useTexts } from '../lang';
import { toast } from '../toast';
import { Button, Loaded } from '../ui';
import { isImage, join } from './logic.mjs';
import { Thumb } from './Thumb';
import { droppedFiles, folderUrl, UploadButton, UploadList, useDrop, useUploads, type Folder } from './uploads';

const texts = {
  en: { files: 'Files', up: 'Back', empty: 'No files here.', emptyImages: 'No images here.', folder: 'Use this folder', upload: 'Upload', drop: 'Drop to upload', search: 'Search' },
  de: { files: 'Dateien', up: 'Zurück', empty: 'Hier sind keine Dateien.', emptyImages: 'Hier sind keine Bilder.', folder: 'Diesen Ordner nehmen', upload: 'Hochladen', drop: 'Zum Hochladen loslassen', search: 'Suchen' },
};
const IMAGES = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.avif'];

export interface PickerProps {
  /** Folder in configs/. It is not possible to go above it. */
  base: string;
  /** Folder below it that is opened first. */
  start?: string;
  images?: boolean;
  /** A folder can be chosen too. */
  folders?: boolean;
  /** Current value, to mark it. */
  value?: string;
  /** path is relative to base */
  choose: (path: string) => void;
}

/** Chooses one file. A file that is uploaded here is chosen right away. */
export function Picker({ base, start = '', images, folders, value, choose }: PickerProps) {
  const t = useTexts(texts);
  const [folder, setFolder] = useState(start);
  const [search, setSearch] = useState('');
  const here = join(base, folder);
  const files = useApi<Folder>(folderUrl(here));
  const uploads = useUploads();
  const rule = files.data?.upload;
  const below = (path: string) => path.slice(base.length + 1);
  const open = (next: string) => { setFolder(next); setSearch(''); };
  const upload = async (list: File[]) => {
    const done = await uploads.add(list.slice(0, 1), here, { accept: images ? IMAGES : null });
    if (done[0]) choose(below(done[0]));
  };
  const drop = useDrop(rule ? (data) => {
    const { files: list, problem } = droppedFiles(data);
    if (problem) toast(problem, 'error');
    if (list.length) void upload(list);
  } : null);
  return (
    <div className={`files-picker ${drop.over ? 'over' : ''}`} role="group" aria-label={t.files} {...drop.props}>
      <div className="files-bar">
        {folder && <Button onClick={() => open(folder.split('/').slice(0, -1).join('/'))}>← {t.up}</Button>}
        {folder && <span className="muted grow">{folder}/</span>}
        {folders && folder && <Button onClick={() => choose(folder)}>{t.folder}</Button>}
        {rule && <UploadButton label={t.upload} accept={images ? IMAGES : rule.accept} onFiles={upload} disabled={uploads.running} />}
        {(files.data?.entries.length ?? 0) > 12 && <input className="input files-search" type="search" aria-label={t.search} placeholder={t.search} value={search} onChange={(e) => setSearch(e.target.value)} />}
      </div>
      <UploadList uploads={uploads} />
      {drop.over && <p className="files-drop" aria-hidden="true">{t.drop}</p>}
      <Loaded from={files}>
        {({ entries }) => {
          const shown = entries.filter((e) => (e.dir || !images || isImage(e.name)) && e.name.toLowerCase().includes(search.trim().toLowerCase()));
          return shown.length ? (
            <ul className={images ? 'files-grid' : 'files-lines'}>
              {shown.map((e) => (
                <li key={e.path}>
                  <button type="button" className="files-pick" aria-current={below(e.path) === value || undefined} title={e.name} onClick={() => (e.dir ? open(below(e.path)) : choose(below(e.path)))}>
                    <Thumb entry={e} /><span className="files-name">{e.name}{e.dir && '/'}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : <p className="muted">{images ? t.emptyImages : t.empty}</p>;
        }}
      </Loaded>
    </div>
  );
}
