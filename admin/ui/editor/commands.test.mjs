import assert from 'node:assert/strict';
import test from 'node:test';
import { EditorState } from '@codemirror/state';
import { SLUG } from '../../../generator/modules.mjs';
import { difference, headingLevel, insertBlock, insertCode, insertLink, setHeading, slugOf, toggleList, toggleMark, toggleQuote } from './commands.mjs';

// "|" is the cursor, "[[" and "]]" are the ends of the selection.
function run(text, command, ...args) {
  const cursor = text.indexOf('|');
  const from = text.indexOf('[[');
  const doc = text.replace(/\||\[\[|\]\]/g, '');
  const selection = cursor >= 0 ? { anchor: cursor } : { anchor: from, head: text.indexOf(']]') - 2 };
  const { state } = EditorState.create({ doc, selection }).update(command(EditorState.create({ doc, selection }), ...args));
  const { main } = state.selection;
  const all = state.doc.toString();
  return main.empty ? `${all.slice(0, main.from)}|${all.slice(main.from)}` : `${all.slice(0, main.from)}[[${all.slice(main.from, main.to)}]]${all.slice(main.to)}`;
}

test('bold, italic and code can be switched on and off', () => {
  assert.equal(run('a [[word]] b', toggleMark, '**'), 'a **[[word]]** b');
  assert.equal(run('a **[[word]]** b', toggleMark, '**'), 'a [[word]] b');
  assert.equal(run('a [[**word**]] b', toggleMark, '**'), 'a [[word]] b');
  assert.equal(run('**[[word]]**', toggleMark, '*'), '***[[word]]***');
  assert.equal(run('***[[word]]***', toggleMark, '*'), '**[[word]]**');
  assert.equal(run('***[[word]]***', toggleMark, '**'), '*[[word]]*');
  assert.equal(run('[[word ]]x', toggleMark, '~~'), '~~[[word]]~~ x');
  assert.equal(run('one wo|rd', toggleMark, '`'), 'one `wo|rd`');
  assert.equal(run('a |', toggleMark, '**'), 'a **|**');
  assert.equal(run('a **|**', toggleMark, '**'), 'a |');
  assert.equal(run('|', toggleMark, '*'), '*|*');
});

test('headings, lists and quotes', () => {
  assert.equal(run('Ti|tle', setHeading, 2), '## Ti|tle');
  assert.equal(run('### Ti|tle', setHeading, 0), 'Ti|tle');
  assert.equal(run('|', setHeading, 3), '### |');
  assert.equal(headingLevel(EditorState.create({ doc: '## x' })), 2);
  assert.equal(headingLevel(EditorState.create({ doc: '#x' })), 0);
  assert.equal(run('[[a\n\nb]]\nc', toggleList, 'number'), '1. [[a\n\n2. b]]\nc');
  assert.equal(run('[[- a\n  - b\n]]c', toggleList, 'task').replace(/\[\[|\]\]/g, ''), '- [ ] a\n  - [ ] b\nc');
  assert.equal(run('- a|', toggleList, 'bullet'), 'a|');
  assert.equal(run('- [x] a|', toggleList, 'bullet'), '- a|');
  assert.equal(run('[[a\n\nb]]', toggleQuote).replace(/\[\[|\]\]/g, ''), '> a\n> \n> b');
  assert.equal(run('> a|', toggleQuote), 'a|');
});

test('links and blocks', () => {
  assert.equal(run('a [[b]]', insertLink, 'text'), 'a [b]([[https://]])');
  assert.equal(run('|', insertLink, 'text'), '[[[text]]](https://)');
  assert.equal(run('[[https://x.org]]', insertLink, 'text'), '[[[text]]](https://x.org)');
  assert.equal(run('a|\nb', insertBlock, '---'), 'a\n\n---|\n\nb');
  assert.equal(run('a\n|', insertBlock, '---'), 'a\n\n---|');
  assert.equal(run('|', insertCode), '```\n|\n```');
  assert.equal(run('[[a\n```\nb]]', insertCode), '````\n[[a\n```\nb]]\n````');
});

test('difference and slugs', () => {
  for (const [a, b] of [['abc', 'abXc'], ['', 'a'], ['aaa', 'aa'], ['same', 'same'], ['one two', 'one 2 two']]) {
    const d = difference(a, b);
    assert.equal(a.slice(0, d.from) + d.insert + a.slice(d.to), b);
  }
  for (const [title, slug] of [['Über uns!', 'ueber-uns'], ['  Café & Co. 2 ', 'cafe-co-2'], ['猫', ''], [`${'a'.repeat(79)} b`, 'a'.repeat(79)]]) {
    assert.equal(slugOf(title), slug);
    if (slug) assert.match(slug, SLUG);
  }
});
