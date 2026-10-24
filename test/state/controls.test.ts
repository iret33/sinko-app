// The main page's controls (src/state/controls.ts) against the development box: each one sends Pi-hole exactly the writes Sinko web/app.js
// sends for it (the same groups, client rows and shared state, with the same bodies, in the same order, and one DNS cache flush after a
// change), and the box ends up as the page leaves it. The box plays the scheduler: the dev menu ends a timer and starts and ends bedtime.
import assert from 'node:assert/strict';

import type { Client } from '../../src/api/client';
import { G, kidGroupIds, timing } from '../../src/core';
import { setLang } from '../../src/i18n';
import {
  createBoxesStore, createConnection, createControls, createSessions, createWatch, type BoxSession, type Connection, type Controls,
  type KeyValueStorage, type Model, type SecretStorage,
} from '../../src/state';
import { startMockBox, type MockBox } from '../mockBox';

const memory = (): KeyValueStorage => {
  const m = new Map<string, string>();
  return { getItem: async (k) => m.get(k) ?? null, setItem: async (k, v) => { m.set(k, v); }, removeItem: async (k) => { m.delete(k); } };
};
const secrets = (): SecretStorage => {
  const m = new Map<string, string>();
  return { getItemAsync: async (k) => m.get(k) ?? null, setItemAsync: async (k, v) => { m.set(k, v); }, deleteItemAsync: async (k) => { m.delete(k); } };
};

let box: MockBox;
let conn: Connection;
let session: BoxSession;
let client: Client;
let controls: Controls;
const sent: { method: string; path: string; body: unknown }[] = [];
const spy = (async (input: RequestInfo, init?: RequestInit) => {
  const body = init && typeof init.body === 'string' ? JSON.parse(init.body) : undefined;
  sent.push({ method: (init && init.method) || 'GET', path: String(input).replace(/^http:\/\/[^/]+/, ''), body });
  return fetch(input, init);
}) as typeof fetch;

/** The writes since the last mark, without the reads (the model loaded again, the state read before it is written). */
function writes(): string[] {
  return sent.filter((r) => r.method !== 'GET').map((r) => r.method + ' ' + r.path + (r.body === undefined ? '' : ' ' + JSON.stringify(r.body)));
}
function mark() { sent.length = 0; }
/** The PUT app.js putGroup sends (line 465). */
function putGroup(m: Model, name: string, enabled: boolean): string {
  const g = m.groups[name];
  return 'PUT /api/groups/' + encodeURIComponent(name) + ' ' + JSON.stringify({ name, comment: g.comment || '', enabled });
}
const FLUSH = 'POST /api/action/restartdns';
/** The PUT of the shared state (app.js writeState, line 775), whatever it holds. */
const isStateWrite = (w: string) => w.startsWith('PUT /api/groups/pb-state ');
const storedState = (w: string) => JSON.parse(JSON.parse(w.slice('PUT /api/groups/pb-state '.length)).comment);
const load = async () => (await session.load())!;
const nowSec = () => client.clock.nowSec();
const blockedNow = (m: Model) => m.services.filter((s) => s.blocked).map((s) => s.meta.id);
const homeworkApps = (m: Model) => m.services.filter((s) => s.meta.homework).map((s) => s.meta.id);

beforeAll(async () => {
  setLang('en');
  box = await startMockBox();
  await box.dev('/scheduler', { tickSeconds: 600, pickupSeconds: 0.2 });     // passes only when a test asks for one
  conn = createConnection({ boxes: createBoxesStore(memory()), sessions: createSessions(secrets()), fetch: spy });
  await conn.addBox(box.url);
  assert.deepEqual(await conn.signIn('test'), { ok: true });
  session = conn.current.get().session!;
  client = conn.current.get().client!;
  controls = createControls(session, client);
  await load();
});
afterAll(async () => { await box.stop(); });

test('an app: one group switched (toggleService), the cache cleared once, the model loaded again', async () => {
  let m = await load();
  mark();
  assert.equal(await controls.toggleService('youtube'), true);
  assert.deepEqual(writes(), [putGroup(m, 'pb-svc-youtube', true), FLUSH]);
  assert.ok(sent.slice(sent.findIndex((r) => r.path === '/api/action/restartdns')).some((r) => r.path === '/api/groups'), 'then loaded');
  m = session.model()!;
  assert.deepEqual(blockedNow(m), ['youtube']);
  assert.equal(session.view.get().notice?.text, 'YouTube blocked');
  mark();
  await controls.toggleService('youtube');
  assert.deepEqual(writes(), [putGroup(m, 'pb-svc-youtube', false), FLUSH]);
  assert.deepEqual(blockedNow(session.model()!), []);
});

test('Block all and Allow all: every app that changes, in services.json order; nothing changes, nothing is sent', async () => {
  const m = await load();
  mark();
  await controls.setAll(true);
  assert.deepEqual(writes(), m.services.map((s) => putGroup(m, s.group.name, true)).concat([FLUSH]));
  assert.equal(session.view.get().notice?.text, 'All apps blocked');
  mark();
  assert.equal(await controls.setAll(true), true);
  assert.deepEqual(writes(), [], 'every app is blocked already: no write and no flush');
  await controls.setAll(false);
  assert.deepEqual(blockedNow(session.model()!), []);
});

test('the hero: Turn internet off and on write pb-offline only', async () => {
  const m = await load();
  mark();
  await controls.setInternet(true);
  assert.deepEqual(writes(), [putGroup(m, G.offline, true), FLUSH]);
  assert.equal(session.model()!.offline, true);
  assert.equal(session.view.get().notice?.text, 'Internet turned off');
});

test('Homework outside bedtime: the homework apps blocked, the others allowed, and the internet on', async () => {
  await controls.toggleService('whatsapp');                  // allowed by homework again
  const m = await load();
  assert.equal(m.offline, true);
  const was = Object.fromEntries(m.services.map((s) => [s.meta.id, s.blocked]));
  mark();
  await controls.homework();
  const hw = homeworkApps(m);
  // The apps whose state changes, in services.json order, then the internet.
  const apps = m.services.filter((s) => s.meta.homework !== was[s.meta.id]).map((s) => putGroup(m, s.group.name, s.meta.homework));
  assert.ok(apps.some((x) => x.includes('pb-svc-whatsapp') && x.endsWith('"enabled":false}')));
  assert.deepEqual(writes(), apps.concat([putGroup(m, G.offline, false), FLUSH]));
  const after = session.model()!;
  assert.deepEqual(blockedNow(after), hw);
  assert.ok(blockedNow(after).includes('tiktok') && !blockedNow(after).includes('whatsapp'), 'ui_smoke: TikTok blocked, WhatsApp kept');
  assert.equal(after.offline, false);
  assert.equal(session.view.get().notice?.text, 'Homework mode on');
});

test('Homework during bedtime (started from the dev menu) changes the apps and leaves the internet off', async () => {
  await controls.setAll(false);
  await box.dev('/bedtime', { now: 'on' });
  let m = await load();
  assert.equal(m.state.scheduleActive, true, 'bedtime has started');
  assert.equal(m.offline, true, 'and the box turned the internet off');
  mark();
  await controls.homework();
  assert.deepEqual(writes(), homeworkApps(m).map((id) => putGroup(m, 'pb-svc-' + id, true)).concat([FLUSH]), 'no pb-offline');
  m = session.model()!;
  assert.equal(m.offline, true);
  await box.dev('/bedtime', { now: 'off' });
  m = await load();
  assert.equal(m.state.scheduleActive, false);
  assert.equal(m.offline, false, 'bedtime over: the box turned it back on');
  await box.dev('/bedtime', { now: 'clock' });
});

test('Free time: the rules from before kept in the timer, everything allowed; End now brings them back', async () => {
  const m = await load();
  const before = blockedNow(m);
  assert.ok(before.length > 0);
  mark();
  const t0 = nowSec();
  assert.equal(await controls.startTimer('free', 60), true);
  const w = writes();
  assert.deepEqual(w.slice(0, -2), before.map((id) => putGroup(m, 'pb-svc-' + id, false)), 'every blocked app allowed; the internet is on already');
  assert.ok(isStateWrite(w[w.length - 2]) && w[w.length - 1] === FLUSH, 'then the state, then the cache');
  const tm = storedState(w[w.length - 2]).timer;
  assert.equal(tm.mode, 'free');
  assert.ok(Math.abs(tm.until - (Math.round(t0) + 3600)) <= 2, 'an hour from now on the box\'s clock');
  const snap: Record<string, boolean> = {};
  m.services.forEach((s) => { snap[s.meta.id] = before.includes(s.meta.id); });
  assert.deepEqual(tm.snapshot, { services: snap, offline: false });
  let after = session.model()!;
  assert.deepEqual(blockedNow(after), []);
  assert.equal(after.state.timer?.mode, 'free');
  assert.equal(await controls.toggleService('tiktok'), false, 'the tiles are locked while a timer runs');
  assert.equal(await controls.setAll(true), false);
  mark();
  assert.equal(await controls.endTimer(), true);
  const e = writes();
  assert.deepEqual(e.slice(0, -2), before.map((id) => putGroup(after, 'pb-svc-' + id, true)));
  assert.equal(storedState(e[e.length - 2]).timer, null);
  after = session.model()!;
  assert.deepEqual(blockedNow(after), before, 'ui_smoke: the rules from before the timer are back');
  assert.equal(after.state.timer, null);
  assert.equal(session.view.get().notice?.text, 'Timer ended');
});

test('Offline break: the internet off with the apps kept; the box ends it (dev menu) and turns it back on', async () => {
  const m = await load();
  mark();
  await controls.startTimer('block', 45);
  const w = writes();
  assert.equal(w[0], putGroup(m, G.offline, true));
  assert.equal(w.length, 3);
  assert.deepEqual(storedState(w[1]).timer.snapshot, { services: Object.fromEntries(m.services.map((s) => [s.meta.id, s.blocked])), offline: false });
  assert.equal(session.model()!.offline, true);
  const ended = await box.dev<{ ok: boolean; ended: boolean }>('/timer/end', {});
  assert.deepEqual([ended.ok, ended.ended], [true, true]);
  const after = await load();
  assert.equal(after.state.timer, null);
  assert.equal(after.offline, false);
  assert.deepEqual(blockedNow(after), blockedNow(m));
});

test('a timer started while another runs ends that one first; Homework ends a timer too', async () => {
  const m = await load();
  const before = blockedNow(m);
  const rules = Object.fromEntries(m.services.map((s) => [s.meta.id, s.blocked]));      // the model's apps change as the rules are written
  await controls.startTimer('free', 30);
  mark();
  await controls.startTimer('block', 30);
  let w = writes();
  // restoreTimer: the apps back, then no timer; then the break: the internet off, then its timer, whose snapshot is the rules from before.
  assert.deepEqual(w.slice(0, before.length), before.map((id) => putGroup(m, 'pb-svc-' + id, true)));
  assert.equal(storedState(w[before.length]).timer, null);
  assert.equal(w[before.length + 1], putGroup(m, G.offline, true));
  assert.deepEqual(storedState(w[before.length + 2]).timer.snapshot.services, rules);
  await controls.setAll(false).then((ok) => assert.equal(ok, false));
  mark();
  await controls.homework();
  w = writes();
  assert.equal(w[0], putGroup(m, G.offline, false), 'the break ends: the internet back');
  assert.equal(storedState(w[1]).timer, null);
  assert.equal(session.model()!.state.timer, null);
  assert.equal(session.model()!.offline, false);
});

test('End now during bedtime: the internet stays off', async () => {
  await controls.startTimer('block', 30);
  await box.dev('/bedtime', { now: 'on' });                // the box keeps the break and notes that the internet is off after it
  let m = await load();
  assert.equal(m.state.scheduleActive, true);
  assert.equal(m.state.timer?.snapshot.offline, true);
  mark();
  await controls.endTimer();
  assert.ok(!writes().some((x) => x.startsWith('PUT /api/groups/pb-offline')), 'pb-offline stays on');
  m = session.model()!;
  assert.equal(m.offline, true);
  assert.equal(m.state.timer, null);
  await box.dev('/bedtime', { now: 'off' });
  await box.dev('/bedtime', { now: 'clock' });
  assert.equal((await load()).offline, false);
});

test('Pause and Resume: pb-paused added to the device\'s row and taken off (togglePause)', async () => {
  let m = await load();
  await client.call('POST', '/api/clients', { body: { client: 'AA:BB:CC:00:00:01', comment: 'Sara', groups: kidGroupIds(m) } });
  m = await load();
  const k = m.kids[0];
  const pid = m.groups[G.paused].id;
  mark();
  await controls.togglePause(k.row.client);
  assert.deepEqual(writes(), ['PUT /api/clients/AA%3ABB%3ACC%3A00%3A00%3A01 ' + JSON.stringify({ comment: 'Sara', groups: k.row.groups.concat([pid]) }), FLUSH]);
  assert.equal(session.model()!.kids[0].paused, true);
  assert.equal(session.view.get().notice?.text, '⁨Sara⁩ paused');
  mark();
  await controls.togglePause(k.row.client);
  assert.deepEqual(writes(), ['PUT /api/clients/AA%3ABB%3ACC%3A00%3A00%3A01 ' + JSON.stringify({ comment: 'Sara', groups: k.row.groups }), FLUSH]);
  assert.equal(session.model()!.kids[0].paused, false);
});

test('Remove: a row with only Sinko\'s groups is deleted; one with a group of the owner\'s keeps it and its name', async () => {
  let m = await load();
  mark();
  await controls.removeKid('AA:BB:CC:00:00:01');
  assert.deepEqual(writes(), ['DELETE /api/clients/AA%3ABB%3ACC%3A00%3A00%3A01', FLUSH], 'the app clears the cache after a delete too (the page does not)');
  assert.deepEqual(session.model()!.kids, []);
  assert.ok(!session.model()!.clients.some((c) => c.client === 'AA:BB:CC:00:00:01'));
  await client.call('POST', '/api/groups', { body: { name: 'owner-tablets', comment: 'the owner\'s own', enabled: true } });
  m = await load();
  const own = m.groups['owner-tablets'].id;
  await client.call('POST', '/api/clients', { body: { client: '192.168.1.22', comment: 'Ali', groups: kidGroupIds(m).concat([own]) } });
  m = await load();
  mark();
  await controls.removeKid('192.168.1.22');
  assert.deepEqual(writes(), ['PUT /api/clients/192.168.1.22 ' + JSON.stringify({ comment: 'Ali', groups: [0, own] }), FLUSH]);
  const row = session.model()!.clients.find((c) => c.client === '192.168.1.22');
  assert.deepEqual(row && [row.comment, row.groups], ['Ali', [0, own]]);
  assert.deepEqual(session.model()!.kids, []);
  await client.call('DELETE', '/api/clients/192.168.1.22');
  await client.call('DELETE', '/api/groups/owner-tablets');
});

test('Save bedtime: the schedule written, every other field kept; the page\'s checks send nothing', async () => {
  await session.writeState((st) => { st.update.latest = '3.9.0'; st.telemetry = { on: true }; st.setup.done = true; });
  mark();
  assert.equal(await controls.saveBedtime({ enabled: true, start: '21:30', end: '21:30', days: [0] }), false);
  assert.equal(session.view.get().notice?.text, 'Off and on times must be different.');
  assert.equal(await controls.saveBedtime({ enabled: true, start: '21:30', end: '06:00', days: [] }), false);
  assert.equal(session.view.get().notice?.text, 'Pick at least one night.');
  assert.equal(await controls.saveBedtime({ enabled: true, start: '9:30', end: '06:00', days: [1] }), false);
  assert.deepEqual(writes(), []);
  assert.equal(await controls.saveBedtime({ enabled: true, start: '21:30', end: '06:15', days: [4, 0] }), true);
  const w = writes();
  assert.equal(w.length, 1, 'only the state: a schedule is no rule, so no cache flush');
  const st = storedState(w[0]);
  assert.deepEqual(st.schedule, { enabled: true, start: '21:30', end: '06:15', days: [0, 4] });
  assert.equal(st.update.latest, '3.9.0');
  assert.deepEqual([st.telemetry, st.setup], [{ on: true }, { done: true }]);
  assert.deepEqual(session.model()!.state.schedule, st.schedule);
  assert.equal(session.view.get().notice?.text, 'Bedtime saved');
  await session.writeState((s) => { s.update.latest = null; s.schedule.enabled = false; });
});

test('one action at a time: the control that runs is known, a second tap is refused (not dropped unseen), and how it ended', async () => {
  const before = blockedNow(await load());
  mark();
  const first = controls.toggleService('roblox');
  assert.equal(session.view.get().busy, true);
  assert.equal(session.view.get().action, 'svc:roblox');
  assert.equal(await controls.toggleService('steam'), false, 'refused while the first runs');
  assert.equal(await first, true);
  assert.equal(session.view.get().busy, false);
  assert.equal(session.view.get().action, null);
  assert.deepEqual([session.view.get().outcome?.key, session.view.get().outcome?.ok], ['svc:roblox', true]);
  assert.ok(!writes().some((x) => x.includes('pb-svc-steam')));
  await box.dev('/outage', { seconds: 1.5 });
  assert.equal(await controls.toggleService('roblox'), false, 'the box does not answer');
  assert.deepEqual([session.view.get().outcome?.key, session.view.get().outcome?.ok], ['svc:roblox', false]);
  assert.equal(session.view.get().notice?.error, true);
  await new Promise((r) => setTimeout(r, 1600));
  await controls.toggleService('roblox');
  assert.deepEqual(blockedNow(session.model()!), before, 'Roblox back as it was');
});

test('the watcher: the scheduler called silent after its pulse was late for a minute, and an update request nobody takes withdrawn', async () => {
  let phone = Date.now();
  const watch = createWatch({ session, client, now: () => phone });
  const stop = watch.start();
  try {
    await box.dev('/heartbeat', { ageSec: 1500 });
    await load();
    assert.equal(watch.silent.get(), false, 'late, seen just now');
    phone += timing.heartbeatGrace;
    await load();
    assert.equal(watch.silent.get(), true);
    await box.dev('/heartbeat', { ageSec: 0 });
    await load();
    assert.equal(watch.silent.get(), false);

    await box.dev('/scheduler', { update: { outcome: 'never' } });
    await session.writeState((st) => { st.update.request = 123456789; });
    await load();
    phone += timing.startLost;
    await load();
    await new Promise((r) => setTimeout(r, 300));
    const m = await load();
    assert.equal(m.state.update.request, null, 'withdrawn');
    assert.equal(session.view.get().notice?.text, 'The box did not start the update. Unplug the box, plug it back in, wait two minutes and try again. If it keeps happening, ask whoever set up the box.');
  } finally {
    stop();
    await box.dev('/scheduler', { update: { outcome: 'ok' } });
  }
});
