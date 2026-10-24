// The live picture of the selected box: Sinko web/pb-picture.js pollSummary (line 555), pollQueries (line 577), startPolling (line 611)
// and the detail sheet's two requests (openDetail, line 771), on the ported Poller (src/core/poller.ts), into a Picture (src/core/picture.ts).
//
// The page polls while it is looked at (watching(), line 78: the page shown, the card on screen, no dialog open). The app polls while a
// screen that shows the picture has the focus (the Activity tab, or Home with its summary card: each calls watch() while it is focused) and
// the app is not in the background (AppState). A sheet over them (the timer, the detail sheet) takes their focus, as a dialog stops the
// page's polling. The query log is followed across pauses, as on the page: what happened meanwhile is listed, not replayed.
import type { Client } from '../api/client';
import {
  Feed, Picture, Poller, detailData, picModel, wakeOnActive, type AppStateLike, type CatalogService, type Detail, type LiveEvent, type PicModel,
} from '../core';
import { getLang, t } from '../i18n';
import type { BoxSession } from './model';
import { createStore, type Store } from './store';

/** startPolling (line 613): the totals every 15 s, the query log every 3.5 s. */
export const SUMMARY_MS = 15000, QUERIES_MS = 3500;
/** Lines kept in "What just happened": the page keeps 5, a phone screen has room for more. */
export const RECENT_KEEP = 20;

/** app.js svcName (line 410). */
function svcName(s: CatalogService): string { return getLang() === 'ar' ? s.ar : s.name; }

export interface Live {
  picture: Picture;
  /**
   * The phone's time (ms) of the last answer, or failure, of the two polls: what the screens redraw on, and the "now" they draw the
   * devices' states and the list's times for.
   */
  version: Store<number>;
  /** Polling runs now: something watches it and the app is in front (the page's active(): its "Live" pill). */
  active: Store<boolean>;
  /** The family as the picture sees it now (app.js picModel), or null before the box's model is loaded. */
  model(): PicModel | null;
  /** A screen that shows the picture is in front: polling runs while at least one watches. Returns the way to stop watching. */
  watch(): () => void;
  /** New queries worth a packet (at most 20 s old on the box's clock), while polling runs: the board's pacer. Returns unsubscribe. */
  onFresh(fn: (evs: LiveEvent[]) => void): () => void;
  /** The detail sheet's numbers: the day by the hour and the most stopped apps. */
  detail(): Promise<Detail>;
  /** Stops polling until the next watch(). */
  stop(): void;
}

export interface LiveDeps {
  session: BoxSession;
  client: Client;
  appState: AppStateLike;
  now?: () => number;
  setTimeout?: (f: () => void, ms: number) => unknown;
  clearTimeout?: (id: unknown) => void;
}

export function createLive(deps: LiveDeps): Live {
  const { session, client, appState } = deps;
  const now = deps.now || Date.now;
  const picture = new Picture({ keep: RECENT_KEEP });
  const version = createStore(0);
  const active = createStore(false);
  const listeners = new Set<(evs: LiveEvent[]) => void>();
  const feed = new Feed({ length: 60 });
  let watchers = 0;
  let poller: Poller | null = null;
  let subs: (() => void)[] = [];

  const bump = () => version.set(Math.max(version.get() + 1, now()));
  const visible = () => watchers > 0 && appState.currentState !== 'background';

  function model(): PicModel | null {
    const v = session.view.get();
    if (!v.model || !v.catalog) return null;
    return picModel(v.model, v.catalog.services, client.clock.nowSec(), svcName);
  }

  /** pollSummary (line 555). The client gives up on a request after 10 s, as the page's withTimeout does. */
  function pollSummary(): Promise<void> {
    return Promise.all([
      client.call('GET', '/api/stats/summary'),
      client.call('GET', '/api/dns/blocking').catch(() => null),       // missing or odd: never breaks the picture
    ]).then((r) => { picture.summaryArrived(r[0], r[1], client.clock.nowSec()); bump(); },
      (e: unknown) => { picture.summaryFailed(); bump(); throw e; });
  }

  /** pollQueries (line 577). */
  function pollQueries(): Promise<void> {
    return client.call('GET', feed.url()).then((j) => {
      const evs = feed.ingest(j, client.clock.nowSec());
      const m = model();
      if (!m) { picture.fails.queries = 0; bump(); return; }
      const out = picture.queriesArrived(evs, feed.privacy, { m, domains: session.view.get().domainMap, serverNow: client.clock.nowSec(), now: now(), t });
      if (out.fresh.length && visible()) listeners.forEach((fn) => fn(out.fresh));
      bump();
    }, (e: unknown) => { picture.queriesFailed(); bump(); throw e; });
  }

  function start(): void {
    poller = new Poller({
      tasks: [{ name: 'summary', every: SUMMARY_MS, run: pollSummary }, { name: 'queries', every: QUERIES_MS, run: pollQueries }],
      visible, now, setTimeout: deps.setTimeout, clearTimeout: deps.clearTimeout,
    });
    poller.start();
    const sub = appState.addEventListener('change', () => active.set(visible()));
    subs = [wakeOnActive(poller, appState), () => sub.remove()];
  }

  function watch(): () => void {
    watchers++;
    if (!poller) start(); else poller.wake();
    active.set(visible());
    let done = false;
    return () => {
      if (done) return;
      done = true;
      watchers--;
      active.set(visible());
    };
  }

  function detail(): Promise<Detail> {
    const m = model();
    return Promise.all([
      client.call('GET', '/api/history').catch(() => null),
      client.call('GET', '/api/stats/top_domains?blocked=true&count=60').catch(() => null),
    ]).then((r) => (m ? detailData(r[0], r[1], picture, m, session.view.get().domainMap) : { hours: null, top: null }));
  }

  function stop(): void {
    if (poller) { poller.stop(); poller = null; }
    subs.forEach((s) => s());
    subs = [];
    active.set(false);
  }

  return {
    picture, version, active, model, watch, detail, stop,
    onFresh(fn) { listeners.add(fn); return () => { listeners.delete(fn); }; },
  };
}
