import { useEffect, useId, useRef, useState } from 'react';
import { useLang, useTexts } from '../lang';
import { useStatus, type SiteStatus } from '../status';
import { Button, Notice } from '../ui';

const texts = {
  en: {
    ok: 'Website is online', building: 'Website is being built …', waiting: 'Saved, waiting for the build …', error: 'Build failed, the previous version is online',
    unknown: 'State of the website is unknown', unreachable: 'No connection to the panel', late: 'Saved, but nothing was built yet. Is the container of the website running?',
    problems: 'Problems', notes: 'Notes', close: 'Close', region: 'State of the website',
  },
  de: {
    ok: 'Website ist online', building: 'Website wird gebaut …', waiting: 'Gespeichert, warte auf den Bau …', error: 'Bau fehlgeschlagen, die vorige Version ist online',
    unknown: 'Zustand der Website unbekannt', unreachable: 'Keine Verbindung zum Panel', late: 'Gespeichert, aber noch nichts gebaut. Läuft der Container der Website?',
    problems: 'Probleme', notes: 'Hinweise', close: 'Schließen', region: 'Zustand der Website',
  },
};

export type StatusKind = 'ok' | 'building' | 'waiting' | 'error' | 'unknown' | 'unreachable' | 'late';
export function statusKind(s: SiteStatus): StatusKind {
  if (!s.reachable) return 'unreachable';
  if (s.late) return 'late';
  return s.waiting && s.state !== 'building' ? 'waiting' : s.state;
}
export const useStatusText = () => { const t = useTexts(texts); return (s: SiteStatus) => t[statusKind(s)]; };

export function Time({ iso }: { iso?: string }) {
  const lang = useLang();
  const date = iso ? new Date(iso) : null;
  if (!date || Number.isNaN(date.getTime())) return null;
  const today = date.toDateString() === new Date().toDateString();
  return <time dateTime={iso}>{date.toLocaleString(lang, today ? { timeStyle: 'short' } : { dateStyle: 'medium', timeStyle: 'short' })}</time>;
}

export function StatusLine() {
  const t = useTexts(texts);
  const text = useStatusText();
  const status = useStatus();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();
  const { problems = [], warnings = [] } = status;
  const kind = statusKind(status);
  // While building, the lists belong to the previous build.
  const count = [problems.length && `${t.problems}: ${problems.length}`, warnings.length && `${t.notes}: ${warnings.length}`].filter(Boolean).join(', ');
  useEffect(() => { if (!count) setOpen(false); }, [count]);
  return (
    <footer className="statusbar" aria-label={t.region}>
      {open && (
        <div
          className="status-details" id={id} tabIndex={-1}
          onKeyDown={(e) => { if (e.key === 'Escape') { setOpen(false); button.current?.focus(); } }}
        >
          <Lists problems={problems} warnings={warnings} />
          <div className="buttons end"><Button onClick={() => { setOpen(false); button.current?.focus(); }}>{t.close}</Button></div>
        </div>
      )}
      <span className={`status-dot ${kind}`} aria-hidden="true" />
      <span className="status-text" role="status">{text(status)}</span>
      {count && <Button ref={button} className="status-more" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>{count}</Button>}
      <span className="status-time muted"><Time iso={status.time} /></span>
    </footer>
  );
}

export function Lists({ problems, warnings }: { problems: string[]; warnings: string[] }) {
  const t = useTexts(texts);
  return (
    <>
      {problems.length > 0 && <Notice kind="error" title={t.problems}><ul>{problems.map((p, i) => <li key={i}>{p}</li>)}</ul></Notice>}
      {warnings.length > 0 && <Notice kind="warning" title={t.notes}><ul>{warnings.map((p, i) => <li key={i}>{p}</li>)}</ul></Notice>}
    </>
  );
}
