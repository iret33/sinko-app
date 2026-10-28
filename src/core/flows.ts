// What My box waits for and what it says meanwhile: an update or a check this phone asked for, a restart or a shut-down, the box going quiet
// and coming back, and a session the box forgot. The decisions of Sinko web/pb-box.js's sheet (lines 622-1619), without the network and
// without the page: src/state/myBox.ts reads the box, writes the requests, and draws what these say.
//
// Times are this phone's, in ms, from the clock given to the constructor (the page's nowMs(), line 647); the box's clock is passed in, in
// seconds, where the page reads serverNowSec(). The requests nobody picks up are withdrawn by src/core/sweep.ts, as on the page.
import { timing, updateBusy, updateView, type UpdateView } from './box';
import type { Marker, PowerAction, SinkoState } from './types';

/** pb-box.js startPolling and setFast (lines 1139 and 1141): the state every 4 s, every 1.5 s while a request is on its way; health every 15 s. */
export const POLL = { state: 4000, fast: 1500, health: 15000, maxBackoff: 6000, stagger: 150 };

/** pb-box.js upd (line 630): an update or a check this phone asked for. */
export interface UpdRequest {
  kind: 'update' | 'check';
  /** When it was asked for (an update) or written (a check). */
  since: number;
  /** An update: the box was seen running it, or about to. */
  seen: boolean;
  /** The request is in the shared state: nothing is judged before (the state still shows an older attempt until then). */
  written: boolean;
  writtenAt: number;
  /** A check: update.checked before it was asked for. */
  checkedBefore: number;
}

export type PowerStage = 'asked' | 'acted' | 'dropped' | 'stuck';
/** pb-box.js power (line 634): a restart or shut-down this phone asked for. */
export interface PowerRequest {
  action: PowerAction;
  since: number;
  stage: PowerStage;
  actedAt: number;
  sawDown: boolean;
  written: boolean;
  /** The request marker it wrote (0 until the write). */
  marker: Marker;
}

/** The line under the update card (pb-box.js updNotice, line 631). */
export type UpdNotice = '' | 'boxCheckOffline' | 'boxCheckSlow' | 'boxUpdateStuck';

/** What the box's clock and version are now (the page's serverNowSec() and env.version()). */
export interface BoxNow { serverNow: number; version: string }

/** What the update card shows (pb-box.js renderUpdate, lines 892-899). */
export interface UpdateCard {
  phase: UpdateView['phase'];
  view: UpdateView;
  /** The version it is about: the one being installed, the one just installed, or the one on offer ('' when nobody knows). */
  v: string;
  /** A check this phone asked for is on its way. */
  checking: boolean;
  /** The box is not answering right now (boxWaitingBox). */
  waiting: boolean;
  /** ... and has not answered for over 10 minutes (boxLongWait). */
  longDown: boolean;
  /** An update this phone asked for has not started after 90 s (boxLateStart). */
  lateStart: boolean;
  notice: UpdNotice;
  /** The box forgot the session while an update was busy (boxSignedOut, with Sign in). */
  signedOut: boolean;
  /** A request of this phone is on its way: Update now and Check again wait. */
  locked: boolean;
}

export type PowerMessage = '' | 'boxPowerSent' | 'boxPowerOff' | 'boxPowerRestarting' | 'boxPowerWaitUpdate' | 'boxPowerDropped' | 'boxPowerStuck';
/** What the restart card shows (pb-box.js renderPower, line 1120). */
export interface PowerCard { disabled: boolean; message: PowerMessage; bad: boolean }

/** The state as just read, and what follows from it (pb-box.js pollState, line 1189). */
export interface StateArrived {
  /** An update ended well: look at the box's version again (afterUpdateOk, line 1303). */
  updateEnded: boolean;
  /** This phone's own restart or shut-down request to take back (withdrawOwnPower, line 1253), or null. */
  withdraw: Marker | null;
  /** The box went away and came back after a restart this phone asked for: it forgot the session, so sign in again (boxBackNote). */
  backFromRestart: boolean;
  /** The box answers again after the health card gave up its readings: read them now, not in a quarter of a minute. */
  readHealth: boolean;
}

/** Thrown inside the write of a restart or shut-down (pb-box.js onPower, line 1605): an update is busy by what is stored now. */
export class UpdateBusyError extends Error {
  updateBusy = true;
  constructor() { super('update'); this.name = 'UpdateBusyError'; }
}

export class BoxFlows {
  upd: UpdRequest | null = null;
  notice: UpdNotice = '';
  power: PowerRequest | null = null;
  /** pb-box.js down.since (line 633): when the box stopped answering, 0 while it answers. */
  downSince = 0;
  /** pb-box.js healthStale (line 635): the box has been silent for a while, so the health card's readings are from before. */
  healthStale = false;
  /** pb-box.js signedOut (line 636). */
  signedOut = false;
  /** pb-box.js okSeenAt (line 640): the finish time of the update whose result was already looked at. */
  okSeenAt = 0;
  /** The state as last read (pb-box.js st, line 625). */
  st: SinkoState | null = null;
  private readonly now: () => number;

  constructor(now: () => number = Date.now) { this.now = now; }

  /** pb-box.js busy (line 656): an update is running or on its way (this phone's own, or asked for, or running). */
  busy(): boolean { return updateBusy(this.st, this.upd && this.upd.kind === 'update'); }
  /** pb-box.js powerActive (line 658): a restart or shut-down this phone asked for has not ended yet. */
  powerActive(): boolean { return !!this.power && (this.power.stage === 'asked' || this.power.stage === 'acted'); }
  /**
   * pb-box.js setFast (line 1147): how often the state is read. The page also turns it fast for a moment around each write; here it is
   * fast exactly while a request of this phone is on its way.
   */
  stateEvery(): number { return this.upd || this.powerActive() ? POLL.fast : POLL.state; }

  /** pb-box.js open (lines 682-684): the sheet is opened again. An old "did not react" or "was updating" is not shown again. */
  opened(st: SinkoState | null): void {
    this.notice = ''; this.signedOut = false; this.healthStale = false; this.downSince = 0;
    if (this.power && !this.powerActive()) this.power = null;
    this.st = st;
  }

  // ------------------------------------------------------------------ an update or a check (onUpdate, line 1362; onCheck, line 1374)
  /** "Update now" or "Try again": the request this phone is about to write, or null while one is on its way. */
  askUpdate(): UpdRequest | null {
    if (this.upd) return null;
    this.notice = '';
    return (this.upd = { kind: 'update', since: this.now(), seen: false, written: false, writtenAt: 0, checkedBefore: 0 });
  }
  /** "Check again". */
  askCheck(): UpdRequest | null {
    if (this.upd) return null;
    this.notice = '';
    return (this.upd = { kind: 'check', since: this.now(), seen: false, written: false, writtenAt: 0, checkedBefore: this.st ? this.st.update.checked : 0 });
  }
  /** The write landed (a check counts its waiting from here). */
  updWritten(mine: UpdRequest): void {
    mine.written = true;
    mine.writtenAt = this.now();
    if (mine.kind === 'check') mine.since = mine.writtenAt;
  }
  /** The write failed: nothing is waited for. */
  updFailed(mine: UpdRequest): void { if (this.upd === mine) this.upd = null; }
  /** pb-box.js sweepStuckRequest (line 1245): an update request nobody picked up was withdrawn. */
  updateWithdrawn(): void {
    if (this.upd && this.upd.kind === 'update') this.upd = null;
    this.notice = 'boxUpdateStuck';
  }

  // ------------------------------------------------------------------ restart and shut down (onPower, line 1596)
  /** The buttons are offered (asked before the question and again after it: an update may have started on another phone meanwhile). */
  canAskPower(): boolean { return !this.powerActive() && !this.busy(); }
  askPower(action: PowerAction): PowerRequest | null {
    if (!this.canAskPower()) return null;
    return (this.power = { action, since: this.now(), stage: 'asked', sawDown: false, written: false, marker: 0, actedAt: 0 });
  }
  /**
   * The mutator of the write: it refuses (UpdateBusyError) from what is stored now, since this phone's picture of the update may be a few
   * seconds old; otherwise it stores a new marker (`marker()`, the box's clock in ms) with the action.
   */
  powerWrite(mine: PowerRequest, marker: () => number): (s: SinkoState) => void {
    return (s) => {
      if (updateBusy(s, false)) throw new UpdateBusyError();
      mine.marker = marker();
      s.power = { request: mine.marker, action: mine.action };
    };
  }
  powerWritten(mine: PowerRequest): void { mine.written = true; mine.since = this.now(); }
  /** The write failed: 'dropped' when an update was busy (nothing was written; said calmly), 'failed' otherwise, 'stale' for an old request. */
  powerFailed(mine: PowerRequest, err: unknown): 'dropped' | 'failed' | 'stale' {
    if (this.power !== mine) return 'stale';
    if (err instanceof UpdateBusyError) { mine.stage = 'dropped'; return 'dropped'; }
    this.power = null;
    return 'failed';
  }
  /**
   * pb-box.js withdrawPower (line 710): the parent leaves the screen. A request that was asked for and not taken must not stay behind: with
   * nobody watching it would fire whenever the scheduler next looks. Only this phone's own marker is taken back (the write checks it is
   * still the stored one). Returns the marker to take back, or null.
   */
  leave(): Marker | null {
    const p = this.power;
    if (!p || p.stage !== 'asked' || !p.written || !p.marker) return null;
    this.power = null;
    return p.marker;
  }

  // ------------------------------------------------------------------ reading the box
  /** pb-box.js pollState (line 1189) with trackFlows (line 1206): the state was just read. */
  stateArrived(next: SinkoState, now: BoxNow): StateArrived {
    const wasDown = !!this.downSince;
    this.downSince = 0;
    this.st = next;
    const tracked = this.trackFlows(now);
    const p = this.power;
    return { ...tracked, backFromRestart: !!(p && wasDown && p.sawDown && p.stage === 'acted'), readHealth: wasDown && this.healthStale };
  }

  /** pb-box.js trackFlows (line 1206): advances what this phone waits for (an update, a check, a restart) from the state just read. */
  private trackFlows(now: BoxNow): { updateEnded: boolean; withdraw: Marker | null } {
    const st = this.st as SinkoState, u = st.update, upd = this.upd, phoneNow = this.now();
    const view = updateView(st, { now: now.serverNow, current: now.version });
    if (upd && !upd.written) { /* nothing is judged before the write has landed */ }
    else if (upd && upd.kind === 'update') {
      const active = view.phase === 'running' || view.phase === 'starting';
      if (active) upd.seen = true;
      // Over when it ended one way or the other, or when the request is gone without the scheduler ever having started it (withdrawn).
      if (view.phase === 'ok' || view.phase === 'failed' || view.phase === 'stalled' || (!active && (upd.seen || phoneNow - upd.writtenAt > 3000))) {
        this.upd = null;
      }
    } else if (upd && upd.kind === 'check') {
      const waited = phoneNow - upd.since;
      if (u.checked > upd.checkedBefore) { this.upd = null; this.notice = ''; }
      else if (u.checkRequest === null && waited > timing.checkOffline) { this.upd = null; this.notice = 'boxCheckOffline'; }
      else if (waited > timing.checkSlow) { this.upd = null; this.notice = 'boxCheckSlow'; }
    }
    // An update that finished: watched here, or while nobody was looking (automatic at night, or started on another phone).
    let updateEnded = false;
    if (view.phase === 'ok' && u.at !== this.okSeenAt) { this.okSeenAt = u.at; updateEnded = true; }
    const withdraw = this.power && this.power.written ? this.trackPower() : null;
    return { updateEnded, withdraw };
  }

  /** pb-box.js trackPower (line 1257). Returns this phone's own marker to take back (withdrawOwnPower), or null. */
  private trackPower(): Marker | null {
    const p = this.power as PowerRequest, st = this.st as SinkoState, phoneNow = this.now(), waited = phoneNow - p.since, hold = this.busy();
    if (p.stage === 'asked') {
      if (st.power.request === null) {
        // The box took the request out of the state. While an update runs it did that to drop it, not to act on it.
        if (hold) p.stage = 'dropped'; else { p.stage = 'acted'; p.actedAt = phoneNow; }
      } else if (hold) {
        // An update started while the request waited: the box will not act on it. Take it back, and say so calmly. Never "unplug it".
        p.stage = 'dropped';
        return p.marker || null;
      } else if (waited > timing.powerStuck) {
        // Nobody picked the request up: the scheduler on the box is not running. Withdraw it, so it cannot fire later by surprise.
        p.stage = 'stuck';
        return p.marker || null;
      }
    } else if (p.stage === 'acted' && !p.sawDown && phoneNow - p.actedAt > timing.powerNoRestart) {
      p.stage = 'stuck';
    }
    return null;
  }

  /**
   * pb-box.js markDown (line 1156): the box did not answer. Returns when the silence started if it started just now (then the caller looks
   * again after timing.healthDown: goStale), else 0.
   */
  boxDown(): number {
    const phoneNow = this.now();
    let started = 0;
    if (!this.downSince) { this.downSince = phoneNow; started = phoneNow; }
    const p = this.power;
    if (p) {
      p.sawDown = true;
      // The box went quiet right after it was asked to restart or shut down: that is it acting, even if the request was never seen picked
      // up. Not during an update: the box then restarts its own services all the time, and does not act on a restart asked for meanwhile.
      if (p.written && p.stage === 'asked' && !this.busy()) { p.stage = 'acted'; p.actedAt = phoneNow; }
    }
    if (!this.healthStale && phoneNow - this.downSince >= timing.healthDown) this.healthStale = true;
    return started;
  }
  /** pb-box.js goStale (line 1151): still silent since `started`, so the health card gives up its readings. True when it just did. */
  goStale(started: number): boolean {
    if (this.downSince !== started || this.healthStale) return false;
    this.healthStale = true;
    return true;
  }
  /** pb-box.js loadHealth (line 1332): readings came. */
  healthArrived(): void { this.healthStale = false; }

  /**
   * pb-box.js sessionLost (line 1173). The box restarted (a restart asked for here) or restarted its services (an update) and forgot the
   * session: 'backNote' signs in again with boxBackNote; 'signedOut' says so on the update card, with Sign in, instead of leaving while
   * something the parent started goes on; 'end' is the ordinary end of a session.
   */
  lost(): 'backNote' | 'signedOut' | 'end' {
    if (this.powerActive() && !this.busy()) return 'backNote';
    if (this.busy()) { this.signedOut = true; return 'signedOut'; }
    return 'end';
  }

  // ------------------------------------------------------------------ what the cards show
  /** pb-box.js renderUpdate (lines 892-899); null before the state was read. */
  updateCard(now: BoxNow): UpdateCard | null {
    if (!this.st) return null;
    const upd = this.upd, phoneNow = this.now();
    let view = updateView(this.st, { now: now.serverNow, current: now.version });
    const any = (v: UpdateView) => v as { to?: string | null; latest?: string | null };
    // Right after "Update now" the state still says what it said before: show that it started, not the old answer.
    if (upd && upd.kind === 'update' && !upd.seen && view.phase !== 'running' && view.phase !== 'starting') {
      view = { phase: 'starting', to: any(view).latest || any(view).to || null };
    }
    return {
      phase: view.phase, view, v: any(view).to || any(view).latest || '',
      checking: !!(upd && upd.kind === 'check'),
      waiting: !!this.downSince,
      longDown: !!this.downSince && phoneNow - this.downSince > timing.longDown,
      lateStart: view.phase === 'starting' && !!upd && phoneNow - upd.since > timing.startLate,
      notice: this.notice, signedOut: this.signedOut, locked: !!upd,
    };
  }

  /**
   * pb-box.js renderPower (line 1120). The buttons wait while a request of this phone is being carried out and while an update runs or is on
   * its way (the box never switches off in the middle of an installation); meanwhile the only thing said is to wait, never "unplug it".
   */
  powerCard(): PowerCard {
    const p = this.power, hold = this.busy();
    let message: PowerMessage = '', bad = false;
    if (p && p.stage === 'asked') message = 'boxPowerSent';
    else if (p && p.stage === 'acted') message = p.action === 'poweroff' ? 'boxPowerOff' : 'boxPowerRestarting';
    else if (hold) message = 'boxPowerWaitUpdate';
    else if (p && p.stage === 'dropped') message = 'boxPowerDropped';
    else if (p && p.stage === 'stuck') { message = 'boxPowerStuck'; bad = true; }
    return { disabled: this.powerActive() || hold, message, bad };
  }
}
