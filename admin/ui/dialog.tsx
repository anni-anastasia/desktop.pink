import { useEffect, useId, useRef } from 'react';
import { Button, type ButtonKind } from './ui';
import { useTexts } from './lang';
import { createState } from './state';

export interface Choice { value: string; label: string; kind?: ButtonKind }
export interface ChooseOptions { title: string; text?: string; choices: Choice[]; cancel?: string }
export interface ConfirmOptions { title: string; text?: string; confirm?: string; cancel?: string; danger?: boolean }

interface Open extends ChooseOptions { id: number; resolve: (value: string | null) => void }
const open = createState<Open[]>([]);
let last = 0;

/** Asks a question with several answers. null: cancelled. */
export const chooseDialog = (options: ChooseOptions) => new Promise<string | null>((resolve) => {
  open.set([...open.get(), { ...options, id: ++last, resolve }]);
});

/** Asks yes or no. The button for "yes" should say what happens, for example "Delete". */
export async function confirmDialog({ title, text, confirm = 'OK', cancel, danger }: ConfirmOptions) {
  return await chooseDialog({ title, text, cancel, choices: [{ value: 'yes', label: confirm, kind: danger ? 'danger' : 'primary' }] }) === 'yes';
}

const texts = { en: { cancel: 'Cancel' }, de: { cancel: 'Abbrechen' } };

// <dialog> keeps the focus inside, closes with Escape and gives the focus back.
function Question({ id, title, text, choices, cancel, resolve }: Open) {
  const t = useTexts(texts);
  const ref = useRef<HTMLDialogElement>(null);
  const name = useId();
  const answer = useRef<string | null>(null);
  useEffect(() => { if (!ref.current!.open) ref.current!.showModal(); }, []);
  const close = (value: string | null) => { answer.current = value; ref.current!.close(); };
  return (
    <dialog
      ref={ref} className="dialog window" aria-labelledby={name} aria-describedby={text ? `${name}-text` : undefined}
      onClose={() => { open.set(open.get().filter((d) => d.id !== id)); resolve(answer.current); }}
      onClick={(e) => { if (e.target === e.currentTarget) close(null); }}
    >
      <div className="titlebar"><h2 className="title" id={name}>{title}</h2></div>
      <div className="dialog-body">
        {text && <p id={`${name}-text`}>{text}</p>}
        <div className="buttons end">
          <Button autoFocus onClick={() => close(null)}>{cancel ?? t.cancel}</Button>
          {choices.map((c) => <Button key={c.value} kind={c.kind} onClick={() => close(c.value)}>{c.label}</Button>)}
        </div>
      </div>
    </dialog>
  );
}

export const Dialogs = () => <>{open.use().map((d) => <Question key={d.id} {...d} />)}</>;
