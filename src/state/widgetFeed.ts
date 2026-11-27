// The widgets' data while the app runs: after every load of the box (the 30-second refresh, pull to refresh, and the load every action ends
// with) the widgets get that model's props (src/state/snapshot.ts). How many lookups were stopped today comes from /api/history, read again
// at most every 5 minutes. The background check (src/state/alerts.ts) gives the widgets props of its own, the same way.
import type { BoxClock, Client } from '../api/client';
import type { BoxInfo, SinkoState } from '../core';
import type { BoxSession } from './model';
import { midnightOnBox, stoppedSince, widgetProps, type SnapshotInput, type WidgetProps } from './snapshot';

/** How long a count of today's stopped lookups is used before /api/history is read again. */
export const STOPPED_MS = 5 * 60000;
/**
 * The widgets get new props when what they show changes, and otherwise at most this often (a load every 30 s would redraw them every 30 s;
 * this keeps their "as of" honest without that).
 */
export const REPUBLISH_MS = 5 * 60000;

/** What a widget shows from props, without the moment they were true. */
function shown(p: WidgetProps): string {
  return JSON.stringify({ ...p, at: 0, asOfTime: '', asOfDay: '' });
}

/** box.json's utcOffset ("+03:00") in minutes east of UTC; null when it is not one. */
export function offsetMinutes(text: string | null | undefined): number | null {
  const m = /^([+-])(0\d|1[0-4]):([0-5]\d)$/.exec(text || '');
  return m ? (m[1] === '-' ? -1 : 1) * (+m[2] * 60 + +m[3]) : null;
}

/** The snapshot of a box from what was read of it: its state, the internet switch, how many children's devices, its clock. */
export function snapshotInput(m: { state: SinkoState; offline: boolean; kids: number }, info: BoxInfo | null, clock: BoxClock, boxName: string,
  stoppedToday: number, phoneNowMs: number): SnapshotInput {
  return { state: m.state, offline: m.offline, kids: m.kids, boxName, stoppedToday, boxNowSec: clock.nowSec(), phoneNowMs,
    wallOffsetMin: offsetMinutes(info && info.utcOffset) };
}

/** Today's stopped lookups (GET /api/history), -1 when the box did not say. */
export function readStopped(client: Client, timeoutMs?: number): Promise<number> {
  return client.call('GET', '/api/history', { timeoutMs })
    .then((h) => stoppedSince(h, midnightOnBox(client.clock.nowSec(), Date.now())), () => -1);
}

export interface WidgetFeedDeps {
  session: BoxSession;
  client: Client;
  boxName: () => string;
  publish: (props: WidgetProps) => void;
  now?: () => number;
}

/** Starts feeding the widgets from the session's loads; returns stop(). */
export function startWidgetFeed(deps: WidgetFeedDeps): () => void {
  const { session, client } = deps;
  const now = deps.now || Date.now;
  let seen = -1, stopped = -1, stoppedAt = 0, reading = false, ended = false, last = '', lastAt = 0;

  function draw(): void {
    const v = session.view.get(), m = v.model;
    if (!m || ended) return;
    const p = widgetProps(snapshotInput({ state: m.state, offline: m.offline, kids: m.kids.length }, v.boxInfo, client.clock, deps.boxName(),
      stopped, v.loadedAt || now()));
    const key = shown(p);
    if (key === last && now() - lastAt < REPUBLISH_MS) return;
    last = key; lastAt = now();
    deps.publish(p);
  }

  function check(): void {
    const v = session.view.get();
    if (!v.model || v.loadedAt === seen) return;              // once per load, not on every change of the view
    seen = v.loadedAt;
    if (stoppedAt && new Date(stoppedAt).toDateString() !== new Date(now()).toDateString()) stopped = -1;     // yesterday's count
    draw();
    if (reading || now() - stoppedAt < STOPPED_MS) return;
    reading = true;
    readStopped(client).then((n) => {
      reading = false;
      stoppedAt = now();
      if (n >= 0) { stopped = n; draw(); }
    });
  }

  check();
  const unsubscribe = session.view.subscribe(check);
  return () => { ended = true; unsubscribe(); };
}
