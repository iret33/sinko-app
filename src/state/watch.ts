// What the main page works out each time it draws a fresh model, besides drawing it: whether the scheduler on the box is silent (Sinko
// web/app.js render, line 1141: schedulerSilent), and the withdrawal of a request nobody picked up (renderUpdateBanner, line 1067:
// PBBox.sweep). Here it happens after every load, whichever screen is open, once per box: My box uses the same watcher.
import type { Client } from '../api/client';
import { SchedulerWatch, StuckRequests, withdrawPower, withdrawUpdate, type SinkoState } from '../core';
import { t } from '../i18n';
import type { BoxSession, BoxView } from './model';
import { createStore, type Store } from './store';

export interface BoxWatch {
  /** The page's schedulerDown banner is shown. */
  silent: Store<boolean>;
  stuck: StuckRequests;
  /** Starts watching the session's loads; returns stop(). */
  start(): () => void;
  /** Withdraws what nobody picked up, from a state read by someone else (My box reads it every few seconds: PBBox.sweep from both, line 1622). */
  sweep(st: SinkoState): void;
  /** Called when an update request nobody picked up was withdrawn (My box then says so on its card). Returns unsubscribe. */
  onUpdateWithdrawn(fn: () => void): () => void;
}

export function createWatch(deps: { session: BoxSession; client: Client; now?: () => number }): BoxWatch {
  const { session, client } = deps;
  const now = deps.now || Date.now;
  const silent = createStore(false);
  const scheduler = new SchedulerWatch();
  const stuck = new StuckRequests();
  const withdrawnListeners = new Set<() => void>();

  /** pb-box.js sweepStuckRequest (line 1236) and sweepStuckPower (line 1281), with their writes. */
  function sweep(st: SinkoState): void {
    const up = stuck.stuckUpdate(st, now());
    if (up) {
      session.writeState(withdrawUpdate(up.marker)).then(() => {
        stuck.withdrawn('update', up, true);
        withdrawnListeners.forEach((fn) => fn());
        session.toast(t('boxUpdateStuck'), true);
        return session.load().then(() => undefined, () => undefined);    // the banner goes back to "ready"
      }, () => { stuck.withdrawn('update', up, false); });
    }
    const pw = stuck.stuckPower(st, now());
    if (pw) session.writeState(withdrawPower(pw.marker)).then(() => stuck.withdrawn('power', pw, true), () => stuck.withdrawn('power', pw, false));
  }

  function drawn(v: BoxView): void {
    const m = v.model;
    if (!m) { silent.set(false); return; }
    silent.set(scheduler.silent(m.state, v.boxInfo, client.clock.nowSec(), now(), client.clock.stepping()));
    sweep(m.state);
  }

  function start(): () => void {
    let seen = -1;
    const check = () => {
      const v = session.view.get();
      if (v.loadedAt === seen && v.model) return;          // the page draws once per load, not on every change of the view
      seen = v.loadedAt;
      drawn(v);
    };
    check();
    return session.view.subscribe(check);
  }

  return {
    silent, stuck, start, sweep,
    onUpdateWithdrawn(fn) { withdrawnListeners.add(fn); return () => { withdrawnListeners.delete(fn); }; },
  };
}
