// Old versions of texts, and the trash.
import { useMemo, useState } from 'react';
import { api, Button, confirmDialog, href, Loaded, messageOf, navigate, Notice, Panel, toast, useApi, useLang, useTexts } from '@admin';
import { compare, shorten } from './diff.mjs';
import './history.css';

const texts = {
  en: {
    texts: 'Old versions', deleted: 'Trash', kind: 'Show', filter: 'Filter by path', filterHint: 'for example blog/posts',
    textHelp: 'Before every change, the panel keeps the old text: the last 30 versions of each file. After a file was moved, its older versions stay at the old path.',
    trashHelp: 'Deleted and replaced files stay here for 30 days.', empty: 'Nothing here yet.', none: 'Nothing found.', more: 'Show more',
    look: 'Compare', restore: 'Restore', restoreTitle: 'Restore this?', folder: 'Folder',
    restoreText: (p: string) => `"${p}" gets the old content back and the website is updated. What is there now is kept, so you can go back.`,
    restored: (p: string) => `Restored: ${p}`, back: 'Back to the list', gone: 'This version does not exist any more.',
    noText: 'This is not a text, so it cannot be shown here. It can be restored.', isFolder: 'This is a folder. It is restored with everything in it.', noCurrent: 'There is no such text at this place now. This is its old content:',
    same: 'This version is the same as the current text.', legend: 'Restoring changes the current text like this:', add: 'comes back', remove: 'goes away', gap: (n: number) => `${n} unchanged ${n === 1 ? 'line' : 'lines'}`, whole: 'Show the whole text', changes: 'Show only changes',
  },
  de: {
    texts: 'Alte Versionen', deleted: 'Papierkorb', kind: 'Anzeigen', filter: 'Nach Pfad filtern', filterHint: 'zum Beispiel blog/posts',
    textHelp: 'Vor jeder Änderung hebt das Panel den alten Text auf: die letzten 30 Versionen jeder Datei. Nach dem Verschieben bleiben ältere Versionen beim alten Pfad.',
    trashHelp: 'Gelöschte und ersetzte Dateien bleiben hier 30 Tage.', empty: 'Noch nichts da.', none: 'Nichts gefunden.', more: 'Mehr anzeigen',
    look: 'Vergleichen', restore: 'Wiederherstellen', restoreTitle: 'Wiederherstellen?', folder: 'Ordner',
    restoreText: (p: string) => `„${p}“ bekommt den alten Inhalt zurück und die Website wird aktualisiert. Der jetzige Stand bleibt erhalten, du kannst also zurück.`,
    restored: (p: string) => `Wiederhergestellt: ${p}`, back: 'Zurück zur Liste', gone: 'Diese Version gibt es nicht mehr.',
    noText: 'Das ist kein Text und kann hier nicht gezeigt werden. Wiederherstellen geht trotzdem.', isFolder: 'Das ist ein Ordner. Er wird mit allem darin wiederhergestellt.', noCurrent: 'An dieser Stelle gibt es gerade keinen solchen Text. Das ist der alte Inhalt:',
    same: 'Diese Version ist gleich wie der jetzige Text.', legend: 'Wiederherstellen ändert den jetzigen Text so:', add: 'kommt zurück', remove: 'fällt weg', gap: (n: number) => `${n} ${n === 1 ? 'Zeile' : 'Zeilen'} unverändert`, whole: 'Ganzen Text zeigen', changes: 'Nur Änderungen zeigen',
  },
};

interface Entry { id: string; path: string; time: string; kind: 'text' | 'deleted'; size: number; dir: boolean }
const STEP = 50;
const isText = /\.(md|ya?ml|txt|json|css|html?|svg)$/i;
const size = (n: number, lang: string) => (n < 1000 ? `${n} B` : n < 1_000_000 ? `${(n / 1024).toLocaleString(lang, { maximumFractionDigits: 1 })} KB` : `${(n / 1024 ** 2).toLocaleString(lang, { maximumFractionDigits: 1 })} MB`);
const time = (s: string, lang: string) => new Date(s).toLocaleString(lang, { dateStyle: 'medium', timeStyle: 'short' });

// Kept outside, so that the list looks the same after going back to it.
let lastKind: Entry['kind'] = 'text';
let lastFilter = '';

async function restore(entry: Entry, t: typeof texts.en) {
  if (!await confirmDialog({ title: t.restoreTitle, text: t.restoreText(entry.path), confirm: t.restore })) return false;
  try {
    const { path } = await api.post<{ path: string }>(`/api/history/${encodeURIComponent(entry.id)}/restore`);
    toast(t.restored(path), 'ok');
    return true;
  } catch (e) {
    toast(messageOf(e), 'error');
    return false;
  }
}

function History({ rest }: { rest: string[] }) {
  const list = useApi<{ entries: Entry[] }>('/api/history');
  return <Loaded from={list}>{({ entries }) => (rest[0] ? <Version entry={entries.find((e) => e.id === rest[0])} /> : <List entries={entries} reload={list.reload} />)}</Loaded>;
}

function List({ entries, reload }: { entries: Entry[]; reload: () => void }) {
  const t = useTexts(texts);
  const lang = useLang();
  const [kind, setKind] = useState(lastKind);
  const [filter, setFilter] = useState(lastFilter);
  const [count, setCount] = useState(STEP);
  lastKind = kind;
  lastFilter = filter;
  const mine = entries.filter((e) => e.kind === kind);
  const found = mine.filter((e) => e.path.toLowerCase().includes(filter.trim().toLowerCase()));
  return (
    <Panel title={t[kind === 'text' ? 'texts' : 'deleted']} help={kind === 'text' ? t.textHelp : t.trashHelp}>
      <div className="history-bar">
        <div className="buttons" role="group" aria-label={t.kind}>
          {(['text', 'deleted'] as const).map((k) => (
            <Button key={k} className="history-kind" aria-pressed={kind === k} onClick={() => { setKind(k); setCount(STEP); }}>{t[k === 'text' ? 'texts' : 'deleted']} ({entries.filter((e) => e.kind === k).length})</Button>
          ))}
        </div>
        <input className="input" type="search" aria-label={t.filter} placeholder={`${t.filter}, ${t.filterHint}`} value={filter} onChange={(e) => { setFilter(e.target.value); setCount(STEP); }} />
      </div>
      {found.length ? (
        <ul className="history-list">
          {found.slice(0, count).map((e) => (
            <li key={e.id}>
              <div className="grow">
                <strong>{e.path}{e.dir && '/'}</strong>
                <span className="muted">{time(e.time, lang)} · {e.dir && `${t.folder}, `}{size(e.size, lang)}</span>
              </div>
              <div className="buttons">
                {!e.dir && isText.test(e.path) && <a className="btn" href={href('history', e.id)} aria-label={`${t.look}: ${e.path}, ${time(e.time, lang)}`}>{t.look}</a>}
                <Button aria-label={`${t.restore}: ${e.path}, ${time(e.time, lang)}`} onClick={async () => { if (await restore(e, t)) reload(); }}>{t.restore}</Button>
              </div>
            </li>
          ))}
        </ul>
      ) : <p className="muted">{mine.length ? t.none : t.empty}</p>}
      {found.length > count && <Button onClick={() => setCount(count + STEP)}>{t.more} ({found.length - count})</Button>}
    </Panel>
  );
}

function Version({ entry }: { entry?: Entry }) {
  const t = useTexts(texts);
  const lang = useLang();
  const back = <p className="history-back"><a className="btn" href={href('history')}>← {t.back}</a></p>;
  const version = useApi<{ text: string | null; current: string | null }>(entry && !entry.dir ? `/api/history/${encodeURIComponent(entry.id)}` : null);
  if (!entry) return <>{back}<Notice kind="warning">{t.gone}</Notice></>;
  return (
    <>
      {back}
      <Panel
        title={entry.path} help={`${time(entry.time, lang)} · ${size(entry.size, lang)}`}
        actions={<Button kind="primary" onClick={async () => { if (await restore(entry, t)) navigate('history'); }}>{t.restore}</Button>}
      >
        {entry.dir ? <p>{t.isFolder}</p> : (
          <Loaded from={version}>
            {({ text, current }) => (text === null ? <p>{t.noText}</p>
              : current === null ? <><p>{t.noCurrent}</p><pre className="history-text" tabIndex={0}>{text}</pre></>
              : <Difference before={current} after={text} />)}
          </Loaded>
        )}
      </Panel>
    </>
  );
}

function Difference({ before, after }: { before: string; after: string }) {
  const t = useTexts(texts);
  const [whole, setWhole] = useState(false);
  const lines = useMemo(() => compare(before, after), [before, after]);
  const same = lines.every((l) => l.kind === 'same');
  return (
    <>
      {same ? <p>{t.same}</p> : <p>{t.legend} <span className="history-key add">+ {t.add}</span> <span className="history-key remove">− {t.remove}</span></p>}
      <pre className="history-text" tabIndex={0}>
        {(whole || same ? lines : shorten(lines)).map((l, i) => (l.kind === 'gap'
          ? <span key={i} className="history-line gap">⋯ {t.gap(l.count)}{'\n'}</span>
          : (
            <span key={i} className={`history-line ${l.kind}`}>
              <span className="history-sign">{{ same: ' ', add: '+', remove: '−' }[l.kind]}</span>{l.text}{'\n'}
            </span>
          )))}
      </pre>
      {!same && <Button aria-pressed={whole} onClick={() => setWhole(!whole)}>{whole ? t.changes : t.whole}</Button>}
    </>
  );
}

export default { path: 'history', label: { en: 'History', de: 'Verlauf' }, group: 'system', order: 20, icon: '↺', component: History };
