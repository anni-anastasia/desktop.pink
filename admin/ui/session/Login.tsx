import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError, messageOf, request } from '../api';
import { Input } from '../form/widgets';
import { useTexts } from '../lang';
import { LangButton } from '../shell/LangButton';
import type { Session } from '../types';
import { Button, Field, Notice } from '../ui';
import { AccountName, PasswordForm } from './PasswordForm';
import { loginCount, session, setSession } from './session';

const texts = {
  en: {
    title: 'Log in', again: 'Your session has ended', againText: 'Log in to continue. What you typed is still there.', password: 'Password', code: 'Code from your app', codeHelp: 'The 6 digits of your authenticator app.',
    recovery: 'Recovery code', recoveryHelp: 'Each recovery code works only once.', useRecovery: 'Use a recovery code', useApp: 'Use a code from the app', back: 'Back', submit: 'Log in',
    first: 'Choose your own password', firstText: 'The first password was printed in the log, where others may be able to read it. It only works until you choose your own.',
    insecure: 'This connection is not encrypted', insecureText: 'Without HTTPS, others in the same network can read your password. Only continue in a network that you trust, or use HTTPS or an SSH tunnel.',
    wait: (s: number) => `Too many attempts. Wait ${s} s.`,
  },
  de: {
    title: 'Anmelden', again: 'Deine Sitzung ist beendet', againText: 'Melde dich an, um weiterzumachen. Deine Eingaben sind noch da.', password: 'Passwort', code: 'Code aus deiner App', codeHelp: 'Die 6 Ziffern aus deiner Authenticator-App.',
    recovery: 'Wiederherstellungscode', recoveryHelp: 'Jeder Wiederherstellungscode funktioniert nur einmal.', useRecovery: 'Wiederherstellungscode verwenden', useApp: 'Code aus der App verwenden', back: 'Zurück', submit: 'Anmelden',
    first: 'Wähle ein eigenes Passwort', firstText: 'Das erste Passwort stand im Log, wo es vielleicht auch andere lesen können. Es gilt nur, bis du ein eigenes gewählt hast.',
    insecure: 'Diese Verbindung ist nicht verschlüsselt', insecureText: 'Ohne HTTPS können andere im selben Netzwerk dein Passwort mitlesen. Mach nur in einem Netzwerk weiter, dem du vertraust, oder nutze HTTPS oder einen SSH-Tunnel.',
    wait: (s: number) => `Zu viele Versuche. Warte ${s} s.`,
  },
};

/** Covers everything, also open dialogs. The page behind it stays as it is. */
export function Login() {
  const t = useTexts(texts);
  const current = session.use()!;
  const dialog = useRef<HTMLDialogElement>(null);
  const [password, setPassword] = useState('');
  const first = current.state === 'change-password';
  const title = first ? t.first : loginCount() ? t.again : t.title;

  // In a layout effect, because closing gives the focus back only while the dialog is still in the page.
  useLayoutEffect(() => {
    const d = dialog.current!;
    if (!d.open) d.showModal();
    return () => d.close();
  }, []);
  // The browser would choose the first button.
  useEffect(() => { dialog.current!.querySelector<HTMLInputElement>('.field input')?.focus(); }, [first]);
  return (
    <dialog
      ref={dialog} className="login" aria-labelledby="login-title"
      onCancel={(e) => e.preventDefault()}
      // Some browsers close it at the second Escape, no matter what.
      onClose={(e) => {
        const d = e.currentTarget;
        if (!d.isConnected || session.get()?.state === 'ok') return;
        d.showModal();
        d.querySelector<HTMLInputElement>('.field input')?.focus();
      }}
    >
      <div className="window">
        <div className="titlebar"><h1 className="title" id="login-title">{title}</h1><LangButton /></div>
        <div className="dialog-body">
          {!current.secure && <Notice kind="warning" title={t.insecure}><p>{t.insecureText}</p></Notice>}
          {first ? (
            <>
              <p>{t.firstText}</p>
              <PasswordForm known={password || undefined} done={setSession} />
            </>
          ) : (
            <>
              {loginCount() > 0 && <p>{t.againText}</p>}
              <LoginForm password={password} setPassword={setPassword} />
            </>
          )}
        </div>
      </div>
    </dialog>
  );
}

function LoginForm({ password, setPassword }: { password: string; setPassword: (v: string) => void }) {
  const t = useTexts(texts);
  const [step, setStep] = useState<'password' | 'code' | 'recovery'>('password');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [until, setUntil] = useState(0);
  const [left, setLeft] = useState(0);
  const form = useRef<HTMLFormElement>(null);

  // Also after an error, so that the next attempt can be typed right away.
  useEffect(() => { if (!busy) form.current?.querySelector<HTMLInputElement>('.field input')?.focus(); }, [step, busy]);
  useEffect(() => {
    if (!until) return;
    const tick = () => {
      const s = Math.ceil((until - Date.now()) / 1000);
      setLeft(Math.max(0, s));
      if (s <= 0) setUntil(0);
    };
    tick();
    const timer = setInterval(tick, 500);
    return () => clearInterval(timer);
  }, [until]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || left || !password || (step !== 'password' && !code.trim())) return;
    setBusy(true);
    setError('');
    try {
      const next = await request<Session>('POST', '/api/login', { password, ...(step === 'password' ? {} : { code: code.trim() }) });
      setSession(next);
    } catch (err) {
      const kind = err instanceof ApiError ? err.code : '';
      setCode('');
      if (kind === 'code_required') { setStep('code'); return; }
      if (kind === 'wrong_password') { setPassword(''); setStep('password'); }
      if (kind === 'too_many') setUntil(Date.now() + 1000 * Math.max(1, Number((err as ApiError).details?.retryAfter) || 60));
      else setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  };
  const go = (next: typeof step) => { setStep(next); setCode(''); setError(''); };
  return (
    <form ref={form} onSubmit={submit} noValidate>
      <AccountName />
      {left > 0 && <Notice kind="warning">{t.wait(left)}</Notice>}
      {step === 'password' ? (
        <Field label={t.password} error={error}>{(c) => <Input {...c} type="password" name="password" autoComplete="current-password" value={password} onChange={(v) => setPassword(v ?? '')} />}</Field>
      ) : (
        <Field key={step} label={step === 'code' ? t.code : t.recovery} help={step === 'code' ? t.codeHelp : t.recoveryHelp} error={error}>
          {(c) => <Input {...c} name="code" autoComplete={step === 'code' ? 'one-time-code' : 'off'} inputMode={step === 'code' ? 'numeric' : 'text'} value={code} onChange={(v) => setCode(v ?? '')} />}
        </Field>
      )}
      <div className="buttons">
        <Button type="submit" kind="primary" busy={busy} aria-disabled={left > 0}>{t.submit}</Button>
        {step !== 'password' && <Button onClick={() => go(step === 'code' ? 'recovery' : 'code')}>{step === 'code' ? t.useRecovery : t.useApp}</Button>}
        {step !== 'password' && <Button kind="quiet" onClick={() => { setPassword(''); go('password'); }}>{t.back}</Button>}
      </div>
    </form>
  );
}
