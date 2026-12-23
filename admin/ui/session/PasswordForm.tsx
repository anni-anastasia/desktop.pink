import { useState, type FormEvent } from 'react';
import { api, ApiError, messageOf, request } from '../api';
import { Input } from '../form/widgets';
import { useTexts } from '../lang';
import type { Session } from '../types';
import { Button, Field, Notice } from '../ui';
import { session as state, setSession } from './session';

const texts = {
  en: { current: 'Current password', next: 'New password', help: 'At least 12 characters. Several random words are easy to remember.', repeat: 'Repeat new password', save: 'Change password', short: 'At least 12 characters.', differ: 'The two passwords are not the same.', show: 'Show passwords' },
  de: { current: 'Jetziges Passwort', next: 'Neues Passwort', help: 'Mindestens 12 Zeichen. Mehrere zufällige Wörter kann man sich gut merken.', repeat: 'Neues Passwort wiederholen', save: 'Passwort ändern', short: 'Mindestens 12 Zeichen.', differ: 'Die beiden Passwörter sind nicht gleich.', show: 'Passwörter zeigen' },
};
type Errors = Partial<Record<'current' | 'next' | 'repeat' | 'top', string>>;

/** Password managers find the account by its name, although there is only one. */
export const AccountName = () => <input className="sr-only" type="text" name="username" autoComplete="username" value="admin" readOnly tabIndex={-1} aria-hidden="true" />;

/** known: the password that was just used for the login, so that it is not asked for twice. */
export function PasswordForm({ known, done }: { known?: string; done: (session: Session) => void }) {
  const t = useTexts(texts);
  const [ask, setAsk] = useState(!known);
  const [current, setCurrent] = useState(known ?? '');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Errors>({});

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (next.length < 12) return setErrors({ next: t.short });
    if (next !== repeat) return setErrors({ repeat: t.differ });
    setErrors({});
    setBusy(true);
    try {
      // On the login itself, nobody else would answer to a 401.
      const post = state.get()?.state === 'ok' ? api.post<Session> : (path: string, body: unknown) => request<Session>('POST', path, body);
      const session = await post('/api/password', { current, next });
      setNext(''); setRepeat(''); setCurrent('');
      done(session);
    } catch (err) {
      const code = err instanceof ApiError ? err.code : '';
      if (err instanceof ApiError && err.status === 401) return setSession({ state: 'login', secure: state.get()?.secure ?? true });
      if (code === 'wrong_password') setAsk(true);
      setErrors({ [code === 'wrong_password' ? 'current' : code === 'weak_password' ? 'next' : 'top']: messageOf(err) });
    } finally {
      setBusy(false);
    }
  };
  const type = show ? 'text' : 'password';
  return (
    <form onSubmit={submit} noValidate>
      <AccountName />
      {errors.top && <Notice kind="error">{errors.top}</Notice>}
      {ask && <Field label={t.current} error={errors.current}>{(c) => <Input {...c} type={type} autoComplete="current-password" name="current" value={current} onChange={(v) => setCurrent(v ?? '')} />}</Field>}
      <Field label={t.next} help={t.help} error={errors.next}>{(c) => <Input {...c} type={type} autoComplete="new-password" name="new" value={next} onChange={(v) => setNext(v ?? '')} />}</Field>
      <Field label={t.repeat} error={errors.repeat}>{(c) => <Input {...c} type={type} autoComplete="new-password" name="repeat" value={repeat} onChange={(v) => setRepeat(v ?? '')} />}</Field>
      <label className="check"><input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /><span>{t.show}</span></label>
      <div className="buttons"><Button type="submit" kind="primary" busy={busy}>{t.save}</Button></div>
    </form>
  );
}
