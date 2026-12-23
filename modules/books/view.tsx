import { useState } from 'react';
import { FileBrowser, folderOf, useFetch, type ModuleProps } from '@kit';
import { Reader } from './Reader';
import { START, type Book, type Entry, type Position } from './types';
import './style.css';

export default function Books(props: ModuleProps<object, { library: string }>) {
  const { site, data, strings, storage } = props;
  const library = useFetch<Entry[]>(data.library);
  const [open, setOpen] = useState<Entry | null>(null);
  const [folder, setFolder] = useState('');

  if (open) return <OpenBook {...props} key={open.path} entry={open} onShelf={() => { setFolder(folderOf(open.path)); setOpen(null); }} />;
  if (library.status === 'loading') return <p className="empty">{site.strings.loading}</p>;
  if (library.status === 'error') return <Failed site={site} retry={library.reload} />;

  const show = (entry: Entry) => {
    storage.set('last', entry.path);
    setOpen(entry);
  };
  const percent = (entry: Entry) => storage.get<Position | null>(`at:${entry.path}`, null)?.percent ?? null;
  const last = library.data.find((b) => b.path === storage.get<string | null>('last', null));
  return (
    <div className="books-shelf">
      {last && (
        <button className="btn books-resume" onClick={() => show(last)}>
          <span aria-hidden="true">▸</span>
          <span className="books-resume-text">{strings.resume}: {last.title}</span>
          <span>{percent(last) ?? 0} %</span>
        </button>
      )}
      <FileBrowser
        site={site} files={library.data} folder={folder} onFolder={setFolder} onOpen={show} layout="grid" icon={{ text: '▥' }}
        name={(b) => b.title} thumb={(b) => b.cover} current={last?.path}
        detail={(b) => {
          const read = percent(b);
          return <>{b.author}{read !== null && <span className="books-mark">{read} %</span>}</>;
        }}
      />
    </div>
  );
}

const Failed = ({ site, retry }: Pick<ModuleProps, 'site'> & { retry: () => void }) => (
  <p className="empty">{site.strings.load_failed} <button className="btn" onClick={retry}>{site.strings.retry}</button></p>
);

function OpenBook({ entry, onShelf, ...props }: ModuleProps<object, { library: string }> & { entry: Entry; onShelf: () => void }) {
  const { site, strings, active, storage } = props;
  const book = useFetch<Book>(entry.book);
  if (book.status === 'ok') {
    return <Reader book={book.data} start={storage.get(`at:${entry.path}`, START)} {...{ site, strings, active, storage, onShelf }} />;
  }
  return (
    <>
      <p><button className="btn" onClick={onShelf}>← {strings.shelf}</button></p>
      {book.status === 'error' ? <Failed site={site} retry={book.reload} /> : <p className="empty">{site.strings.loading}</p>}
    </>
  );
}
