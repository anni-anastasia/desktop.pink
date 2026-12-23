import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useFetch, type ModuleProps } from '@kit';
import { buildTree, lookup, type Entry } from './files.mjs';
import { complete, newSession, run, shortPath, type Chunk, type Session } from './shell.mjs';
import './style.css';

type Props = ModuleProps<{ user: string; host: string }, { url: string }>;
interface Block { id: number; prompt?: string; line?: string; output: Chunk[] }

const MAX_BLOCKS = 200;
const promptOf = (s: Session) => `${s.user}@${s.host}:${shortPath(s)}$`;

export default function Terminal(props: Props) {
  const { data, site } = props;
  const files = useFetch<Entry[]>(data.url, { minutes: 1 });
  if (files.status === 'loading') return <p className="empty">{site.strings.loading}</p>;
  if (files.status === 'error') {
    return (
      <>
        <p className="empty">{site.strings.load_failed}</p>
        <button className="btn" onClick={files.reload}>{site.strings.retry}</button>
      </>
    );
  }
  return <Shell {...props} entries={files.data} />;
}

function Shell({ settings, site, strings, active, close, storage, entries }: Props & { entries: Entry[] }) {
  const root = useMemo(() => buildTree(entries), [entries]);
  const [session, setSession] = useState(() => newSession(root, {
    ...settings, lang: site.lang, help: strings.help, history: storage.get<string[]>('history', []),
  }));
  const [blocks, setBlocks] = useState<Block[]>(() => {
    const motd = lookup({ root, cwd: '/' }, '/etc/motd');
    const text = motd && 'text' in motd && motd.text ? motd.text : strings.welcome;
    return [{ id: 0, output: [{ text, err: false }] }];
  });
  const [line, setLine] = useState('');
  const [recall, setRecall] = useState<number | null>(null); // position in the history
  const draft = useRef(''); // what was typed before looking into the history
  const nextId = useRef(1);
  const screen = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const caret = useRef<number | null>(null);

  // Not on phones, because the keyboard would cover half of the screen.
  useEffect(() => {
    if (!active || matchMedia('(pointer:coarse)').matches) return;
    // Later, because the click that activates the window moves the focus too.
    const t = setTimeout(() => input.current?.focus({ preventScroll: true }));
    return () => clearTimeout(t);
  }, [active]);

  useEffect(() => { screen.current!.scrollTop = screen.current!.scrollHeight; }, [blocks]);
  useEffect(() => {
    if (caret.current === null) return;
    input.current?.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  }, [line]);

  const print = (block: Omit<Block, 'id'>, clear = false) => {
    const id = nextId.current++;
    setBlocks((old) => (clear ? [{ id, output: block.output }] : [...old, { id, ...block }].slice(-MAX_BLOCKS)));
  };
  const edit = (text: string, position = text.length) => {
    caret.current = position;
    setLine(text);
  };
  const submit = () => {
    const result = run(session, line);
    setSession(result.session);
    storage.set('history', result.session.history);
    setLine('');
    setRecall(null);
    print({ prompt: promptOf(session), line, output: result.output }, result.clear);
    for (const url of result.open) window.open(url, '_blank', 'noopener');
    if (result.exit) close();
  };
  const browse = (step: -1 | 1) => {
    const { history } = session;
    const at = (recall ?? history.length) + step;
    if (at < 0 || at > history.length) return;
    if (recall === null) draft.current = line;
    setRecall(at === history.length ? null : at);
    edit(at === history.length ? draft.current : history[at]);
  };
  const tab = () => {
    const at = input.current?.selectionStart ?? line.length;
    const { before, options } = complete(session, line.slice(0, at));
    if (options.length) print({ prompt: promptOf(session), line, output: [{ text: options.join('  '), err: false }] });
    else edit(before + line.slice(at), before.length);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || e.metaKey || e.altKey) return;
    const { selectionStart, selectionEnd } = e.currentTarget;
    if (e.ctrlKey) {
      if (e.key === 'l') print({ output: [] }, true);
      // With a selection, Ctrl+C copies as usual.
      else if (e.key === 'c' && selectionStart === selectionEnd && !getSelection()?.toString()) {
        print({ prompt: promptOf(session), line: `${line}^C`, output: [] });
        setLine('');
        setRecall(null);
      } else return;
    } else if (e.key === 'ArrowUp') browse(-1);
    else if (e.key === 'ArrowDown') browse(1);
    // On an empty line and with Shift, Tab still leaves the terminal. Nobody gets stuck without a mouse.
    else if (e.key === 'Tab' && !e.shiftKey && line) tab();
    else return;
    e.preventDefault();
  };

  // Buttons must not take the focus, otherwise the keyboard of the phone closes.
  const key = (label: string, text: string, action: () => void) => (
    <button type="button" className="btn" aria-label={label} onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()} onClick={action}>{text}</button>
  );
  return (
    <div className="terminal">
      <div
        className="terminal-screen" ref={screen}
        onClick={() => { if (!getSelection()?.toString()) input.current?.focus({ preventScroll: true }); }}
      >
        <div role="log" aria-label={strings.output}>
          {blocks.map((b) => (
            <div key={b.id}>
              {b.prompt !== undefined && <div className="terminal-text"><span className="terminal-prompt">{b.prompt}</span> {b.line}</div>}
              {b.output.length > 0 && (
                <div className="terminal-text">
                  {b.output.map((c, i) => <span key={i} className={c.err ? 'terminal-error' : undefined}>{c.text}</span>)}
                </div>
              )}
            </div>
          ))}
        </div>
        <form className="terminal-line" onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <span className="terminal-prompt">{promptOf(session)}</span>
          <input
            ref={input} value={line} aria-label={strings.input} onKeyDown={onKeyDown}
            onChange={(e) => { setLine(e.target.value); setRecall(null); }}
            autoCapitalize="none" autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="send"
          />
        </form>
      </div>
      <div className="terminal-keys">
        {key(strings.complete, 'Tab', tab)}
        {key(strings.older, '▲\uFE0E', () => browse(-1))}
        {key(strings.newer, '▼\uFE0E', () => browse(1))}
        {key(strings.run, '↵', submit)}
      </div>
    </div>
  );
}
