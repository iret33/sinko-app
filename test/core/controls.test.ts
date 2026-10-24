// The controls of the main page (src/core/controls.ts, src/core/sweep.ts): what each writes, as Sinko web/app.js decides it, and what the
// hero and the banners say. The cases follow app.js line by line and Sinko's tests/ui_smoke.py (homework blocks TikTok and keeps WhatsApp,
// a timer brings the rules from before back, "2" minutes is refused).
import assert from 'node:assert/strict';

import {
  G, SchedulerWatch, StuckRequests, allMap, bedtimeProblem, bedtimeSchedule, currentMap, defaultState, fmtClock, formatCount, heroAct,
  heroText, heroView, homeworkRules, isMine, learnedCounts, monogram, newTimer, pauseGroups, removeRequest, restoreRules, ruleChanges,
  serviceSections, snapshot, stepMinutes, timerMinutes, timerRules, timing, toggleChange, updateBanner, withdrawPower, withdrawUpdate,
  type BoxInfo, type Catalog, type ClientRow, type Group, type GroupsByName, type LearnedRule, type RuleService, type SinkoState,
} from '../../src/core';
import { setLang, t } from '../../src/i18n';

const catalog: Catalog = {
  version: 1,
  categories: [{ id: 'social', en: 'Social', ar: 'تواصل' }, { id: 'video', en: 'Video', ar: 'فيديو' }, { id: 'chat', en: 'Chat', ar: 'محادثة' },
    { id: 'empty', en: 'Empty', ar: 'فارغ' }],
  services: [
    { id: 'tiktok', name: 'TikTok', ar: 'تيك توك', category: 'social', homework: true, color: '#000000' },
    { id: 'youtube', name: 'YouTube', ar: 'يوتيوب', category: 'video', homework: true, color: '#FF0000' },
    { id: 'whatsapp', name: 'WhatsApp', ar: 'واتساب', category: 'chat', homework: false, color: '#25D366' },
    { id: 'gone', name: 'Gone', ar: 'غائب', category: 'chat', homework: true, color: '#111111' },
  ],
};

function groups(): GroupsByName {
  const out: GroupsByName = {};
  let id = 1;
  for (const n of [G.kids, G.guard, G.offline, G.paused, G.state]) out[n] = { id: id++, name: n, enabled: n !== G.offline && n !== G.state, comment: '' };
  for (const s of catalog.services) if (s.id !== 'gone') out['pb-svc-' + s.id] = { id: id++, name: 'pb-svc-' + s.id, enabled: false, comment: 'sinko: ' + s.name };
  return out;
}

/** A model like load() makes: `blocked` lists the apps blocked now. */
function model(blocked: string[] = [], opts: { offline?: boolean; state?: Partial<SinkoState> } = {}) {
  const g = groups();
  const services: RuleService[] = catalog.services.filter((s) => g['pb-svc-' + s.id])
    .map((s) => ({ meta: s, group: g['pb-svc-' + s.id], blocked: blocked.indexOf(s.id) >= 0 }));
  services.forEach((s) => { s.group.enabled = s.blocked; });
  g[G.offline].enabled = !!opts.offline;
  return { groups: g, services, offline: !!opts.offline, state: { ...defaultState(), ...(opts.state || {}) }, kids: [] as unknown[] };
}

const writes = (changes: ReturnType<typeof ruleChanges>) => changes.map((c) => c.group.name + '=' + c.enabled);

describe('applyRules: only the groups that change are written, apps first, then the internet', () => {
  test('a full map against the apps as they are', () => {
    const m = model(['youtube'], { offline: true });
    assert.deepEqual(writes(ruleChanges(m, { tiktok: true, youtube: true }, false)), ['pb-svc-tiktok=true', 'pb-offline=false']);
    assert.deepEqual(writes(ruleChanges(m, currentMap(m.services))), [], 'the same rules again: nothing to write');
    assert.deepEqual(writes(ruleChanges(m, currentMap(m.services), true)), [], 'the internet is already off');
    assert.deepEqual(writes(ruleChanges(m, {})), ['pb-svc-youtube=false'], 'an app missing from the map is allowed');
  });
  test('an app of services.json without its group is not touched (load() leaves it out)', () => {
    const m = model();
    assert.ok(!m.services.some((s) => s.meta.id === 'gone'));
    assert.deepEqual(writes(ruleChanges(m, { gone: true })), []);
  });
  test('toggleService flips one app, and nothing while a timer runs', () => {
    const m = model(['youtube']);
    assert.deepEqual(toggleChange(m, 'youtube'), { group: m.groups['pb-svc-youtube'], enabled: false, service: 'youtube' });
    assert.equal(toggleChange(m, 'gone'), null);
    m.state.timer = { mode: 'free', until: 1, snapshot: { services: {}, offline: false } };
    assert.equal(toggleChange(m, 'tiktok'), null);
  });
  test('setAll', () => {
    const m = model(['youtube']);
    assert.deepEqual(writes(ruleChanges(m, allMap(m.services, true))), ['pb-svc-tiktok=true', 'pb-svc-whatsapp=true']);
    assert.deepEqual(writes(ruleChanges(m, allMap(m.services, false))), ['pb-svc-youtube=false']);
  });
});

describe('homework', () => {
  test('outside bedtime: the homework apps blocked, the rest allowed, and the internet on', () => {
    const m = model(['whatsapp'], { offline: true });
    const r = homeworkRules(m);
    assert.deepEqual(r, { blocked: { tiktok: true, youtube: true, whatsapp: false }, offline: false });
    assert.deepEqual(writes(ruleChanges(m, r.blocked, r.offline)), ['pb-svc-tiktok=true', 'pb-svc-youtube=true', 'pb-svc-whatsapp=false', 'pb-offline=false']);
  });
  test('during bedtime: the apps change, the internet is left off as it is', () => {
    const m = model([], { offline: true, state: { scheduleActive: true } });
    const r = homeworkRules(m);
    assert.equal(r.offline, undefined);
    assert.deepEqual(writes(ruleChanges(m, r.blocked, r.offline)), ['pb-svc-tiktok=true', 'pb-svc-youtube=true']);
  });
});

describe('timers', () => {
  test('timerMinutes: what was typed wins, else the length picked, from 5 to 720', () => {
    assert.equal(timerMinutes('', 60), 60);
    assert.equal(timerMinutes('45', 60), 45);
    assert.equal(timerMinutes('45 min', 0), 45, 'parseInt');
    assert.equal(timerMinutes('0', 30), 30, 'not above 0: the length picked');
    assert.equal(timerMinutes('2', 0), null, 'ui_smoke: a too-short timer is refused');
    assert.equal(timerMinutes('', 0), null);
    assert.equal(timerMinutes('720', 0), 720);
    assert.equal(timerMinutes('721', 30), null, 'typed, so it wins, and it is too long');
    assert.equal(timerMinutes('5', 0), 5);
  });
  test('startTimer: the snapshot is the rules from before; Free time allows everything, Offline break keeps the apps', () => {
    const m = model(['youtube']);
    const snap = snapshot(m);
    assert.deepEqual(snap, { services: { tiktok: false, youtube: true, whatsapp: false }, offline: false });
    const free = timerRules('free', snap);
    assert.deepEqual(writes(ruleChanges(m, free.blocked, free.offline)), ['pb-svc-youtube=false']);
    const brk = timerRules('block', snap);
    assert.deepEqual(writes(ruleChanges(m, brk.blocked, brk.offline)), ['pb-offline=true']);
    assert.deepEqual(newTimer('free', 60, 1800000000.6, snap), { mode: 'free', until: 1800000001 + 3600, snapshot: snap },
      'on the box\'s clock, rounded');
  });
  test('restoreTimer: the rules saved, the internet off when it was off then or bedtime is on now', () => {
    const snap = { services: { youtube: true }, offline: false };
    const st = (scheduleActive: boolean, offline = false) => ({ ...defaultState(), scheduleActive,
      timer: { mode: 'block' as const, until: 1, snapshot: { ...snap, offline } } });
    assert.deepEqual(restoreRules(st(false)), { blocked: { youtube: true }, offline: false });
    assert.deepEqual(restoreRules(st(true)), { blocked: { youtube: true }, offline: true });
    assert.deepEqual(restoreRules(st(false, true)), { blocked: { youtube: true }, offline: true });
    assert.equal(restoreRules(defaultState()), null);
  });
  test('the − and + of the minutes field step like <input type=number min=5 max=720 step=5>', () => {
    assert.equal(stepMinutes(0, 1), 5);
    assert.equal(stepMinutes(0, -1), 5);
    assert.equal(stepMinutes(7, 1), 10);
    assert.equal(stepMinutes(7, -1), 5);
    assert.equal(stepMinutes(60, 1), 65);
    assert.equal(stepMinutes(60, -1), 55);
    assert.equal(stepMinutes(5, -1), 5);
    assert.equal(stepMinutes(720, 1), 720);
    assert.equal(stepMinutes(718, 1), 720);
  });
  test('fmtClock', () => {
    assert.equal(fmtClock(3600), '1:00:00');
    assert.equal(fmtClock(3599), '59:59');
    assert.equal(fmtClock(247.4), '4:07');
    assert.equal(fmtClock(-5), '0:00');
  });
});

describe('the hero', () => {
  const kid = { row: { id: 9, client: 'AA:BB:CC:00:00:01', comment: 'Sara', groups: [] }, name: 'Sara', paused: false, dev: null };
  test('heroAct: End now, Add device, Turn off, Turn on', () => {
    const m = { ...model(), kids: [] as unknown[] };
    assert.equal(heroAct(m), 'addDevice');
    assert.equal(heroAct({ ...m, kids: [kid] }), 'turnOff');
    assert.equal(heroAct({ ...m, offline: true }), 'turnOn', 'no device, internet off: Turn on (not Add device)');
    assert.equal(heroAct({ ...m, state: { ...m.state, timer: { mode: 'free', until: 1, snapshot: { services: {}, offline: false } } } }), 'endTimer');
  });
  test('the words of renderHero', () => {
    setLang('en');
    const time = (s: number) => 'T' + s, hhmm = (h: string) => 'H' + h;
    const m = { ...model(['youtube']), kids: [kid] };
    assert.deepEqual(heroText(heroView(m), t, time, hhmm),
      { kicker: 'Right now', title: 'Children are online', sub: '1 of 3 apps blocked. Rules apply to 1 device.', button: 'Turn internet off' });
    assert.deepEqual(heroText(heroView({ ...model(), kids: [] }), t, time, hhmm).button, 'Add device');
    const bed = heroText(heroView({ ...model([], { offline: true, state: { scheduleActive: true } }), kids: [kid, kid] }), t, time, hhmm);
    assert.deepEqual(bed, { kicker: 'Bedtime', title: 'Children’s internet is off', sub: 'Ends automatically at H06:00. Rules apply to 2 devices.',
      button: 'Turn internet on' });
    const tm = heroText(heroView({ ...model(), kids: [], state: { ...defaultState(), timer: { mode: 'block', until: 99, snapshot: { services: {}, offline: false } } } }), t, time, hhmm);
    assert.deepEqual(tm, { kicker: 'Offline break', title: 'Ends at T99', sub: 'Add a device to start.', button: 'End now' });
  });
});

describe('a child\'s device', () => {
  const g = groups();
  const row = (gs: number[], comment = 'Sara'): ClientRow => ({ id: 3, client: 'AA:BB:CC:00:00:01', comment, groups: gs });
  const ours = [0, g[G.kids].id, g[G.guard].id, g[G.offline].id, g['pb-svc-tiktok'].id];
  test('togglePause adds pb-paused, and takes it off again', () => {
    const k = { row: row(ours), name: 'Sara', paused: false, dev: null };
    assert.deepEqual(pauseGroups(k, g[G.paused].id), ours.concat([g[G.paused].id]));
    const p = { row: row(ours.concat([g[G.paused].id])), name: 'Sara', paused: true, dev: null };
    assert.deepEqual(pauseGroups(p, g[G.paused].id), ours);
  });
  test('removeKid deletes a row that has only Sinko\'s groups and Default', () => {
    assert.deepEqual(removeRequest({ row: row(ours), name: 'Sara', paused: false, dev: null }, g),
      { method: 'DELETE', path: '/api/clients/AA%3ABB%3ACC%3A00%3A00%3A01' });
    assert.equal(removeRequest({ row: row(ours.slice(1)), name: 'Sara', paused: false, dev: null }, g).method, 'DELETE', 'nothing left at all');
  });
  test('removeKid keeps a row with a group that is not Sinko\'s: its other groups and its name stay', () => {
    assert.deepEqual(removeRequest({ row: row(ours.concat([77])), name: 'Sara', paused: false, dev: null }, g),
      { method: 'PUT', path: '/api/clients/AA%3ABB%3ACC%3A00%3A00%3A01', body: { comment: 'Sara', groups: [0, 77] } });
    assert.deepEqual(removeRequest({ row: row([g[G.kids].id, 77], ''), name: 'x', paused: false, dev: null }, g),
      { method: 'PUT', path: '/api/clients/AA%3ABB%3ACC%3A00%3A00%3A01', body: { comment: '', groups: [77] } }, 'without Default too');
  });
  test('"This device": by the row, or by an address of its network entry', () => {
    const k = { row: { ...row(ours), client: '192.168.1.21' }, name: 'iPad', paused: false, dev: null };
    assert.equal(isMine(k, '192.168.1.21'), true);
    assert.equal(isMine({ ...k, row: row(ours), dev: { ips: [{ ip: '192.168.1.21' }] } }, '192.168.1.21'), true);
    assert.equal(isMine({ ...k, row: row(ours), dev: { ips: [{ ip: '192.168.1.22' }] } }, '192.168.1.21'), false);
    assert.equal(isMine(k, ''), false);
  });
});

describe('bedtime', () => {
  const f = (p: Partial<Parameters<typeof bedtimeProblem>[0]>) => ({ enabled: true, start: '21:00', end: '06:00', days: [0, 4], ...p });
  test('saveBedtime\'s checks', () => {
    assert.equal(bedtimeProblem(f({})), null);
    assert.equal(bedtimeProblem(f({ end: '21:00' })), 'sameTimes');
    assert.equal(bedtimeProblem(f({ days: [] })), 'pickNight');
    assert.equal(bedtimeProblem(f({ enabled: false, end: '21:00', days: [] })), null, 'switched off, anything goes');
    assert.equal(bedtimeProblem(f({ start: '9:00' })), 'invalid');
    assert.equal(bedtimeProblem(f({ enabled: false, start: '' })), 'invalid', 'the page says nothing and saves nothing');
    assert.equal(bedtimeProblem(f({ end: '21:00', days: [] })), 'sameTimes', 'the times first');
  });
  test('what is stored', () => {
    assert.deepEqual(bedtimeSchedule(f({ days: [6, 0, 3] })), { enabled: true, start: '21:00', end: '06:00', days: [0, 3, 6] });
  });
});

describe('the apps list', () => {
  test('categories in services.json order, only with apps that have a group', () => {
    const m = model();
    assert.deepEqual(serviceSections(catalog, m.services).map((c) => [c.id, c.items.map((s) => s.meta.id)]),
      [['social', ['tiktok']], ['video', ['youtube']], ['chat', ['whatsapp']]]);
  });
  test('monograms (app.js monogram)', () => {
    assert.equal(monogram('YouTube'), 'YO');
    assert.equal(monogram('Call of Duty'), 'CO');
    assert.equal(monogram('X (Twitter)'), 'XT');
    assert.equal(monogram('Pokémon GO'), 'PM', 'a letter outside A-Z splits a word, as on the page');
  });
  test('the learned note counts the rules that were not let back in, in the order of the apps', () => {
    const r = (app: string, back = false): LearnedRule => ({ app, back, day: '2026-10-01', zone: app + '.example', enabled: true, regex: app, groups: [] });
    const m = model();
    assert.deepEqual(learnedCounts([r('youtube'), r('tiktok'), r('youtube'), r('tiktok', true), r('gone')], m.services)
      .map((x) => [x.service.meta.id, x.count]), [['tiktok', 1], ['youtube', 2]]);
    assert.deepEqual(learnedCounts([], m.services), []);
  });
  test('formatCount', () => {
    assert.equal(formatCount(12345.6, 'en-GB'), '12,346');
    assert.equal(formatCount(undefined), '0');
  });
});

describe('the banners', () => {
  const st = (u: Partial<SinkoState['update']>): SinkoState => ({ ...defaultState(), update: { ...defaultState().update, ...u } });
  test('renderUpdateBanner', () => {
    assert.deepEqual(updateBanner(st({ latest: '3.2.0' }), 1000, '3.1.0'), { key: 'updateReady', v: '3.2.0' });
    assert.equal(updateBanner(st({ latest: '3.1.0' }), 1000, '3.1.0'), null, 'not newer');
    assert.deepEqual(updateBanner(st({ latest: '3.2.0', request: 5 }), 1000, '3.1.0'), { key: 'updateRunning' });
    assert.deepEqual(updateBanner(st({ status: 'running', at: 900 }), 1000, '3.1.0'), { key: 'updateRunning' });
    assert.equal(updateBanner(st({ status: 'running', at: 1 }), 1000 + 15 * 60, '3.1.0'), null, 'stalled: My box says it, the banner does not');
    assert.deepEqual(updateBanner(st({ status: 'failed', at: 900, latest: '3.2.0', to: '3.2.0' }), 1000, '3.1.0'), { key: 'updateFailed' });
    assert.equal(updateBanner(st({ status: 'failed', at: 900, latest: null, to: '3.2.0' }), 1000, '3.1.0'), null);
  });
  test('schedulerSilent: an overdue timer at once, a late pulse only after a minute, nothing while the clock catches up', () => {
    const w = new SchedulerWatch();
    const info = { at: 1000 } as BoxInfo;
    const s = defaultState();
    assert.equal(w.silent(s, info, 1000 + 20 * 60, 0, false), false, 'exactly 20 minutes is not late');
    assert.equal(w.silent(s, info, 1001 + 20 * 60, 5000, false), false, 'late, seen just now');
    assert.equal(w.silent(s, info, 1001 + 20 * 60, 5000 + timing.heartbeatGrace - 1, false), false);
    assert.equal(w.silent(s, info, 1001 + 20 * 60, 5000 + timing.heartbeatGrace, false), true);
    assert.equal(w.silent(s, info, 1001 + 20 * 60, 99999, true), false, 'the box\'s clock jumped');
    assert.equal(w.lateSince, 0);
    assert.equal(w.silent({ ...s, update: { ...s.update, status: 'running' } }, info, 9e9, 99999, false), false, 'an update runs');
    assert.equal(w.silent(s, null, 9e9, 0, false), false, 'an older box has no pulse');
    const tm = { ...s, timer: { mode: 'free' as const, until: 1000, snapshot: { services: {}, offline: false } } };
    assert.equal(w.silent(tm, null, 1090, 0, false), false);
    assert.equal(w.silent(tm, null, 1091, 0, false), true, 'a timer 90 s past its end');
  });
  test('a request nobody picks up is withdrawn: an update after 6 minutes of watching it, a restart after one', () => {
    const sw = new StuckRequests();
    const st = (request: number | null, status: SinkoState['update']['status'] = 'idle'): SinkoState =>
      ({ ...defaultState(), update: { ...defaultState().update, request, status } });
    assert.equal(sw.stuckUpdate(st(7), 0), null, 'first seen');
    assert.equal(sw.stuckUpdate(st(7), timing.startLost - 1), null);
    const p = sw.stuckUpdate(st(7), timing.startLost);
    assert.ok(p && p.marker === 7 && p.withdrawing);
    assert.equal(sw.stuckUpdate(st(7), timing.startLost + 1), null, 'its withdrawal is on its way');
    sw.withdrawn('update', p!, false);
    assert.ok(sw.stuckUpdate(st(7), timing.startLost + 2), 'the write failed: tried again');
    assert.equal(sw.stuckUpdate(st(8), timing.startLost + 3), null, 'another marker: watched from now');
    assert.equal(sw.stuckUpdate(st(8, 'running'), 9e9), null, 'picked up');
    assert.equal(sw.update, null);
    const s0 = defaultState();
    s0.update.request = 9;
    withdrawUpdate(9)(s0);
    assert.equal(s0.update.request, null);
    s0.update.request = 10;
    withdrawUpdate(9)(s0);
    assert.equal(s0.update.request, 10, 'a newer request stays');
    const pw = (request: number | null): SinkoState => ({ ...defaultState(), power: { request, action: request ? 'reboot' : null } });
    assert.equal(sw.stuckPower(pw(3), 0), null);
    assert.ok(sw.stuckPower(pw(3), timing.powerStale));
    const s1 = pw(3);
    withdrawPower(3)(s1);
    assert.deepEqual(s1.power, { request: null, action: null });
  });
});

test('the groups the tests use look like the box\'s', () => {
  const g: Group = groups()[G.offline];
  assert.equal(g.enabled, false);
});
