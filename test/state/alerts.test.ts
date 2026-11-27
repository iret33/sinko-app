// The alerts (src/state/alerts.ts): each decision on its own, on a fake clock, then whole looks against the development box: each alert
// fires once, not on every look, and clears when its condition ends; nothing is looked at away from home; a session is opened only for a
// new device and only when no stored one is valid, and closed again before the look ends; a look never takes more than its budget.
import assert from 'node:assert/strict';

import { createHostGuard } from '../../src/api';
import { G, defaultState, type Device } from '../../src/core';
import { setLang, t } from '../../src/i18n';
import { ltr } from '../../src/i18n/format';
import {
  ALERTS_KEY, DEVICES_PER_LOOK, GITHUB_EVERY_MS, LATE_APART_MS, NOTICE_ID, askGitHub, atHome, attentionStep, clockStep, createAlertSettings,
  deviceStep, freshState, offlineStep, readState, releaseVersion, runChecks, sameSlash24, updateStep, writeState,
  type AlertNotice, type AlertSettings, type CheckDeps, type CheckReport,
} from '../../src/state/alerts';
import type { Box, KeyValueStorage } from '../../src/state/boxes';
import type { WidgetProps } from '../../src/state/snapshot';
import { startMockBox, type MockBox } from '../mockBox';

const memory = (): KeyValueStorage & { map: Map<string, string> } => {
  const map = new Map<string, string>();
  return { map, getItem: async (k) => map.get(k) ?? null, setItem: async (k, v) => { map.set(k, v); }, removeItem: async (k) => { map.delete(k); } };
};
const MIN = 60000;
const ALL_OFF: AlertSettings = { offline: false, attention: false, update: false, device: false };

beforeAll(() => setLang('en'));

// ------------------------------------------------------------------ each decision on its own

test('at home: on Wi-Fi in the box\'s /24; the mock box of a development build is always at home', () => {
  assert.equal(sameSlash24('192.168.1.20', '192.168.1.50'), true);
  assert.equal(sameSlash24('192.168.2.20', '192.168.1.50'), false);
  assert.equal(sameSlash24('10.0.0.5', ''), false);
  assert.equal(atHome({ wifi: true, ip: '192.168.1.20' }, '192.168.1.50', false), true);
  assert.equal(atHome({ wifi: false, ip: '192.168.1.20' }, '192.168.1.50', false), false, 'mobile data, even with an address that matches');
  assert.equal(atHome({ wifi: true, ip: '172.20.10.2' }, '192.168.1.50', false), false, 'at work, or on a hotspot');
  assert.equal(atHome({ wifi: true, ip: '192.168.1.20' }, '127.0.0.1', true), true);
  assert.equal(atHome({ wifi: true, ip: '192.168.1.20' }, '127.0.0.1', false), false);
});

test('offline: said after two looks without an answer, once; "back" once it answers; nothing while switched off', () => {
  const s = freshState();
  assert.equal(offlineStep(s, false, true), null);
  assert.equal(offlineStep(s, false, true), 'offline');
  assert.equal(offlineStep(s, false, true), null);
  assert.equal(offlineStep(s, true, true), 'back');
  assert.equal(offlineStep(s, true, true), null);
  assert.equal(offlineStep(s, false, true), null, 'one miss is not two in a row');
  assert.equal(offlineStep(s, true, true), null);
  const off = freshState();
  offlineStep(off, false, false); offlineStep(off, false, false);
  assert.equal(off.offlineSent, false);
  assert.equal(offlineStep(off, true, false), null);
});

test('attention: late in two looks 20 minutes apart, said once, cleared when on time; never while the box\'s clock catches up', () => {
  const s = freshState();
  let now = 1000000;
  assert.equal(attentionStep(s, true, now, true), null);
  now += LATE_APART_MS - 1;
  assert.equal(attentionStep(s, true, now, true), null, 'not yet 20 minutes');
  now += 1;
  assert.equal(attentionStep(s, true, now, true), 'say');
  assert.equal(attentionStep(s, true, now + MIN, true), null, 'once');
  assert.equal(attentionStep(s, false, now + 2 * MIN, true), 'clear');
  assert.equal(attentionStep(s, false, now + 3 * MIN, true), null);
  assert.equal(attentionStep(s, true, now + 4 * MIN, true), null, 'late again: the 20 minutes start again');
  assert.equal(attentionStep(s, null, now + 30 * MIN, true), null, 'cannot tell (an update runs, the clock jumped): starts again');
  assert.equal(attentionStep(s, true, now + 31 * MIN, true), null);
  assert.equal(attentionStep(s, true, now + 51 * MIN, true), 'say');

  const c = freshState();
  clockStep(c, 1000, 0);
  assert.equal(c.stepHoldUntil, 0, 'the first look has nothing to compare with');
  clockStep(c, 1000 + 30000, 5000);
  assert.equal(c.stepHoldUntil, 0, '30 s is not a jump');
  clockStep(c, 3600000, 9000);
  assert.equal(c.stepHoldUntil, 9000 + 6 * MIN, 'a jump: six minutes for the scheduler to catch up');
});

test('update: once per version, a newer one replaces it, and it goes when the box has it', () => {
  const s = freshState();
  assert.equal(updateStep(s, '3.2.0', '3.1.0', true), '3.2.0');
  assert.equal(updateStep(s, '3.2.0', '3.1.0', true), null, 'once');
  assert.equal(updateStep(s, '3.3.0', '3.1.0', true), '3.3.0', 'a newer one');
  assert.equal(updateStep(s, '3.3.0', '3.3.0', true), 'clear', 'installed');
  assert.equal(updateStep(s, '3.3.0', '3.3.0', true), null);
  assert.equal(updateStep(s, '', '3.3.0', true), null);
  assert.equal(updateStep(s, '3.4.0', '', true), null, 'the installed version is not known: nothing to compare');
  assert.equal(updateStep(s, '3.4.0', '3.3.0', false), null, 'switched off');
});

test('device: the first look learns the devices there; later ones announce the new ones (at most 3), once', () => {
  const dev = (hw: string): Device => ({ id: 1, hwaddr: hw, macVendor: '', lastQuery: 1, ips: [] });
  const s = freshState();
  const first = [dev('AA:00:00:00:00:01'), dev('aa:00:00:00:00:02')];
  assert.deepEqual(deviceStep(s, first, first, true), []);
  assert.deepEqual(s.seen, ['aa:00:00:00:00:01', 'aa:00:00:00:00:02']);
  const more = first.concat([dev('aa:00:00:00:00:03')]);
  assert.deepEqual(deviceStep(s, more, more, true).map((d) => d.hwaddr), ['aa:00:00:00:00:03']);
  assert.deepEqual(deviceStep(s, more, more, true), [], 'once');
  const many = more.concat([4, 5, 6, 7].map((n) => dev('aa:00:00:00:00:0' + n)));
  assert.equal(deviceStep(s, many, many, true).length, DEVICES_PER_LOOK);
  assert.deepEqual(deviceStep(s, many, many, true), [], 'the rest are counted as seen');
  deviceStep(s, [], [], false);
  assert.equal(s.seen, null, 'switched off: switched on again, it learns afresh');
});

test('GitHub: the latest release\'s version, never a draft or a pre-release; nothing but that one address is asked', async () => {
  assert.equal(releaseVersion({ tag_name: 'v3.2.1', draft: false, prerelease: false }), '3.2.1');
  assert.equal(releaseVersion({ tag_name: '3.2.1' }), '3.2.1');
  assert.equal(releaseVersion({ tag_name: 'v3.3.0', prerelease: true }), '');
  assert.equal(releaseVersion({ tag_name: 'v3.3.0', draft: true }), '');
  assert.equal(releaseVersion({ tag_name: 'nightly' }), '');
  assert.equal(releaseVersion(null), '');
  const asked: { url: string; init?: RequestInit }[] = [];
  const fake = (async (url: string, init?: RequestInit) => {
    asked.push({ url, init });
    return new Response(JSON.stringify({ tag_name: 'v9.1.0', draft: false, prerelease: false }), { status: 200 });
  }) as unknown as typeof fetch;
  assert.equal(await askGitHub(fake, 1000), '9.1.0');
  assert.deepEqual(asked.map((a) => a.url), ['https://api.github.com/repos/iret33/sinko/releases/latest']);
  assert.equal(asked[0].init?.credentials, 'omit');
  const failing = (async () => { throw new Error('offline'); }) as unknown as typeof fetch;
  assert.equal(await askGitHub(failing, 1000), '');
});

test('the switches: all off until the parent turns one on, kept on the phone', async () => {
  const storage = memory();
  const a = createAlertSettings(storage);
  assert.deepEqual(await a.restore(), ALL_OFF);
  await a.set('device', true);
  assert.deepEqual(JSON.parse(storage.map.get(ALERTS_KEY)!), { ...ALL_OFF, device: true });
  const b = createAlertSettings(storage);
  assert.deepEqual(await b.restore(), { ...ALL_OFF, device: true });
  storage.map.set(ALERTS_KEY, '{"offline":"yes","update":true}');
  assert.deepEqual(await b.restore(), { ...ALL_OFF, update: true }, 'only true is on');
});

test('what a box\'s looks remember survives damage', async () => {
  const storage = memory();
  storage.map.set('sinko.alerts.b1', '{"misses":"x","seen":[1,"aa"],"updateSent":"nope","boxIp":"sinko.local","github":{"at":1}}');
  const s = await readState(storage, 'b1');
  assert.deepEqual(s, { ...freshState(), seen: ['aa'] });
  s.misses = 2;
  await writeState(storage, 'b1', s);
  assert.equal((await readState(storage, 'b1')).misses, 2);
});

// ------------------------------------------------------------------ whole looks, against the development box

let box: MockBox;
let PASSWORD = 'test';

async function signIn(): Promise<string> {
  const r = await fetch(box.url + '/api/auth', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) });
  return ((await r.json()) as { session: { sid: string } }).session.sid;
}
async function valid(sid: string): Promise<boolean> {
  const r = await fetch(box.url + '/api/auth', { headers: { sid } });
  return r.status === 200 && ((await r.json()) as { session?: { valid?: boolean } }).session?.valid === true;
}
async function editState(sid: string, edit: (st: Record<string, unknown>) => void): Promise<void> {
  const j = (await (await fetch(box.url + '/api/groups/' + G.state, { headers: { sid } })).json()) as { groups: { comment: string }[] };
  const st = JSON.parse(j.groups[0].comment || '{}') as Record<string, unknown>;
  edit(st);
  await fetch(box.url + '/api/groups/' + G.state, { method: 'PUT', headers: { sid, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: G.state, comment: JSON.stringify(st), enabled: false }) });
}

/** A phone: its storage, its clock, what it keeps for the box, and what each look did. */
class Phone {
  storage = memory();
  now = Date.now();
  sid = '';
  password = '';
  github = '';
  notes: AlertNotice[] = [];
  gone: string[] = [];
  published: WidgetProps[] = [];
  redraws = 0;
  sent: { method: string; path: string; sid: string }[] = [];
  settings: AlertSettings = { ...ALL_OFF };
  dev = true;
  ip = '192.168.1.20';
  fetch: typeof fetch = fetch;

  box(): Box { return { id: 'b1', host: box.url.replace(/^http:\/\//, ''), name: 'sinko', lastSeen: 0, boxId: '', hostname: '' }; }
  deps(over?: Partial<CheckDeps>): CheckDeps {
    const spy = ((input: RequestInfo, init?: RequestInit) => {
      const headers = (init && init.headers) as Record<string, string> | undefined;
      this.sent.push({ method: (init && init.method) || 'GET', path: String(input).replace(/^http:\/\/[^/]+/, ''), sid: (headers && headers.sid) || '' });
      return this.fetch(input, init);
    }) as typeof fetch;
    return {
      box: this.box(), settings: this.settings, storage: this.storage, hosts: createHostGuard({ dev: true }), dev: this.dev, fetch: spy,
      secrets: async () => ({ sid: this.sid, password: this.password }),
      network: async () => ({ wifi: true, ip: this.ip }),
      latestRelease: async () => this.github,
      notify: async (n) => { this.notes.push(n); },
      dismiss: async (id) => { this.gone.push(id); },
      publish: (p) => { this.published.push(p); },
      redraw: () => { this.redraws++; },
      now: () => this.now,
      ...over,
    };
  }
  /** One look; what it notified and took away. */
  async look(over?: Partial<CheckDeps>): Promise<CheckReport & { said: string[]; cleared: string[] }> {
    const n = this.notes.length, g = this.gone.length;
    this.sent = [];
    const r = await runChecks(this.deps(over));
    return { ...r, said: this.notes.slice(n).map((x) => x.id), cleared: this.gone.slice(g) };
  }
}

beforeAll(async () => {
  box = await startMockBox();
  await box.dev('/scheduler', { tickSeconds: 600 });
});
afterAll(async () => { await box.stop(); });
afterEach(async () => {
  await box.dev('/outage', { seconds: 0 });
  await box.dev('/heartbeat', { ageSec: 0 });
  await box.dev('/clock', { skewSec: 0 });
  await box.dev('/seats', { full: false });
});

test('no alert on: no look at all. Away from home: nothing is asked, and the widgets draw "as of" by themselves', async () => {
  const p = new Phone();
  let r = await p.look();
  assert.equal(r.skipped, 'noAlerts');
  assert.deepEqual(p.sent, []);
  p.settings.offline = true;
  p.dev = false;
  p.ip = '10.20.30.40';
  r = await p.look();
  assert.equal(r.skipped, 'away');
  assert.deepEqual(p.sent, [], 'a parent at work is never told the box is offline');
  assert.equal(p.redraws, 1);
});

test('the box stops answering: said after the second look, once; said again when it is back', async () => {
  const p = new Phone();
  p.settings.offline = true;
  let r = await p.look();
  assert.equal(r.answered, true);
  assert.deepEqual(r.said, []);
  assert.deepEqual(r.requests, ['GET /pb/box.json'], 'without a session, only box.json');
  await box.dev('/outage', { seconds: 600 });
  r = await p.look();
  assert.deepEqual([r.answered, r.said], [false, []]);
  r = await p.look();
  assert.deepEqual(r.said, [NOTICE_ID.offline]);
  assert.equal(p.notes[p.notes.length - 1].title, t('unreachableTitle'));
  assert.equal(p.notes[p.notes.length - 1].url, 'sinko://home');
  assert.deepEqual((await p.look()).said, [], 'once, not on every look');
  await box.dev('/outage', { seconds: 0 });
  r = await p.look();
  assert.deepEqual(r.said, [NOTICE_ID.offline], 'the same notification, now saying it is back');
  assert.equal(p.notes[p.notes.length - 1].title, t('ntfBackTitle'));
  assert.deepEqual((await p.look()).said, []);
});

test('the box needs attention: box.json late in two looks 20 minutes apart, once, cleared when on time again', async () => {
  const p = new Phone();
  p.settings.attention = true;
  await box.dev('/heartbeat', { ageSec: 25 * 60 });
  assert.deepEqual((await p.look()).said, []);
  p.now += 19 * MIN;
  assert.deepEqual((await p.look()).said, []);
  p.now += MIN;
  assert.deepEqual((await p.look()).said, [NOTICE_ID.attention]);
  assert.equal(p.notes[p.notes.length - 1].body, t('schedulerDown'));
  p.now += 20 * MIN;
  assert.deepEqual((await p.look()).said, [], 'once');
  await box.dev('/heartbeat', { ageSec: 0 });
  assert.deepEqual((await p.look()).cleared, [NOTICE_ID.attention], 'on time again: the notification goes');
  assert.deepEqual((await p.look()).cleared, []);
});

test('the box\'s clock jumps: the six minutes after it do not count, and the 20 minutes start after them', async () => {
  const p = new Phone();
  p.settings.attention = true;
  await p.look();                                          // the clock as it was
  await box.dev('/clock', { skewSec: 3 * 3600 });
  await box.dev('/heartbeat', { ageSec: 25 * 60 });
  await p.look();
  p.now += 5 * MIN;
  await p.look();
  p.now += 20 * MIN;
  assert.deepEqual((await p.look()).said, [], 'the first late look after the hold');
  p.now += 20 * MIN;
  assert.deepEqual((await p.look()).said, [NOTICE_ID.attention]);
});

test('signed in, never while an update runs (box.json is not written then)', async () => {
  const p = new Phone();
  p.settings.attention = true;
  p.sid = await signIn();
  await editState(p.sid, (st) => { st.update = { ...defaultState().update, status: 'running', at: Math.floor(Date.now() / 1000) }; });
  await box.dev('/heartbeat', { ageSec: 25 * 60 });
  try {
    for (let i = 0; i < 3; i++) { assert.deepEqual((await p.look()).said, []); p.now += 25 * MIN; }
    await editState(p.sid, (st) => { st.update = defaultState().update; });
    assert.deepEqual((await p.look()).said, []);
    p.now += 20 * MIN;
    assert.deepEqual((await p.look()).said, [NOTICE_ID.attention]);
  } finally {
    await editState(p.sid, (st) => { st.update = defaultState().update; });
  }
});

test('an update, signed out: version.txt against GitHub\'s latest, GitHub asked at most every 6 hours; once per version', async () => {
  const p = new Phone();
  p.settings.update = true;
  p.github = '9.9.9';
  let r = await p.look();
  assert.deepEqual(r.said, [NOTICE_ID.update]);
  assert.deepEqual(r.requests, ['GET /pb/box.json', 'GET /pb/version.txt', 'GET github']);
  const n = p.notes[p.notes.length - 1];
  assert.deepEqual([n.title, n.url], [t('boxAvailable', { v: ltr('9.9.9') }), 'sinko://box']);      // the version left to right in Arabic too
  p.now += 60 * MIN;
  r = await p.look();
  assert.deepEqual(r.said, [], 'once per version');
  assert.ok(!r.requests.includes('GET github'), 'GitHub\'s answer is kept');
  p.now += GITHUB_EVERY_MS;
  r = await p.look();
  assert.ok(r.requests.includes('GET github'));
  assert.deepEqual(r.said, []);
});

test('an update, signed in: update.latest from pb-state; GitHub is not asked', async () => {
  const p = new Phone();
  p.settings.update = true;
  p.github = '9.9.9';
  p.sid = await signIn();
  await editState(p.sid, (st) => { st.update = { ...defaultState().update, latest: '9.0.0', notes: 'https://github.com/iret33/sinko/releases/tag/v9.0.0' }; });
  try {
    const r = await p.look();
    assert.equal(r.session, 'stored');
    assert.deepEqual(r.said, [NOTICE_ID.update]);
    assert.equal(p.notes[p.notes.length - 1].title, t('boxAvailable', { v: ltr('9.0.0') }));
    assert.ok(!r.requests.includes('GET github') && !r.requests.includes('GET /pb/version.txt'), r.requests.join());
  } finally {
    await editState(p.sid, (st) => { st.update = defaultState().update; });
  }
});

test('a new device: only with a session; one the look opened is closed again; announced once, with the way to add it', async () => {
  const p = new Phone();
  p.settings.device = true;
  let r = await p.look();
  assert.deepEqual([r.session, r.said], ['none', []], 'no session and no kept password: nothing');
  assert.ok(!r.requests.includes('POST /api/auth'));

  p.password = PASSWORD;                                  // Keep me signed in
  r = await p.look();
  assert.deepEqual([r.session, r.closed, r.said], ['opened', true, []], 'the first look learns what is there');
  assert.deepEqual(r.requests.filter((q) => /auth/.test(q)), ['POST /api/auth', 'DELETE /api/auth']);
  const closed = p.sent.filter((s) => s.method === 'DELETE')[0].sid;
  assert.ok(closed && !(await valid(closed)), 'the session it opened does not keep a seat');

  await box.dev('/devices/add', { hwaddr: '02:00:5e:10:00:01', ip: '192.168.1.77', name: 'new-tablet', macVendor: 'Tablets Inc.' });
  r = await p.look();
  assert.deepEqual(r.said, [NOTICE_ID.device('02:00:5e:10:00:01')]);
  const n = p.notes[p.notes.length - 1];
  assert.equal(n.body, t('ntfDeviceBody', { n: '⁨new-tablet⁩' }));
  assert.equal(n.url, 'sinko://add-device?addr=' + encodeURIComponent('02:00:5E:10:00:01'));
  assert.equal(r.closed, true);
  assert.deepEqual((await p.look()).said, [], 'once');

  await box.dev('/devices/add', { hwaddr: '02:00:5e:10:00:02', ip: '192.168.1.78', macVendor: 'Phones Ltd' });
  r = await p.look();
  assert.equal(p.notes[p.notes.length - 1].body, t('ntfDeviceBody', { n: '⁨Phones Ltd⁩' }), 'no name: its maker');
});

test('never a new session while the stored one is valid; the stored one is used and left open', async () => {
  const p = new Phone();
  p.settings.device = true;
  p.password = PASSWORD;
  p.sid = await signIn();
  const r = await p.look();
  assert.equal(r.session, 'stored');
  assert.ok(!r.requests.includes('POST /api/auth') && !r.requests.includes('DELETE /api/auth'), r.requests.join());
  assert.ok(await valid(p.sid), 'the app\'s own session stays');
  // The stored one is over (signed out elsewhere): then, and only then, the kept password opens one, and it is closed again.
  await fetch(box.url + '/api/auth', { method: 'DELETE', headers: { sid: p.sid } });
  const again = await p.look();
  assert.deepEqual([again.session, again.closed], ['opened', true]);
  // Every seat taken: no session, and no harm done.
  await box.dev('/seats', { full: true });
  const full = await p.look();
  assert.deepEqual([full.session, full.said], ['none', []]);
});

test('with a session the widgets get fresh props; without one they draw again with what they have', async () => {
  const p = new Phone();
  p.settings.offline = true;
  await p.look();
  assert.deepEqual([p.published.length, p.redraws], [0, 1]);
  p.sid = await signIn();
  const r = await p.look();
  assert.equal(r.published, true);
  const w = p.published[0];
  assert.equal(w.boxName, 'sinko');
  assert.ok(['on', 'off', 'bedtime', 'free', 'block'].includes(w.status), w.status);
  assert.ok(w.stoppedToday >= 0, 'today\'s count from /api/history');
  assert.equal(w.at, p.now);
});

test('a look takes at most its budget, and still closes the session it opened', async () => {
  const p = new Phone();
  p.settings.offline = true;
  p.fetch = ((input: RequestInfo, init?: RequestInit) => new Promise((_, reject) => {
    init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
  })) as typeof fetch;
  let start = Date.now();
  let r = await p.look({ budgetMs: 1500 });
  assert.ok(Date.now() - start < 2500, (Date.now() - start) + ' ms');
  assert.equal(r.answered, false);

  // The box answers until the network table, which never comes: the look gives up in time and closes its session.
  const p2 = new Phone();
  p2.settings.device = true;
  p2.password = PASSWORD;
  await p2.look();                                          // learns the devices
  p2.fetch = ((input: RequestInfo, init?: RequestInit) => (String(input).includes('/api/network/devices')
    ? new Promise((_, reject) => { init?.signal?.addEventListener('abort', () => reject(new Error('aborted'))); })
    : fetch(input, init))) as typeof fetch;
  start = Date.now();
  r = await p2.look({ budgetMs: 4000 });
  assert.ok(Date.now() - start < 4500, (Date.now() - start) + ' ms');
  assert.deepEqual([r.session, r.closed], ['opened', true]);
});

test('one look at a time', async () => {
  const p = new Phone();
  p.settings.offline = true;
  const [a, b] = await Promise.all([p.look(), runChecks(p.deps())]);
  assert.equal(a.skipped, null);
  assert.equal(b.skipped, 'busy');
});
