import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useTexts } from '../lang';
import './files.css';

const texts = { en: { close: 'Close' }, de: { close: 'Schließen' } };

/** A window with own content. onClose is also called for Escape and a click next to it. */
export function Modal({ title, wide, onClose, children }: { title: string; wide?: boolean; onClose: () => void; children: ReactNode }) {
  const t = useTexts(texts);
  const ref = useRef<HTMLDialogElement>(null);
  const name = useId();
  useEffect(() => {
    const dialog = ref.current!;
    const before = document.activeElement as HTMLElement | null;
    if (!dialog.open) dialog.showModal();
    // React removes the dialog without closing it, and then the browser does not give the focus back.
    return () => { if (before?.isConnected) before.focus({ preventScroll: true }); };
  }, []);
  // Outside of the page: a form around it must not be sent by a button in here.
  return createPortal(
    <dialog
      ref={ref} className={`dialog window ${wide ? 'files-wide' : ''}`} aria-labelledby={name}
      onCancel={(e) => { if (e.target === e.currentTarget) { e.preventDefault(); onClose(); } }}
      onClose={(e) => { if (e.target === e.currentTarget) onClose(); }}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="titlebar">
        <h2 className="title" id={name}>{title}</h2>
        <button type="button" className="tbtn" aria-label={t.close} onClick={onClose}>×</button>
      </div>
      <div className="dialog-body">{children}</div>
    </dialog>,
    document.body,
  );
}
