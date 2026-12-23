import { useState, type FormEvent } from 'react';
import { api, ApiError, Button, confirmDialog, Field, Input, Loaded, messageOf, Notice, Panel, toast, useApi, useTexts, useUnsaved } from '@admin';
import { PasswordForm } from '../../session/PasswordForm';
import { Qr } from './Qr';

const texts = {
  en: {
    password: 'Password', changed: 'The password was changed. All other sessions have ended.',
    twoFactor: 'Second factor (2FA)', on: 'Switched on', off: 'Switched off', about: 'At the login, you also type a code from an app on your phone. Then a stolen password is not enough.',
    left: (n: number) => `Recovery codes left: ${n}`, few: 'Create new recovery codes before you run out of them.',
    start: 'Set up', yourPassword: 'Your password', next: 'Continue', cancel: 'Cancel', scan: 'Scan this code with an authenticator app, or type the secret into it.',
    qr: 'QR code for the authenticator app', secret: 'Secret', copy: 'Copy', copied: 'Copied.', noCopy: 'Copying did not work. Please select the text yourself.',
    code: 'Code from the app', codeOr: 'Code from the app or a recovery code', enable: 'Switch on', enabled: 'The second factor is switched on.', disabled: 'The second factor is switched off.',
    codes: 'Your recovery codes', codesText: 'With one of these codes you can log in without your phone. Each works once. They are shown only now, so keep them in a safe place.', download: 'Download', saved: 'I have saved them',
    codesLeave: 'The recovery codes are never shown again. Have you saved them?',
    renew: 'New recovery codes', renewText: 'The old recovery codes stop working.', disable: 'Switch off', disableText: 'After this, the password alone is enough to log in.',
    sessions: 'Sessions', count: (n: number) => (n === 1 ? 'Only this browser is logged in.' : `${n} browsers are logged in, including this one.`), end: 'End all other sessions', endText: 'All other browsers have to log in again.', ended: 'All other sessions have ended.',
  },
  de: {
    password: 'Passwort', changed: 'Das Passwort wurde geändert. Alle anderen Sitzungen sind beendet.',
    twoFactor: 'Zweiter Faktor (2FA)', on: 'Eingeschaltet', off: 'Ausgeschaltet', about: 'Beim Anmelden gibst du zusätzlich einen Code aus einer App auf deinem Handy ein. Dann reicht ein gestohlenes Passwort nicht.',
    left: (n: number) => `Übrige Wiederherstellungscodes: ${n}`, few: 'Erzeuge neue Wiederherstellungscodes, bevor sie aufgebraucht sind.',
    start: 'Einrichten', yourPassword: 'Dein Passwort', next: 'Weiter', cancel: 'Abbrechen', scan: 'Scanne diesen Code mit einer Authenticator-App oder gib dort das Geheimnis ein.',
    qr: 'QR-Code für die Authenticator-App', secret: 'Geheimnis', copy: 'Kopieren', copied: 'Kopiert.', noCopy: 'Kopieren hat nicht geklappt. Bitte markiere den Text selbst.',
    code: 'Code aus der App', codeOr: 'Code aus der App oder ein Wiederherstellungscode', enable: 'Einschalten', enabled: 'Der zweite Faktor ist eingeschaltet.', disabled: 'Der zweite Faktor ist ausgeschaltet.',
    codes: 'Deine Wiederherstellungscodes', codesText: 'Mit einem dieser Codes kannst du dich ohne dein Handy anmelden. Jeder gilt einmal. Sie werden nur jetzt gezeigt, also bewahre sie sicher auf.', download: 'Herunterladen', saved: 'Ich habe sie gesichert',
    codesLeave: 'Die Wiederherstellungscodes werden nie wieder gezeigt. Hast du sie gesichert?',
    renew: 'Neue Wiederherstellungscodes', renewText: 'Die alten Wiederherstellungscodes gelten dann nicht mehr.', disable: 'Ausschalten', disableText: 'Danach reicht das Passwort allein zum Anmelden.',
    sessions: 'Sitzungen', count: (n: number) => (n === 1 ? 'Nur dieser Browser ist angemeldet.' : `${n} Browser sind angemeldet, dieser mitgezählt.`), end: 'Alle anderen Sitzungen beenden', endText: 'Alle anderen Browser müssen sich neu anmelden.', ended: 'Alle anderen Sitzungen sind beendet.',
  },
};
interface Security { twoFactor: boolean; recoveryCodesLeft: number; sessions: number }

function useCopy() {
  const t = useTexts(texts);
  // Without HTTPS, browsers do not offer the clipboard at all.
  return async (text: string) => {
    try { await navigator.clipboard.writeText(text); toast(t.copied, 'ok'); } catch { toast(t.noCopy, 'error'); }
  };
}

/** Asks for password and/or code. send throws if they are wrong. */
function Proof({ password: withPassword, code: withCode, label, danger, send, cancel }: {
  password?: boolean; code?: string; label: string; danger?: boolean; send: (password: string, code: string) => Promise<void>; cancel?: () => void;
}) {
  const t = useTexts(texts);
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<{ at: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await send(password, code.trim());
    } catch (err) {
      setError({ at: err instanceof ApiError ? err.code : '', text: messageOf(err) });
      setBusy(false);
    }
  };
  const atPassword = withPassword && error?.at === 'wrong_password';
  const atCode = withCode && error?.at === 'wrong_code';
  return (
    <form onSubmit={submit} noValidate>
      {error && !atPassword && !atCode && <Notice kind="error">{error.text}</Notice>}
      {withPassword && <Field label={t.yourPassword} error={atPassword && error.text}>{(c) => <Input {...c} autoFocus type="password" name="password" autoComplete="current-password" value={password} onChange={(v) => setPassword(v ?? '')} />}</Field>}
      {withCode && <Field label={withCode} error={atCode && error.text}>{(c) => <Input {...c} autoFocus={!withPassword} name="code" autoComplete="one-time-code" inputMode={withPassword ? 'text' : 'numeric'} value={code} onChange={(v) => setCode(v ?? '')} />}</Field>}
      <div className="buttons">
        <Button type="submit" kind={danger ? 'danger' : 'primary'} busy={busy}>{label}</Button>
        {cancel && <Button onClick={cancel}>{t.cancel}</Button>}
      </div>
    </form>
  );
}

function Codes({ codes, done }: { codes: string[]; done: () => void }) {
  const t = useTexts(texts);
  const copy = useCopy();
  useUnsaved(true, undefined, t.codesLeave);
  const text = `${codes.join('\n')}\n`;
  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    Object.assign(document.createElement('a'), { href: url, download: 'desktop.pink-recovery-codes.txt' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };
  return (
    <>
      <Notice kind="warning" title={t.codes} live><p>{t.codesText}</p></Notice>
      <ul className="codes">{codes.map((c) => <li key={c}><code>{c}</code></li>)}</ul>
      <div className="buttons">
        <Button onClick={() => copy(text)}>{t.copy}</Button>
        <Button onClick={download}>{t.download}</Button>
        <Button kind="primary" onClick={done}>{t.saved}</Button>
      </div>
    </>
  );
}

type Step = { name: 'none' | 'password' | 'renew' | 'disable' } | { name: 'scan'; secret: string; uri: string } | { name: 'codes'; codes: string[] };

function TwoFactor({ data, reload }: { data: Security; reload: () => void }) {
  const t = useTexts(texts);
  const copy = useCopy();
  const [step, setStep] = useState<Step>({ name: 'none' });
  const none = () => setStep({ name: 'none' });
  const showCodes = ({ recoveryCodes }: { recoveryCodes: string[] }) => { setStep({ name: 'codes', codes: recoveryCodes }); reload(); };

  if (step.name === 'codes') return <Codes codes={step.codes} done={none} />;
  if (step.name === 'password') {
    return <Proof key="password" password label={t.next} cancel={none} send={async (password) => setStep({ name: 'scan', ...await api.post<{ secret: string; uri: string }>('/api/2fa/setup', { password }) })} />;
  }
  if (step.name === 'scan') {
    return (
      <>
        <p>{t.scan}</p>
        <Qr text={step.uri} label={t.qr} />
        <p>{t.secret}: <code className="secret">{step.secret.replace(/(.{4})(?=.)/g, '$1 ')}</code> <Button onClick={() => copy(step.secret)}>{t.copy}</Button></p>
        <Proof
          key="scan" code={t.code} label={t.enable} cancel={none}
          send={async (_, code) => { showCodes(await api.post('/api/2fa/enable', { code })); toast(t.enabled, 'ok'); }}
        />
      </>
    );
  }
  if (step.name === 'renew') {
    return <><p>{t.renewText}</p><Proof key="renew" password code={t.codeOr} label={t.renew} cancel={none} send={async (password, code) => showCodes(await api.post('/api/2fa/recovery', { password, code }))} /></>;
  }
  if (step.name === 'disable') {
    return (
      <>
        <p>{t.disableText}</p>
        <Proof key="disable" password code={t.codeOr} label={t.disable} danger cancel={none} send={async (password, code) => { await api.post('/api/2fa/disable', { password, code }); none(); reload(); toast(t.disabled); }} />
      </>
    );
  }
  return data.twoFactor ? (
    <>
      <Notice kind="ok">{t.on}</Notice>
      <p>{t.left(data.recoveryCodesLeft)}</p>
      {data.recoveryCodesLeft < 3 && <Notice kind="warning">{t.few}</Notice>}
      <div className="buttons">
        <Button onClick={() => setStep({ name: 'renew' })}>{t.renew}</Button>
        <Button kind="danger" onClick={() => setStep({ name: 'disable' })}>{t.disable}</Button>
      </div>
    </>
  ) : (
    <>
      <Notice kind="info" title={t.off}><p>{t.about}</p></Notice>
      <div className="buttons"><Button kind="primary" onClick={() => setStep({ name: 'password' })}>{t.start}</Button></div>
    </>
  );
}

function SecurityPage() {
  const t = useTexts(texts);
  const security = useApi<Security>('/api/security');
  const end = async () => {
    if (!await confirmDialog({ title: t.end, text: t.endText, confirm: t.end, danger: true })) return;
    try { await api.post('/api/sessions/end'); toast(t.ended, 'ok'); security.reload(); } catch (e) { toast(messageOf(e), 'error'); }
  };
  return (
    <>
      <Panel title={t.twoFactor}><Loaded from={security}>{(data) => <TwoFactor data={data} reload={security.reload} />}</Loaded></Panel>
      <Panel title={t.password}><PasswordForm done={() => { toast(t.changed, 'ok'); security.reload(); }} /></Panel>
      <Panel title={t.sessions}>
        <Loaded from={security}>
          {(data) => <><p>{t.count(data.sessions)}</p><div className="buttons"><Button onClick={end}>{t.end}</Button></div></>}
        </Loaded>
      </Panel>
    </>
  );
}

export default { path: 'security', label: { en: 'Security', de: 'Sicherheit' }, group: 'system', order: 10, icon: '⚿', component: SecurityPage };
