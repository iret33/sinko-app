// My box: Sinko web/pb-box.js's sheet (lines 608-1612) for the app's tab. While the tab is in front and the app is not in the background it
// reads the shared state every 4 s (every 1.5 s while a request of this phone is on its way) and the box's health every 15 s, follows what
// the parent asked for (src/core/flows.ts decides), and does what the sheet's buttons do: Update now, Check again, the switches, Allow
// again, the password, backup and restore, restart and shut down. The screen (src/screens/MyBox.tsx) asks the questions and draws `view`.
//
// The page never decides anything about updates or power: it writes a request marker into the shared state and the scheduler on the box
// acts on it (Sinko docs/maintainers/architecture.md, "Request protocol"). So does this.
import { ApiError, type Client } from '../api/client';
import {
  BoxFlows, POLL, Poller, RESTORE_IMPORT, backupName, gravityVerdict, hasSinkoGroups, keepBoxFields, parseSemver, parseState, passwordProblem,
  piholeVersion, requestTime, restoreVerdict, safeLinks, timing, wakeOnActive, withdrawPower,
  type AppStateLike, type BoxNow, type Group, type LearnedRule, type LinkKey, type Marker, type PowerAction, type PowerCard, type SinkoState,
  type UpdateCard,
} from '../core';
import { t } from '../i18n';
import { ltr } from '../i18n/format';
import { signInProblem, type AuthAnswer } from './auth';
import type { Connection } from './connection';
import type { BoxSession } from './model';
import { createStore, type Store } from './store';
import type { BoxWatch } from './watch';

/** pb-box.js health (line 620): the five readings, each null when it could not be read. */
export interface Health { system: unknown; sensors: unknown; blocking: unknown; host: unknown; devices: unknown }

/** A line under a card (the page's .box-msg): '' calm, 'warn' or 'bad'. */
export interface Message { text: string; tone: '' | 'warn' | 'bad' }

/** A file to send in a form: on the phone an object Expo's fetch reads the bytes of; in the tests a Blob. */
export type UploadPart = Blob | { name: string; type: string; bytes(): Promise<Uint8Array> };
/** The backup the parent picked to restore. */
export interface PickedFile { name: string; size: number; part: UploadPart }

/** The phone's side of backup and restore (src/state/files.ts in the app; a fake in the tests). */
export interface BoxFiles {
  /** Bytes as a part of a form, under `name`: the safety copy a restore puts back. */
  part(bytes: Uint8Array, name: string): UploadPart;
  /** Keeps a backup on the phone under `name` and offers it to the parent (the share sheet). */
  offer(bytes: Uint8Array, name: string): Promise<void>;
}

/** pb-box.js onRestore (line 1537): a file bigger than this is not a Sinko backup. */
export const RESTORE_MAX_BYTES = 20 * 1024 * 1024;
/** How long the box may take over a backup or an import (the page waits as long as it takes; a phone gives up at last). */
export const TELEPORTER_TIMEOUT_MS = 120000;

export type Switch = 'auto' | 'learn' | 'counter';

export interface MyBoxView {
  /** The state as last read here (null before the first look). */
  st: SinkoState | null;
  update: UpdateCard | null;
  power: PowerCard;
  health: Health | null;
  healthStale: boolean;
  /** Pi-hole's local records (dns.hosts), for the addresses; null before they are read. */
  hosts: string[] | null;
  links: Partial<Record<LinkKey, string>> | null;
  /** The Pi-hole version ("v6.3"), '' while unknown or when the box does not say. */
  pihole: string;
  /** The Sinko version the box runs (/pb/version.txt, else box.json), '' when unknown. */
  installed: string;
  /** The version an update just ended with, as the box now says it runs ('' until then). */
  updatedTo: string;
  /** A switch's value while its write is on its way. */
  switching: Partial<Record<Switch, boolean>>;
  backup: { busy: boolean; message: Message | null };
  restore: { busy: boolean; message: Message | null };
  /** Learned rules (by regex) whose "Allow again" is on its way. */
  allowing: string[];
  /** A password change is on its way. */
  passwordBusy: boolean;
}

export interface PasswordForm { current: string; next: string; again: string; code: string; codeShown: boolean }
export type PasswordField = 'current' | 'next' | 'again' | 'code';
export type PasswordResult = { ok: true } | { ok: false; error: string; focus: PasswordField | null; showCode: boolean };

export interface MyBox {
  view: Store<MyBoxView>;
  /** The tab is in front (pb-box.js open, line 672): polling runs while the app is in front too. Returns blur() (onClose, line 692). */
  focus(): () => void;
  /** Update now, or Try again (onUpdate, line 1356). */
  update(): Promise<void>;
  /** Check again (onCheck, line 1368). */
  check(): Promise<void>;
  /** Automatic updates, learning, the counter (onAuto, onLearn, onCounter). Resolves whether it was written. */
  setSwitch(which: Switch, on: boolean): Promise<boolean>;
  allowAgain(rule: LearnedRule): Promise<boolean>;
  changePassword(form: PasswordForm): Promise<PasswordResult>;
  backup(): Promise<void>;
  /** A file the parent picked was too big to be a backup: said under the card, nothing sent. */
  tooBig(file: { size: number }): boolean;
  /** After the parent confirmed it. Resolves true when the file was restored (the chosen file is then cleared). */
  restore(file: PickedFile): Promise<boolean>;
  /** Restart and Shut down are offered now (asked before the question and again after it). */
  canPower(): boolean;
  /** After the parent confirmed it. */
  power(action: PowerAction): Promise<void>;
  /** The update card's Sign in, after the box forgot the session during an update. */
  signInAgain(): void;
  /** pb-box.js reset (line 663): the session ended. Nothing waited for, read or said stays for the next sign-in. */
  reset(): void;
}

export interface MyBoxDeps {
  session: BoxSession;
  client: Client;
  watch: BoxWatch;
  account: Pick<Connection, 'endSession' | 'onSessionLost' | 'changePassword'>;
  files: BoxFiles;
  appState: AppStateLike;
  now?: () => number;
  setTimeout?: (f: () => void, ms: number) => unknown;
  clearTimeout?: (id: unknown) => void;
  random?: () => number;
  /** The wait between two tries of a restore's steps (pb-box.js retry, line 1518). */
  sleep?: (ms: number) => Promise<void>;
}

const noop = () => undefined;
const errText = (e: unknown) => (e && (e as { message?: string }).message ? (e as { message: string }).message : String(e));
const is401 = (e: unknown) => e instanceof ApiError && e.status === 401;
const isSilent = (e: unknown) => e instanceof ApiError && e.status === 0;

export function createMyBox(deps: MyBoxDeps): MyBox {
  const { session, client, watch, account, files, appState } = deps;
  const now = deps.now || Date.now;
  const later = deps.setTimeout || ((f, ms) => setTimeout(f, ms));
  const random = deps.random || Math.random;
  const sleep = deps.sleep || ((ms: number) => new Promise<void>((r) => { later(r, ms); }));
  let flows = new BoxFlows(now);

  let health: Health | null = null;
  let hosts: string[] | null = null;
  let links: Partial<Record<LinkKey, string>> | null = null;
  let pihole = '';
  let installed = '';
  let updatedTo = '';
  const switching: Partial<Record<Switch, boolean>> = {};
  const backupState: MyBoxView['backup'] = { busy: false, message: null };
  const restoreState: MyBoxView['restore'] = { busy: false, message: null };
  const allowing = new Set<string>();
  let passwordBusy = false;
  let poller: Poller | null = null;
  let unwake: (() => void) | null = null;
  let focused = false;
  let unwatch: (() => void) | null = null;
  const view = createStore<MyBoxView>(snapshot());

  /** env.version(): the Sinko the box runs, as last read. */
  function version(): string {
    const info = session.view.get().boxInfo;
    return installed || (info && info.version) || '';
  }
  function boxNow(): BoxNow { return { serverNow: client.clock.nowSec(), version: version() }; }
  function snapshot(): MyBoxView {
    return {
      st: flows.st, update: flows.updateCard(boxNow()), power: flows.powerCard(), health: flows.healthStale ? null : health,
      healthStale: flows.healthStale, hosts, links, pihole, installed: version(), updatedTo, switching: { ...switching },
      backup: { ...backupState }, restore: { ...restoreState }, allowing: [...allowing], passwordBusy,
    };
  }
  function draw(): void { view.set(snapshot()); }
  function failed(e: unknown): void { if (!is401(e)) session.toast(t('failed', { e: errText(e) }), true); }
  /** The state as the model has it after a write of this phone's (app.js writeState keeps M.state). */
  function fromModel(): void { const m = session.model(); if (m) flows.st = m.state; }

  // ------------------------------------------------------------------ reading the box
  /** pb-box.js readState (line 1177). */
  function readState(): Promise<SinkoState> {
    return client.call<{ groups?: Group[] }>('GET', '/api/groups/pb-state').then((j) => {
      const g = (j.groups || [])[0];
      return parseState(g ? g.comment : '');
    });
  }

  /** pb-box.js pollState (line 1183). A 401 went to sessionLost already (the connection hands it to this screen while it is in front). */
  function pollState(): Promise<void> {
    return readState().then((next) => {
      const out = flows.stateArrived(next, boxNow());
      if (out.withdraw !== null) withdrawOwnPower(out.withdraw);
      watch.sweep(next);                                         // sweepStuckRequest and sweepStuckPower (trackFlows, line 1220)
      if (out.updateEnded) void afterUpdateOk();
      if (out.backFromRestart) { end(t('boxBackNote')); return; }
      if (out.readHealth) loadHealth().catch(noop);
      setEvery();
      draw();
    }, (e: unknown) => { if (!is401(e)) throw e; });
  }

  /** pb-box.js loadHealth (line 1312): each reading may fail on its own (a board with no sensor, an older Pi-hole); the rest still shows. */
  function loadHealth(): Promise<void> {
    let netFail: unknown = null;
    const get = (path: string) => client.call('GET', path).then((j) => j, (e: unknown) => {
      if (is401(e)) throw e;
      if (isSilent(e)) netFail = e;
      return null;
    });
    return Promise.all([get('/api/info/system'), get('/api/info/sensors'), get('/api/dns/blocking'), get('/api/info/host'),
      get('/api/network/devices?max_devices=200&max_addresses=1')]).then((r) => {
      if (netFail && !r.some(Boolean)) throw netFail;              // the box is not answering at all: let the poller back off
      const field = (x: unknown, k: string) => (x && typeof x === 'object' ? (x as Record<string, unknown>)[k] : undefined) || null;
      health = { system: field(r[0], 'system'), sensors: field(r[1], 'sensors'), blocking: r[2], host: r[3], devices: field(r[4], 'devices') };
      flows.healthArrived();
      draw();
    }, (e: unknown) => { if (!is401(e)) throw e; });
  }

  /** pb-box.js loadHosts (line 1333): Pi-hole's local records, for the addresses. */
  function loadHosts(): void {
    client.call<{ config?: { dns?: { hosts?: unknown } } }>('GET', '/api/config/dns/hosts').then((j) => {
      const h = j && j.config && j.config.dns && j.config.dns.hosts;
      hosts = h instanceof Array ? h.filter((x): x is string => typeof x === 'string') : [];
      draw();
    }, () => { hosts = []; draw(); });
  }
  /** pb-box.js loadPihole (line 1343): an answer that is not a plain version, or none, leaves what was known, and says nothing. */
  function loadPihole(): void {
    client.call('GET', '/api/info/version').then((j) => {
      const v = piholeVersion(j);
      if (v && v !== pihole) { pihole = v; draw(); }
    }, noop);
  }
  /** pb-box.js loadLinks (line 1349): once. */
  function loadLinks(): void {
    if (links) return;
    client.call('GET', '/pb/links.json', { noSid: true, quiet401: true }).then((j) => { links = safeLinks(j); draw(); }, () => { links = {}; draw(); });
  }
  /** pb-box.js fetchVersion (line 1293): /pb/version.txt, '' when it is not a version. */
  function fetchVersion(): Promise<string> {
    return client.call<{ text: string }>('GET', '/pb/version.txt', { text: true, noSid: true, quiet401: true })
      .then((r) => { const s = String(r.text || '').trim(); return parseSemver(s) ? s : ''; }, () => '');
  }
  /**
   * pb-box.js afterUpdateOk (line 1297): an update ended well. The page reloads itself for the new version; the app reads the box's version
   * file and box.json again and says what the box runs now (a toast only when the version changed under this phone's eyes).
   */
  async function afterUpdateOk(): Promise<void> {
    const before = version();
    const v = await fetchVersion();
    await session.load().catch(noop);                             // box.json again: its version, and its address
    const info = session.view.get().boxInfo;
    const after = v || (info && info.version) || '';
    if (v) installed = v;
    if (after) {
      updatedTo = after;
      if (before && before !== after) session.toast(t('myBoxUpdated', { v: ltr(after) }));
    }
    draw();
  }

  // ------------------------------------------------------------------ polling (startPolling, line 1130)
  function stopPolling(): void {
    if (poller) { poller.stop(); poller = null; }
    if (unwake) { unwake(); unwake = null; }
  }
  function startPolling(): void {
    stopPolling();
    poller = new Poller({
      tasks: [{ name: 'state', every: POLL.state, run: pollState }, { name: 'health', every: POLL.health, run: loadHealth }],
      visible: () => focused && appState.currentState !== 'background',
      maxBackoff: POLL.maxBackoff, stagger: POLL.stagger, now, setTimeout: deps.setTimeout, clearTimeout: deps.clearTimeout,
      onError: (_name, e) => { if (isSilent(e)) markDown(); },
    });
    setEvery();
    poller.start();
    unwake = wakeOnActive(poller, appState);                     // the page's visibilitychange (init, line 658)
  }
  /** pb-box.js setFast (line 1141). */
  function setEvery(): void { if (poller) poller.tasks[0].every = flows.stateEvery(); }
  /** pb-box.js pollSoon (line 1143): after a request was written, look at the state right away instead of waiting for the next round. */
  function pollSoon(): void {
    setEvery();
    if (poller) pollState().catch((e: unknown) => { if (isSilent(e)) markDown(); });
  }
  /** pb-box.js markDown (line 1150), with goStale (line 1145) after timing.healthDown. */
  function markDown(): void {
    const started = flows.boxDown();
    if (started) later(() => { if (flows.goStale(started)) { health = null; draw(); } }, timing.healthDown + 50);
    if (flows.healthStale) health = null;
    draw();
  }

  /** pb-box.js sessionLost (line 1167): what a session the box forgot means while this screen is in front. */
  function sessionLost(): void {
    const what = flows.lost();
    if (what === 'backNote') { end(t('boxBackNote')); return; }
    stopPolling();
    if (what === 'signedOut') { draw(); return; }
    end();
  }
  /** The session ends here (app.js endSession, which resets the sheet). */
  function end(note?: string): void {
    reset();
    void account.endSession(note);
  }
  function reset(): void {
    stopPolling();
    flows = new BoxFlows(now);
    health = null; hosts = null; pihole = ''; installed = ''; updatedTo = '';
    backupState.message = null; restoreState.message = null;
    Object.keys(switching).forEach((k) => { delete switching[k as Switch]; });
    allowing.clear();
    draw();
  }

  /** pb-box.js withdrawOwnPower (line 1247): only while the stored request is still this phone's marker. */
  function withdrawOwnPower(marker: Marker): void {
    session.writeState(withdrawPower(marker)).catch(noop);
  }

  function focus(): () => void {
    if (focused) return blur;
    focused = true;
    const m = session.model();
    flows.opened(m ? m.state : null);
    account.onSessionLost(sessionLost);
    unwatch = watch.onUpdateWithdrawn(() => { flows.updateWithdrawn(); fromModel(); setEvery(); draw(); });
    draw();
    loadLinks(); loadHosts(); loadPihole();
    fetchVersion().then((v) => { if (v) { installed = v; draw(); } }, noop);
    session.load().then(draw, noop);                              // refreshBoxInfo (line 688), and what the box learned
    startPolling();
    return blur;
  }
  function blur(): void {
    if (!focused) return;
    focused = false;
    stopPolling();
    account.onSessionLost(null);
    if (unwatch) { unwatch(); unwatch = null; }
    const marker = flows.leave();
    if (marker !== null) withdrawOwnPower(marker);
    session.load().catch(noop);                                   // onClose (line 697): whatever was done here shows on the other tabs
  }

  // ------------------------------------------------------------------ actions
  /** pb-box.js onUpdate (line 1356) and onCheck (line 1368). */
  async function ask(kind: 'update' | 'check'): Promise<void> {
    const mine = kind === 'update' ? flows.askUpdate() : flows.askCheck();
    if (!mine) return;
    setEvery(); draw();
    try {
      await session.writeState((s) => {
        const marker = requestTime(client.clock.nowSec(), random);
        if (kind === 'update') s.update.request = marker; else s.update.checkRequest = marker;
      });
      flows.updWritten(mine);
      pollSoon();
    } catch (e) {
      flows.updFailed(mine);
      setEvery();
      failed(e);
    }
    draw();
  }

  const SWITCH_WRITE: Record<Switch, (on: boolean) => (s: SinkoState) => void> = {
    auto: (on) => (s) => { s.update.auto = on; },
    learn: (on) => (s) => { s.learn = { on }; },
    counter: (on) => (s) => { s.telemetry = { on }; },
  };
  const SWITCH_TOAST: Record<Switch, [string, string]> = {
    auto: ['boxAutoOn', 'boxAutoOff'], learn: ['boxLearnOnToast', 'boxLearnOffToast'], counter: ['boxCounterOnToast', 'boxCounterOffToast'],
  };
  /** pb-box.js onAuto (line 1378), onLearn (line 1387) and onCounter (line 1410). */
  async function setSwitch(which: Switch, on: boolean): Promise<boolean> {
    switching[which] = on;
    draw();
    try {
      await session.writeState(SWITCH_WRITE[which](on));
      fromModel();
      session.toast(t(SWITCH_TOAST[which][on ? 0 : 1]));
      return true;
    } catch (e) {
      failed(e);
      return false;
    } finally {
      delete switching[which];
      draw();
    }
  }

  /**
   * pb-box.js onAllowAgain (line 1398): "Allow again", as `sinko learn forget` does it. The rule stays, switched off, with a comment that keeps
   * the box from learning the name again (bin/sinko take_back_rule). Pi-hole applies the change at once.
   */
  async function allowAgain(r: LearnedRule): Promise<boolean> {
    if (allowing.has(r.regex)) return false;
    allowing.add(r.regex);
    draw();
    try {
      await client.call('PUT', '/api/domains/deny/regex/' + encodeURIComponent(r.regex), { body: {
        type: 'deny', kind: 'regex', comment: ('pb-learned-no:' + r.app + ' ' + r.day).trim(), groups: r.groups.length ? r.groups : [0], enabled: false,
      } });
      session.toast(t('boxLearnAllowed', { name: ltr(r.zone) }));
      await session.load();
      return true;
    } catch (e) {
      failed(e);
      return false;
    } finally {
      allowing.delete(r.regex);
      draw();
    }
  }

  /**
   * What a failed check of the current password means (pb-box.js onPassword, lines 1468-1480), from FTL's answers as the sign-in screen reads
   * them (auth.ts signInProblem). The page reads a wrong or reused code as "the session ended" and says nothing: FTL answers those with an
   * error object and no session. Here they are the code's problems.
   */
  function proofFailed(status: number, body: unknown, message: string, codeShown: boolean): PasswordResult {
    const s = ((body && typeof body === 'object' ? body : {}) as AuthAnswer).session;
    const problem = signInProblem(status, body);
    const fail = (key: string, focus: PasswordField | null, showCode = codeShown): PasswordResult =>
      ({ ok: false, error: t(key, { e: message }), focus, showCode });
    // Two-factor sign-in: Pi-hole says a code is needed (400), or the password did not do on a box that asks for a code too. Ask for it, once.
    if (!codeShown && (problem === 'needCode' || (status === 401 && s && s.totp === true))) return fail('boxPwNeedCode', 'code', true);
    if (problem === 'needCode') return fail('boxPwNeedCode', 'code', true);
    if (problem === 'wrongCode') return fail('codeWrong', 'code', true);
    if (problem === 'reusedCode') return fail('codeReused', 'code', true);
    if (status === 401 && s) return s.totp === true ? fail('wrongTotp', 'code') : fail('boxPwWrong', 'current');
    if (problem === 'tooManyTries') return fail('tooManyTries', null);
    if (status === 429) return fail('boxPwTooMany', null);
    return fail('boxPwFailed', null);
  }

  /**
   * pb-box.js onPassword (line 1444). 1. The current password is proved the way signing in does, which opens a second session that is
   * deleted again at once. 2. The new one is set (PATCH /api/config); Pi-hole ends every session when it changes, this phone's too, so the
   * session ends with loginPwChanged (and Keep me signed in keeps the new password).
   */
  async function changePassword(f: PasswordForm): Promise<PasswordResult> {
    const fail = (key: string, focus: PasswordField | null): PasswordResult => ({ ok: false, error: t(key), focus, showCode: f.codeShown });
    if (passwordBusy) return { ok: false, error: '', focus: null, showCode: f.codeShown };
    if (!f.current) return fail('boxPwNeedCurrent', 'current');
    const problem = passwordProblem(f.current, f.next, f.again);
    if (problem) return fail(problem, problem === 'boxPwMismatch' ? 'again' : 'next');
    const code = f.code.trim();
    if (f.codeShown && !/^\d{6}$/.test(code)) return fail('boxPwNeedCode', 'code');
    const login: { password: string; totp?: number } = { password: f.current };
    if (f.codeShown) login.totp = Number(code);
    passwordBusy = true;
    draw();
    try {
      try {
        const j = await client.call<AuthAnswer>('POST', '/api/auth', { body: login, noSid: true, quiet401: true });
        const s = j && j.session;
        if (!(s && s.valid === true)) return proofFailed(401, j, '', f.codeShown);
        if (typeof s.sid === 'string' && s.sid) await client.call('DELETE', '/api/auth', { sid: s.sid, quiet401: true }).catch(noop);
      } catch (e) {
        if (!(e instanceof ApiError)) throw e;
        return proofFailed(e.status, e.body, e.message, f.codeShown);
      }
      try {
        stopPolling();                                            // every session is about to end: nothing reads the box meanwhile
        await account.changePassword(f.next, () => client.call('PATCH', '/api/config', { body: { config: { webserver: { api: { password: f.next } } } }, quiet401: true }));
        return { ok: true };
      } catch (e) {
        if (focused && !is401(e)) startPolling();
        if (is401(e)) return { ok: false, error: '', focus: null, showCode: f.codeShown };     // this phone's session had ended: signing in again
        if (e instanceof ApiError && e.status === 429) return fail('boxPwTooMany', null);
        return { ok: false, error: t('boxPwFailed', { e: errText(e) }), focus: null, showCode: f.codeShown };
      }
    } catch (e) {
      return { ok: false, error: t('boxPwFailed', { e: errText(e) }), focus: null, showCode: f.codeShown };
    } finally {
      passwordBusy = false;
      draw();
    }
  }

  /** pb-box.js onBackup (line 1485): Pi-hole's Teleporter archive, kept on the phone and offered with the share sheet. */
  async function backup(): Promise<void> {
    if (backupState.busy) return;
    backupState.busy = true; backupState.message = null;
    draw();
    try {
      const r = await client.call<{ bytes: Uint8Array }>('GET', '/api/teleporter', { bytes: true, timeoutMs: TELEPORTER_TIMEOUT_MS });
      await files.offer(r.bytes, backupName(new Date(now())));
      backupState.message = { text: t('myBoxBackupDone'), tone: '' };
    } catch (e) {
      if (!is401(e)) backupState.message = { text: t('boxBackupFail', { e: errText(e) }), tone: 'bad' };
    } finally {
      backupState.busy = false;
      draw();
    }
  }

  /** pb-box.js postImport (line 1512): only the tables of children's devices, apps and rules, spelled out. */
  function postImport(part: UploadPart, name: string): Promise<unknown> {
    const fd = new FormData();
    fd.append('file', part as Blob, name);
    fd.append('import', JSON.stringify(RESTORE_IMPORT));
    return client.call('POST', '/api/teleporter', { form: fd, timeoutMs: TELEPORTER_TIMEOUT_MS });
  }
  /** pb-box.js retry (line 1518): a 401 is not tried again. */
  function retry<T>(fn: () => Promise<T>, times: number, ms: number): Promise<T> {
    return fn().catch((e: unknown) => {
      if (times <= 1 || is401(e)) throw e;
      return sleep(ms).then(() => retry(fn, times - 1, ms));
    });
  }
  /**
   * pb-box.js rebuildLists (line 1529): asks the box to rebuild its block lists and waits until it has finished (minutes on a small board,
   * so no time limit). Pi-hole answers 200 and streams the text of the run first, so the verdict comes from the text. Never fails: a rebuild
   * that fails must not turn a restore that worked into "could not be restored" (the box rebuilds them overnight anyway).
   */
  function rebuildLists(): Promise<'ok' | 'partial'> {
    return client.call<{ text: string }>('POST', '/api/action/gravity', { text: true, quiet401: true, timeoutMs: 0 })
      .then((r) => gravityVerdict(r && r.text), () => 'partial' as const);
  }
  function restoreSays(key: string, tone: Message['tone'], e?: unknown): void {
    restoreState.message = { text: t(key, { e: errText(e) }), tone };
    draw();
  }

  /**
   * pb-box.js onRestore (line 1533), after the question. The state before is kept (what a restore must not take from this box: see
   * keepBoxFields), and a copy of everything now, the way back if the file turns out not to be a Sinko backup. Pi-hole accepts a zip with
   * nothing it can use and says so only in its list of what it processed: that is "nothing was changed". Then the lists are rebuilt.
   */
  async function restore(file: PickedFile): Promise<boolean> {
    if (restoreState.busy) return false;
    restoreState.message = null;
    if (file.size > RESTORE_MAX_BYTES) { restoreSays('boxRestoreBad', 'bad'); return false; }
    restoreState.busy = true;
    draw();
    let bad = false;
    try {
      const before = await readState();
      const safety = (await client.call<{ bytes: Uint8Array }>('GET', '/api/teleporter', { bytes: true, timeoutMs: TELEPORTER_TIMEOUT_MS })).bytes;
      const answer = await postImport(file.part, file.name);
      if (restoreVerdict(answer) === 'nothing') throw new ApiError(400, 'nothing imported');
      const j = await retry(() => client.call<{ groups?: Group[] }>('GET', '/api/groups'), 4, 1000);
      if (!hasSinkoGroups(j.groups)) {
        bad = true;                                               // Sinko's groups are gone: everything goes back as it was
        await postImport(files.part(safety, 'safety.zip'), 'safety.zip');
      } else {
        await retry(() => session.writeState(keepBoxFields(before)), 3, 1000);
      }
      await session.load().catch(noop);
      if (bad) { restoreSays('boxRestoreBad', 'bad'); return false; }
      fromModel();
      // The import brings the lists back with the numbers they had in the file, and the box's own table of blocked sites is keyed by the
      // numbers it had before: until the lists are rebuilt, the apps and sites that were blocked may not be (or the wrong ones are).
      restoreSays('boxRestoreGravity', '');
      const verdict = await rebuildLists();
      restoreSays(verdict === 'ok' ? 'boxRestoreDone' : 'boxRestorePartial', verdict === 'ok' ? '' : 'warn');
      return true;
    } catch (e) {
      if (is401(e)) return false;
      // 400 = Pi-hole refused the file before changing anything.
      if (e instanceof ApiError && e.status === 400) restoreSays('boxRestoreBad', 'bad'); else restoreSays('boxRestoreFail', 'bad', e);
      session.load().catch(noop);
      return false;
    } finally {
      restoreState.busy = false;
      draw();
    }
  }

  /** pb-box.js onPower (line 1586), after the question: asked again, since an update may have started on another phone while it was open. */
  async function power(action: PowerAction): Promise<void> {
    const mine = flows.askPower(action);
    if (!mine) { draw(); return; }
    setEvery(); draw();
    try {
      // The write itself refuses, from what is stored now: this phone's picture of the update may be a few seconds old.
      await session.writeState(flows.powerWrite(mine, () => requestTime(client.clock.nowSec(), random)));
      flows.powerWritten(mine);
      pollSoon();
    } catch (e) {
      const r = flows.powerFailed(mine, e);
      if (r === 'dropped') pollSoon();                            // nothing was written: say why, calmly
      else if (r === 'failed') failed(e);
      setEvery();
    }
    draw();
  }

  return {
    view, focus,
    update: () => ask('update'),
    check: () => ask('check'),
    setSwitch, allowAgain, changePassword, backup,
    tooBig: (file) => file.size > RESTORE_MAX_BYTES,
    restore,
    canPower: () => flows.canAskPower(),
    power,
    signInAgain: () => end(),
    reset,
  };
}
