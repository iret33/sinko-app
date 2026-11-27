// The controls of the main page: the rules of the apps and the internet, the quick modes, the timers, pausing and removing a child's device,
// bedtime, and what the hero and the banners say.
//
// Port of Sinko web/app.js currentMap (line 890), snapshot (line 826), applyRules (line 842), timerActive (line 864), toggleService
// (line 866), setAll (line 873), homework (line 878), heroAction (line 884), startTimer (line 903), restoreTimer (line 922), togglePause
// (line 933), removeKid (line 940), saveBedtime (line 1048), schedulerSilent (line 512), renderUpdateBanner (line 1065), renderHero
// (line 1186), fmtClock (line 413), the learned note of renderServices (line 1233), monogram (line 1268), the "This device" of
// renderDevices (line 1278), and PBCore.formatCount (web/pb-core.js line 57). The page does its work against its global model M and the
// network; here every function takes what it reads as an argument and returns what the page would write, and src/state/controls.ts sends
// it. What only drew the page (the DOM) is left out.
import { DEFAULT_GROUP, G, type GroupsByName } from './groups';
import { heartbeatLate, timing, updateView, type BoxInfo } from './box';
import type { Catalog, CatalogService, ClientRow, Group, LearnedRule, SinkoState, Timer, TimerMode } from './types';

/** One app as load() keeps it: its catalog entry, its group, and whether it is blocked now (app.js line 804). */
export interface RuleService { meta: CatalogService; group: Group; blocked: boolean }
/** What the rules are read from: the apps, Sinko's groups, the internet switch and the shared state (a part of app.js M). */
export interface RulesModel { services: RuleService[]; groups: GroupsByName; offline: boolean; state: SinkoState }

/** app.js timerActive (line 864). */
export function timerActive(m: { state: SinkoState } | null | undefined): boolean {
  return !!(m && m.state.timer);
}

/** app.js currentMap (line 890): app id -> blocked, as the apps are now. */
export function currentMap(services: RuleService[]): Record<string, boolean> {
  const m: Record<string, boolean> = {};
  services.forEach((s) => { m[s.meta.id] = s.blocked; });
  return m;
}

/** app.js snapshot (line 826): the rules a timer puts back when it ends. */
export function snapshot(m: { services: RuleService[]; offline: boolean }): Timer['snapshot'] {
  return { services: currentMap(m.services), offline: m.offline };
}

/** One group write of applyRules: an app's group (`service` its id) or pb-offline (`service` null). */
export interface RuleChange { group: Group; enabled: boolean; service: string | null }

/**
 * app.js applyRules (line 842): the writes of a full rule set, in the page's order. Only groups that actually change are written: every app
 * whose blocked state differs from `blockedMap` (an app missing from the map is allowed), then pb-offline when `offline` is given and differs.
 */
export function ruleChanges(m: RulesModel, blockedMap: Record<string, boolean>, offline?: boolean): RuleChange[] {
  const out: RuleChange[] = [];
  m.services.forEach((s) => {
    const want = !!blockedMap[s.meta.id];
    if (want !== s.blocked) out.push({ group: s.group, enabled: want, service: s.meta.id });
  });
  if (offline !== undefined && !!offline !== m.offline) out.push({ group: m.groups[G.offline], enabled: !!offline, service: null });
  return out;
}

/** app.js toggleService (line 866): the app's group switched the other way; null while a timer runs, or for an app that is not there. */
export function toggleChange(m: RulesModel, id: string): RuleChange | null {
  const s = m.services.filter((x) => x.meta.id === id)[0];
  if (!s || timerActive(m)) return null;
  return { group: s.group, enabled: !s.blocked, service: id };
}

/** app.js setAll (line 873): every app blocked, or every app allowed. */
export function allMap(services: RuleService[], blocked: boolean): Record<string, boolean> {
  const map: Record<string, boolean> = {};
  services.forEach((s) => { map[s.meta.id] = blocked; });
  return map;
}

/**
 * app.js homework (line 878): the apps services.json marks `homework` are blocked and every other app is allowed, and the internet is turned
 * on, except during bedtime, when it is left as it is (undefined: pb-offline is not written). The page ends a running timer first.
 */
export function homeworkRules(m: { services: RuleService[]; state: SinkoState }): { blocked: Record<string, boolean>; offline: boolean | undefined } {
  const blocked: Record<string, boolean> = {};
  m.services.forEach((s) => { blocked[s.meta.id] = !!s.meta.homework; });
  return { blocked, offline: m.state.scheduleActive ? undefined : false };
}

/** What the hero's button does (app.js heroAction, line 884). */
export type HeroAct = 'endTimer' | 'addDevice' | 'turnOff' | 'turnOn';
export function heroAct(m: { state: SinkoState; kids: unknown[]; offline: boolean }): HeroAct {
  if (timerActive(m)) return 'endTimer';
  if (!m.kids.length && !m.offline) return 'addDevice';
  return m.offline ? 'turnOn' : 'turnOff';
}

/** The lengths the timer sheet offers (index.html #timerChips) and the limits of startTimer (app.js line 906). */
export const TIMER_CHOICES = [30, 60, 120, 180];
export const TIMER_MIN = 5, TIMER_MAX = 720, TIMER_STEP = 5;

/**
 * app.js startTimer (line 904): the minutes of a timer, from what was typed (parseInt, so "45 min" is 45) and the length picked (0 for
 * none). What was typed wins when it is a number above 0. null when the result is not 5 to 720: the page says enterMinutes.
 */
export function timerMinutes(typed: string, picked: number): number | null {
  const n = parseInt(typed, 10);
  const minutes = n > 0 ? n : picked;
  return minutes >= TIMER_MIN && minutes <= TIMER_MAX ? minutes : null;
}

/**
 * The − and + of the minutes field (index.html #timerMinutes: an <input type=number min=5 max=720 step=5>, whose arrows the browser steps):
 * to the next multiple of 5 above 5 in that direction, within 5 to 720; from an empty field, 5.
 */
export function stepMinutes(value: number, dir: 1 | -1): number {
  if (!(value > 0)) return TIMER_MIN;
  const k = (value - TIMER_MIN) / TIMER_STEP;
  const next = TIMER_MIN + (dir > 0 ? Math.floor(k) + 1 : Math.ceil(k) - 1) * TIMER_STEP;
  return Math.min(TIMER_MAX, Math.max(TIMER_MIN, next));
}

/**
 * The rules a timer starts with (app.js startTimer, line 912): Free time allows every app and turns the internet on; Offline break keeps
 * the apps as they are and turns the internet off. `snap` is snapshot() taken after a running timer was ended.
 */
export function timerRules(mode: TimerMode, snap: Timer['snapshot']): { blocked: Record<string, boolean>; offline: boolean } {
  return mode === 'free' ? { blocked: {}, offline: false } : { blocked: snap.services, offline: true };
}

/** The timer startTimer stores (app.js line 915): it ends `minutes` from now on the BOX's clock (`nowSec`), and keeps the rules from before. */
export function newTimer(mode: TimerMode, minutes: number, nowSec: number, snap: Timer['snapshot']): Timer {
  return { mode, until: Math.round(nowSec) + minutes * 60, snapshot: snap };
}

/**
 * app.js restoreTimer (line 922): the rules saved when the timer started, with the internet off when it was off then or bedtime is on now.
 * null when no timer runs.
 */
export function restoreRules(state: SinkoState): { blocked: Record<string, boolean>; offline: boolean } | null {
  const tm = state.timer;
  if (!tm) return null;
  return { blocked: tm.snapshot.services, offline: tm.snapshot.offline || state.scheduleActive };
}

/** A child's device as load() keeps it (app.js line 799). */
export interface KidRow { row: ClientRow; name: string; paused: boolean; dev: { ips?: { ip: string }[] } | null }

/** app.js togglePause (line 933): the device's groups with pb-paused added, or taken off when it is paused. */
export function pauseGroups(k: KidRow, pausedId: number): number[] {
  const groups = k.row.groups.filter((g) => g !== pausedId);
  if (!k.paused) groups.push(pausedId);
  return groups;
}

export type RemoveRequest = { method: 'DELETE'; path: string } | { method: 'PUT'; path: string; body: { comment: string; groups: number[] } };

/**
 * app.js removeKid (line 940): every pb-* group comes off the device's row. When nothing is left but Pi-hole's Default group the row is
 * Sinko's own and is deleted; otherwise it keeps its other groups (the owner's) and its comment (putClient).
 */
export function removeRequest(k: KidRow, groups: GroupsByName): RemoveRequest {
  const ours: Record<number, boolean> = {};
  Object.keys(groups).forEach((n) => { if (n.indexOf('pb-') === 0) ours[groups[n].id] = true; });
  const rest = k.row.groups.filter((g) => !ours[g]);
  const path = '/api/clients/' + encodeURIComponent(k.row.client);
  if (rest.length === 0 || (rest.length === 1 && rest[0] === DEFAULT_GROUP)) return { method: 'DELETE', path };
  return { method: 'PUT', path, body: { comment: k.row.comment || '', groups: rest } };
}

/** The "This device" of app.js renderDevices (line 1278): the phone is the device, by its row or by an address of its network entry. */
export function isMine(k: KidRow, myIp: string): boolean {
  const ips = k.dev ? (k.dev.ips || []).map((i) => i.ip) : [];
  return !!myIp && (k.row.client === myIp || ips.indexOf(myIp) >= 0);
}

/** The bedtime form (index.html #bedOn, #bedStart, #bedEnd, #bedDays). */
export interface BedtimeForm { enabled: boolean; start: string; end: string; days: number[] }

/**
 * app.js saveBedtime (line 1048): why the form cannot be saved, or null. 'invalid' when a time is not HH:MM (the page then does nothing and
 * says nothing), 'sameTimes' and 'pickNight' only while bedtime is switched on.
 */
export function bedtimeProblem(f: BedtimeForm): 'invalid' | 'sameTimes' | 'pickNight' | null {
  if (!/^\d\d:\d\d$/.test(f.start) || !/^\d\d:\d\d$/.test(f.end)) return 'invalid';
  if (f.enabled && f.start === f.end) return 'sameTimes';
  if (f.enabled && !f.days.length) return 'pickNight';
  return null;
}

/** The schedule saveBedtime stores (app.js line 1057). The days go as they were ticked, Sunday (0) first: parseState sorts them anyway. */
export function bedtimeSchedule(f: BedtimeForm): BedtimeForm {
  return { enabled: f.enabled, start: f.start, end: f.end, days: f.days.slice().sort((a, b) => a - b) };
}

/** app.js fmtClock (line 413): what is left of a timer, 1:05:09 or 4:07 (never below 0:00). */
export function fmtClock(sec: number): string {
  const s0 = Math.max(0, Math.round(sec));
  const h = Math.floor(s0 / 3600), m = Math.floor(s0 % 3600 / 60), s = s0 % 60;
  const p = (n: number) => (n < 10 ? '0' : '') + n;
  return (h ? h + ':' + p(m) : m) + ':' + p(s);
}

/** app.js monogram (line 1268): the two letters on an app's tile, from its English name. */
export function monogram(name: string): string {
  const words = name.replace(/[^A-Za-z0-9 ]/g, ' ').trim().split(/\s+/);
  return (words.length > 1 ? words[0][0] + words[1][0] : name.slice(0, 2)).toUpperCase().slice(0, 2);
}

/** pb-core.js formatCount (line 57): a whole number in the reader's way of writing it. */
export function formatCount(n: unknown, locale?: string): string {
  const v = Math.round(Number(n) || 0);
  try { return new Intl.NumberFormat(locale || 'en-GB').format(v); } catch { return String(v); }
}

/** The apps of renderServices (app.js line 1238): each category of services.json in its order, with its apps that have a group. */
export function serviceSections<S extends RuleService>(catalog: Catalog, services: S[]): { id: string; en: string; ar: string; items: S[] }[] {
  return catalog.categories.map((cat) => ({ id: cat.id, en: cat.en, ar: cat.ar, items: services.filter((s) => s.meta.category === cat.id) }))
    .filter((c) => c.items.length > 0);
}

/**
 * The learned note of renderServices (app.js line 1256): how many addresses the box learned for each app (rules that were let back in do not
 * count), in the order of the apps, only the apps with some. Empty: the page shows no note.
 */
export function learnedCounts<S extends RuleService>(learned: LearnedRule[], services: S[]): { service: S; count: number }[] {
  const counts: Record<string, number> = {};
  learned.forEach((r) => { if (!r.back) counts[r.app] = (counts[r.app] || 0) + 1; });
  return services.filter((s) => counts[s.meta.id]).map((s) => ({ service: s, count: counts[s.meta.id] }));
}

/**
 * app.js renderUpdateBanner (line 1065): the banner for a newer Sinko, an update that is running, or one that failed (each opens My box).
 * `current` is the version the box runs ('' when unknown), `nowSec` the box's clock. null: no banner.
 */
export function updateBanner(st: SinkoState, nowSec: number, current: string):
  { key: 'updateReady'; v: string } | { key: 'updateRunning' } | { key: 'updateFailed' } | null {
  const view = updateView(st, { now: nowSec, current });
  if (view.phase === 'available') return { key: 'updateReady', v: view.latest || '' };
  if (view.phase === 'starting' || view.phase === 'running') return { key: 'updateRunning' };
  if (view.phase === 'failed' && view.latest) return { key: 'updateFailed' };
  return null;
}

/**
 * app.js schedulerSilent (line 512): the timer on the box is overdue (90 s past its end), or the box's pulse (box.json's `at`) is more than
 * 20 minutes behind the box's clock. The pulse is not written while an update runs, and it is believed only once it has been late for a
 * minute (heartbeatGrace) as this phone saw it. Right after the box's clock jumped (`stepping`) nothing counts. The page keeps the moment
 * it first saw the pulse late in a global; here an instance keeps it, one per box.
 */
export class SchedulerWatch {
  lateSince = 0;              // phone time (ms) the pulse was first seen late, 0 while it is not late

  silent(st: SinkoState, info: BoxInfo | null, nowSec: number, phoneNowMs: number, stepping: boolean): boolean {
    if (stepping) { this.lateSince = 0; return false; }
    const tm = st.timer;
    if (tm && tm.until < nowSec - 90) return true;
    const late = heartbeatLate(info, nowSec) && st.update.status !== 'running';
    if (!late) { this.lateSince = 0; return false; }
    if (!this.lateSince) this.lateSince = phoneNowMs;
    return phoneNowMs - this.lateSince >= timing.heartbeatGrace;
  }
}

/** What the hero shows (app.js renderHero, line 1186), before it is put in words. */
export type HeroView =
  | { kind: 'timer'; mode: TimerMode; until: number; kids: number }
  | { kind: 'off'; bedtime: boolean; bedEnd: string; kids: number }
  | { kind: 'on'; blocked: number; total: number; kids: number };

export function heroView(m: { state: SinkoState; offline: boolean; kids: unknown[]; services: RuleService[] }): HeroView {
  const tm = m.state.timer, n = m.kids.length;
  if (tm) return { kind: 'timer', mode: tm.mode, until: tm.until, kids: n };
  if (m.offline) return { kind: 'off', bedtime: m.state.scheduleActive, bedEnd: m.state.schedule.end, kids: n };
  return { kind: 'on', blocked: m.services.filter((s) => s.blocked).length, total: m.services.length, kids: n };
}

/**
 * The words of app.js renderHero (line 1186). `t` is the page's t(); `fmtTime` writes a time of day from seconds since 1970 and `fmtHHMM`
 * one from HH:MM, as the page's fmtTime and fmtHHMM do.
 */
export function heroText(h: HeroView, t: (key: string, vars?: Record<string, string | number>) => string,
  fmtTime: (epochSec: number) => string, fmtHHMM: (hhmm: string) => string): { kicker: string; title: string; sub: string; button: string } {
  const n = h.kids;
  const devicesLine = n === 0 ? t('subNoDevices') : (n === 1 ? t('subDevice1') : t('subDevices', { n }));
  if (h.kind === 'timer') {
    return { kicker: t(h.mode === 'free' ? 'heroFree' : 'heroBreak'), title: t('endsAt', { t: fmtTime(h.until) }), sub: devicesLine, button: t('endNow') };
  }
  if (h.kind === 'off') {
    return {
      kicker: h.bedtime ? t('heroBedtime') : t('heroOnKicker'), title: t('heroOff'),
      sub: h.bedtime ? t('bedEndsNote', { t: fmtHHMM(h.bedEnd) }) + ' ' + devicesLine : devicesLine, button: t('turnOn'),
    };
  }
  const appsLine = h.blocked ? t('subBlocked', { n: h.blocked, t: h.total }) : t('subNone');
  return { kicker: t('heroOnKicker'), title: t('heroOn'), sub: appsLine + ' ' + devicesLine, button: n ? t('turnOff') : t('addDevice') };
}
