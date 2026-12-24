import './overview.css';
import { Glyph, href, Loaded, Notice, Panel, useApi, useStatus, useTexts, type IconEntry, type SiteStatus, type Values } from '@admin';
import { Lists, statusKind, Time, useStatusText } from '../../shell/StatusLine';

const texts = {
  en: {
    state: 'State of the website', last: 'Last build', content: 'Contents', clean: 'The last build had no problems and no notes.',
    twoFactor: 'Protect the panel with a second factor', twoFactorText: 'Then a stolen password is not enough to log in.', set: 'Set it up',
    icons: 'Content', off: 'switched off', hidden: 'without an icon', problem: 'has a problem', none: 'There are no icons yet.', tasks: 'What do you want to do?',
    open: 'Open the website', add: 'Add an icon', order: 'Sort the icons', site: 'Title, colors, background',
  },
  de: {
    state: 'Zustand der Website', last: 'Letzter Bau', content: 'Inhalt', clean: 'Beim letzten Bau gab es keine Probleme und keine Hinweise.',
    twoFactor: 'Schütze das Panel mit einem zweiten Faktor', twoFactorText: 'Dann reicht ein gestohlenes Passwort nicht zum Anmelden.', set: 'Einrichten',
    icons: 'Inhalte', off: 'ausgeschaltet', hidden: 'ohne Icon', problem: 'hat ein Problem', none: 'Es gibt noch keine Icons.', tasks: 'Was möchtest du tun?',
    open: 'Website öffnen', add: 'Icon hinzufügen', order: 'Icons sortieren', site: 'Titel, Farben, Hintergrund',
  },
};
const kinds = { ok: 'ok', building: 'info', waiting: 'info', error: 'error', unknown: 'warning', unreachable: 'error', late: 'warning' } as const;

function Overview() {
  const t = useTexts(texts);
  const text = useStatusText();
  const status: SiteStatus = useStatus();
  const security = useApi<{ twoFactor: boolean }>('/api/security');
  const icons = useApi<{ icons: IconEntry[] }>('/api/icons');
  const site = useApi<{ values: Values }>('/api/site');
  const url = String(site.data?.values.url ?? '');
  const { problems = [], warnings = [] } = status;
  return (
    <>
      <Panel title={t.state}>
        <Notice kind={kinds[statusKind(status)]}>{text(status)}</Notice>
        {status.time && (
          <dl className="facts">
            <dt>{t.last}</dt><dd><Time iso={status.time} /></dd>
            {status.summary && <><dt>{t.content}</dt><dd>{status.summary}</dd></>}
          </dl>
        )}
        <Lists problems={problems} warnings={warnings} />
        {status.time && !problems.length && !warnings.length && <p className="muted">{t.clean}</p>}
      </Panel>
      <Panel title={t.tasks}>
        <div className="overview-tasks">
          <a className="btn" href={href('desktop', 'add')}>+ {t.add}</a>
          <a className="btn" href={href('desktop')}>{t.order}</a>
          <a className="btn" href={href('site')}>{t.site}</a>
          {/^https?:\/\//.test(url) && <a className="btn" href={url} target="_blank" rel="noopener noreferrer">{t.open} ↗</a>}
        </div>
      </Panel>
      <Panel title={t.icons}>
        <Loaded from={icons}>
          {(data) => (data.icons.length ? (
            <ul className="overview-icons">
              {data.icons.map((i) => (
                <li key={i.id}>
                  <a href={href('icons', i.id)}>
                    <Glyph icon={i.icon} />
                    <span className="overview-label">
                      {i.label}
                      {i.state !== 'shown' && <small className="muted">{t[i.state]}</small>}
                      {i.problem && <small className="overview-problem">{t.problem}</small>}
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          ) : <p className="muted">{t.none}</p>)}
        </Loaded>
      </Panel>
      {security.data?.twoFactor === false && (
        <Notice kind="info" title={t.twoFactor}><p>{t.twoFactorText} <a href={href('security')}>{t.set}</a></p></Notice>
      )}
    </>
  );
}

export default { path: 'overview', label: { en: 'Overview', de: 'Übersicht' }, group: 'main', order: 0, icon: '▣', component: Overview };
