// Links from outside the app (src/state/intents.ts): what each sinko:// link asks for, where expo-router goes for it signed in and not, how
// long one waits for the tabs, and Undo.
import assert from 'node:assert/strict';

import { INTENT_MS, UNDO_MS, createIntents, parseLink } from '../../src/state/intents';

test('the widgets\' and the alerts\' links, and nothing else', () => {
  assert.deepEqual(parseLink('sinko://internet/off'), { kind: 'internet', off: true });
  assert.deepEqual(parseLink('sinko://internet/on'), { kind: 'internet', off: false });
  assert.deepEqual(parseLink('/internet/off'), { kind: 'internet', off: true }, 'as expo-router may hand it over');
  assert.deepEqual(parseLink('sinko://home'), { kind: 'open', path: '/home' });
  assert.deepEqual(parseLink('sinko://box/'), { kind: 'open', path: '/box' });
  assert.deepEqual(parseLink('sinko://add-device'), { kind: 'open', path: '/add-device' });
  assert.deepEqual(parseLink('sinko://add-device?addr=a4%3A83%3Ae7%3A12%3A34%3A56'), { kind: 'open', path: '/add-device?addr=A4%3A83%3AE7%3A12%3A34%3A56' });
  assert.deepEqual(parseLink('sinko://add-device?addr=192.168.1.33'), { kind: 'open', path: '/add-device?addr=192.168.1.33' });
  assert.deepEqual(parseLink('sinko://add-device?addr=%3Cscript%3E'), { kind: 'open', path: '/add-device' }, 'not an address: no device chosen');
  for (const other of ['sinko://internet/maybe', 'sinko://internet', 'sinko://box/admin', 'sinko://elsewhere', 'https://example.com/home',
    'exp+sinko://expo-development-client/?url=http%3A%2F%2F127.0.0.1%3A8081', '']) {
    assert.equal(parseLink(other), null, other);
  }
});

test('signed in, a screen opens at once and the internet switch waits for the tabs; on the way in, both wait', () => {
  let now = 1000;
  const i = createIntents(() => now);
  assert.equal(i.arrive('sinko://box', true, false), '/box');
  assert.equal(i.pending.get(), null);
  assert.equal(i.arrive('sinko://internet/off', true, false), '/home');
  assert.deepEqual(i.take(), { kind: 'internet', off: true, at: 1000 });
  assert.equal(i.take(), null, 'taken once');

  assert.equal(i.arrive('sinko://add-device?addr=192.168.1.33', false, true), '/', 'the app starts for it: the way in first');
  assert.equal(i.arrive('sinko://internet/on', false, false), null, 'the sign-in is showing: it stays');
  assert.deepEqual(i.take(), { kind: 'internet', off: false, at: 1000 }, 'the last link wins');

  i.arrive('sinko://internet/off', false, false);
  now += INTENT_MS + 1;
  assert.equal(i.take(), null, 'a tap from more than two minutes ago is not acted on');

  const dev = 'exp+sinko://expo-development-client/?url=x';
  assert.equal(i.arrive(dev, false, true), dev, 'not Sinko\'s: left alone');
});

test('Undo is offered for 5 seconds', () => {
  const i = createIntents(() => 500);
  i.offerUndo(true);
  assert.deepEqual(i.undo.get(), { off: true, until: 500 + UNDO_MS });
  i.dropUndo();
  assert.equal(i.undo.get(), null);
});
