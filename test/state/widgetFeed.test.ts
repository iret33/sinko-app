// The widgets fed from the app's own loads (src/state/widgetFeed.ts) against the development box: every load and every action gives them
// that model's props, today's count is read from /api/history at most every 5 minutes, and a widget's Turn internet off is done quietly
// (Home offers Undo instead of the usual message).
import assert from 'node:assert/strict';

import { setLang } from '../../src/i18n';
import { createBoxesStore, createConnection, createControls, createSessions, startWidgetFeed, type KeyValueStorage, type SecretStorage } from '../../src/state';
import { LINK, type WidgetProps } from '../../src/state/snapshot';
import { eventually, startMockBox, type MockBox } from '../mockBox';

const memory = (): KeyValueStorage => {
  const m = new Map<string, string>();
  return { getItem: async (k) => m.get(k) ?? null, setItem: async (k, v) => { m.set(k, v); }, removeItem: async (k) => { m.delete(k); } };
};
const secrets = (): SecretStorage => {
  const m = new Map<string, string>();
  return { getItemAsync: async (k) => m.get(k) ?? null, setItemAsync: async (k, v) => { m.set(k, v); }, deleteItemAsync: async (k) => { m.delete(k); } };
};

let box: MockBox;
beforeAll(async () => { setLang('en'); box = await startMockBox(); await box.dev('/scheduler', { tickSeconds: 600 }); });
afterAll(async () => { await box.stop(); });

test('every load and every action: the widgets get the model\'s props; today\'s count at most every 5 minutes', async () => {
  const paths: string[] = [];
  const spy = ((input: RequestInfo, init?: RequestInit) => { paths.push(String(input).replace(/^http:\/\/[^/]+/, '')); return fetch(input, init); }) as typeof fetch;
  const conn = createConnection({ boxes: createBoxesStore(memory()), sessions: createSessions(secrets()), fetch: spy });
  await conn.addBox(box.url);
  assert.deepEqual(await conn.signIn('test'), { ok: true });
  const { session, client } = conn.current.get();
  await session!.load();
  const published: WidgetProps[] = [];
  const stop = startWidgetFeed({ session: session!, client: client!, boxName: () => 'sinko', publish: (p) => published.push(p) });
  try {
    assert.equal(published.length, 1, 'at once, from the model loaded already');
    assert.deepEqual([published[0].status, published[0].line, published[0].stoppedToday], ['on', 'Internet on', -1]);
    await eventually(() => published.length === 2, 5000, 'today\'s count');
    assert.ok(published[1].stoppedToday >= 0);

    const controls = createControls(session!, client!);
    assert.equal(await controls.setInternet(true, true), true);
    assert.equal(session!.view.get().notice, null, 'quiet: Home offers Undo instead');
    const last = published[published.length - 1];
    assert.deepEqual([last.status, last.line, last.button.url], ['off', 'Internet off', LINK.on]);
    assert.ok(last.stoppedToday >= 0, 'the count read a moment ago is kept');
    assert.equal(paths.filter((p) => p === '/api/history').length, 1, '/api/history once in 5 minutes');

    assert.equal(await controls.setInternet(false), true);
    assert.equal(session!.view.get().notice?.text, 'Internet turned on', 'the hero\'s own button says so as before');
    assert.equal(published[published.length - 1].status, 'on');
  } finally {
    stop();
  }
});
