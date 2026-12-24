import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react';
import { api, messageOf } from '../api';
import { useTexts } from '../lang';
import { Notice } from '../ui';

const texts = {
  en: { empty: 'Nothing to show yet.', loading: 'Loading …', label: 'Preview', missing: 'Image not found', external: 'Image of another website, only visible there' },
  de: { empty: 'Noch nichts zu sehen.', loading: 'Lädt …', label: 'Vorschau', missing: 'Bild nicht gefunden', external: 'Bild einer anderen Website, nur dort zu sehen' },
};

export interface PreviewHandle { scroll: (from: { tops: number[] | null; scrollTop: number; max: number }) => void }
interface Props { text: string; id?: string; folder?: string; ref?: Ref<PreviewHandle>; onReady?: () => void }

/** The text as on the website. The server makes the HTML and removes everything that could run. */
export function Preview({ text, id, folder, ref, onReady }: Props) {
  const t = useTexts(texts);
  const box = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [html, setHtml] = useState<string | null>(null);
  const [error, setError] = useState('');
  const first = useRef(true);

  useEffect(() => {
    let old = false;
    const timer = setTimeout(() => {
      api.post<{ html: string }>('/api/preview', { id, folder, text }).then(
        (a) => { if (!old) { setHtml(a.html); setError(''); } },
        (e) => { if (!old) setError(messageOf(e)); },
      );
    }, first.current ? 0 : 300);
    first.current = false;
    return () => { old = true; clearTimeout(timer); };
  }, [text, id, folder]);

  useLayoutEffect(() => {
    if (html === null) return;
    const next = document.createElement('template');
    next.innerHTML = html;
    // Images that are already there are used again, otherwise they would flicker with every letter.
    const before = [...body.current!.querySelectorAll('img')];
    for (const img of next.content.querySelectorAll('img')) {
      img.removeAttribute('loading');
      const i = before.findIndex((b) => b.getAttribute('src') === img.getAttribute('src'));
      if (i < 0) continue;
      const [same] = before.splice(i, 1);
      for (const { name } of [...same.attributes]) if (name !== 'src') same.removeAttribute(name);
      for (const { name, value } of [...img.attributes]) if (name !== 'src') same.setAttribute(name, value);
      img.replaceWith(same);
    }
    // Moves the images instead of drawing them again.
    body.current!.replaceChildren(next.content);
    onReady?.();
  }, [html]);

  useEffect(() => {
    // Errors of images do not bubble, but they can be caught on the way down.
    const onError = (e: Event) => {
      const img = e.target as HTMLElement;
      if (!(img instanceof HTMLImageElement)) return;
      const src = img.getAttribute('src') ?? '';
      const note = document.createElement('span');
      note.className = 'editor-missing';
      note.textContent = `${/^(https?:)?\/\//i.test(src) ? t.external : t.missing}${img.alt ? `: ${img.alt}` : ''}`;
      img.replaceWith(note);
    };
    const node = body.current!;
    node.addEventListener('error', onError, true);
    return () => node.removeEventListener('error', onError, true);
  }, [t]);

  useImperativeHandle(ref, () => ({
    scroll({ tops, scrollTop, max }) {
      const { scrollHeight, clientHeight } = box.current!;
      const end = scrollHeight - clientHeight;
      if (max <= 0 || end <= 0) return;
      const start = body.current!.offsetTop;
      const parts = ([...body.current!.children] as HTMLElement[]).map((c) => c.offsetTop - start);
      let to = (scrollTop / max) * end;
      // Block by block, if both sides have the same ones. HTML in the text can change that.
      if (tops && tops.length === parts.length && scrollTop < max - 1) {
        const i = tops.filter((top) => top <= scrollTop + 1).length - 1;
        if (i < 0) to = 0;
        else {
          const part = i + 1 < tops.length ? (scrollTop - tops[i]) / Math.max(1, tops[i + 1] - tops[i]) : 0;
          to = parts[i] + (i + 1 < parts.length ? part * (parts[i + 1] - parts[i]) : 0);
        }
      }
      box.current!.scrollTop = Math.min(end, Math.max(0, to));
    },
  }), []);

  // A link would replace the panel, and "#x" would open another page of it.
  const onClick = (e: React.MouseEvent) => {
    const link = (e.target as HTMLElement).closest('a');
    if (!link) return;
    e.preventDefault();
    const to = link.getAttribute('href') ?? '';
    if (/^(https?:|mailto:|\/\/|\/api\/file\?)/i.test(to)) window.open(link.href, '_blank', 'noopener,noreferrer');
  };
  return (
    <div className="editor-preview" ref={box} role="region" aria-label={t.label} tabIndex={0}>
      {error && <Notice kind="error">{error}</Notice>}
      {html === null && !error && <p className="muted">{t.loading}</p>}
      {html !== null && !html.trim() && <p className="muted">{t.empty}</p>}
      <div className="editor-prose" ref={body} onClick={onClick} onAuxClick={onClick} />
    </div>
  );
}
