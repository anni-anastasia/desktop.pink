// Everything that needs CodeMirror. Only loaded when an editor is shown, see MarkdownEditor.tsx.
import { defaultKeymap, history, historyKeymap, redo, redoDepth, undo, undoDepth } from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { ensureSyntaxTree, syntaxHighlighting } from '@codemirror/language';
import { closeSearchPanel, openSearchPanel, search, searchKeymap, searchPanelOpen } from '@codemirror/search';
import { Annotation, Compartment, EditorState, Prec, StateEffect, StateField, type TransactionSpec } from '@codemirror/state';
import { EditorView, keymap, placeholder } from '@codemirror/view';
import { tagHighlighter, tags } from '@lezer/highlight';
import type { Lang } from '../types';
import { difference, headingLevel, insertBlock, insertCode, insertLink, setHeading, toggleList, toggleMark, toggleQuote } from './commands.mjs';

const de = {
  Find: 'Suchen', Replace: 'Ersetzen durch', next: 'weiter', previous: 'zurück', all: 'alle markieren', 'match case': 'Groß/klein', regexp: 'RegExp', 'by word': 'ganzes Wort',
  replace: 'ersetzen', 'replace all': 'alle ersetzen', close: 'schließen', 'current match': 'aktueller Treffer', 'on line': 'in Zeile', 'replaced $ matches': '$ Treffer ersetzt',
  'replaced match on line $': 'Treffer in Zeile $ ersetzt', 'Go to line': 'Zur Zeile', go: 'los', 'Selection deleted': 'Auswahl gelöscht', 'Control character': 'Steuerzeichen',
};
const labels = {
  en: { link: 'text', table: ['Column', 'Column'] },
  de: { link: 'Text', table: ['Spalte', 'Spalte'] },
};

// Classes instead of styles, the colors are in editor.css.
const colors = tagHighlighter([
  { tag: tags.heading1, class: 'editor-h1' }, { tag: tags.heading2, class: 'editor-h2' }, { tag: tags.heading, class: 'editor-h3' },
  { tag: tags.strong, class: 'editor-strong' }, { tag: tags.emphasis, class: 'editor-em' }, { tag: tags.strikethrough, class: 'editor-del' },
  { tag: tags.monospace, class: 'editor-code' }, { tag: tags.link, class: 'editor-link' }, { tag: tags.url, class: 'editor-url' }, { tag: tags.quote, class: 'editor-quote' },
  { tag: [tags.processingInstruction, tags.contentSeparator, tags.labelName, tags.meta], class: 'editor-mark' },
]);

export type Command =
  | 'bold' | 'italic' | 'strike' | 'code' | 'link' | 'bullet' | 'number' | 'task' | 'quote' | 'codeblock' | 'table' | 'rule' | 'undo' | 'redo' | 'search';
export interface EditorInfo { level: number; undo: boolean; redo: boolean; search: boolean }
export interface Options {
  parent: HTMLElement;
  value: string;
  lang: Lang;
  placeholder?: string;
  attributes: Record<string, string>;
  disabled: boolean;
  onChange: (value: string) => void;
  onInfo: (info: EditorInfo) => void;
  onFiles: (files: DataTransfer, at: number, dropped: boolean) => void;
  onScroll: () => void;
}

// Where an upload that is still running will be inserted. The places move along while somebody types.
const place = StateEffect.define<{ id: number; at: number | null }>();
const places = StateField.define<Map<number, number>>({
  create: () => new Map(),
  update(value, tr) {
    let next = value;
    if (tr.docChanged && value.size) next = new Map([...value].map(([id, at]) => [id, tr.changes.mapPos(at, 1)]));
    for (const e of tr.effects) {
      if (!e.is(place)) continue;
      next = new Map(next);
      if (e.value.at === null) next.delete(e.value.id); else next.set(e.value.id, e.value.at);
    }
    return next;
  },
});
const External = Annotation.define<boolean>();

export function createEditor(options: Options) {
  const { parent, onChange, onInfo, onFiles, onScroll } = options;
  const nonce = document.querySelector<HTMLMetaElement>('meta[name="csp-nonce"]')?.content;
  const changing = new Compartment();
  let words = labels[options.lang];

  const settings = ({ lang, placeholder: hint, attributes, disabled }: Pick<Options, 'lang' | 'placeholder' | 'attributes' | 'disabled'>) => [
    EditorState.phrases.of(lang === 'de' ? de : {}),
    hint ? placeholder(hint) : [],
    EditorView.contentAttributes.of({ spellcheck: 'true', autocorrect: 'on', autocapitalize: 'sentences', lang: document.documentElement.lang, ...attributes }),
    EditorState.readOnly.of(disabled),
    EditorView.editable.of(!disabled),
  ];

  const apply = (view: EditorView, spec: TransactionSpec) => {
    if (!view.state.readOnly) view.dispatch(spec, { scrollIntoView: true, userEvent: 'input' });
    view.focus();
    return true;
  };
  const commands: Record<Command, (view: EditorView) => boolean> = {
    bold: (v) => apply(v, toggleMark(v.state, '**')),
    italic: (v) => apply(v, toggleMark(v.state, '*')),
    strike: (v) => apply(v, toggleMark(v.state, '~~')),
    code: (v) => apply(v, toggleMark(v.state, '`')),
    link: (v) => apply(v, insertLink(v.state, words.link)),
    bullet: (v) => apply(v, toggleList(v.state, 'bullet')),
    number: (v) => apply(v, toggleList(v.state, 'number')),
    task: (v) => apply(v, toggleList(v.state, 'task')),
    quote: (v) => apply(v, toggleQuote(v.state)),
    codeblock: (v) => apply(v, insertCode(v.state)),
    table: (v) => apply(v, insertBlock(v.state, `| ${words.table.join(' | ')} |\n| --- | --- |\n|  |  |`, [2, 2 + words.table[0].length])),
    rule: (v) => apply(v, insertBlock(v.state, '---\n')),
    undo: (v) => { undo(v); v.focus(); return true; },
    redo: (v) => { redo(v); v.focus(); return true; },
    search: (v) => (searchPanelOpen(v.state) ? closeSearchPanel(v) && (v.focus(), true) : openSearchPanel(v)),
  };
  const level = (n: number) => (v: EditorView) => apply(v, setHeading(v.state, n));

  const infoOf = (state: EditorState): EditorInfo => ({ level: headingLevel(state), undo: undoDepth(state) > 0, redo: redoDepth(state) > 0, search: searchPanelOpen(state) });
  let info = '';
  const tell = (state: EditorState) => {
    const next = infoOf(state);
    if (JSON.stringify(next) === info) return;
    info = JSON.stringify(next);
    onInfo(next);
  };

  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: options.value,
      extensions: [
        nonce ? EditorView.cspNonce.of(nonce) : [],
        EditorView.darkTheme.of(true),
        EditorView.lineWrapping,
        history(),
        search({ top: true }),
        places,
        markdown({ base: markdownLanguage, completeHTMLTags: false }),
        syntaxHighlighting(colors),
        Prec.high(keymap.of([
          { key: 'Mod-b', run: commands.bold }, { key: 'Mod-i', run: commands.italic }, { key: 'Mod-k', run: commands.link }, { key: 'Mod-e', run: commands.code },
          { key: 'Mod-Shift-7', run: commands.number }, { key: 'Mod-Shift-8', run: commands.bullet }, { key: 'Mod-Shift-9', run: commands.quote },
          ...[0, 1, 2, 3, 4].map((n) => ({ key: `Mod-Alt-${n}`, run: level(n) })),
        ])),
        // Tab is not used on purpose: it leaves the editor. Ctrl/Cmd+] and [ change the indentation.
        keymap.of([...historyKeymap, ...searchKeymap, ...defaultKeymap]),
        changing.of(settings(options)),
        EditorView.domEventHandlers({
          paste(e) {
            const data = e.clipboardData;
            // Word and others add an image of the text to the text.
            if (!data?.files.length || data.types.includes('text/plain')) return false;
            onFiles(data, view.state.selection.main.head, false);
            return true;
          },
          dragover(e) {
            if (!e.dataTransfer?.types.includes('Files')) return false;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
            return true;
          },
          drop(e) {
            if (!e.dataTransfer?.types.includes('Files')) return false;
            onFiles(e.dataTransfer, view.posAtCoords({ x: e.clientX, y: e.clientY }) ?? view.state.selection.main.head, true);
            return true;
          },
        }),
        EditorView.updateListener.of((u) => {
          if (u.docChanged && !u.transactions.some((tr) => tr.annotation(External))) onChange(u.state.doc.toString());
          tell(u.state);
          if (u.geometryChanged) onScroll();
        }),
      ],
    }),
  });
  view.scrollDOM.addEventListener('scroll', onScroll, { passive: true });
  tell(view.state);

  return {
    run: (name: Command) => { commands[name](view); },
    heading: (n: number) => { level(n)(view); },
    focus: () => view.focus(),
    measure: () => view.requestMeasure(),
    destroy: () => view.destroy(),
    configure(next: Pick<Options, 'lang' | 'placeholder' | 'attributes' | 'disabled'>) {
      words = labels[next.lang];
      view.dispatch({ effects: changing.reconfigure(settings(next)) });
    },
    /** From outside, for example after "Discard". */
    setValue(value: string) {
      const now = view.state.doc.toString();
      const next = value.replace(/\r\n?/g, '\n');
      if (now !== next) view.dispatch({ changes: difference(now, next), annotations: External.of(true) });
    },
    cursor: () => view.state.selection.main.head,
    selected: () => view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to),
    /** Remembers a place. It is gone after insert() or forget(). */
    reserve: (id: number, at: number) => view.dispatch({ effects: place.of({ id, at }) }),
    forget: (id: number) => view.dispatch({ effects: place.of({ id, at: null }) }),
    insert(id: number, text: string) {
      const at = view.state.field(places).get(id) ?? view.state.selection.main.head;
      // Two images one after the other get a line of their own.
      const line = view.state.doc.lineAt(at);
      const before = /\]\([^()\s]+\)$/.test(line.text.slice(0, at - line.from)) ? '\n' : '';
      const { main } = view.state.selection;
      view.dispatch({
        changes: { from: at, insert: before + text }, effects: place.of({ id, at: null }), userEvent: 'input.paste',
        // Otherwise a cursor at this place would stay in front of the image.
        ...(main.empty && main.head === at ? { selection: { anchor: at + before.length + text.length } } : {}),
      });
    },
    /** Replaces the selection and selects a part of the new text. */
    replace(text: string, select: [number, number]) {
      const { from, to } = view.state.selection.main;
      apply(view, { changes: { from, to, insert: text }, selection: { anchor: from + select[0], head: from + select[1] } });
    },
    /** Upper edges of the blocks of the text, and how far it is scrolled. null if the text could not be read in time. */
    blocks() {
      const tree = ensureSyntaxTree(view.state, view.state.doc.length, 50);
      const { scrollTop, scrollHeight, clientHeight } = view.scrollDOM;
      const tops: number[] = [];
      for (let node = tree?.topNode.firstChild; node; node = node.nextSibling) {
        if (!/^(LinkReference|CommentBlock|ProcessingInstructionBlock)$/.test(node.name)) tops.push(view.lineBlockAt(node.from).top);
      }
      return { tops: tree ? tops : null, scrollTop, max: scrollHeight - clientHeight };
    },
  };
}
export type Editor = ReturnType<typeof createEditor>;
