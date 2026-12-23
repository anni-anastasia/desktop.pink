import { href, Notice, Panel, useApi, useStatus, useTexts, type SiteStatus } from '@admin';
import { Lists, statusKind, Time, useStatusText } from '../../shell/StatusLine';

const texts = {
  en: {
    state: 'State of the website', last: 'Last build', content: 'Content', clean: 'The last build had no problems and no notes.',
    twoFactor: 'Protect the panel with a second factor', twoFactorText: 'Then a stolen password is not enough to log in.', set: 'Set it up',
  },
  de: {
    state: 'Zustand der Website', last: 'Letzter Bau', content: 'Inhalt', clean: 'Beim letzten Bau gab es keine Probleme und keine Hinweise.',
    twoFactor: 'Schütze das Panel mit einem zweiten Faktor', twoFactorText: 'Dann reicht ein gestohlenes Passwort nicht zum Anmelden.', set: 'Einrichten',
  },
};
const kinds = { ok: 'ok', building: 'info', waiting: 'info', error: 'error', unknown: 'warning', unreachable: 'error', late: 'warning' } as const;

function Overview() {
  const t = useTexts(texts);
  const text = useStatusText();
  const status: SiteStatus = useStatus();
  const security = useApi<{ twoFactor: boolean }>('/api/security');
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
      {security.data?.twoFactor === false && (
        <Notice kind="info" title={t.twoFactor}><p>{t.twoFactorText} <a href={href('security')}>{t.set}</a></p></Notice>
      )}
    </>
  );
}

export default { path: 'overview', label: { en: 'Overview', de: 'Übersicht' }, group: 'main', order: 0, icon: '▣', component: Overview };
