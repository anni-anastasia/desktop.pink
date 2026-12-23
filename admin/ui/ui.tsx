import { Component, useEffect, useId, useState, type ComponentProps, type ReactNode } from 'react';
import type { Loading } from './api';
import { useTexts } from './lang';
import type { IconValue } from './types';

const texts = {
  en: { required: 'required', loading: 'Loading …', retry: 'Try again' },
  de: { required: 'nötig', loading: 'Lädt …', retry: 'Nochmal versuchen' },
};

export type ButtonKind = 'primary' | 'danger' | 'quiet';
export interface ButtonProps extends ComponentProps<'button'> { kind?: ButtonKind; busy?: boolean }

/** busy: cannot be pressed, but keeps the focus. */
export function Button({ kind, busy, className = '', onClick, children, ...rest }: ButtonProps) {
  return (
    <button
      type="button" {...rest} className={`btn ${kind ?? ''} ${className}`} aria-busy={busy || undefined} aria-disabled={busy || rest['aria-disabled']}
      onClick={(e) => { if (busy) e.preventDefault(); else onClick?.(e); }}
    >
      {children}
    </button>
  );
}

export interface PanelProps {
  title?: ReactNode;
  help?: ReactNode;
  /** true or false: can be folded, and starts like this. Without it, the panel is always open. */
  collapsed?: boolean;
  /** Opens the panel, for example because there is an error inside. */
  forceOpen?: boolean;
  /** Buttons on the right of the title. */
  actions?: ReactNode;
  className?: string;
  children?: ReactNode;
}

export function Panel({ title, help, collapsed, forceOpen, actions, className = '', children }: PanelProps) {
  const [closed, setClosed] = useState(!!collapsed);
  const id = useId();
  // It stays open after the error is gone. Otherwise it would close while somebody corrects it.
  useEffect(() => { if (forceOpen) setClosed(false); }, [forceOpen]);
  const hidden = closed && !forceOpen;
  return (
    <section className={`panel ${className}`} aria-labelledby={title ? id : undefined}>
      {title && (
        <div className="panel-head">
          <h2 id={id}>
            {collapsed === undefined ? title : (
              <button type="button" className="fold" aria-expanded={!hidden} aria-controls={`${id}-body`} onClick={() => setClosed(!hidden)}>
                <span className="fold-mark" aria-hidden="true">{hidden ? '▸' : '▾'}</span>{title}
              </button>
            )}
          </h2>
          {actions && <div className="buttons">{actions}</div>}
        </div>
      )}
      <div className="panel-body" id={`${id}-body`} hidden={hidden}>
        {help && <p className="help">{help}</p>}
        {children}
      </div>
    </section>
  );
}

export interface NoticeProps { kind?: 'info' | 'ok' | 'warning' | 'error'; title?: ReactNode; children?: ReactNode; live?: boolean }

/** live: is read out when it appears. Errors always are. */
export function Notice({ kind = 'info', title, children, live }: NoticeProps) {
  return (
    <div className={`notice ${kind}`} role={kind === 'error' ? 'alert' : live ? 'status' : undefined}>
      <span className="notice-mark" aria-hidden="true">{{ info: 'i', ok: '✓', warning: '!', error: '×' }[kind]}</span>
      <div>{title && <strong>{title}</strong>}{children}</div>
    </div>
  );
}

/** What a Field passes on to its control. */
export interface ControlProps {
  id?: string;
  disabled?: boolean;
  'aria-describedby'?: string;
  'aria-labelledby'?: string;
  'aria-invalid'?: boolean;
  'aria-required'?: boolean;
}
export interface FieldProps {
  label: ReactNode;
  help?: ReactNode;
  error?: ReactNode;
  required?: boolean;
  /** For controls that consist of several parts, like radio buttons and lists. */
  group?: boolean;
  /** On the right of the label. */
  action?: ReactNode;
  className?: string;
  children: (control: ControlProps) => ReactNode;
}

export function Field({ label, help, error, required, group, action, className = '', children }: FieldProps) {
  const t = useTexts(texts);
  const id = useId();
  const about = [help && `${id}-help`, error && `${id}-error`].filter(Boolean).join(' ') || undefined;
  const name = <>{label}{required && <span className="required"> ({t.required})</span>}</>;
  return (
    <div
      className={`field ${error ? 'invalid' : ''} ${className}`}
      {...(group ? { role: 'group', 'aria-labelledby': `${id}-label`, 'aria-describedby': about } : {})}
    >
      <div className="field-head">
        {group ? <span className="field-label" id={`${id}-label`}>{name}</span> : <label className="field-label" id={`${id}-label`} htmlFor={id}>{name}</label>}
        {action}
      </div>
      {children({ id, 'aria-describedby': about, 'aria-labelledby': `${id}-label`, 'aria-invalid': !!error || undefined, 'aria-required': required || undefined })}
      {help && <p className="help" id={`${id}-help`}>{help}</p>}
      {error && <p className="field-error" id={`${id}-error`}>{error}</p>}
    </div>
  );
}

/** Goes to the first field with an error, after it was drawn. */
export const focusFirstError = () => setTimeout(() => {
  const place = document.querySelector<HTMLElement>('main .field.invalid, main .entry-row.invalid, main .form-errors');
  const control = place?.querySelector<HTMLElement>('input, textarea, select, button') ?? place;
  control?.scrollIntoView({ block: 'center' });
  control?.focus({ preventScroll: true });
}, 50);

/** <Loaded from={useApi<…>('/api/…')}>{(data) => …}</Loaded>: shows waiting and errors. */
export function Loaded<T>({ from, children }: { from: Pick<Loading<T>, 'data' | 'error' | 'reload'>; children: (data: T) => ReactNode }) {
  const t = useTexts(texts);
  return (
    <>
      {from.error && <Notice kind="error"><p>{from.error.message}</p><Button onClick={from.reload}>{t.retry}</Button></Notice>}
      {from.data !== undefined ? children(from.data) : !from.error && <p className="muted" role="status">{t.loading}</p>}
    </>
  );
}

export const Glyph = ({ icon }: { icon: IconValue }) => (
  <span className="glyph" aria-hidden="true">
    {'path' in icon ? <svg viewBox="0 0 24 24"><path d={icon.path} /></svg> : 'img' in icon ? <img src={icon.img} alt="" /> : icon.text}
  </span>
);

interface BoundaryProps { children: ReactNode; fallback: (error: Error, retry: () => void) => ReactNode }
/** Keeps a crash inside. Give it a key, so that another content starts again. */
export class ErrorBoundary extends Component<BoundaryProps, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError = (e: unknown) => ({ error: e instanceof Error ? e : new Error(String(e)) });
  render() {
    return this.state.error ? this.props.fallback(this.state.error, () => this.setState({ error: null })) : this.props.children;
  }
}
