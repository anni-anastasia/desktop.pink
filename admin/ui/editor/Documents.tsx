import { useState } from 'react';
import { flushSync } from 'react-dom';
import { api, messageOf, useApi } from '../api';
import { confirmDialog } from '../dialog';
import { SaveBar, useDraft } from '../draft';
import { useSubmit } from '../files/Files';
import { join } from '../files/logic.mjs';
import { Modal } from '../files/Modal';
import { SchemaForm } from '../form/SchemaForm';
import { problemsBelow } from '../form/logic.mjs';
import { Input } from '../form/widgets';
import { getLang, useLang, useTexts } from '../lang';
import { href, navigate } from '../router';
import { toast } from '../toast';
import type { DocumentArea, FieldInfo, Values } from '../types';
import { Button, Field, Loaded, Notice, Panel } from '../ui';
import { errorText } from '../errors';
import { slugOf } from './commands.mjs';
import { MarkdownEditor } from './MarkdownEditor';
import './editor.css';

export interface DocumentsProps {
  /** Icon, for example "blog". */
  id: string;
  area: DocumentArea;
  /** Slug of the open document, from the address #/icons/<id>/<folder>/<slug>. */
  open?: string;
}

const texts = {
  en: {
    create: 'New', search: 'Search', empty: 'Nothing here yet.', none: 'Nothing found.', draft: 'Draft', broken: 'Cannot be read:', noHeader: 'This file has no header, so the website cannot be built with it.',
    title: 'Title', slug: 'Address', slugHelp: 'Small letters, digits and hyphens. It is part of the link.', slugError: 'Only small letters, digits and single hyphens are possible.',
    createHelp: 'It starts as a draft and is not on the website until you switch that off.', make: 'Create', cancel: 'Cancel', rename: 'Change address', remove: 'Delete',
    renameHelp: 'Links to the old address stop working. Images move along.', renamed: 'Address changed.', deleteTitle: (n: string) => `Delete "${n}"?`,
    deleteText: 'Its images are deleted too. Everything stays in the trash for 30 days, see "History".', deleted: 'Deleted. You find it in the trash under "History".',
    back: 'All', missing: 'This document does not exist (any more).', details: 'Details', text: 'Text', placeholder: 'Write something …',
    draftHelp: 'A draft is saved, but not shown on the website.', isDraft: 'Draft, not on the website', isOnline: 'Saving publishes the changes',
    single: 'This text is a single file. It needs a folder of its own before images can be added. Its address stays the same.', makeFolder: 'Create folder', saveFirst: 'Please save or discard your changes first.', folderMade: 'Folder created.',
  },
  de: {
    create: 'Neu', search: 'Suchen', empty: 'Noch nichts da.', none: 'Nichts gefunden.', draft: 'Entwurf', broken: 'Nicht lesbar:', noHeader: 'Diese Datei hat keinen Kopf, damit kann die Website nicht gebaut werden.',
    title: 'Titel', slug: 'Adresse', slugHelp: 'Kleine Buchstaben, Ziffern und Bindestriche. Sie ist ein Teil des Links.', slugError: 'Nur kleine Buchstaben, Ziffern und einzelne Bindestriche sind möglich.',
    createHelp: 'Es beginnt als Entwurf und ist erst auf der Website, wenn du das ausschaltest.', make: 'Anlegen', cancel: 'Abbrechen', rename: 'Adresse ändern', remove: 'Löschen',
    renameHelp: 'Links auf die alte Adresse funktionieren dann nicht mehr. Bilder ziehen mit um.', renamed: 'Adresse geändert.', deleteTitle: (n: string) => `„${n}“ löschen?`,
    deleteText: 'Die Bilder dazu werden auch gelöscht. Alles bleibt 30 Tage im Papierkorb, siehe „Verlauf“.', deleted: 'Gelöscht. Du findest es im Papierkorb unter „Verlauf“.',
    back: 'Alle', missing: 'Dieses Dokument gibt es nicht (mehr).', details: 'Angaben', text: 'Text', placeholder: 'Schreib etwas …',
    draftHelp: 'Ein Entwurf wird gespeichert, aber nicht auf der Website gezeigt.', isDraft: 'Entwurf, nicht auf der Website', isOnline: 'Speichern veröffentlicht die Änderungen',
    single: 'Dieser Text ist eine einzelne Datei. Für Bilder braucht er erst einen eigenen Ordner. Seine Adresse bleibt gleich.', makeFolder: 'Ordner anlegen', saveFirst: 'Bitte speichere oder verwirf zuerst deine Änderungen.', folderMade: 'Ordner angelegt.',
  },
};

interface Doc { slug: string; path: string; header: Values | null; folder: boolean; problem?: { code: string; details?: unknown } }
const listUrl = (id: string, area: DocumentArea) => `/api/documents?id=${encodeURIComponent(id)}&folder=${encodeURIComponent(area.folder)}`;
const text = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '');
const nameOf = (doc: Doc) => text(doc.header?.title) || doc.slug;
const showDate = (v: unknown, lang: string) => {
  const m = /^(\d{4})-(\d\d?)-(\d\d?)$/.exec(text(v));
  return m ? new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString(lang, { dateStyle: 'medium' }) : text(v);
};

/** List of the documents of a folder, or one of them in the editor. */
export function Documents({ id, area, open }: DocumentsProps) {
  const t = useTexts(texts);
  const list = useApi<{ documents: Doc[] }>(listUrl(id, area));
  if (open === undefined) return <List id={id} area={area} list={list} />;
  return (
    <Loaded from={list}>
      {({ documents }) => {
        const doc = documents.find((d) => d.slug === open);
        const back = <p className="editor-back"><a className="btn" href={href('icons', id)}>← {t.back}: {area.title}</a></p>;
        if (!doc) return <>{back}<Notice kind="warning">{t.missing}</Notice></>;
        if (doc.problem) return <>{back}<Broken doc={doc} /></>;
        return <>{back}<Document key={doc.path} id={id} area={area} doc={doc} reload={list.reload} /></>;
      }}
    </Loaded>
  );
}

function Broken({ doc }: { doc: Doc }) {
  const t = useTexts(texts);
  const lang = useLang();
  return <Notice kind="error" title={`${t.broken} ${doc.path}`}><p>{errorText(lang, doc.problem!.code, doc.problem!.code, doc.problem!.details)}</p></Notice>;
}

/* ---------- List ---------- */

function List({ id, area, list }: { id: string; area: DocumentArea; list: ReturnType<typeof useApi<{ documents: Doc[] }>> }) {
  const t = useTexts(texts);
  const lang = useLang();
  const [search, setSearch] = useState('');
  const [dialog, setDialog] = useState<'new' | Doc | null>(null);
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  return (
    <Panel title={area.title} help={area.help} actions={<Button kind="primary" onClick={() => setDialog('new')}>+ {t.create}</Button>}>
      <Loaded from={list}>
        {({ documents }) => {
          // Newest first, those without a date on top: they are being written.
          const sorted = [...documents].sort((a, b) => (text(b.header?.date) || '9').localeCompare(text(a.header?.date) || '9') || nameOf(a).localeCompare(nameOf(b)));
          const shown = sorted.filter((d) => {
            const all = `${d.slug} ${Object.values(d.header ?? {}).flat().map(text).join(' ')}`.toLowerCase();
            return words.every((w) => all.includes(w));
          });
          return (
            <>
              {documents.length > 5 && <input className="input editor-search" type="search" aria-label={t.search} placeholder={t.search} value={search} onChange={(e) => setSearch(e.target.value)} />}
              {shown.length ? (
                <ul className="editor-docs">
                  {shown.map((d) => (
                    <li key={d.path}>
                      <a href={href('icons', id, area.folder, d.slug)}>
                        <strong>{nameOf(d)}</strong>
                        <span className="muted">
                          {d.header?.draft === true && <span className="editor-badge">{t.draft}</span>}
                          {[showDate(d.header?.date, lang), d.slug].filter(Boolean).join(' · ')}
                        </span>
                        {d.problem ? <span className="field-error">{t.broken} {errorText(lang, d.problem.code, d.problem.code, d.problem.details)}</span>
                          : !d.header && <span className="field-error">{t.noHeader}</span>}
                      </a>
                      <div className="editor-doc-buttons">
                        <Button aria-label={`${t.rename}: ${nameOf(d)}`} title={t.rename} onClick={() => setDialog(d)}>✎</Button>
                        <Button aria-label={`${t.remove}: ${nameOf(d)}`} title={t.remove} onClick={async () => { if (await remove(d)) list.reload(); }}>×</Button>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : <p className="muted">{documents.length ? t.none : t.empty}</p>}
            </>
          );
        }}
      </Loaded>
      {dialog === 'new' && <Create id={id} area={area} onClose={() => setDialog(null)} />}
      {dialog && dialog !== 'new' && <Rename doc={dialog} onClose={() => setDialog(null)} onDone={() => { setDialog(null); list.reload(); }} />}
    </Panel>
  );
}

async function remove(doc: Doc) {
  const t = texts[getLang()];
  if (!await confirmDialog({ title: t.deleteTitle(nameOf(doc)), text: t.deleteText, confirm: t.remove, danger: true })) return false;
  try {
    await api.post('/api/documents/delete', { path: doc.path });
    toast(t.deleted, 'ok');
    return true;
  } catch (e) {
    toast(messageOf(e), 'error');
    return false;
  }
}

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10); };

function Create({ id, area, onClose }: { id: string; area: DocumentArea; onClose: () => void }) {
  const t = useTexts(texts);
  const [title, setTitle] = useState('');
  const [typed, setTyped] = useState<string | null>(null);
  const slug = typed ?? slugOf(title);
  const form = useSubmit(async () => {
    if (!SLUG.test(slug)) return form.setError(t.slugError);
    // A draft may be incomplete, so nothing else has to be asked here.
    const header: Values = { title: title.trim() || slug, draft: true };
    if (area.header.some((f) => f.path.join('.') === 'date')) header.date = today();
    await api.post('/api/documents', { id, folder: area.folder, slug, header });
    onClose();
    navigate('icons', id, area.folder, slug);
  });
  return (
    <Modal title={`${t.create}: ${area.title}`} onClose={onClose}>
      <form onSubmit={form.submit}>
        <p>{t.createHelp}</p>
        <Field label={t.title}>{(c) => <Input {...c} autoFocus autoComplete="off" value={title} onChange={(v) => setTitle(v ?? '')} />}</Field>
        <Field label={t.slug} help={t.slugHelp} error={form.error}>{(c) => <Input {...c} autoComplete="off" value={slug} onChange={(v) => setTyped(v || null)} />}</Field>
        <div className="buttons end">
          <Button onClick={onClose}>{t.cancel}</Button>
          <Button type="submit" kind="primary" busy={form.busy} disabled={!slug}>{t.make}</Button>
        </div>
      </form>
    </Modal>
  );
}

function Rename({ doc, onClose, onDone }: { doc: Doc; onClose: () => void; onDone: (slug: string) => void }) {
  const t = useTexts(texts);
  const [slug, setSlug] = useState(doc.slug);
  const form = useSubmit(async () => {
    if (!SLUG.test(slug)) return form.setError(t.slugError);
    if (slug !== doc.slug) {
      await api.post('/api/documents/rename', { path: doc.path, slug });
      toast(t.renamed, 'ok');
    }
    onDone(slug);
  });
  return (
    <Modal title={t.rename} onClose={onClose}>
      <form onSubmit={form.submit}>
        <p>{t.renameHelp}</p>
        <Field label={t.slug} help={t.slugHelp} error={form.error}>{(c) => <Input {...c} autoFocus autoComplete="off" value={slug} onChange={(v) => setSlug(v ?? '')} />}</Field>
        <div className="buttons end">
          <Button onClick={onClose}>{t.cancel}</Button>
          <Button type="submit" kind="primary" busy={form.busy} disabled={!slug}>{t.rename}</Button>
        </div>
      </form>
    </Modal>
  );
}

/* ---------- One document ---------- */

interface Answer { version: string; values: { header: Values; body: string } & Values }

function Document({ id, area, doc, reload }: { id: string; area: DocumentArea; doc: Doc; reload: () => void }) {
  const t = useTexts(texts);
  const draft = useDraft<Answer>(`/api/document?path=${encodeURIComponent(doc.path)}`);
  const [renaming, setRenaming] = useState(false);
  const header = (draft.values.header ?? {}) as Values;
  const body = text(draft.values.body);
  // Every document can be a draft, also if the module does not mention it.
  const fields: FieldInfo[] = area.header.some((f) => f.path.join('.') === 'draft') ? area.header : [
    ...area.header, { path: ['draft'], type: 'bool', widget: 'switch', label: t.draft, help: t.draftHelp, show: true, required: false },
  ];
  const clean = (act: () => void) => { if (draft.dirty) toast(t.saveFirst, 'error'); else act(); };
  const makeFolder = async () => {
    try {
      await api.post('/api/documents/rename', { path: doc.path, slug: doc.slug, folder: true });
      toast(t.folderMade, 'ok');
      reload();
    } catch (e) { toast(messageOf(e), 'error'); }
  };
  const folder = join(id, area.folder, doc.slug);
  return (
    <Loaded from={{ data: draft.data, error: draft.error, reload: draft.reload }}>
      {() => (
        <div className="editor-page">
          <Panel
            title={text(header.title) || doc.slug}
            actions={(
              <>
                <Button onClick={() => clean(() => setRenaming(true))}>{t.rename}</Button>
                <Button kind="danger" onClick={async () => { if (await remove(doc)) { flushSync(draft.discard); navigate('icons', id); } }}>{t.remove}</Button>
              </>
            )}
          >
            <p className="editor-state">
              {header.draft === true ? <><span className="editor-badge">{t.draft}</span> {t.isDraft}</> : t.isOnline}
              {' · '}<code>{doc.slug}</code>
            </p>
          </Panel>
          <SchemaForm
            sections={[{ title: t.details, fields }]} values={header} errors={problemsBelow(draft.problems, ['header'])} fileRoot={folder}
            onChange={(next) => draft.setValues({ ...draft.values, header: next })}
          />
          {area.body && (
            <Panel title={t.text}>
              {!doc.folder && <Notice><p>{t.single}</p><Button onClick={() => clean(makeFolder)}>{t.makeFolder}</Button></Notice>}
              <MarkdownEditor
                aria-label={t.text} icon={id} folder={doc.folder ? folder : undefined} value={body} placeholder={t.placeholder}
                onChange={(next) => draft.setValues({ ...draft.values, body: next })}
              />
            </Panel>
          )}
          <SaveBar {...draft} />
          {renaming && <Rename doc={doc} onClose={() => setRenaming(false)} onDone={(slug) => { setRenaming(false); if (slug !== doc.slug) navigate('icons', id, area.folder, slug); }} />}
        </div>
      )}
    </Loaded>
  );
}
