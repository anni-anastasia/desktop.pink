import { useEffect, useRef, useState } from 'react';
import { FileBrowser, folderOf, listFolder, useFetch, type ModuleProps } from '@kit';
import { caption, type Picture } from './picture';
import { Viewer } from './Viewer';
import './style.css';

export default function Gallery({ app, site, settings, data, strings, active }: ModuleProps<{ slideshow_seconds: number }, { url: string }>) {
  const list = useFetch<Picture[]>(data.url, { minutes: 1 });
  const [folder, setFolder] = useState('');
  const [path, setPath] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const grid = useRef<HTMLDivElement>(null);
  const wasOpen = useRef(false);

  // After closing, the keyboard continues at the picture that was shown last.
  useEffect(() => {
    if (wasOpen.current && !open) grid.current?.querySelector<HTMLElement>('[aria-current]')?.focus();
    wasOpen.current = open;
  }, [open]);

  if (list.status === 'loading') return <p className="empty">{site.strings.loading}</p>;
  if (list.status === 'error') {
    return (
      <>
        <p className="empty">{site.strings.load_failed}</p>
        <button className="btn" onClick={list.reload}>{site.strings.retry}</button>
      </>
    );
  }
  if (open && path !== null) {
    return (
      <Viewer
        pictures={listFolder(list.data, folderOf(path)).files} path={path} onPath={setPath} onClose={() => setOpen(false)}
        seconds={settings.slideshow_seconds} active={active} strings={strings} loading={site.strings.loading}
      />
    );
  }
  return (
    <div ref={grid} aria-label={app.label} role="group">
      <FileBrowser
        site={site} files={list.data} folder={folder} onFolder={setFolder} layout="grid" icon={app.icon}
        name={caption} thumb={(p) => p.thumb} current={path} onOpen={(p) => { setPath(p.path); setOpen(true); }}
      />
    </div>
  );
}
