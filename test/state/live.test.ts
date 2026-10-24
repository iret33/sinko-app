// The live picture's polling (src/state/live.ts) on a fake clock: the totals every 15 s and the query log every 3.5 s (pb-picture.js
// startPolling, line 611), only while a screen watches and the app is in front, the ported Poller's backoff (doubling up to 30 s), "not
// updating" after two failures in a row, new queries handed to the board, and the detail sheet's two requests.
import assert from 'node:assert/strict';

import { BoxClock, type Client } from '../../src/api/client';
import type { AppStateLike } from '../../src/core';
import { setLang } from '../../src/i18n';
import { QUERIES_MS, SUMMARY_MS, createLive, createStore, type BoxSession, type BoxView, type Model } from '../../src/state';

beforeAll(() => setLang('en'));

const KID = '192.168.1.21';
const PHONE0 = 1700000000000;
/** The box's clock is 2 hours behind the phone's. */
const SKEW_MS = -2 * 3600 * 1000;

function fakes() {
  let now = 0;
  const timers: { at: number; f: () => void; id: number }[] = [];
  let ids = 0;
  const setTimeout = (f: () => void, ms: number) => { const id = ++ids; timers.push({ at: now + ms, f, id }); return id; };
  const clearTimeout = (id: unknown) => { const i = timers.findIndex((x) => x.id === id); if (i >= 0) timers.splice(i, 1); };
  async function advance(ms: number) {
    const end = now + ms;
    await new Promise((r) => setImmediate(r));
    for (;;) {
      timers.sort((a, b) => a.at - b.at);
      const next = timers[0];
      if (!next || next.at > end) break;
      timers.shift();
      now = next.at;
      next.f();
      await new Promise((r) => setImmediate(r));
    }
    now = end;
  }
  const listeners: ((s: string) => void)[] = [];
  const appState: AppStateLike & { go(s: string): void } = {
    currentState: 'active',
    addEventListener: (_t, l) => { listeners.push(l); return { remove: () => { listeners.splice(listeners.indexOf(l), 1); } }; },
    go(s: string) { this.currentState = s; listeners.slice().forEach((l) => l(s)); },
  };
  const phone = () => PHONE0 + now;
  const clock = new BoxClock(phone);
  clock.note(SKEW_MS);
  const boxNow = () => clock.nowSec();

  // The box: what each path answers, and every request made.
  const calls: string[] = [];
  let failing = new Set<string>();
  let queryRows: { id: number; time: number; status: string; domain: string; client: { ip: string; name: null } }[] = [];
  let privacy = 0;
  const call = async (method: string, path: string): Promise<unknown> => {
    calls.push(path);
    const base = path.split('?')[0];
    if (failing.has(base)) throw Object.assign(new Error('no answer'), { status: 0 });
    if (base === '/api/stats/summary') return { queries: { total: 500, blocked: 60, cached: 200, unique_domains: 40 }, gravity: { domains_being_blocked: 9000, last_update: 1 }, clients: { active: 3 } };
    if (base === '/api/dns/blocking') return { blocking: 'enabled' };
    if (base === '/api/queries') {
      if (privacy >= 3) return { queries: [], cursor: null };
      const from = Number(new URLSearchParams(path.split('?')[1]).get('from') || 0);
      return { queries: queryRows.filter((q) => q.time >= from).slice().reverse(), cursor: queryRows.length };
    }
    if (base === '/api/history') return { history: [{ timestamp: Math.floor(boxNow()) - 600, total: 10, blocked: 3 }, { timestamp: Math.floor(boxNow()), total: 4, blocked: 1 }] };
    if (base === '/api/stats/top_domains') {
      return privacy >= 1 ? { domains: [], total_queries: -1, blocked_queries: -1 }
        : { domains: [{ domain: 'www.youtube.com', count: 7 }, { domain: 'ads.example', count: 2 }], total_queries: 500, blocked_queries: 60 };
    }
    throw new Error('unexpected ' + path);
  };
  const client = { call, clock } as unknown as Client;
  const dev = { id: 1, hwaddr: 'aa:bb:cc:00:00:01', macVendor: '', lastQuery: Math.floor(boxNow()) - 3600, ips: [{ ip: KID, name: 'sara' }] };
  const model = {
    kids: [{ row: { id: 1, client: 'aa:bb:cc:00:00:01', comment: 'Sara', groups: [1] }, name: 'Sara', paused: false, dev, shadow: [] }],
    services: [{ meta: { id: 'youtube' }, blocked: true }], devices: [dev], offline: false, state: { timer: null },
  } as unknown as Model;
  const view = createStore({ model, catalog: { version: 1, categories: [], services: [{ id: 'youtube', name: 'YouTube', ar: 'يوتيوب', category: 'video', homework: true, color: '#F00' }] },
    domainMap: { 'youtube.com': 'youtube' } } as unknown as BoxView);
  const session = { view } as unknown as BoxSession;
  const live = createLive({ session, client, appState, now: phone, setTimeout, clearTimeout });
  return {
    live, advance, appState, calls, boxNow, listeners, phone,
    fail: (paths: string[]) => { failing = new Set(paths); },
    add: (q: (typeof queryRows)[number]) => { queryRows = queryRows.concat([q]); },
    setPrivacy: (n: number) => { privacy = n; },
    count: (p: string) => calls.filter((c) => c.split('?')[0] === p).length,
  };
}

test('nothing is read until a screen watches; then the totals every 15 s and the log every 3.5 s, and nothing once it stops watching', async () => {
  const f = fakes();
  await f.advance(60000);
  assert.equal(f.calls.length, 0, 'nobody is looking');
  const stop = f.live.watch();
  assert.equal(f.live.active.get(), true);
  await f.advance(250);
  assert.equal(f.count('/api/stats/summary'), 1);
  assert.equal(f.count('/api/dns/blocking'), 1);
  assert.equal(f.count('/api/queries'), 1, 'started a little after the totals');
  assert.match(f.calls.filter((c) => c.startsWith('/api/queries'))[0], /length=20$/, 'the first read only primes the feed');
  await f.advance(SUMMARY_MS * 2);
  assert.equal(f.count('/api/stats/summary'), 3);
  assert.equal(f.count('/api/queries'), 1 + Math.floor((SUMMARY_MS * 2) / QUERIES_MS));
  const second = f.live.watch();                  // Home's card and the Activity tab at once: still one poller
  stop();
  await f.advance(QUERIES_MS);
  const n = f.calls.length;
  assert.ok(n > 0);
  second();
  assert.equal(f.live.active.get(), false);
  await f.advance(60000);
  assert.equal(f.calls.length, n + 0, 'nothing while no screen watches');
  f.live.stop();
});

test('in the background nothing is read; coming back reads what is due at once', async () => {
  const f = fakes();
  const stop = f.live.watch();
  await f.advance(500);
  f.appState.go('background');
  assert.equal(f.live.active.get(), false, 'the pill says the picture is paused');
  const n = f.calls.length;
  await f.advance(120000);
  assert.equal(f.calls.length, n, 'nothing in the background');
  f.appState.go('active');
  await f.advance(1);
  assert.equal(f.live.active.get(), true);
  assert.ok(f.count('/api/stats/summary') >= 2 && f.calls.length > n, 'caught up the moment the app is back');
  stop();
  f.live.stop();
  assert.equal(f.listeners.length, 0, 'stop() lets go of AppState');
});

test('a failing poll backs off, doubling up to 30 s; two failures in a row say "not updating"; one answer clears it', async () => {
  const f = fakes();
  f.fail(['/api/queries']);
  const stop = f.live.watch();
  await f.advance(250);
  assert.equal(f.count('/api/queries'), 1);
  assert.equal(f.live.picture.stale(), false, 'one failure is not a stall');
  const at = (ms: number) => f.advance(ms).then(() => f.count('/api/queries'));
  assert.equal(await at(QUERIES_MS * 2 - 1), 1);
  assert.equal(await at(1), 2, 'the second try after 7 s');
  assert.equal(f.live.picture.stale(), true, 'two in a row: "Not updating"');
  assert.equal(await at(QUERIES_MS * 4), 3, 'then after 14 s');
  assert.equal(await at(28000), 4, 'then after 28 s');
  assert.equal(await at(30000), 5, 'and never more than 30 s apart');
  assert.equal(await at(30000), 6);
  f.fail([]);
  await f.advance(30000);
  assert.equal(f.live.picture.stale(), false, 'recovers by itself');
  assert.equal(await at(QUERIES_MS), 8, 'back to every 3.5 s');
  stop();
  f.live.stop();
});

test('new queries go to the board while it watches, by the box\'s clock: a query the box made a second ago is fresh', async () => {
  const f = fakes();
  const got: number[][] = [];
  const off = f.live.onFresh((evs) => got.push(evs.map((e) => e.id)));
  const stop = f.live.watch();
  await f.advance(250);
  const t1 = f.boxNow() - 1;
  f.add({ id: 1, time: t1, status: 'GRAVITY', domain: 'www.youtube.com', client: { ip: KID, name: null } });
  f.add({ id: 2, time: f.boxNow() - 600, status: 'FORWARDED', domain: 'www.example.org', client: { ip: '192.168.1.9', name: null } });
  await f.advance(QUERIES_MS);
  assert.deepEqual(got, [[1]], 'ten minutes old: listed, not replayed');
  await f.advance(QUERIES_MS);
  const q = f.calls.filter((c) => c.startsWith('/api/queries'));
  assert.equal(q[q.length - 1], '/api/queries?from=' + Math.floor(t1 - 2) + '&length=60', '"from" comes from the box\'s own times, 2 hours behind the phone');
  const pic = f.live.picture;
  assert.equal(pic.recent.length, 1, 'only stops and named apps are listed');
  assert.equal(pic.numbers()?.total, 500, 'both queries are older than the summary\'s moment on the box: already in it');
  const m = f.live.model();
  assert.ok(m);
  assert.equal(m.kids[0].lastQuery, Math.floor(f.boxNow()) - 3600 - 7, 'the box last noted it an hour ago');
  assert.equal(pic.states(m, f.phone())[m.kids[0].key], 'active', 'but the query log saw it a few seconds ago: online now');
  off();
  stop();
  f.live.stop();
});

test('privacy level 3 is detected from the box\'s answer, and the detail sheet reads the history and the most stopped apps once', async () => {
  const f = fakes();
  f.setPrivacy(3);
  const stop = f.live.watch();
  await f.advance(250 + QUERIES_MS);
  assert.equal(f.live.picture.queriesHidden, true);
  f.setPrivacy(0);
  await f.advance(QUERIES_MS);
  assert.equal(f.live.picture.queriesHidden, false, 'and when the setting goes away');
  let d = await f.live.detail();
  assert.equal(d.hours?.length, 24);
  assert.deepEqual(d.hours?.slice(-1)[0], { t: Math.floor(f.boxNow()) - 600, total: 14, blocked: 4 }, 'both ten-minute slots are in the newest hour');
  assert.deepEqual(d.top, [{ app: 'youtube', count: 7 }, { app: null, count: 2 }]);
  f.setPrivacy(1);
  d = await f.live.detail();
  assert.equal(d.top, 'hidden', 'privacy level 1: FTL answers -1');
  f.fail(['/api/history', '/api/stats/top_domains']);
  d = await f.live.detail();
  assert.deepEqual(d, { hours: null, top: null }, 'not available, rather than "nothing stopped"');
  assert.equal(f.count('/api/history'), 3, 'read only when asked');
  stop();
  f.live.stop();
});
