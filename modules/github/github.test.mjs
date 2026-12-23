import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSite } from '../../generator/testing.mjs';

const build = (user, more = '') => buildSite({ 'github/config.yaml': `settings:\n  user: ${user}\n${more}` });

test('only the API may be contacted, and the profile is linked without JavaScript', async () => {
  const s = await build('octo-cat');
  assert.deepEqual(s.connect, ['https://api.github.com']);
  assert.deepEqual(s.app('github').settings, { user: 'octo-cat', show: 8, forks: false, sort: 'updated' });
  assert.match(await s.read('github/index.html'), /<noscript>.*href="https:\/\/github\.com\/octo-cat"/s);
});

test('invalid user names are refused', async () => {
  for (const user of ['a--b', '-a', 'a-', 'a/b', 'a?b', '"a b"', 'x'.repeat(40)]) {
    await assert.rejects(build(user), /is not a GitHub user name/, user);
  }
  await build('x'.repeat(39));
  await assert.rejects(buildSite({ 'github/config.yaml': 'label: G\n' }), /"user" is missing/);
});

test('other settings are checked', async () => {
  await assert.rejects(build('a', '  show: 31\n'), /show: must be a number from 1 to 30/);
  await assert.rejects(build('a', '  sort: name\n'), /"name" is unknown/);
});
