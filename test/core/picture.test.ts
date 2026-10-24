// The live picture's logic (src/core/picture.ts, a port of Sinko web/pb-picture.js and app.js picModel): what a query is called, the
// headline's rules in their order, the box's privacy settings, the list of what just happened, the numbers, and following the query log on
// the box's clock when the phone's is somewhere else. The cases follow Sinko's tests/live_smoke.py (A, B, E, F, H, I, J, K, L) where it has
// them, without a browser.
import assert from 'node:assert/strict';

import * as C from '../../src/core';
import type { FeedEvent, PicKid, PicModel } from '../../src/core';
import { setLang, t } from '../../src/i18n';

beforeAll(() => setLang('en'));

/** The box's clock (s) and the phone's (ms): the phone's is set an hour and a bit off on purpose, so nothing passes by luck. */
const BOX = 1800000000, PHONE = 1700000000000;
const KID1 = '192.168.1.21', KID2 = '192.168.1.22', PARENT = '192.168.1.9';
const APPS = {
  youtube: { name: 'YouTube', mono: 'YO', color: '#FF0000' },
  netflix: { name: 'Netflix', mono: 'NE', color: '#E50914' },
  tiktok: { name: 'TikTok', mono: 'TI', color: '#010101' },
};
const DOMAINS = { 'youtube.com': 'youtube', 'googlevideo.com': 'youtube', 'netflix.com': 'netflix', 'tiktok.com': 'tiktok', 'roblox.com': 'roblox' };

const kid = (key: string, name: string, ips: string[], o?: Partial<PicKid>): PicKid =>
  ({ key, name, ips, lastQuery: BOX - 60, shadowed: false, paused: false, ...o });
const SARA = () => kid('aa:bb:cc:00:00:01', 'Sara’s iPad', [KID1]);
const ALI = () => kid('aa:bb:cc:00:00:02', 'Ali’s phone', [KID2]);
const model = (o?: Partial<PicModel>): PicModel => ({
  serverNow: BOX, activityKnown: true, offline: false, timer: false, timerMode: '', kids: [SARA(), ALI()], blockedApps: ['youtube', 'roblox'], apps: APPS, ...o,
});
const ev = (kind: string, o?: Partial<FeedEvent & { app: string | null }>) =>
  ({ id: 1, time: BOX, kind: kind as FeedEvent['kind'], status: '', domain: 'x.example', hiddenDomain: false, ip: KID1, name: null, hiddenClient: false, app: null, ...o });
const kidsOf = (m: PicModel) => C.slotMaps(C.buildSlots(m.kids)).kidByIp;
const DOMAINLIKE = /[a-z0-9-]+\.[a-z]{2,}/i;

// ------------------------------------------------------------------ picModel
test('picModel describes the family as the page does: addresses, last online, overrides, blocked apps, app names', () => {
  const dev = { id: 1, hwaddr: 'aa:bb:cc:00:00:01', macVendor: '', lastQuery: BOX - 30, ips: [{ ip: KID1, name: 'sara' }, { ip: 'fe80::1', name: null }] };
  const row = (client: string, comment: string) => ({ id: 1, client, comment, groups: [1] });
  const m = C.picModel({
    kids: [
      { row: row('aa:bb:cc:00:00:01', 'Sara'), name: 'Sara', paused: false, dev, shadow: [] },
      { row: row('192.168.1.30', ''), name: '192.168.1.30', paused: true, dev: null, shadow: [row('192.168.1.0/24', '')] },
    ],
    services: [{ meta: { id: 'youtube' }, blocked: true }, { meta: { id: 'netflix' }, blocked: false }],
    devices: [dev], offline: true, state: { timer: { mode: 'free', until: BOX + 600, snapshot: { services: {}, offline: false } } },
  }, [{ id: 'youtube', name: 'YouTube', ar: 'يوتيوب', category: 'video', homework: true, color: '#FF0000' },
    { id: 'netflix', name: 'Netflix', ar: 'نتفليكس', category: 'video', homework: true, color: '' }], BOX, (s) => s.ar);
  assert.deepEqual(m.kids[0], { key: 'aa:bb:cc:00:00:01', name: 'Sara', ips: [KID1, 'fe80::1'], lastQuery: BOX - 30, shadowed: false, paused: false });
  assert.deepEqual(m.kids[1].ips, ['192.168.1.30'], 'a row that is an address is its own address');
  assert.equal(m.kids[1].shadowed, true);
  assert.equal(m.kids[1].lastQuery, 0, 'never seen');
  assert.deepEqual(m.blockedApps, ['youtube']);
  assert.deepEqual(m.apps.youtube, { name: 'يوتيوب', mono: 'YO', color: '#FF0000' }, 'the name in the current language, the monogram from the English one');
  assert.equal(m.apps.netflix.color, '#667', 'the page\'s colour for an app without one');
  assert.ok(m.offline && m.timer && m.timerMode === 'free' && m.activityKnown);
  assert.equal(C.picModel({ kids: [], services: [], devices: [{ ...dev, lastQuery: 0 }], offline: false, state: { timer: null } }, [], BOX, (s) => s.name).activityKnown,
    false, 'no device has a last-online time: the box cannot tell');
});

// ------------------------------------------------------------------ labelParts
describe('labelParts: what a query is called', () => {
  const m = model();
  const k = kidsOf(m);
  const name = (e: ReturnType<typeof ev>, mm: PicModel = m) => C.resolveLabel(C.labelParts(e, kidsOf(mm), mm), mm, t).text;

  test('a hidden domain is "a website", whoever asked and whatever happened', () => {
    assert.deepEqual(C.labelParts(ev('blocked', { hiddenDomain: true, app: 'youtube' }), k, m), { key: 'lvWebsite' });
    assert.deepEqual(C.labelParts(ev('allowed', { hiddenDomain: true }), k, m), { key: 'lvWebsite' });
    assert.equal(name(ev('blocked', { hiddenDomain: true })), 'A website');
  });

  test('stopped for a child: the internet off and the device paused are the reason, before any app', () => {
    const off = model({ offline: true });
    assert.deepEqual(C.labelParts(ev('blocked', { app: 'youtube' }), kidsOf(off), off), { key: 'lvWhyOff' });
    assert.equal(name(ev('blocked', { app: 'youtube' }), off), 'Internet off');
    const paused = model({ kids: [kid(SARA().key, 'Sara', [KID1], { paused: true }), ALI()] });
    assert.deepEqual(C.labelParts(ev('blocked', { app: 'youtube' }), kidsOf(paused), paused), { key: 'lvWhyPaused' });
    assert.equal(name(ev('blocked', { app: 'tiktok' }), paused), 'Device paused');
    assert.deepEqual(C.labelParts(ev('blocked', { ip: KID2, app: 'youtube' }), kidsOf(paused), paused), { app: 'youtube' }, 'the other child is not paused');
  });

  test('stopped for a child: credited to an app only when that app is blocked for the children (and known)', () => {
    assert.deepEqual(C.labelParts(ev('blocked', { app: 'youtube' }), k, m), { app: 'youtube' });
    assert.equal(name(ev('blocked', { app: 'youtube' })), 'YouTube');
    assert.deepEqual(C.labelParts(ev('blocked', { app: 'netflix' }), k, m), { key: 'lvUnwanted' }, 'a tracker on an allowed app is not "blocking Netflix"');
    assert.deepEqual(C.labelParts(ev('blocked', { app: 'roblox' }), k, m), { key: 'lvUnwanted' }, 'blocked, but not in the catalog: never a guess');
    assert.deepEqual(C.labelParts(ev('blocked'), k, m), { key: 'lvUnwanted' }, 'no app: also keeps adult domain names off the screen');
    assert.equal(name(ev('blocked')), 'An unwanted site');
  });

  test('stopped for anyone else: "an unwanted site", even while the internet is off for the children', () => {
    assert.deepEqual(C.labelParts(ev('blocked', { ip: PARENT, app: 'youtube' }), k, m), { key: 'lvUnwanted' });
    const off = model({ offline: true });
    assert.deepEqual(C.labelParts(ev('blocked', { ip: PARENT, app: 'youtube' }), kidsOf(off), off), { key: 'lvUnwanted' });
    assert.deepEqual(C.labelParts(ev('blocked', { ip: null, hiddenClient: true, app: 'youtube' }), k, m), { key: 'lvUnwanted' });
  });

  test('allowed: the app\'s name only when that is safe to say', () => {
    assert.deepEqual(C.labelParts(ev('allowed', { app: 'netflix' }), k, m), { app: 'netflix' }, 'a child\'s allowed app');
    assert.deepEqual(C.labelParts(ev('allowed', { app: 'youtube' }), k, m), { app: 'youtube' }, 'a blocked app getting through on a child\'s device IS the news');
    assert.deepEqual(C.labelParts(ev('allowed', { ip: PARENT, app: 'netflix' }), k, m), { app: 'netflix' }, 'a grown-up\'s app nobody blocked');
    assert.deepEqual(C.labelParts(ev('allowed', { ip: PARENT, app: 'youtube' }), k, m), { key: 'lvWebsite' },
      'a grown-up\'s phone is not under the children\'s rules: "Yes · YouTube" would read as "the block does not work"');
    assert.deepEqual(C.labelParts(ev('memory', { ip: PARENT, app: 'youtube' }), k, m), { key: 'lvWebsite' }, 'from memory: the same');
    assert.deepEqual(C.labelParts(ev('allowed'), k, m), { key: 'lvWebsite' }, 'no app');
    assert.deepEqual(C.labelParts(ev('allowed', { app: 'roblox' }), k, m), { key: 'lvWebsite' }, 'an app not in the catalog');
  });

  test('never a raw domain or host name, and no lookup on the prototype', () => {
    assert.deepEqual(C.labelParts(ev('blocked', { ip: 'constructor', app: 'toString' }), k, m), { key: 'lvUnwanted' });
    assert.deepEqual(C.labelParts(ev('allowed', { ip: '__proto__', app: 'hasOwnProperty' }), k, m), { key: 'lvWebsite' });
    const pic = new C.Picture({ keep: 20 });
    const rows = [
      { id: 1, time: BOX - 4, status: 'GRAVITY', domain: 'www.youtube.com', client: { ip: KID1, name: 'sara-ipad.lan' } },
      { id: 2, time: BOX - 3, status: 'GRAVITY', domain: 'very-adult-site.example', client: { ip: KID1, name: 'sara-ipad.lan' } },
      { id: 3, time: BOX - 3, status: 'FORWARDED', domain: 'www.netflix.com', client: { ip: KID2, name: 'ali.lan' } },
      { id: 4, time: BOX - 2, status: 'FORWARDED', domain: 'www.youtube.com', client: { ip: PARENT, name: 'parents-phone.lan' } },
      { id: 5, time: BOX - 1, status: 'GRAVITY', domain: 'tracker.example.com', client: { ip: PARENT, name: 'parents-phone.lan' } },
    ];
    const feed = new C.Feed();
    feed.ingest({ queries: [], cursor: 0 }, BOX - 10);
    const evs = feed.ingest({ queries: rows, cursor: 5 }, BOX);
    pic.queriesArrived(evs, feed.privacy, { m, domains: DOMAINS, serverNow: BOX, now: PHONE, t });
    const texts = (C.recentRows(pic.recent, pic, m, PHONE, t) as { text: string }[]).map((r) => r.text);
    assert.deepEqual(texts, ['Stopped An unwanted site', 'Allowed Netflix', 'Stopped An unwanted site · Sara’s iPad', 'Stopped YouTube · Sara’s iPad']);
    assert.ok(!texts.some((x) => DOMAINLIKE.test(x)), 'no domain and no host name: ' + texts.join(' | '));
  });
});

// ------------------------------------------------------------------ the verdict
describe('verdict: the headline\'s rules, in the page\'s order', () => {
  const head = (m: PicModel, o?: { blockingOff?: boolean; lastSeen?: Record<string, number>; clientsHidden?: boolean }) => {
    const pic = new C.Picture();
    pic.blockingOff = !!(o && o.blockingOff);
    pic.clientsHidden = !!(o && o.clientsHidden);
    if (o && o.lastSeen) pic.lastSeen = o.lastSeen;
    return C.verdict(m, pic.states(m, PHONE), pic.blockingOff, t);
  };
  const quiet = (k: PicKid, ago = 3600) => ({ ...k, lastQuery: BOX - ago });

  test('1. Pi-hole\'s blocking switched off beats everything', () => {
    assert.deepEqual(head(model({ kids: [] }), { blockingOff: true }), { tone: 'warn', title: 'Blocking is switched off', sub: t('lvBlockOffSub') });
    assert.equal(head(model({ kids: [{ ...SARA(), shadowed: true }], timer: true, timerMode: 'free' }), { blockingOff: true }).title, 'Blocking is switched off');
    const pic = new C.Picture();
    pic.summaryArrived({ queries: { total: 10 } }, { blocking: 'disabled' }, BOX);
    assert.equal(pic.blockingOff, true);
    pic.summaryArrived({ queries: { total: 10 } }, { blocking: 'failure' }, BOX);
    assert.equal(pic.blockingOff, true, 'a failure to block counts as off');
    pic.summaryArrived({ queries: { total: 10 } }, null, BOX);
    assert.equal(pic.blockingOff, false, '/api/dns/blocking failed: never breaks the picture');
  });

  test('2. no children\'s devices', () => {
    assert.deepEqual(head(model({ kids: [] })), { tone: 'none', title: 'No children’s devices yet', sub: t('lvNoKidsSub') });
  });

  test('3. free time, unless a device is overridden (an overridden device is never "fine")', () => {
    const free = { timer: true, timerMode: 'free' };
    assert.equal(head(model({ ...free, kids: [{ ...SARA(), lastQuery: 0 }, ALI()] })).title, 'Free time is on', 'before an unreachable device');
    assert.equal(head(model({ ...free, offline: true })).title, 'Free time is on', 'before the internet off');
    assert.equal(head(model({ ...free, kids: [{ ...SARA(), shadowed: true }, ALI()] })).title, 'Sara’s iPad may not follow the rules');
    assert.equal(head(model({ timer: true, timerMode: 'block' })).title, 'The rules are working on both devices', 'an offline break is not free time');
  });

  test('4. overridden or unreachable devices: named when one, counted when more', () => {
    let v = head(model({ kids: [{ ...SARA(), shadowed: true }, ALI()] }));
    assert.deepEqual(v, { tone: 'warn', title: 'Sara’s iPad may not follow the rules', sub: t('lvCheckOverSub') });
    v = head(model({ kids: [SARA(), { ...ALI(), lastQuery: 0 }] }));
    assert.deepEqual(v, { tone: 'warn', title: 'Ali’s phone is not using the box', sub: t('lvCheckAwaySub') });
    assert.equal(head(model({ kids: [SARA(), { ...ALI(), lastQuery: BOX - 25 * 3600 }] })).title, 'Ali’s phone is not using the box', 'silent for 25 hours');
    v = head(model({ kids: [{ ...SARA(), shadowed: true }, { ...ALI(), lastQuery: 0 }] }));
    assert.deepEqual(v, { tone: 'warn', title: '2 devices need a look', sub: t('lvCheckManySub') });
    assert.equal(head(model({ kids: [SARA(), { ...ALI(), lastQuery: 0 }] }), { lastSeen: { [KID2]: PHONE - 1000 } }).title,
      'The rules are working on both devices', 'a device seen in the query log just now is not unreachable');
  });

  test('5. the internet off for children, after any device that needs a look', () => {
    assert.deepEqual(head(model({ offline: true })), { tone: 'off', title: 'Internet is off for children', sub: t('lvOffSub') });
    assert.equal(head(model({ offline: true, kids: [SARA(), { ...ALI(), lastQuery: 0 }] })).title, 'Ali’s phone is not using the box');
  });

  test('6. the rules are set: nobody online lately, the box cannot tell, or a device quiet for hours', () => {
    assert.deepEqual(head(model({ kids: [quiet(SARA())] })), { tone: 'good', title: 'The rules are set for Sara’s iPad', sub: 'Apps blocked for children: 2' });
    assert.equal(head(model({ kids: [quiet(SARA()), quiet(ALI())] })).title, 'The rules are set for both devices');
    assert.equal(head(model({ activityKnown: false, kids: [SARA(), ALI(), kid('c', 'Noor', [])] })).title, 'The rules are set for all 3 devices',
      'without device activity: "set", never "not seen"');
    assert.equal(head(model({ kids: [SARA(), quiet(ALI(), 20 * 3600)] })).title, 'The rules are set for both devices',
      'one device silent for 20 hours: only "set", although the other is online (live_smoke J)');
    assert.equal(head(model({ kids: [SARA(), quiet(ALI(), 3600)] })).title, 'The rules are working on both devices', 'quiet for an hour is not "hours"');
    assert.equal(head(model({ blockedApps: [], kids: [quiet(SARA())] })).sub, 'No apps are blocked right now.');
  });

  test('7. every device paused', () => {
    const p = (k: PicKid) => ({ ...k, paused: true });
    assert.deepEqual(head(model({ kids: [p(SARA())] })), { tone: 'off', title: 'Sara’s iPad is paused', sub: t('lvPausedSub') });
    assert.equal(head(model({ kids: [p(SARA()), p(ALI())] })).title, 'All children’s devices are paused');
    assert.equal(head(model({ kids: [p(SARA()), ALI()] })).title, 'The rules are working on both devices', 'one of two paused');
    assert.equal(head(model({ kids: [p(quiet(SARA())), p(quiet(ALI()))] })).title, 'All children’s devices are paused',
      'paused outranks quiet in a device\'s state, so "set" does not apply');
  });

  test('8. working: a device was seen lately', () => {
    assert.deepEqual(head(model({ kids: [SARA()] })), { tone: 'good', title: 'The rules are working for Sara’s iPad', sub: 'Apps blocked for children: 2' });
    assert.equal(head(model()).title, 'The rules are working on both devices');
    assert.equal(head(model({ kids: [SARA(), ALI(), kid('c', 'Noor', ['192.168.1.23'])] })).title, 'The rules are working on all 3 devices');
  });
});

// ------------------------------------------------------------------ device states and the board
test('device states: per device, from the box\'s last-online time and the query log; folded nodes show the worst', () => {
  const pic = new C.Picture();
  const m = model({ kids: [SARA(), { ...ALI(), lastQuery: BOX - 3600 }, kid('n', 'Noor', ['192.168.1.23'], { lastQuery: BOX - 3 * 86400 }),
    kid('o', 'Omar', ['192.168.1.24'], { lastQuery: BOX - 3600 })] });
  pic.lastSeen['192.168.1.24'] = PHONE - 20000;
  const st = pic.states(m, PHONE);
  assert.deepEqual(st, { [SARA().key]: 'active', [ALI().key]: 'quiet', n: 'unreachable', o: 'active' });
  const slots = C.buildSlots(m.kids);
  assert.deepEqual(slots.map((s) => s.kind), ['kid', 'kid', 'more', 'rest'], 'four children: two nodes and "2 more" (live_smoke K)');
  assert.deepEqual(C.nodeText(slots[2], st, false, t), { name: '2 more', state: 'Not seen in 24 hours', st: 'unreachable' },
    'another device\'s traffic does not hide Noor\'s warning');
  assert.deepEqual(C.nodeText(slots[3], st, false, t), { name: 'Everyone else', state: 'Basic filtering', st: null });
  assert.deepEqual(C.nodeText(slots[3], st, true, t), { name: 'Whole home', state: 'Names are hidden', st: null });
  assert.deepEqual(C.buildSlots([]).map((s) => s.kind), ['add', 'rest']);
  assert.equal(C.explain('dev-1', slots, st, false, t), 'Ali’s phone has not asked the box anything for a while. If it is away from home Wi‑Fi, the rules cannot apply.');
  assert.equal(C.explain('dev-2', slots, st, false, t), '2 more devices. See them all under “Children’s devices” below.');
  assert.equal(C.explain('box', slots, st, false, t), t('lvExBox'));
  assert.equal(C.wireLook(slots[0], st), 'ok');
  assert.equal(C.wireLook(slots[1], st), 'quiet');
  assert.equal(C.wireLook(slots[2], st), 'warn');
  assert.equal(C.wireLook(slots[3], st), 'rest');
  assert.equal(pic.states(m, PHONE + 300001)[ALI().key], 'quiet', 'the box\'s own last-online time is used too');
  assert.equal(pic.states(m, PHONE + 300001).o, 'quiet', '"online now" lasts 5 minutes after the last query seen');
});

test('the board: every block has one way in and one way out, mirrored in Arabic', () => {
  const boxes: Record<string, C.Box> = {
    'dev-0': { x: 30, y: 30, w: 100, h: 90, cx: 80, cy: 75 }, rest: { x: 230, y: 30, w: 100, h: 90, cx: 280, cy: 75 },
    box: { x: 60, y: 170, w: 200, h: 68, cx: 160, cy: 204 }, hole: { x: 290, y: 180, w: 48, h: 48, cx: 314, cy: 204 },
    net: { x: 20, y: 290, w: 320, h: 50, cx: 180, cy: 315 },
  };
  const S = { box: (id: string) => boxes[id] || null, w: 360, h: 360, rtl: false };
  const defs = C.wireDefs();
  assert.equal(defs.length, 11, 'a question and an answer for 3 device slots and the rest of home, one each way to the internet, the black hole');
  const route = (id: string, s = S) => (defs.find((d) => d.id === id) as C.WireDef).route(s);
  assert.deepEqual(route('w-dev-0'), [{ x: 80, y: 120 }, { x: 80, y: 145 }, { x: 160, y: 145 }, { x: 160, y: 170 }], 'device OUT -> ask bus -> box IN');
  assert.deepEqual(route('a-dev-0'), [{ x: 60, y: 204 }, { x: 13, y: 204 }, { x: 13, y: 17 }, { x: 80, y: 17 }, { x: 80, y: 30 }],
    'box OUT (inline start) -> the rail round the edge -> device IN');
  assert.deepEqual(route('a-dev-0', { ...S, rtl: true })?.[1], { x: 347, y: 204 }, 'in Arabic the answer leaves the other side');
  assert.equal(route('w-dev-1'), null, 'a slot that is not drawn has no trace');
  assert.deepEqual(route('w-hole'), [{ x: 260, y: 204 }, { x: 290, y: 204 }]);
  assert.deepEqual(route('w-out'), [{ x: 136, y: 238 }, { x: 136, y: 290 }]);
  assert.deepEqual(route('w-in'), [{ x: 184, y: 290 }, { x: 184, y: 238 }], 'the internet never answers a device: the box does');
});

test('packets take the page\'s routes and timings, and the box says what it decided', () => {
  assert.deepEqual(C.packetRoute('blocked', 'dev-0', true), {
    legs: [{ wire: 'w-dev-0', ms: 650 }, { hold: 180 }, { wire: 'w-hole', ms: 420 }, { sink: 650 }], busy: ['w-dev-0', 'w-hole'] });
  assert.deepEqual(C.packetRoute('memory', 'rest', true).legs, [{ wire: 'w-rest', ms: 650 }, { hold: 160 }, { wire: 'a-rest', ms: 900 }]);
  assert.deepEqual(C.packetRoute('memory', 'rest', false).legs[2], { wire: 'w-rest', back: true, ms: 560 }, 'no answer trace: back the way it came');
  assert.deepEqual(C.packetRoute('allowed', 'dev-1', true).legs.map((l) => ('wire' in l ? l.wire : 'hold' in l ? 'hold' : 'sink')),
    ['w-dev-1', 'hold', 'w-out', 'hold', 'w-in', 'hold', 'a-dev-1']);
  assert.equal(C.sayFor('blocked', 'YouTube', 'Sara’s iPad', t), 'No · Sara’s iPad · YouTube');
  assert.equal(C.sayFor('allowed', 'Netflix', 'Sara’s iPad', t), 'Yes · Netflix', 'a device is named for a stop only');
  const m = model();
  assert.equal(C.idleVoice(m, false, t), 'On duty · apps blocked: 2');
  assert.equal(C.idleVoice({ ...m, offline: true }, false, t), 'On duty · internet off for children');
  assert.equal(C.idleVoice({ ...m, offline: true }, true, t), 'On duty · blocking is off');
  assert.equal(C.idleVoice({ ...m, blockedApps: [] }, false, t), 'On duty · no apps blocked');
});

// ------------------------------------------------------------------ privacy
describe('privacy: the box\'s settings are detected as the page does, and its notes stand in for empty lists', () => {
  const ctx = (m: PicModel = model()) => ({ m, domains: DOMAINS, serverNow: BOX, now: PHONE, t });
  const primed = () => { const f = new C.Feed(); f.ingest({ queries: [], cursor: 0, recordsTotal: 0 }, BOX - 10); return f; };

  test('level 3: no queries and a null cursor; totals only', () => {
    const f = primed(), pic = new C.Picture();
    const out = pic.queriesArrived(f.ingest({ queries: [], cursor: null }, BOX), f.privacy, ctx());
    assert.equal(f.privacy, true);
    assert.equal(pic.queriesHidden, true);
    assert.equal(out.privacyChanged, true);
    assert.deepEqual(C.recentRows(pic.recent, pic, model(), PHONE, t), [{ empty: 'Hidden by a privacy setting.' }]);
    assert.deepEqual(C.pillOf({ queriesHidden: pic.queriesHidden, stale: true, active: true }), { pill: 'hidden', key: 'lvTotalsOnly' }, 'before "not updating"');
    assert.equal(C.defaultCaption(pic.queriesHidden, t), t('lvCaptionHidden'));
    assert.equal(pic.privacyHides(), true, 'who asked what is not known');
    const f2 = primed(), pic2 = new C.Picture();
    pic2.queriesArrived(f2.ingest({ queries: [], cursor: 41, recordsTotal: 41 }, BOX), f2.privacy, ctx());
    assert.equal(pic2.queriesHidden, false, 'a quiet minute is not a privacy setting');
    assert.deepEqual(C.recentRows(pic2.recent, pic2, model(), PHONE, t), [{ empty: t('lvRecentEmpty') }]);
  });

  test('level 2: every client 0.0.0.0 or ::; the rest of the home is "Whole home", nobody is named', () => {
    const f = primed(), pic = new C.Picture();
    const rows = [{ id: 1, time: BOX - 2, status: 'GRAVITY', domain: 'hidden', client: { ip: '0.0.0.0', name: null } },
      { id: 2, time: BOX - 1, status: 'FORWARDED', domain: 'hidden', client: { ip: '::', name: null } }];
    const out = pic.queriesArrived(f.ingest({ queries: rows, cursor: 2 }, BOX), f.privacy, ctx());
    assert.equal(pic.clientsHidden, true);
    assert.equal(pic.domainsHidden, true, 'level 2 hides the domains too');
    assert.deepEqual(out.fresh.map((e) => e.slot), ['rest', 'rest'], 'drawn on the whole home\'s wire');
    assert.equal(C.whoFor(out.fresh[0], kidsOf(model()), t), '');
    const m = model({ kids: [{ ...SARA(), lastQuery: 0 }] });
    assert.equal(pic.states(m, PHONE)[SARA().key], 'unknown', 'a device never seen: "rules set", not "not seen in 24 hours"');
    assert.equal(C.explain('rest', C.buildSlots(m.kids), {}, pic.clientsHidden, t), t('lvExAllHome'));
    assert.deepEqual(C.recentRows(pic.recent, pic, m, PHONE, t), [{ empty: 'Names are hidden by a privacy setting.' }]);
  });

  test('level 1: every domain hidden; one odd row never switches the names off', () => {
    const f = primed(), pic = new C.Picture();
    pic.queriesArrived(f.ingest({ queries: [{ id: 1, time: BOX - 1, status: 'FORWARDED', domain: 'hidden', client: { ip: KID1, name: null } }], cursor: 1 }, BOX),
      f.privacy, ctx());
    assert.equal(pic.domainsHidden, true);
    assert.equal(pic.clientsHidden, false);
    const odd = [{ id: 2, time: BOX, status: 'FORWARDED', domain: 'hidden', client: { ip: KID1, name: null } },
      { id: 3, time: BOX, status: 'GRAVITY', domain: 'www.youtube.com', client: { ip: KID1, name: null } }];
    pic.queriesArrived(f.ingest({ queries: odd, cursor: 3 }, BOX), f.privacy, ctx());
    assert.equal(pic.domainsHidden, false, 'judged by the whole batch (live_smoke H)');
    assert.deepEqual((C.recentRows(pic.recent, pic, model(), PHONE, t)[0] as { text: string }).text, 'Stopped YouTube · Sara’s iPad');
    pic.queriesArrived(f.ingest({ queries: odd, cursor: 3 }, BOX), f.privacy, ctx());
    assert.equal(pic.domainsHidden, false, 'a poll with nothing new changes nothing');
  });

  test('the most stopped list: FTL\'s -1 from level 1 up, or names already known to be hidden', () => {
    const m = model();
    const top = { domains: [{ domain: 'www.youtube.com', count: 9 }, { domain: 'logs.netflix.com', count: 4 }, { domain: 'ads.example', count: 3 }],
      total_queries: 100, blocked_queries: 16 };
    const open = { queriesHidden: false, domainsHidden: false };
    assert.deepEqual(C.detailData(null, top, open, m, DOMAINS).top, [{ app: 'youtube', count: 9 }, { app: null, count: 7 }],
      'only apps blocked for children; every other place together, never a domain');
    assert.equal(C.detailData(null, { domains: [], total_queries: -1, blocked_queries: -1 }, open, m, DOMAINS).top, 'hidden');
    assert.equal(C.detailData(null, top, { queriesHidden: false, domainsHidden: true }, m, DOMAINS).top, 'hidden');
    assert.equal(C.detailData(null, top, { queriesHidden: true, domainsHidden: false }, m, DOMAINS).top, 'hidden');
    assert.equal(C.detailData(null, null, open, m, DOMAINS).top, null, 'failed: "not available", not "nothing stopped"');
    assert.equal(C.detailData(null, null, open, m, DOMAINS).hours, null);
    assert.equal((C.detailData({ history: [{ timestamp: BOX, total: 5, blocked: 2 }] }, null, open, m, DOMAINS).hours || []).length, 24);
  });
});

// ------------------------------------------------------------------ following the log on the box's clock
describe('the query log, with the box\'s clock behind and ahead of the phone\'s', () => {
  for (const [label, skew] of [['an hour behind', -3600], ['an hour ahead', 3600], ['the same', 0]] as const) {
    test('the box ' + label + ': "from", "late" and "online now" come from the box\'s clock, never the phone\'s', () => {
      const box = BOX + skew;                                  // the box's now; the phone's stays PHONE
      const realNow = Date.now;
      Date.now = () => { throw new Error('the phone\'s clock must not be read'); };
      try {
        const f = new C.Feed(), pic = new C.Picture({ keep: 20 });
        const m = model({ serverNow: box, kids: [{ ...SARA(), lastQuery: box - 3 * 3600 }, ALI()] });
        const ctx = { m, domains: DOMAINS, serverNow: box, now: PHONE, t };
        assert.match(f.url(), /length=20$/);
        assert.deepEqual(f.ingest({ queries: [{ id: 1, time: box - 40, status: 'FORWARDED', domain: 'a.example', client: { ip: KID1, name: null } }], cursor: 1 }, box), [],
          'the first answer only primes it');
        assert.equal(f.from, box - 42, 'from = the newest time on the BOX - 2 s');
        const rows = [
          { id: 3, time: box - 5, status: 'GRAVITY', domain: 'www.youtube.com', client: { ip: KID1, name: null } },
          { id: 2, time: box - 300, status: 'GRAVITY', domain: 'www.youtube.com', client: { ip: KID2, name: null } },
        ];
        const evs = f.ingest({ queries: rows, cursor: 3 }, box);
        assert.equal(f.url(), '/api/queries?from=' + (box - 7) + '&length=60');
        const out = pic.queriesArrived(evs, f.privacy, ctx);
        assert.deepEqual(out.fresh.map((e) => e.id), [3], '5 s old on the box: drawn; 5 minutes old: listed, not replayed');
        assert.equal(pic.lastSeen[KID1], PHONE - 5000, 'seen 5 s ago, in the phone\'s time');
        assert.equal(pic.lastSeen[KID2], PHONE - 300000);
        const st = pic.states(m, PHONE);
        assert.equal(st[SARA().key], 'active', 'online now, although the box last noted it 3 hours ago');
        assert.equal(pic.recent.length, 2);
        assert.equal(C.ago(pic.recent[0].at, PHONE, t), 'just now');
        assert.equal(C.ago(pic.recent[1].at, PHONE, t), '5 min ago');
        const ahead = f.ingest({ queries: [{ id: 4, time: box + 3600, status: 'FORWARDED', domain: 'b.example', client: { ip: KID1, name: null } }], cursor: 4 }, box);
        assert.equal(f.from, box - 2, 'a row stamped after the box\'s own now does not pin "from" in the future');
        assert.deepEqual(pic.queriesArrived(ahead, f.privacy, ctx).fresh.map((e) => e.id), [4], 'and it is still drawn');
      } finally {
        Date.now = realNow;
      }
    });
  }

  test('what the phone\'s clock would get wrong: by it, a query the box made a second ago looks an hour old (or from the future)', () => {
    const box = BOX - 3600, f = new C.Feed(), pic = new C.Picture();
    f.ingest({ queries: [], cursor: 0 }, box);
    const evs = f.ingest({ queries: [{ id: 1, time: box - 1, status: 'GRAVITY', domain: 'www.youtube.com', client: { ip: KID1, name: null } }], cursor: 1 }, box);
    const wrong = pic.queriesArrived(evs, false, { m: model(), domains: DOMAINS, serverNow: box + 3600, now: PHONE, t });
    assert.deepEqual(wrong.fresh, [], 'with the phone\'s idea of now nothing would ever be drawn');
  });

  test('the numbers: the summary, plus only the queries after it on the box\'s clock', () => {
    const pic = new C.Picture(), m = model();
    assert.equal(pic.numbers(), null, 'nothing before the first summary ("–" on the tiles)');
    pic.summaryArrived({ queries: { total: 1000, blocked: 150, cached: 400, forwarded: 450, unique_domains: 77 }, gravity: { domains_being_blocked: 120000, last_update: BOX - 3600 },
      clients: { active: 6 } }, { blocking: 'enabled' }, BOX);
    assert.deepEqual(pic.summary, { total: 1000, blocked: 150, cached: 400, forwarded: 450, unique: 77, listSize: 120000, listAt: BOX - 3600, clients: 6 });
    const f = new C.Feed();
    f.ingest({ queries: [], cursor: 0 }, BOX);
    const evs = f.ingest({ queries: [
      { id: 1, time: BOX - 3, status: 'GRAVITY', domain: 'www.youtube.com', client: { ip: KID1, name: null } },      // already in the summary
      { id: 2, time: BOX + 2, status: 'GRAVITY', domain: 'www.youtube.com', client: { ip: KID1, name: null } },
      { id: 3, time: BOX + 3, status: 'FORWARDED', domain: 'www.netflix.com', client: { ip: KID2, name: null } },
    ], cursor: 3 }, BOX + 4);
    pic.queriesArrived(evs, false, { m, domains: DOMAINS, serverNow: BOX + 4, now: PHONE, t });
    assert.deepEqual(pic.numbers(), { total: 1002, blocked: 151, share: 15 });
    pic.summaryArrived({ queries: { total: 1003, blocked: 151 } }, null, BOX + 5);
    assert.deepEqual(pic.numbers(), { total: 1003, blocked: 151, share: 15 }, 'a new summary holds them: the extra count starts again');
    assert.match(C.fmtTile(123456, 'en-GB'), /^123(\.5)?k$/i, 'narrow tiles: 123K (en-GB writes 123.5k)');
    assert.equal(C.fmtTile(99999, 'en-GB'), '99,999');
    assert.equal(pic.lastMinute(PHONE).checked, 3);
    assert.equal(pic.lastMinute(PHONE).stopped, 2);
  });

  test('two failed polls in a row show "not updating"; one that works clears it', () => {
    const pic = new C.Picture();
    pic.queriesFailed();
    assert.equal(pic.stale(), false);
    pic.queriesFailed();
    assert.equal(pic.stale(), true);
    assert.deepEqual(C.pillOf({ queriesHidden: false, stale: pic.stale(), active: true }), { pill: 'stale', key: 'lvStale' });
    pic.queriesArrived([], false, { m: model(), domains: DOMAINS, serverNow: BOX, now: PHONE, t });
    assert.equal(pic.stale(), false);
    pic.summaryFailed(); pic.summaryFailed();
    assert.equal(pic.stale(), true, 'either poll');
    pic.summaryArrived({}, null, BOX);
    assert.equal(pic.stale(), false);
    assert.deepEqual(C.pillOf({ queriesHidden: false, stale: false, active: false }), { pill: 'paused', key: 'lvPausedPill' });
    assert.deepEqual(C.pillOf({ queriesHidden: false, stale: false, active: true }), { pill: 'live', key: 'lvLive' });
  });
});

// ------------------------------------------------------------------ what just happened
test('what just happened: repeats merge into the newest line as "×n", reasons read as they are, 20 lines here', () => {
  const recent: C.RecentEntry[] = [];
  const m = model();
  for (let i = 0; i < 3; i++) C.pushRecent(recent, { kind: 'blocked' }, { app: 'youtube' }, 'Sara’s iPad', PHONE - 3000 + i * 1000, 20);
  C.pushRecent(recent, { kind: 'allowed' }, { app: 'netflix' }, '', PHONE - 500, 20);
  C.pushRecent(recent, { kind: 'blocked' }, { key: 'lvWhyOff' }, 'Ali’s phone', PHONE, 20);
  C.pushRecent(recent, { kind: 'blocked' }, { app: 'youtube' }, 'Ali’s phone', PHONE, 20);
  const rows = C.recentRows(recent, { queriesHidden: false, domainsHidden: false }, m, PHONE, t, (s) => '[' + s + ']');
  assert.deepEqual(rows, [
    { kind: 'stop', text: 'Stopped YouTube · [Ali’s phone]', when: 'just now' },
    { kind: 'stop', text: 'Internet off · [Ali’s phone]', when: 'just now' },
    { kind: 'go', text: 'Allowed Netflix', when: 'just now' },
    { kind: 'stop', text: 'Stopped YouTube · [Sara’s iPad] ×3', when: 'just now' },
  ]);
  assert.equal(recent[3].at, PHONE - 1000, 'a merged line takes the newest time');
  for (let i = 0; i < 30; i++) C.pushRecent(recent, { kind: i % 2 ? 'blocked' : 'allowed' }, { app: 'netflix' }, '', PHONE, 20);
  assert.equal(recent.length, 20, 'the page keeps 5; a phone keeps 20');
  const five: C.RecentEntry[] = [];
  for (let i = 0; i < 9; i++) C.pushRecent(five, { kind: i % 2 ? 'blocked' : 'allowed' }, { app: 'netflix' }, '', PHONE, 5);
  assert.equal(five.length, 5);
  assert.equal(C.ago(PHONE - 9000, PHONE, t), 'just now');
  assert.equal(C.ago(PHONE - 37000, PHONE, t), '30 s ago', 'in steps of 10, so the list is not rebuilt every tick');
  assert.equal(C.ago(PHONE - 150000, PHONE, t), '3 min ago');
  setLang('ar');
  assert.equal((C.recentRows(recent.slice(0, 1), { queriesHidden: false, domainsHidden: false }, { ...m, apps: { ...m.apps } }, PHONE, t)[0] as { text: string }).text
    .startsWith('تم'), true, 'the words follow the language, old lines too');
  setLang('en');
});
