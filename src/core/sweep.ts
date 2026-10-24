// A request to the box that nobody picks up means the scheduler on the box is not running: an update request after 6 minutes, a restart
// or shut-down request after a minute is withdrawn, so it cannot fire later by surprise (and the main screen does not say "Sinko is updating"
// for ever). Whoever wrote the request and whichever screen is open, only this phone's own watching time counts, never a clock.
//
// Port of Sinko web/pb-box.js sweepStuckRequest (line 1230) and sweepStuckPower (line 1275), the decisions without the writes: the page
// calls PBBox.sweep (line 1612) from renderUpdateBanner on every draw; here src/state/watch.ts calls stuck() after every load and writes.
import { timing } from './box';
import type { Marker, SinkoState } from './types';

/** A request this phone is watching: its marker, since when (phone ms), and whether its withdrawal is on its way. */
export interface PendingRequest { marker: Marker; at: number; withdrawing: boolean }

export class StuckRequests {
  update: PendingRequest | null = null;
  power: PendingRequest | null = null;

  /** sweepStuckRequest: the update request to withdraw now (it is marked as being withdrawn), or null. */
  stuckUpdate(st: SinkoState, nowMs: number): PendingRequest | null {
    const u = st.update;
    if (u.request === null || u.status === 'running') { this.update = null; return null; }
    if (!this.update || this.update.marker !== u.request) { this.update = { marker: u.request, at: nowMs, withdrawing: false }; return null; }
    if (this.update.withdrawing || nowMs - this.update.at < timing.startLost) return null;
    this.update.withdrawing = true;
    return this.update;
  }

  /** sweepStuckPower: the restart or shut-down request to withdraw now, or null. */
  stuckPower(st: SinkoState, nowMs: number): PendingRequest | null {
    const m = st.power.request;
    if (m === null) { this.power = null; return null; }
    if (!this.power || this.power.marker !== m) { this.power = { marker: m, at: nowMs, withdrawing: false }; return null; }
    if (this.power.withdrawing || nowMs - this.power.at < timing.powerStale) return null;
    this.power.withdrawing = true;
    return this.power;
  }

  /** After the write: forgotten when it worked (and nothing newer is watched), watched again when it failed. */
  withdrawn(kind: 'update' | 'power', p: PendingRequest, ok: boolean): void {
    if (!ok) { p.withdrawing = false; return; }
    if (this[kind] === p) this[kind] = null;
  }
}

/** The writes that withdraw them (pb-box.js lines 1237 and 1282): only when the stored request is still the one that was watched. */
export function withdrawUpdate(marker: Marker): (st: SinkoState) => void {
  return (s) => { if (s.update.request === marker) s.update.request = null; };
}
export function withdrawPower(marker: Marker): (st: SinkoState) => void {
  return (s) => { if (s.power.request === marker) s.power = { request: null, action: null }; };
}
