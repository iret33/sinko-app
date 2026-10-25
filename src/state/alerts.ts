// The alerts: the phone's own look at the box, in the background (src/state/background.ts: every 15 minutes at the soonest, when the
// phone allows it) and when the app opens. Local notifications only: nothing here goes to a server, and nothing leaves the home network
// but one optional question to GitHub (below). Each look takes at most 10 seconds and a handful of requests, and only happens while the
// phone looks like it is at home: its IPv4 address in the same /24 as the box's. A parent at work is never told the box is offline.
//
//   offline     /pb/box.json did not answer in two looks in a row. Said once; said again when it answers.
//   attention   box.json's `at` is more than 20 minutes behind the box's clock (pb-box.js heartbeatLate): the scheduler is not running. But
//               the box does not write box.json during an update either, so: signed in, never while update.status is running; always late
//               in two looks at least 20 minutes apart; never in the 6 minutes after the box's clock jumped (app.js schedulerSilent). Said
//               once, until it is on time again.
//   update      signed in, update.latest from pb-state (as My box shows it, pb-box.js updateView); otherwise /pb/version.txt against
//               GitHub's latest release (api.github.com, drafts and pre-releases left out, asked at most every 6 hours). Once per version.
//   device      only with a working session: a stored one that is still valid, or Keep me signed in. A device the box's network table
//               has that this phone has not seen before, and that is not a child's device yet. Never a new session while a stored one is
//               valid; a session this look had to open is closed (DELETE /api/auth) before it ends, so it does not keep one of the box's
//               16 seats for half an hour.
//
// With a session, the same look also gives the widgets fresh props (src/state/snapshot.ts).
import { ApiError, baseUrlFor, CLOCK_STEP_MS, createClient, DEV_ADDRESSES, isIpv4, parseHost, type Client, type HostGuard } from '../api';
import {
  G, deviceAddr, deviceLabel, heartbeatLate, isNewer, parseBoxInfo, parseSemver, parseState, pickerDevices, timing, updateView,
  type BoxInfo, type ClientRow, type Device, type Group, type GroupsByName, type SinkoState,
} from '../core';
import { t } from '../i18n';
import { isolate, ltr } from '../i18n/format';
import type { Box, KeyValueStorage } from './boxes';
import { LINK, widgetProps, type WidgetProps } from './snapshot';
import { createStore, type Store } from './store';
import { readStopped, snapshotInput } from './widgetFeed';

export type AlertKind = 'offline' | 'attention' | 'update' | 'device';
export const ALERT_KINDS: AlertKind[] = ['offline', 'attention', 'update', 'device'];
export type AlertSettings = Record<AlertKind, boolean>;

export const ALERTS_KEY = 'sinko.alerts';
const stateKey = (boxId: string) => 'sinko.alerts.' + boxId;

/** Each look's limit (ms), and what it keeps back for closing a session it opened. */
export const BUDGET_MS = 10000, CLOSE_MS = 1500;
/** One request's limit (ms). */
const CALL_MS = 4000;
/** attention: late in two looks at least this far apart. */
export const LATE_APART_MS = 20 * 60000;
/** update: GitHub is asked at most this often. */
export const GITHUB_EVERY_MS = 6 * 3600000;
/** device: at most this many alerts in one look (the rest are counted as seen). */
export const DEVICES_PER_LOOK = 3;
const SEEN_KEEP = 1000;

export const GITHUB_LATEST = 'https://api.github.com/repos/iret33/sinko/releases/latest';

/** The notifications' identifiers: one of each kind (a newer one replaces it), and one per device. */
export const NOTICE_ID = { offline: 'sinko-offline', attention: 'sinko-attention', update: 'sinko-update', device: (key: string) => 'sinko-device-' + key };

export interface AlertNotice { id: string; title: string; body: string; url: string }

// ------------------------------------------------------------------ the settings

export interface AlertSettingsStore {
  state: Store<AlertSettings>;
  restore(): Promise<AlertSettings>;
  set(kind: AlertKind, on: boolean): Promise<void>;
}

export function noAlerts(): AlertSettings { return { offline: false, attention: false, update: false, device: false }; }
export function anyAlert(s: AlertSettings): boolean { return ALERT_KINDS.some((k) => s[k]); }

/** Which alerts are on, on this phone: all off until the parent turns one on. */
export function createAlertSettings(storage: KeyValueStorage): AlertSettingsStore {
  const state = createStore<AlertSettings>(noAlerts());
  return {
    state,
    async restore() {
      let raw: unknown = null;
      try { raw = JSON.parse((await storage.getItem(ALERTS_KEY)) || 'null'); } catch { raw = null; }
      const r = raw as Partial<Record<AlertKind, unknown>> | null;
      const next = noAlerts();
      ALERT_KINDS.forEach((k) => { next[k] = !!r && r[k] === true; });
      state.set(next);
      return next;
    },
    async set(kind, on) {
      const next = { ...state.get(), [kind]: on };
      state.set(next);
      await storage.setItem(ALERTS_KEY, JSON.stringify(next));
    },
  };
}

// ------------------------------------------------------------------ what one box's looks remember

export interface AlertState {
  /** Looks in a row box.json did not answer. */
  misses: number;
  offlineSent: boolean;
  /** Phone time (ms) of the first look that saw box.json late, 0 while it is not. */
  lateSince: number;
  attentionSent: boolean;
  /** The box's clock minus the phone's at the last look (ms), and until when (phone ms) a jump of it makes box.json's age mean nothing. */
  clockOffsetMs: number | null;
  stepHoldUntil: number;
  /** The version an update alert was sent for ('' none). */
  updateSent: string;
  /** GitHub's answer, kept for GITHUB_EVERY_MS. */
  github: { at: number; latest: string } | null;
  /** The devices (lower-case hwaddr) this phone has seen; null until the first look with a session. */
  seen: string[] | null;
  /** The box's IPv4 address as last known, for the at-home check of a box reached by a name. */
  boxIp: string;
  /** Phone time (ms) of the last look. */
  lastRun: number;
}

export function freshState(): AlertState {
  return { misses: 0, offlineSent: false, lateSince: 0, attentionSent: false, clockOffsetMs: null, stepHoldUntil: 0, updateSent: '', github: null,
    seen: null, boxIp: '', lastRun: 0 };
}

export async function readState(storage: KeyValueStorage, boxId: string): Promise<AlertState> {
  let raw: unknown = null;
  try { raw = JSON.parse((await storage.getItem(stateKey(boxId))) || 'null'); } catch { raw = null; }
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<AlertState>;
  const s = freshState();
  const num = (v: unknown) => (typeof v === 'number' && isFinite(v) ? v : 0);
  s.misses = num(r.misses); s.offlineSent = r.offlineSent === true; s.lateSince = num(r.lateSince); s.attentionSent = r.attentionSent === true;
  s.clockOffsetMs = typeof r.clockOffsetMs === 'number' && isFinite(r.clockOffsetMs) ? r.clockOffsetMs : null;
  s.stepHoldUntil = num(r.stepHoldUntil); s.lastRun = num(r.lastRun);
  s.updateSent = typeof r.updateSent === 'string' && parseSemver(r.updateSent) ? r.updateSent : '';
  s.github = r.github && typeof r.github.at === 'number' && typeof r.github.latest === 'string' ? { at: r.github.at, latest: r.github.latest } : null;
  s.seen = r.seen instanceof Array ? r.seen.filter((k): k is string => typeof k === 'string').slice(-SEEN_KEEP) : null;
  s.boxIp = typeof r.boxIp === 'string' && isIpv4(r.boxIp) ? r.boxIp : '';
  return s;
}

export function writeState(storage: KeyValueStorage, boxId: string, s: AlertState): Promise<void> {
  return storage.setItem(stateKey(boxId), JSON.stringify(s));
}

// ------------------------------------------------------------------ the decisions, each on its own (the tests play them on a fake clock)

/** Both IPv4 addresses are in one /24. */
export function sameSlash24(a: string, b: string): boolean {
  if (!isIpv4(a) || !isIpv4(b)) return false;
  return a.split('.').slice(0, 3).join('.') === b.split('.').slice(0, 3).join('.');
}

/** The phone looks like it is at home: on Wi-Fi, in the box's /24. A development build's mock box (this computer) is always at home. */
export function atHome(phone: { wifi: boolean; ip: string }, boxIp: string, dev: boolean): boolean {
  if (dev && DEV_ADDRESSES.indexOf(boxIp) >= 0) return true;
  return phone.wifi && sameSlash24(phone.ip, boxIp);
}

/** offline: box.json answered (true) or not (false). 'offline' and 'back' are what to say. */
export function offlineStep(s: AlertState, answered: boolean, on: boolean): 'offline' | 'back' | null {
  if (answered) {
    const back = s.offlineSent;
    s.misses = 0; s.offlineSent = false;
    return back && on ? 'back' : null;
  }
  s.misses++;
  if (on && s.misses >= 2 && !s.offlineSent) { s.offlineSent = true; return 'offline'; }
  return null;
}

/** The box's clock as this look saw it: a jump of more than 30 s since the last look holds `attention` for 6 minutes (app.js noteBoxClock). */
export function clockStep(s: AlertState, offsetMs: number, nowMs: number): void {
  if (s.clockOffsetMs !== null && Math.abs(offsetMs - s.clockOffsetMs) > CLOCK_STEP_MS) s.stepHoldUntil = nowMs + timing.clockStepHold;
  s.clockOffsetMs = offsetMs;
}

/**
 * attention: `late` is box.json late now (null: this look cannot tell, say during an update, or right after the box's clock jumped). 'say'
 * is to notify, 'clear' to take the notification away (it is on time again).
 */
export function attentionStep(s: AlertState, late: boolean | null, nowMs: number, on: boolean): 'say' | 'clear' | null {
  if (late === null) { s.lateSince = 0; return null; }
  if (!late) {
    s.lateSince = 0;
    if (!s.attentionSent) return null;
    s.attentionSent = false;
    return 'clear';
  }
  if (!s.lateSince) { s.lateSince = nowMs; return null; }
  if (on && !s.attentionSent && nowMs - s.lateSince >= LATE_APART_MS) { s.attentionSent = true; return 'say'; }
  return null;
}

/**
 * update: `latest` on offer and `current` installed. A version to announce (once: `updateSent`), 'clear' when the version announced is
 * installed now (its notification goes; it can never be newer again, so it is forgotten), or null.
 */
export function updateStep(s: AlertState, latest: string, current: string, on: boolean): string | 'clear' | null {
  if (s.updateSent && parseSemver(current) && !isNewer(s.updateSent, current)) { s.updateSent = ''; return 'clear'; }
  if (on && isNewer(latest, current) && latest !== s.updateSent) { s.updateSent = latest; return latest; }
  return null;
}

/** device: the devices to announce, out of `candidates` (not a child's device yet), given every device the box lists now. */
export function deviceStep(s: AlertState, candidates: Device[], all: Device[], on: boolean): Device[] {
  const key = (d: Device) => (d.hwaddr || '').toLowerCase();
  if (!on) { s.seen = null; return []; }
  const keys = all.map(key).filter(Boolean);
  if (s.seen === null) { s.seen = keys.slice(-SEEN_KEEP); return []; }
  const seen = new Set(s.seen);
  const fresh = candidates.filter((d) => key(d) && !seen.has(key(d)));
  keys.forEach((k) => seen.add(k));
  s.seen = Array.from(seen).slice(-SEEN_KEEP);
  return fresh.slice(0, DEVICES_PER_LOOK);
}

/** GitHub's latest release, as an x.y.z version ('' when it is a draft, a pre-release or not a version). */
export function releaseVersion(answer: unknown): string {
  const a = answer as { tag_name?: unknown; draft?: unknown; prerelease?: unknown } | null | undefined;
  if (!a || a.draft === true || a.prerelease === true || typeof a.tag_name !== 'string') return '';
  const v = a.tag_name.trim().replace(/^v/i, '');
  return parseSemver(v) ? v : '';
}

/** Asks GitHub which release is the latest: the one request that leaves the home network, and only when `update` is on and not signed in. */
export async function askGitHub(fetchFn: typeof fetch, timeoutMs: number): Promise<string> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), timeoutMs);
  try {
    const r = await fetchFn(GITHUB_LATEST, { headers: { Accept: 'application/vnd.github+json' }, credentials: 'omit', signal: abort.signal });
    return r.ok ? releaseVersion(await r.json()) : '';
  } catch {
    return '';
  } finally {
    clearTimeout(timer);
  }
}

// ------------------------------------------------------------------ one look

export interface CheckDeps {
  box: Box;
  settings: AlertSettings;
  storage: KeyValueStorage;
  /** What this phone keeps for the box (src/state/session.ts): its session id and the kept password, '' when none. Read only. */
  secrets: () => Promise<{ sid: string; password: string }>;
  /** The phone on Wi-Fi, and its IPv4 address there. */
  network: () => Promise<{ wifi: boolean; ip: string }>;
  hosts: HostGuard;
  dev: boolean;
  fetch?: typeof fetch;
  /** GitHub's latest release ('' when not known). */
  latestRelease: (timeoutMs: number) => Promise<string>;
  notify: (n: AlertNotice) => Promise<void>;
  dismiss: (id: string) => Promise<void>;
  /** The widgets' new props, when this look read the box's state. */
  publish?: (p: WidgetProps) => void;
  /** The widgets draw again with what they have (no fresh props). */
  redraw?: () => void;
  now?: () => number;
  budgetMs?: number;
}

export interface CheckReport {
  /** Why nothing was looked at: no alert is on, the phone is not at home, another look runs. */
  skipped: 'noAlerts' | 'away' | 'busy' | null;
  answered: boolean;
  session: 'stored' | 'opened' | 'none';
  /** A session this look opened was closed again. */
  closed: boolean;
  requests: string[];
  notified: string[];
  dismissed: string[];
  published: boolean;
}

class OutOfTime extends Error {}

let running: Promise<CheckReport> | null = null;

/** One look at the box (in the background, or as the app opens). Only one at a time: a second one meanwhile is skipped. */
export function runChecks(deps: CheckDeps): Promise<CheckReport> {
  if (running) return Promise.resolve(emptyReport('busy'));
  running = look(deps).finally(() => { running = null; });
  return running;
}

function emptyReport(skipped: CheckReport['skipped']): CheckReport {
  return { skipped, answered: false, session: 'none', closed: false, requests: [], notified: [], dismissed: [], published: false };
}

async function look(deps: CheckDeps): Promise<CheckReport> {
  const now = deps.now || Date.now;
  const start = now();
  const deadline = start + (deps.budgetMs || BUDGET_MS);
  const { box, settings } = deps;
  const report = emptyReport(null);
  if (!anyAlert(settings)) { report.skipped = 'noAlerts'; return report; }

  const s = await readState(deps.storage, box.id);
  const save = () => { s.lastRun = start; return writeState(deps.storage, box.id, s).catch(() => undefined); };
  const say = async (n: AlertNotice) => { report.notified.push(n.id); await deps.notify(n).catch(() => undefined); };
  const unsay = async (id: string) => { report.dismissed.push(id); await deps.dismiss(id).catch(() => undefined); };

  // ---- at home?
  const host = parseHost(baseUrlFor(box.host));
  if (host && isIpv4(host.host)) s.boxIp = host.host;
  else if (host && !s.boxIp) s.boxIp = await deps.hosts.address(host.host).catch(() => '');
  const phone = await deps.network().catch(() => ({ wifi: false, ip: '' }));
  if (!atHome(phone, s.boxIp, deps.dev)) {
    report.skipped = 'away';
    if (deps.redraw) deps.redraw();
    await save();
    return report;
  }

  let sid = '', opened = false;
  const client: Client = createClient({ baseUrl: () => baseUrlFor(box.host), sid: () => sid, hosts: deps.hosts, fetch: deps.fetch });
  const left = () => deadline - now() - (opened ? CLOSE_MS : 0);
  const budget = () => { const ms = Math.min(CALL_MS, left()); if (ms < 300) throw new OutOfTime(); return ms; };
  const call = <T>(method: string, path: string, opts?: { noSid?: boolean; text?: boolean; body?: unknown; sid?: string }) => {
    report.requests.push(method + ' ' + path.split('?')[0]);
    return client.call<T>(method, path, { quiet401: true, timeoutMs: budget(), ...opts });
  };

  try {
    // ---- offline: box.json, without a session
    let info: BoxInfo | null = null, answered = true;
    try {
      info = parseBoxInfo(await call<unknown>('GET', '/pb/box.json', { noSid: true }));
    } catch (e) {
      if (e instanceof OutOfTime) throw e;
      answered = !(e instanceof ApiError) || e.status !== 0;           // a 404 (an older box) is an answer
    }
    report.answered = answered;
    const off = offlineStep(s, answered, settings.offline);
    if (off === 'offline') await say({ id: NOTICE_ID.offline, title: t('unreachableTitle'), body: t('ntfOfflineBody'), url: LINK.home });
    if (off === 'back') await say({ id: NOTICE_ID.offline, title: t('ntfBackTitle'), body: t('ntfBackBody'), url: LINK.home });
    if (!answered) return report;
    if (info && info.ip) s.boxIp = info.ip;
    clockStep(s, client.clock.offsetMs, now());

    // ---- a session: the stored one when it is still valid; a new one only for `device`, with the kept password
    const secrets = await deps.secrets().catch(() => ({ sid: '', password: '' }));
    let storedGone = !secrets.sid;                   // the stored session is known to be over (a 401), or there is none
    if (secrets.sid) {
      try {
        const j = await call<{ session?: { valid?: unknown } }>('GET', '/api/auth', { sid: secrets.sid });
        if (j.session && j.session.valid === true) { sid = secrets.sid; report.session = 'stored'; } else storedGone = true;
      } catch (e) {
        if (e instanceof OutOfTime) throw e;
        storedGone = e instanceof ApiError && e.status === 401;
      }
    }
    if (!sid && storedGone && settings.device && secrets.password) {
      try {
        const j = await call<{ session?: { valid?: unknown; sid?: unknown } }>('POST', '/api/auth', { noSid: true, body: { password: secrets.password } });
        if (j.session && j.session.valid === true && typeof j.session.sid === 'string' && j.session.sid) {
          sid = j.session.sid; opened = true; report.session = 'opened';
        }
      } catch (e) { if (e instanceof OutOfTime) throw e; }
    }

    // ---- what the box says about itself, with a session
    let st: SinkoState | null = null, groups: GroupsByName | null = null;
    if (sid) {
      try {
        const j = await call<{ groups?: Group[] }>('GET', '/api/groups');
        groups = {};
        (j.groups || []).forEach((g) => { (groups as GroupsByName)[g.name] = g; });
        st = groups[G.state] ? parseState(groups[G.state].comment) : null;
        if (!st || !groups[G.kids] || !groups[G.offline]) { st = null; groups = null; }
      } catch (e) { if (e instanceof OutOfTime) throw e; }
    }
    const boxNow = client.clock.nowSec();

    // ---- attention
    const holding = now() < s.stepHoldUntil;
    const updating = !!st && st.update.status === 'running';
    const late = holding || updating ? null : heartbeatLate(info, boxNow);
    const att = attentionStep(s, late, now(), settings.attention);
    if (att === 'say') await say({ id: NOTICE_ID.attention, title: t('ntfAttentionTitle'), body: t('schedulerDown'), url: LINK.home });
    if (att === 'clear') await unsay(NOTICE_ID.attention);

    // ---- update
    if (settings.update || s.updateSent) {
      let latest = '', current = info ? info.version : '';
      if (st) {
        const view = updateView(st, { now: boxNow, current });
        latest = view.phase === 'available' && view.latest ? view.latest : '';
      } else if (settings.update) {
        try {
          const v = (await call<{ text: string }>('GET', '/pb/version.txt', { noSid: true, text: true })).text.trim();
          if (parseSemver(v)) current = v;
        } catch (e) { if (e instanceof OutOfTime) throw e; }
        if (!s.github || now() - s.github.at >= GITHUB_EVERY_MS) {
          report.requests.push('GET github');
          const v = await deps.latestRelease(budget()).catch(() => '');
          if (v) s.github = { at: now(), latest: v };
        }
        latest = s.github ? s.github.latest : '';
      }
      const up = updateStep(s, latest, current, settings.update);
      if (up === 'clear') await unsay(NOTICE_ID.update);
      else if (up) await say({ id: NOTICE_ID.update, title: t('boxAvailable', { v: ltr(up) }), body: t('ntfUpdateBody'), url: LINK.box });
    }

    // ---- device, and the widgets: the children's devices and the network table
    let clients: ClientRow[] | null = null;
    if (sid && groups) {
      try { clients = (await call<{ clients?: ClientRow[] }>('GET', '/api/clients')).clients || []; } catch (e) { if (e instanceof OutOfTime) throw e; }
    }
    if (settings.device && groups && clients) {
      try {
        const all = (await call<{ devices?: Device[] }>('GET', '/api/network/devices?max_devices=200&max_addresses=50')).devices || [];
        const fresh = deviceStep(s, pickerDevices({ clients, groups, devices: all }, boxNow), all, true);
        for (const d of fresh) {
          const addr = deviceAddr(d);
          await say({ id: NOTICE_ID.device((d.hwaddr || '').toLowerCase()), title: t('ntfDeviceTitle'),
            body: t('ntfDeviceBody', { n: isolate(deviceLabel(d) || d.macVendor || addr) }), url: LINK.addDevice + '?addr=' + encodeURIComponent(addr) });
        }
      } catch (e) { if (e instanceof OutOfTime) throw e; }
    } else if (!settings.device) deviceStep(s, [], [], false);

    if (deps.publish && st && groups && clients) {
      const kidId = groups[G.kids].id;
      const kids = clients.filter((c) => (c.groups || []).indexOf(kidId) >= 0).length;
      report.requests.push('GET /api/history');
      const stopped = await readStopped(client, budget());
      deps.publish(widgetProps(snapshotInput({ state: st, offline: !!groups[G.offline].enabled, kids }, info, client.clock,
        box.name || t('appName'), stopped, now())));
      report.published = true;
    } else if (deps.redraw) deps.redraw();
  } catch (e) {
    if (!(e instanceof OutOfTime)) throw e;
  } finally {
    if (opened) {
      report.requests.push('DELETE /api/auth');
      const closing = sid;
      sid = '';
      await client.call('DELETE', '/api/auth', { sid: closing, quiet401: true, timeoutMs: Math.max(500, deadline - now()) })
        .then(() => { report.closed = true; }, () => undefined);
    }
    await save();
  }
  return report;
}
