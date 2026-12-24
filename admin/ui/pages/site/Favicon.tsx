import { useRef, useState } from 'react';
import { api, Button, confirmDialog, Loaded, messageOf, Panel, toast, useApi, useTexts } from '@admin';

const texts = {
  en: {
    title: 'Icon in the browser tab', help: 'SVG, PNG or ICO, at most 1 MB, best square. It is saved at once, without the button below.', none: 'No own icon. The website draws one in the colors of the theme.',
    upload: 'Upload icon', replace: 'Upload another one', remove: 'Remove', sure: 'Remove the icon?', sureText: 'The website draws its own icon again. The file goes to the trash.', saved: 'The icon was saved.', type: 'Please choose an SVG, PNG or ICO file.',
  },
  de: {
    title: 'Icon im Browser-Tab', help: 'SVG, PNG oder ICO, höchstens 1 MB, am besten quadratisch. Es wird sofort gespeichert, ohne den Knopf unten.', none: 'Kein eigenes Icon. Die Website malt eins in den Farben des Farbschemas.',
    upload: 'Icon hochladen', replace: 'Ein anderes hochladen', remove: 'Entfernen', sure: 'Icon entfernen?', sureText: 'Die Website malt wieder ihr eigenes Icon. Die Datei kommt in den Papierkorb.', saved: 'Das Icon wurde gespeichert.', type: 'Bitte wähle eine SVG-, PNG- oder ICO-Datei.',
  },
};

export function Favicon() {
  const t = useTexts(texts);
  const loaded = useApi<{ name: string | null; mtime?: number }>('/api/favicon');
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const run = async (task: () => Promise<unknown>) => {
    setBusy(true);
    try { await task(); loaded.reload(); } catch (e) { toast(messageOf(e), 'error'); } finally { setBusy(false); }
  };
  const upload = (file: File) => {
    const type = /\.(svg|png|ico)$/i.exec(file.name)?.[1].toLowerCase();
    if (!type) return toast(t.type, 'error');
    return run(async () => { await api.upload(`/api/favicon?type=${type}`, file); toast(t.saved, 'ok'); });
  };
  const remove = async () => {
    if (await confirmDialog({ title: t.sure, text: t.sureText, confirm: t.remove, danger: true })) await run(() => api.delete('/api/favicon'));
  };
  return (
    <Panel title={t.title} help={t.help}>
      <Loaded from={loaded}>
        {({ name, mtime }) => (
          <div className="site-favicon">
            <img src={`/api/favicon/image?v=${mtime ?? 0}`} alt="" width="48" height="48" />
            <span className="grow">{name ?? t.none}</span>
            <input
              ref={input} type="file" hidden accept=".svg,.png,.ico"
              onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) upload(file); }}
            />
            <div className="buttons">
              <Button busy={busy} onClick={() => input.current?.click()}>{name ? t.replace : t.upload}</Button>
              {name && <Button kind="danger" busy={busy} onClick={remove}>{t.remove} …</Button>}
            </div>
          </div>
        )}
      </Loaded>
    </Panel>
  );
}
