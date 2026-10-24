// What the live picture on the parent page works out, without drawing it: the plain description of the family it is given (app.js
// picModel), which child's device a query came from and what to call it, each device's state, the headline, the numbers, the box's privacy
// settings, the list of what just happened, the board's traces and the route a packet takes, and the detail sheet's data.
//
// Port of Sinko web/pb-picture.js: labelParts and resolveLabel (lines 104-122), kidName (line 126), buildSlots and the maps of renderSlots
// (lines 129-181), stateOf, worst, slotState and STATE_TEXT (lines 144-160), what paintNode writes (line 202), the routes of the board
// (lines 225-270), the looks of paintWires (line 272), silentFor and verdict (lines 296-322), the pill of renderHead (line 329), idleVoice
// (line 341), the numbers of renderStats (line 364) and fmtTile (line 62), defaultCaption, explain and explainStat (lines 395-422),
// pushRecent, ago and the rows of renderRecent (lines 425-462), the screen-reader minute (line 473), slotFor and whoFor (lines 482-489), the
// routes of animate (line 491), the bookkeeping of pollSummary (line 555) and pollQueries (line 577), and the detail sheet's data
// (openDetail line 771, renderDetailNumbers line 785); and app.js picModel (line 1102). The page keeps this in module variables and draws
// it at once; here a Picture holds it (src/state/live.ts feeds it) and the screens draw it (src/screens/Activity.tsx). The tour and its
// example phone are not ported: the app has no tour.
import { deviceIps, parseIp } from './addresses';
import { formatCount, monogram } from './controls';
import {
  appFor, deviceState, hourly, percent, topByApp, type AppCount, type DeviceStateName, type FeedEvent, type HourBucket, type Point,
} from './live';
import type { CatalogService, ClientRow, Device, Timer } from './types';

/** The page's t(): the string for a key in the current language. */
export type Translate = (key: string, vars?: Record<string, string | number>) => string;

function has<V>(o: Record<string, V>, k: string | null | undefined): boolean {
  return typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k);
}

// ------------------------------------------------------------------ the family, as the picture sees it
export interface PicApp { name: string; mono: string; color: string }
export interface PicKid { key: string; name: string; ips: string[]; lastQuery: number; shadowed: boolean; paused: boolean }
/** app.js picModel (line 1102): the plain description of the family the picture gets. It never touches the rules. */
export interface PicModel {
  /** Now on the box's clock (s), when the model was made. */
  serverNow: number;
  /** Some device has a last-online time: without any (privacy setting, failed list), "not seen in 24 hours" would be a guess. */
  activityKnown: boolean;
  offline: boolean;
  timer: boolean;
  timerMode: string;
  kids: PicKid[];
  /** The apps blocked for children now. */
  blockedApps: string[];
  /** Every app of the catalog: its name in the current language, its monogram and its colour. */
  apps: Record<string, PicApp>;
}
/** What picModel reads of the page's M (src/state/model.ts Model has it all). */
export interface PicSource {
  kids: { row: ClientRow; name: string; paused: boolean; dev: Device | null; shadow: ClientRow[] }[];
  services: { meta: { id: string }; blocked: boolean }[];
  devices: Device[];
  offline: boolean;
  state: { timer: Timer | null };
}

/** app.js picModel (line 1102). `svcName` is app.js svcName: the app's name in the current language. */
export function picModel(M: PicSource, services: CatalogService[], serverNow: number, svcName: (s: CatalogService) => string): PicModel {
  const apps: Record<string, PicApp> = {};
  services.forEach((s) => { apps[s.id] = { name: svcName(s), mono: monogram(s.name), color: s.color || '#667' }; });
  return {
    serverNow,
    activityKnown: M.devices.some((d) => d.lastQuery > 0),
    offline: M.offline, timer: !!M.state.timer, timerMode: M.state.timer ? M.state.timer.mode : '',
    kids: M.kids.map((k) => {
      const ips = k.dev ? deviceIps(k.dev) : [];
      if (parseIp(k.row.client) && ips.indexOf(k.row.client) < 0) ips.push(k.row.client);
      return { key: k.row.client, name: k.name, ips, lastQuery: k.dev ? k.dev.lastQuery : 0, shadowed: k.shadow.length > 0, paused: k.paused };
    }),
    blockedApps: M.services.filter((s) => s.blocked).map((s) => s.meta.id),
    apps,
  };
}

/** pb-picture.js appInfo (line 94). */
function appInfo(m: PicModel, id: string | null | undefined): PicApp | null {
  return id && has(m.apps, id) ? m.apps[id] : null;
}

// ------------------------------------------------------------------ app names
/** What to call a lookup, as language-free parts: a key of the strings, or an app id. */
export interface LabelParts { key?: string; app?: string }
/** A query from the feed, once the picture knows its app and its place on the board (pollQueries, line 591). */
export interface LiveEvent extends FeedEvent {
  app: string | null;
  slot: string;
  child: boolean;
}

/**
 * pb-picture.js labelParts (line 104). What to call a lookup, as language-free parts (resolved to words when drawn, so a language switch
 * changes old lines too). Never a host name. A stop is credited to an app ONLY when that app is blocked for the child it came from: an ad
 * list also stops trackers on allowed apps' domains, and "Stopped Netflix" would tell a parent Netflix is blocked. While the internet is
 * off or the device is paused, everything is stopped, so the reason is that, not "an unwanted site".
 */
export function labelParts(ev: { hiddenDomain: boolean; ip?: string | null; kind: string; app?: string | null }, kidByIp: Record<string, PicKid>,
  m: PicModel): LabelParts {
  if (ev.hiddenDomain) return { key: 'lvWebsite' };
  const kid = ev.ip && has(kidByIp, ev.ip) ? kidByIp[ev.ip] : null;
  if (ev.kind === 'blocked') {
    if (kid && m.offline) return { key: 'lvWhyOff' };
    if (kid && kid.paused) return { key: 'lvWhyPaused' };
    if (kid && ev.app && m.blockedApps.indexOf(ev.app) >= 0 && appInfo(m, ev.app)) return { app: ev.app };
    return { key: 'lvUnwanted' };           // also keeps adult domain names off the screen
  }
  // A grown-up's phone is not under the children's rules: "Yes · Instagram" from it, while Instagram is blocked for the children,
  // would read as "the block does not work". Only a child's own wire may show a blocked app being allowed (that IS the bad news).
  if (ev.app && appInfo(m, ev.app) && (kid || m.blockedApps.indexOf(ev.app) < 0)) return { app: ev.app };
  return { key: 'lvWebsite' };
}

export interface Label { text: string; badge: string; color: string }
/** pb-picture.js resolveLabel (line 118). */
export function resolveLabel(p: LabelParts, m: PicModel, t: Translate): Label {
  const a = appInfo(m, p.app);
  if (a) return { text: a.name, badge: a.mono, color: a.color };
  return { text: t(p.key || 'lvWebsite'), badge: '', color: '' };
}

// ------------------------------------------------------------------ the device row
/** pb-picture.js kidName (line 126). */
export function kidName(k: PicKid, t: Translate): string { return k.name || t('lvDevice'); }

/** pb-picture.js SLOT_MAX (line 54): kids drawn as their own node (more are folded into "+N"). */
export const SLOT_MAX = 3;
export type SlotKind = 'kid' | 'more' | 'rest' | 'add';
export interface Slot { id: string; kind: SlotKind; kids: PicKid[] }

/** pb-picture.js buildSlots (line 129): which nodes the device row shows for this model, and which kid belongs to which node. */
export function buildSlots(kids: PicKid[]): Slot[] {
  const out: Slot[] = [];
  let i;
  if (!kids.length) {
    out.push({ id: 'dev-0', kind: 'add', kids: [] });
  } else if (kids.length <= SLOT_MAX) {
    for (i = 0; i < kids.length; i++) out.push({ id: 'dev-' + i, kind: 'kid', kids: [kids[i]] });
  } else {
    for (i = 0; i < SLOT_MAX - 1; i++) out.push({ id: 'dev-' + i, kind: 'kid', kids: [kids[i]] });
    out.push({ id: 'dev-' + (SLOT_MAX - 1), kind: 'more', kids: kids.slice(SLOT_MAX - 1) });
  }
  out.push({ id: 'rest', kind: 'rest', kids: [] });
  return out;
}

/** The maps renderSlots (line 166) builds: address -> the node it is drawn in, address -> the child's device it belongs to. */
export function slotMaps(slots: Slot[]): { ipSlot: Record<string, string>; kidByIp: Record<string, PicKid> } {
  const ipSlot: Record<string, string> = {}, kidByIp: Record<string, PicKid> = {};
  slots.forEach((sl) => { sl.kids.forEach((k) => { k.ips.forEach((ip) => { ipSlot[ip] = sl.id; kidByIp[ip] = k; }); }); });
  return { ipSlot, kidByIp };
}

/**
 * pb-picture.js stateOf (line 144). `lastSeen` is address -> phone-clock ms of the last real query seen from it (by the query's own time on
 * the box), `now` the phone's clock (ms); `privacyHides` is true from privacy level 2 (who asked what is not known).
 */
export function stateOf(k: PicKid, m: PicModel, lastSeen: Record<string, number>, now: number, privacyHides: boolean): DeviceStateName {
  let recentIp = false;
  for (let i = 0; i < k.ips.length; i++) if (has(lastSeen, k.ips[i]) && now - lastSeen[k.ips[i]] < 300000) recentIp = true;   // per device, never per drawn node
  return deviceState({ shadowed: k.shadowed, lastQuery: k.lastQuery, serverNow: m.serverNow, recent: recentIp, offline: m.offline, paused: k.paused,
    unknown: !m.activityKnown || (privacyHides && !k.lastQuery) });
}

/** pb-picture.js WORST (line 150): the order in which a folded node shows its devices' states. */
export const WORST: DeviceStateName[] = ['overridden', 'unreachable', 'offline', 'paused', 'unknown', 'quiet', 'active'];
/** pb-picture.js worst (line 151). */
export function worst(states: DeviceStateName[]): DeviceStateName {
  let best: DeviceStateName = 'active';
  for (let i = 0; i < states.length; i++) if (WORST.indexOf(states[i]) < WORST.indexOf(best)) best = states[i];
  return best;
}
/** pb-picture.js slotState (line 156): null for the nodes that are not children's devices. */
export function slotState(s: Slot, kidState: Record<string, DeviceStateName>): DeviceStateName | null {
  if (s.kind === 'rest' || s.kind === 'add') return null;
  return worst(s.kids.map((k) => kidState[k.key]));
}
/** pb-picture.js STATE_TEXT (line 160). */
export const STATE_TEXT: Record<DeviceStateName, string> = {
  active: 'lvActive', unknown: 'lvUnknown', quiet: 'lvQuiet', paused: 'lvPaused', offline: 'lvOffline', overridden: 'lvOverridden', unreachable: 'lvUnreachable',
};

/** What a device's state means, as explain (line 415) says it: 'lvEx_' and the state. */
export const EXPLAIN_TEXT: Record<DeviceStateName, string> = {
  active: 'lvEx_active', unknown: 'lvEx_unknown', quiet: 'lvEx_quiet', paused: 'lvEx_paused', offline: 'lvEx_offline', overridden: 'lvEx_overridden',
  unreachable: 'lvEx_unreachable',
};

/** What paintNode (line 202) writes on a node: its name and state, and the state that colours it (null: no device state). */
export function nodeText(s: Slot, kidState: Record<string, DeviceStateName>, clientsHidden: boolean, t: Translate):
  { name: string; state: string; st: DeviceStateName | null } {
  const st = slotState(s, kidState);
  if (s.kind === 'kid') return { name: kidName(s.kids[0], t), state: t(STATE_TEXT[st as DeviceStateName]), st };
  if (s.kind === 'more') return { name: t('lvMore', { n: s.kids.length }), state: t(STATE_TEXT[st as DeviceStateName]), st };
  if (s.kind === 'add') return { name: t('lvAddDevice'), state: t('lvAddHint'), st: null };
  return { name: clientsHidden ? t('lvAllHome') : t('lvRest'), state: clientsHidden ? t('lvAllHomeSt') : t('lvRestSt'), st: null };
}

// ------------------------------------------------------------------ the board's traces
/** A drawn block, relative to the board (pb-live.js Stage.box). */
export interface Box { x: number; y: number; w: number; h: number; cx: number; cy: number }
/** What a route reads of the board (pb-live.js Stage.layout's S). */
export interface Board { box(id: string): Box | null; w: number; h: number; rtl: boolean }
export interface WireDef { id: string; from: string; to: string; route: (S: Board) => Point[] | null; chamfer?: number }

/** pb-picture.js TRACE_GAP (line 225): the answer bus is this far above the device row, and the rail this far from the board's edge. */
export const TRACE_GAP = 13;
/** pb-picture.js askRoute (line 226): a device's OUT (bottom) -> the ask bus -> the box's IN (top). */
export function askRoute(id: string): (S: Board) => Point[] | null {
  return (S) => {
    const d = S.box(id), b = S.box('box');
    if (!d || !b) return null;
    const a = { x: d.cx, y: d.y + d.h }, z = { x: b.cx, y: b.y }, mid = Math.round((a.y + z.y) / 2);
    return [a, { x: a.x, y: mid }, { x: z.x, y: mid }, z];
  };
}
/** pb-picture.js answerRoute (line 234): the box's OUT (its inline-start side) -> the answer bus round the edge -> a device's IN (top). */
export function answerRoute(id: string): (S: Board) => Point[] | null {
  return (S) => {
    const d = S.box(id), b = S.box('box');
    if (!d || !b) return null;
    const start = S.rtl ? { x: b.x + b.w, y: b.cy } : { x: b.x, y: b.cy };
    const rail = S.rtl ? S.w - TRACE_GAP : TRACE_GAP;
    const top = Math.max(4, d.y - TRACE_GAP);
    return [start, { x: rail, y: start.y }, { x: rail, y: top }, { x: d.cx, y: top }, { x: d.cx, y: d.y }];
  };
}
/** pb-picture.js lookupRoute (line 244): two straight, parallel traces between the box's foot and the internet. */
export function lookupRoute(f: number, toNet: boolean): (S: Board) => Point[] | null {
  return (S) => {
    const b = S.box('box'), n = S.box('net');
    if (!b || !n) return null;
    let x = Math.round(b.x + b.w * (S.rtl ? 1 - f : f));
    x = Math.max(n.x + 14, Math.min(n.x + n.w - 14, x));
    return toNet ? [{ x, y: b.y + b.h }, { x, y: n.y }] : [{ x, y: n.y }, { x, y: b.y + b.h }];
  };
}
/** pb-picture.js holeRoute (line 253): the box -> the black hole (a no goes nowhere). */
export function holeRoute(S: Board): Point[] | null {
  const b = S.box('box'), h = S.box('hole');
  if (!b || !h) return null;
  return S.rtl ? [{ x: b.x, y: b.cy }, { x: h.x + h.w, y: h.cy }] : [{ x: b.x + b.w, y: b.cy }, { x: h.x, y: h.cy }];
}
/** pb-picture.js wireOf (line 269): device -> box. */
export function wireOf(slotId: string): string { return slotId === 'rest' ? 'w-rest' : 'w-' + slotId; }
/** pb-picture.js answerOf (line 270): box -> device. */
export function answerOf(slotId: string): string { return slotId === 'rest' ? 'a-rest' : 'a-' + slotId; }
/**
 * pb-picture.js wireDefs (line 258). Every block has one way in and one way out, and every trace ends in an arrow at the pin it feeds. The
 * internet never answers a device: the box does.
 */
export function wireDefs(): WireDef[] {
  const defs: WireDef[] = [], ids: string[] = [];
  for (let i = 0; i < SLOT_MAX; i++) ids.push('dev-' + i);
  ids.push('rest');
  ids.forEach((id) => { defs.push({ id: answerOf(id), from: 'box', to: id, route: answerRoute(id) }); });
  ids.forEach((id) => { defs.push({ id: wireOf(id), from: id, to: 'box', route: askRoute(id) }); });
  defs.push({ id: 'w-out', from: 'box', to: 'net', route: lookupRoute(0.38, true) });
  defs.push({ id: 'w-in', from: 'net', to: 'box', route: lookupRoute(0.62, false) });
  defs.push({ id: 'w-hole', from: 'box', to: 'hole', route: holeRoute, chamfer: 0 });
  return defs;
}

export type WireLook = 'quiet' | 'rest' | 'warn' | 'off' | 'ok';
/** The look paintWires (line 276) gives a device's two traces. */
export function wireLook(s: Slot, kidState: Record<string, DeviceStateName>): WireLook {
  const st = slotState(s, kidState);
  if (s.kind === 'add') return 'quiet';
  if (s.kind === 'rest') return 'rest';
  if (st === 'overridden' || st === 'unreachable') return 'warn';
  if (st === 'paused' || st === 'offline') return 'off';
  return st === 'quiet' ? 'quiet' : 'ok';
}

/** One leg of a packet's way (pb-live.js Stage.send): along a wire (backwards with `back`), a pause, or the spin into the black hole. */
export type Leg = { wire: string; ms: number; back?: boolean } | { hold: number } | { sink: number };
/**
 * The way animate (line 491) sends a query, and the traces it makes look busy. A blocked one goes into the box, then into the black hole; one
 * the box knew already goes straight back; an allowed one goes on to the internet and back before the answer returns. `hasAnswer`: the
 * node's answer trace is drawn (otherwise the answer goes back along the question's own trace).
 */
export function packetRoute(kind: string, slotId: string, hasAnswer: boolean): { legs: Leg[]; busy: string[] } {
  const w = wireOf(slotId), back = answerOf(slotId);
  const answer: Leg = hasAnswer ? { wire: back, ms: 900 } : { wire: w, back: true, ms: 560 };
  if (kind === 'blocked') return { legs: [{ wire: w, ms: 650 }, { hold: 180 }, { wire: 'w-hole', ms: 420 }, { sink: 650 }], busy: [w, 'w-hole'] };
  if (kind === 'memory') return { legs: [{ wire: w, ms: 650 }, { hold: 160 }, answer], busy: [w, back] };     // the box knew the answer already
  return { legs: [{ wire: w, ms: 600 }, { hold: 140 }, { wire: 'w-out', ms: 460 }, { hold: 160 }, { wire: 'w-in', ms: 460 }, { hold: 120 }, answer],
    busy: [w, 'w-out', 'w-in', back] };
}

/** What the box says when a packet reaches it (animate, line 495): a device is named for a stop only, never for an allowed lookup. */
export function sayFor(kind: string, label: string, who: string, t: Translate): string {
  const spoken = (kind === 'blocked' && who ? who + ' · ' : '') + label;
  return t(kind === 'blocked' ? 'lvSayNo' : 'lvSayYes', { a: spoken });
}

// ------------------------------------------------------------------ the verdict (headline)
export type Tone = 'warn' | 'none' | 'good' | 'off';
export interface Verdict { tone: Tone; title: string; sub: string }

/** pb-picture.js silentFor (line 296): seconds since a device last asked the box. */
export function silentFor(k: PicKid, m: PicModel): number { return k.lastQuery ? Math.max(0, m.serverNow - k.lastQuery) : 0; }

/** pb-picture.js verdict (line 297). */
export function verdict(m: PicModel, kidState: Record<string, DeviceStateName>, blockingOff: boolean, t: Translate): Verdict {
  const kids = m.kids, bad: { k: PicKid; st: DeviceStateName }[] = [], apps = m.blockedApps.length, n = kids.length;
  let over = 0, i, st, long = false;
  // Pi-hole's blocking switched off beats everything: no rule is applied, whatever the rest of the card knows.
  if (blockingOff) return { tone: 'warn', title: t('lvBlockOff'), sub: t('lvBlockOffSub') };
  if (!n) return { tone: 'none', title: t('lvNoKids'), sub: t('lvNoKidsSub') };
  for (i = 0; i < n; i++) {
    st = kidState[kids[i].key];
    if (st === 'overridden') over++;
    if (st === 'overridden' || st === 'unreachable') bad.push({ k: kids[i], st });
    if (st === 'quiet' && silentFor(kids[i], m) > 7200) long = true;
  }
  if (m.timer && m.timerMode === 'free' && !over) return { tone: 'good', title: t('lvFree'), sub: t('lvFreeSub') };    // an overridden device is never "fine"
  if (bad.length) {
    if (bad.length === 1) return { tone: 'warn', title: t(bad[0].st === 'overridden' ? 'lvCheckOver' : 'lvCheckAway', { n: kidName(bad[0].k, t) }),
      sub: t(bad[0].st === 'overridden' ? 'lvCheckOverSub' : 'lvCheckAwaySub') };
    return { tone: 'warn', title: t('lvCheckMany', { n: bad.length }), sub: t('lvCheckManySub') };
  }
  if (m.offline) return { tone: 'off', title: t('lvOff'), sub: t('lvOffSub') };
  const sub = apps ? t('lvBlockedApps', { n: apps }) : t('lvNoBlockedApps');
  // "Working" only when a device was seen lately. Nobody online, the box cannot tell, or a device quiet for hours: the rules are set,
  // which is all that is known (a phone that left home Wi-Fi looks exactly like that).
  if (long || kids.every((k) => kidState[k.key] === 'quiet' || kidState[k.key] === 'unknown')) return {
    tone: 'good', title: n === 1 ? t('lvSetOne', { n: kidName(kids[0], t) }) : n === 2 ? t('lvSetTwo') : t('lvSetAll', { n }), sub };
  if (kids.every((k) => k.paused)) return { tone: 'off', title: n === 1 ? t('lvPausedOne', { n: kidName(kids[0], t) }) : t('lvPausedAll'), sub: t('lvPausedSub') };
  return { tone: 'good', title: n === 1 ? t('lvWorkingOne', { n: kidName(kids[0], t) }) : n === 2 ? t('lvWorkingTwo') : t('lvWorkingAll', { n }), sub };
}

export type Pill = 'live' | 'hidden' | 'stale' | 'paused';
/** The pill of renderHead (line 329), without the tour: Live, Totals only, Not updating, or Picture paused when nothing watches it. */
export function pillOf(p: { queriesHidden: boolean; stale: boolean; active: boolean }): { pill: Pill; key: string } {
  if (p.queriesHidden) return { pill: 'hidden', key: 'lvTotalsOnly' };
  if (p.stale) return { pill: 'stale', key: 'lvStale' };
  if (!p.active) return { pill: 'paused', key: 'lvPausedPill' };
  return { pill: 'live', key: 'lvLive' };
}

/** pb-picture.js idleVoice (line 341): what the box says between packets. */
export function idleVoice(m: PicModel, blockingOff: boolean, t: Translate): string {
  if (blockingOff) return t('lvBoxBlockOff');
  if (m.offline) return t('lvBoxOff');
  if (m.blockedApps.length) return t('lvBoxBlocking', { n: m.blockedApps.length });
  return t('lvBoxOpen');
}

// ------------------------------------------------------------------ captions
/** pb-picture.js defaultCaption (line 395). */
export function defaultCaption(queriesHidden: boolean, t: Translate): string { return queriesHidden ? t('lvCaptionHidden') : t('lvCaption'); }

/** pb-picture.js explain (line 404): what a tapped node means. `which` is 'box', 'net', or a slot id ('rest', 'dev-0', ...). */
export function explain(which: string, slots: Slot[], kidState: Record<string, DeviceStateName>, clientsHidden: boolean, t: Translate): string {
  if (which === 'box') return t('lvExBox');
  if (which === 'net') return t('lvExNet');
  if (which === 'rest') return clientsHidden ? t('lvExAllHome') : t('lvExRest');
  const s = slots.filter((x) => x.id === which)[0];
  if (!s) return '';
  if (s.kind === 'add') return t('lvExAdd');
  if (s.kind === 'more') return t('lvExMore', { n: s.kids.length });
  return t(EXPLAIN_TEXT[slotState(s, kidState) as DeviceStateName], { n: kidName(s.kids[0], t) });
}

/** pb-picture.js explainStat (line 419). */
export function explainStat(which: 'checked' | 'stopped' | 'share', t: Translate): string {
  return t(which === 'checked' ? 'lvExChecked' : which === 'stopped' ? 'lvExStopped' : 'lvExShare');
}

// ------------------------------------------------------------------ the numbers
/** What pollSummary (line 561) keeps of /api/stats/summary. */
export interface Summary { total: number; blocked: number; cached: number; forwarded: number; unique: number; listSize: number; listAt: number; clients: number }

/** pb-picture.js fmtTile (line 62): the tiles are narrow, so 123456 becomes 123K. */
export function fmtTile(n: number, locale: string): string {
  if (n < 100000) return formatCount(n, locale);
  try { return new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(n); } catch { return formatCount(n, locale); }
}

// ------------------------------------------------------------------ recent events (text twin of the animation)
export interface RecentEntry { key: string; kind: 'stop' | 'go'; parts: LabelParts; who: string; at: number; n: number }

/**
 * pb-picture.js pushRecent (line 425): a line for a query, or one more on the newest line when it says the same ("×n"). The page keeps 5
 * lines; `keep` says how many here.
 */
export function pushRecent(recent: RecentEntry[], ev: { kind: string }, parts: LabelParts, who: string, at: number, keep: number): void {
  const kind = ev.kind === 'blocked' ? 'stop' : 'go';
  const key = kind + '|' + (parts.app || parts.key) + '|' + who, top = recent[0];
  if (top && top.key === key) { top.n++; top.at = Math.max(top.at, at); }
  else { recent.unshift({ key, kind, parts, who, at, n: 1 }); if (recent.length > keep) recent.pop(); }
}

/** pb-picture.js ago (line 431): `ms` and `now` on the phone's clock. */
export function ago(ms: number, now: number, t: Translate): string {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 10) return t('lvNow');
  if (s < 60) return t('lvSecs', { n: Math.floor(s / 10) * 10 });                 // in steps of 10, so the list is not rebuilt every tick
  return t('lvMins', { n: Math.round(s / 60) });
}

export type RecentRow = { empty: string } | { kind: 'stop' | 'go'; text: string; when: string };
/**
 * The rows of renderRecent (line 437): a note instead of a list when a privacy setting hides it or nothing happened yet. `name` wraps a
 * device's name (the screens isolate it, as the page's dir="auto" line does).
 */
export function recentRows(recent: RecentEntry[], p: { queriesHidden: boolean; domainsHidden: boolean }, m: PicModel, now: number, t: Translate,
  name: (s: string) => string = (s) => s): RecentRow[] {
  if (p.queriesHidden || p.domainsHidden) return [{ empty: t(p.queriesHidden ? 'lvPrivacyShort' : 'lvPrivacyNames') }];
  if (!recent.length) return [{ empty: t('lvRecentEmpty') }];
  return recent.map((r) => {
    const lab = resolveLabel(r.parts, m, t);
    // a reason ("Internet off") reads as it is; a name reads "Stopped YouTube"
    const text = (r.kind === 'go' ? t('lvRecGo', { a: lab.text }) : (r.parts.key === 'lvWhyOff' || r.parts.key === 'lvWhyPaused') ? lab.text : t('lvRecStop', { a: lab.text })) +
      (r.who ? ' · ' + name(r.who) : '') + (r.n > 1 ? ' ×' + r.n : '');
    return { kind: r.kind, text, when: ago(r.at, now, t) };
  });
}

// ------------------------------------------------------------------ the detail sheet
export interface Detail { hours: HourBucket[] | null; top: AppCount[] | 'hidden' | null }
/**
 * The data openDetail (line 774) makes of /api/history and /api/stats/top_domains?blocked=true&count=60 (either may be null: it failed).
 * FTL answers the top list with total_queries -1 from privacy level 1 up.
 */
export function detailData(history: unknown, top: unknown, privacy: { queriesHidden: boolean; domainsHidden: boolean }, m: PicModel,
  domains: Record<string, string> | null): Detail {
  const tp = top as { total_queries?: unknown; domains?: { domain: string; count: number }[] } | null;
  const topHidden = !!tp && (tp.total_queries === -1 || privacy.domainsHidden || privacy.queriesHidden);
  return { hours: history ? hourly(history) : null,
    top: topHidden ? 'hidden' : tp ? topByApp(tp.domains || [], domains, 5, m.blockedApps) : null };
}

// ------------------------------------------------------------------ the picture's state
/**
 * The module state of pb-picture.js (lines 35-50) that is data rather than drawing, and what pollSummary and pollQueries do with each answer.
 * `keep` is how many lines the list of what just happened keeps (the page: 5).
 */
export class Picture {
  summary: Summary | null = null;
  delta = { total: 0, blocked: 0 };
  /** Consecutive failed polls per task: two in a row shows "not updating". */
  fails = { summary: 0, queries: 0 };
  /** The box clock (s) when the last summary arrived: queries after it are not in it yet. */
  summaryAt = 0;
  /** Pi-hole's blocking is switched off: every rule is ignored. */
  blockingOff = false;
  /** Privacy level 2+: clients are not named in the log. */
  clientsHidden = false;
  /** Privacy level 1+. */
  domainsHidden = false;
  /** Privacy level 3. */
  queriesHidden = false;
  recent: RecentEntry[] = [];
  /** Address -> phone-clock ms of the last real query seen from it (by the query's own time on the box). */
  lastSeen: Record<string, number> = {};
  /** Events of the last minute, for the screen-reader summary. */
  minute: { at: number; blocked: boolean }[] = [];
  readonly keep: number;

  constructor(options?: { keep?: number }) { this.keep = (options && options.keep) || 5; }

  /** pb-picture.js privacyHides (line 55): privacy level 2+, who asked what is not known. */
  privacyHides(): boolean { return this.clientsHidden || this.queriesHidden; }
  /** pb-picture.js stale (line 56). */
  stale(): boolean { return this.fails.summary >= 2 || this.fails.queries >= 2; }

  /** Every child's device's state now (renderSlots, line 167): `now` is the phone's clock (ms). */
  states(m: PicModel, now: number): Record<string, DeviceStateName> {
    const out: Record<string, DeviceStateName> = {};
    m.kids.forEach((k) => { out[k.key] = stateOf(k, m, this.lastSeen, now, this.privacyHides()); });
    return out;
  }

  /** renderStats (line 364): null before the first summary. */
  numbers(): { total: number; blocked: number; share: number } | null {
    if (!this.summary) return null;
    const total = this.summary.total + this.delta.total, blocked = this.summary.blocked + this.delta.blocked;
    return { total, blocked, share: percent(blocked, total) };
  }

  /** pollSummary (line 559): /api/stats/summary and /api/dns/blocking (null when that one failed: it never breaks the picture). */
  summaryArrived(j: unknown, blocking: unknown, serverNow: number): void {
    const s = (j || {}) as { queries?: Record<string, number>; gravity?: Record<string, number>; clients?: Record<string, number> };
    const q = s.queries || {}, b = blocking && (blocking as { blocking?: unknown }).blocking;
    this.summary = { total: q.total || 0, blocked: q.blocked || 0, cached: q.cached || 0, forwarded: q.forwarded || 0, unique: q.unique_domains || 0,
      listSize: (s.gravity || {}).domains_being_blocked || 0, listAt: (s.gravity || {}).last_update || 0, clients: (s.clients || {}).active || 0 };
    this.summaryAt = serverNow || 0;         // queries after this moment are not in the summary yet: only those are added
    this.delta = { total: 0, blocked: 0 };
    this.blockingOff = b === 'disabled' || b === 'failure';
    this.fails.summary = 0;
  }
  summaryFailed(): void { this.fails.summary++; }

  /**
   * pollQueries (line 579), after feed.ingest: `evs` the new queries, `feedPrivacy` the feed's privacy flag. `serverNow` is the box's clock (s),
   * `now` the phone's (ms). Returns the events worth a packet (at most 20 s old by the box's clock: after a gap old events are listed, not
   * replayed), and whether a privacy setting was detected or went away.
   */
  queriesArrived(evs: FeedEvent[], feedPrivacy: boolean, ctx: { m: PicModel; domains: Record<string, string> | null; serverNow: number; now: number; t: Translate }):
    { fresh: LiveEvent[]; privacyChanged: boolean } {
    const { m, domains, serverNow, now, t } = ctx;
    const was = [this.queriesHidden, this.clientsHidden, this.domainsHidden].join();
    this.fails.queries = 0;
    this.queriesHidden = feedPrivacy;
    if (evs.length) {                                          // privacy is judged by the whole batch: one odd row never switches names off
      this.clientsHidden = evs.every((e) => e.hiddenClient);
      this.domainsHidden = evs.every((e) => e.hiddenDomain);
    }
    const { ipSlot, kidByIp } = slotMaps(buildSlots(m.kids));
    const fresh: LiveEvent[] = [];
    for (const e of evs) {
      const app = e.hiddenDomain ? null : appFor(e.domain, domains);
      const slot = e.hiddenClient ? 'rest' : (e.ip && has(ipSlot, e.ip) ? ipSlot[e.ip] : 'rest');        // slotFor (line 482)
      const ev: LiveEvent = { ...e, app, slot, child: slot !== 'rest' };
      const late = serverNow && ev.time ? Math.max(0, serverNow - ev.time) : 0;                         // serverAge (line 573): by the BOX's clock
      const ts = now - late * 1000;
      if (ev.ip && !ev.hiddenClient && (!has(this.lastSeen, ev.ip) || ts > this.lastSeen[ev.ip])) this.lastSeen[ev.ip] = ts;   // per device, on the event's own time
      if (!this.summaryAt || ev.time > this.summaryAt) { this.delta.total++; if (ev.kind === 'blocked') this.delta.blocked++; }   // the summary already holds the older ones
      this.minute.push({ at: ts, blocked: ev.kind === 'blocked' });
      const parts = labelParts(ev, kidByIp, m);
      if (ev.kind === 'blocked' || parts.app) pushRecent(this.recent, ev, parts, ev.kind === 'blocked' ? whoFor(ev, kidByIp, t) : '', ts, this.keep);
      if (late <= 20) fresh.push(ev);
    }
    const cut = now - 60000;
    if (this.minute.length > 500 || (this.minute.length && this.minute[0].at < cut)) this.minute = this.minute.filter((x) => x.at >= cut);
    return { fresh, privacyChanged: was !== [this.queriesHidden, this.clientsHidden, this.domainsHidden].join() };
  }
  queriesFailed(): void { this.fails.queries++; }

  /** The screen-reader minute (ariaSummary, line 473): what was checked and stopped in the last minute. */
  lastMinute(now: number): { checked: number; stopped: number } {
    const cut = now - 60000;
    this.minute = this.minute.filter((x) => x.at >= cut);
    return { checked: this.minute.length, stopped: this.minute.filter((x) => x.blocked).length };
  }
}

/** pb-picture.js whoFor (line 486): the child's device a query came from, by name; '' for anyone else. */
export function whoFor(ev: { ip?: string | null; hiddenClient: boolean }, kidByIp: Record<string, PicKid>, t: Translate): string {
  const k = ev.ip && !ev.hiddenClient && has(kidByIp, ev.ip) ? kidByIp[ev.ip] : null;
  return k ? kidName(k, t) : '';
}
