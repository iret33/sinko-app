// The refresh of the selected box (src/state/refresh.ts) on a fake clock: every 30 s while the app is in front and nothing runs, never while
// it is in the background, and at once when it comes back (Sinko web/app.js startPolling, line 1336, and its visibilitychange, line 1426).
import assert from 'node:assert/strict';

import type { AppStateLike } from '../../src/core';
import { POLL_MS, createStore, startRefresh, type BoxSession, type BoxView } from '../../src/state';

function fakes() {
  let now = 0;
  const timers: { at: number; f: () => void; id: number }[] = [];
  let ids = 0;
  const setTimeout = (f: () => void, ms: number) => { const id = ++ids; timers.push({ at: now + ms, f, id }); return id; };
  const clearTimeout = (id: unknown) => { const i = timers.findIndex((x) => x.id === id); if (i >= 0) timers.splice(i, 1); };
  async function advance(ms: number) {
    const end = now + ms;
    await new Promise((r) => setImmediate(r));            // a load that has just answered plans its next pass first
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
  const view = createStore({ busy: false } as BoxView);
  let loads = 0;
  const session = { view, load: async () => { loads++; return null; } } as unknown as BoxSession;
  return { setTimeout, clearTimeout, advance, appState, view, session, loads: () => loads, listeners };
}

test('at once, then every 30 s in front; skipped while an action runs, then on the next pass', async () => {
  const f = fakes();
  const stop = startRefresh({ session: f.session, appState: f.appState, setTimeout: f.setTimeout, clearTimeout: f.clearTimeout });
  assert.equal(f.loads(), 1, 'the page\'s start(): load, then poll');
  await f.advance(POLL_MS - 1);
  assert.equal(f.loads(), 1);
  await f.advance(1);
  assert.equal(f.loads(), 2);
  await f.advance(POLL_MS);
  assert.equal(f.loads(), 3);
  f.view.set({ busy: true } as BoxView);
  await f.advance(POLL_MS);
  assert.equal(f.loads(), 3, 'not while an action runs (run() loads after it anyway)');
  f.view.set({ busy: false } as BoxView);
  await f.advance(POLL_MS);
  assert.equal(f.loads(), 4);
  stop();
  await f.advance(POLL_MS * 3);
  assert.equal(f.loads(), 4, 'stopped');
  assert.equal(f.listeners.length, 0);
});

test('nothing in the background; at once on coming back, then 30 s from then', async () => {
  const f = fakes();
  f.appState.currentState = 'background';                  // started in the background: nothing until the app is in front
  const stop = startRefresh({ session: f.session, appState: f.appState, setTimeout: f.setTimeout, clearTimeout: f.clearTimeout });
  assert.equal(f.loads(), 0);
  f.appState.go('active');
  await f.advance(0);
  assert.equal(f.loads(), 1, 'coming to the front');
  f.appState.go('inactive');                // the app switcher, a system sheet: still shown
  f.appState.go('active');
  assert.equal(f.loads(), 1, 'coming back from "inactive" is not coming back');
  f.appState.go('background');
  await f.advance(POLL_MS * 4);
  assert.equal(f.loads(), 1);
  await f.advance(10000);
  f.appState.go('active');
  await f.advance(0);
  assert.equal(f.loads(), 2, 'at once');
  await f.advance(POLL_MS - 1);
  assert.equal(f.loads(), 2);
  await f.advance(1);
  assert.equal(f.loads(), 3);
  f.view.set({ busy: true } as BoxView);
  f.appState.go('background');
  f.appState.go('active');
  assert.equal(f.loads(), 3, 'coming back while an action runs: it loads when it is done');
  stop();
});
