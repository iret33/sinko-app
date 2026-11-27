// What the widgets show (src/widgets): the status line (Internet on, Internet off, Bedtime until 06:00, Free time until 18:30), how many
// lookups the box stopped today, the box's name, and when that was true. Never a child's or a device's name: a widget can be on the Lock
// Screen. The words are put together here, in the app's language, because a widget's code runs in a runtime of its own, with no strings,
// no network and no clock but its entry's date.
//
// A timer ends, and bedtime starts and ends, without the app: so the props also say what the box will switch to next (`next`, played the
// way the box's scheduler plays it, bin/sinko Controller.tick and in_schedule), and on iOS the timeline has an entry at each of those
// moments. Half an hour after the props were true the widget says "as of <time>".
import type { Schedule, SinkoState } from '../core';
import { dir, locale, t } from '../i18n';
import { fmtHHMM, fmtNum, fmtTime, latinDigits } from '../i18n/format';

export type WidgetStatus = 'none' | 'on' | 'off' | 'bedtime' | 'free' | 'block';

/** The medium widget's one button: what it says, and the link it opens the app with (app/+native-intent.tsx). */
export interface WidgetButton { label: string; url: string }

/** A change the box will make by itself: from phone time `at` (ms) on, the widget says `line` and offers `button`. */
export interface WidgetStep { at: number; status: WidgetStatus; line: string; button: WidgetButton }

export interface WidgetProps {
  status: WidgetStatus;
  /** Phone time (ms) the status ends by itself (a timer, bedtime), 0 when it does not. */
  until: number;
  /** Lookups the box stopped since midnight, -1 when not known. */
  stoppedToday: number;
  boxName: string;
  /** Phone time (ms) this was true (the load it came from); 0 before the app has loaded a box. */
  at: number;
  line: string;
  button: WidgetButton;
  stoppedLabel: string;
  stoppedText: string;
  /** "as of 14:05", for the same day; "as of 23 Oct", for a later one. */
  asOfTime: string;
  asOfDay: string;
  next: WidgetStep[];
  rtl: boolean;
}

/** After this long the widget says "as of <time>". */
export const STALE_MS = 30 * 60000;
/** How far ahead the box's own changes are played. */
const AHEAD_MS = 24 * 3600000;

/** The links the widgets and the alerts open the app with. */
export const LINK = {
  home: 'sinko://home',
  off: 'sinko://internet/off',
  on: 'sinko://internet/on',
  addDevice: 'sinko://add-device',
  box: 'sinko://box',
};

/** What the box is doing now, as far as the widget is concerned: the model's parts it reads. */
interface Now { timer: SinkoState['timer']; scheduleActive: boolean; offline: boolean }

export interface SnapshotInput {
  state: SinkoState;
  offline: boolean;
  /** How many children's devices there are: none, and the hero offers Add device instead of Turn internet off. */
  kids: number;
  boxName: string;
  stoppedToday: number;
  /** Now on the box's clock (s) and on the phone's (ms): timers are kept on the box's clock. */
  boxNowSec: number;
  phoneNowMs: number;
  /** The box's wall clock, minutes east of UTC (box.json's utcOffset); null when not known: the phone's is used. */
  wallOffsetMin: number | null;
}

/** The status, its line and its button, the way the hero has them (app.js renderHero and heroAction, line 1186 and 822). */
function describe(n: Now, schedule: Schedule, kids: number): { status: WidgetStatus; line: string; button: WidgetButton } {
  const tm = n.timer;
  if (tm) {
    const status = tm.mode === 'free' ? 'free' : 'block';
    return { status, line: t(status === 'free' ? 'widgetFree' : 'widgetBreak', { t: fmtTime(tm.until) }),
      button: { label: t('widgetOpen'), url: LINK.home } };
  }
  if (n.offline) {
    const bedtime = n.scheduleActive;
    return { status: bedtime ? 'bedtime' : 'off', line: bedtime ? t('widgetBedtime', { t: fmtHHMM(schedule.end) }) : t('widgetOff'),
      button: { label: t('turnOn'), url: LINK.on } };
  }
  if (!kids) return { status: 'on', line: t('widgetOn'), button: { label: t('addDevice'), url: LINK.addDevice } };
  return { status: 'on', line: t('widgetOn'), button: { label: t('turnOff'), url: LINK.off } };
}

/**
 * bin/sinko in_schedule (line 1294): the box's wall clock `wallSec` (seconds, read as UTC) is inside the bedtime window. Days are numbered
 * Sunday 0, and a window that crosses midnight belongs to the day it starts on.
 */
export function inSchedule(sched: Schedule, wallSec: number): boolean {
  if (!sched.enabled || !sched.days.length) return false;
  const start = +sched.start.slice(0, 2) * 60 + +sched.start.slice(3), end = +sched.end.slice(0, 2) * 60 + +sched.end.slice(3);
  if (start === end) return false;
  const d = new Date(wallSec * 1000);
  const minute = d.getUTCHours() * 60 + d.getUTCMinutes(), today = d.getUTCDay(), yesterday = (today + 6) % 7;
  if (start < end) return sched.days.indexOf(today) >= 0 && start <= minute && minute < end;
  if (minute >= start) return sched.days.indexOf(today) >= 0;
  return minute < end && sched.days.indexOf(yesterday) >= 0;
}

/**
 * What the box will switch by itself in the next 24 hours, each with what the widget then says: bedtime starting and ending (at the minute
 * the window changes, on the box's wall clock) and the timer ending, played as bin/sinko Controller.tick (line 2704) plays them. Bedtime
 * that starts during Free time ends it; during an Offline break, the break goes on and the internet stays off after it; bedtime ending
 * during a timer leaves the timer running. When the timer ends, the rules from before it come back, with the internet off inside bedtime.
 */
export function boxSteps(input: SnapshotInput): WidgetStep[] {
  const { state, boxNowSec, phoneNowMs } = input;
  const offsetSec = boxNowSec - phoneNowMs / 1000;           // box clock minus phone clock
  const wallOff = (input.wallOffsetMin === null ? -new Date(phoneNowMs).getTimezoneOffset() : input.wallOffsetMin) * 60;
  const phoneMs = (boxSec: number) => Math.round((boxSec - offsetSec) * 1000);
  const n: Now = { timer: state.timer ? { ...state.timer, snapshot: { ...state.timer.snapshot } } : null, scheduleActive: state.scheduleActive,
    offline: input.offline };
  const steps: WidgetStep[] = [];
  let shown = describe(n, state.schedule, input.kids);
  const push = (boxSec: number) => {
    const d = describe(n, state.schedule, input.kids);
    if (d.line === shown.line && d.button.url === shown.button.url) return;        // nothing the widget shows changes
    shown = d;
    steps.push({ at: phoneMs(boxSec), ...d });
  };
  let inBed = state.scheduleActive;
  // When the timer ends by `boxSec`, it ends (the rules from before it, the internet off inside bedtime). A timer that is over already is
  // the box's to end, and its scheduler may be silent: the widget goes on saying what the box says.
  const timerBy = (boxSec: number) => {
    const tm = n.timer;
    if (!tm || tm.until <= boxNowSec || tm.until > boxSec) return;
    n.offline = tm.snapshot.offline || inBed;
    n.timer = null;
    push(tm.until);
  };
  const end = boxNowSec + AHEAD_MS / 1000;
  for (let minute = Math.floor(boxNowSec / 60) + 1; minute * 60 <= end; minute++) {
    const at = minute * 60;
    timerBy(at - 1);                         // over before this minute's pass, which looks at the window first, then at the timer
    const w = inSchedule(state.schedule, at + wallOff);
    if (w !== inBed) {
      inBed = w;
      if (w) {
        if (n.timer && n.timer.mode === 'free') { n.timer = null; n.offline = true; }
        else if (n.timer) n.timer.snapshot.offline = true;
        else n.offline = true;
      } else if (n.timer) n.timer.snapshot.offline = false;
      else n.offline = false;
      n.scheduleActive = w;
      push(at);
    }
    timerBy(at);
  }
  timerBy(end);
  return steps;
}

/** /api/history (144 slots of 10 minutes): the lookups stopped from `sinceSec` (the box's clock) on; -1 when the answer is not one. */
export function stoppedSince(history: unknown, sinceSec: number): number {
  const h = history as { history?: unknown } | null | undefined;
  if (!h || !(h.history instanceof Array)) return -1;
  let n = 0;
  (h.history as { timestamp?: unknown; blocked?: unknown }[]).forEach((s) => {
    if (s && typeof s.timestamp === 'number' && s.timestamp >= sinceSec && typeof s.blocked === 'number' && s.blocked > 0) n += s.blocked;
  });
  return n;
}

/** The phone's midnight today, on the box's clock (s). */
export function midnightOnBox(boxNowSec: number, phoneNowMs: number): number {
  const d = new Date(phoneNowMs);
  d.setHours(0, 0, 0, 0);
  return d.getTime() / 1000 + (boxNowSec - phoneNowMs / 1000);
}

function dayText(ms: number): string {
  try { return latinDigits(new Date(ms).toLocaleDateString(locale(), { day: 'numeric', month: 'short' })); } catch { return ''; }
}

/** The props of both widgets for one load of the box. */
export function widgetProps(input: SnapshotInput): WidgetProps {
  const st = input.state;
  const now: Now = { timer: st.timer, scheduleActive: st.scheduleActive, offline: input.offline };
  const d = describe(now, st.schedule, input.kids);
  const next = boxSteps(input);
  const at = input.phoneNowMs;
  const known = input.stoppedToday >= 0;
  const ends = d.status === 'free' || d.status === 'block' || d.status === 'bedtime' ? next.filter((s) => s.status !== d.status)[0] : undefined;
  return {
    status: d.status, until: ends ? ends.at : 0,
    stoppedToday: input.stoppedToday, boxName: input.boxName, at, line: d.line, button: d.button,
    stoppedLabel: t('widgetStopped'), stoppedText: known ? fmtNum(input.stoppedToday) : '–',
    asOfTime: t('widgetAsOf', { t: fmtTime(at / 1000) }), asOfDay: t('widgetAsOf', { t: dayText(at) }),
    next, rtl: dir() === 'rtl',
  };
}

/** The widgets with no box to show (none chosen yet). */
export function noBoxProps(): WidgetProps {
  return {
    status: 'none', until: 0, stoppedToday: -1, boxName: t('appName'), at: 0, line: t('widgetNone'),
    button: { label: t('widgetOpen'), url: LINK.home }, stoppedLabel: t('widgetStopped'), stoppedText: '–', asOfTime: '', asOfDay: '',
    next: [], rtl: dir() === 'rtl',
  };
}

/**
 * The moments a widget must be drawn again without the app (an iOS timeline): now, when it turns "as of", at each change the box makes by
 * itself, and at midnight (today's count is yesterday's then). Phone time (ms), in order, from now on.
 */
export function timelineDates(p: WidgetProps, nowMs: number): number[] {
  const out = [nowMs];
  if (p.at) out.push(p.at + STALE_MS);
  p.next.forEach((s) => out.push(s.at));
  if (p.at) { const m = new Date(p.at); m.setHours(24, 0, 0, 0); out.push(m.getTime()); }
  return out.filter((d, i, a) => d >= nowMs && a.indexOf(d) === i).sort((a, b) => a - b);
}

/**
 * What a widget says at phone time `nowMs`: the line and button of the last change that has happened, and whether to say "as of". The
 * widget's own code does the same (src/widgets/layouts.*.tsx, which cannot import this); the tests hold the two together.
 */
export function widgetAt(p: WidgetProps, nowMs: number): { line: string; button: WidgetButton; asOf: string; stopped: string } {
  let line = p.line, button = p.button;
  p.next.forEach((s) => { if (s.at <= nowMs) { line = s.line; button = s.button; } });
  const sameDay = !!p.at && new Date(nowMs).toDateString() === new Date(p.at).toDateString();
  const asOf = p.at && nowMs - p.at > STALE_MS ? (sameDay ? p.asOfTime : p.asOfDay) : '';
  return { line, button, asOf, stopped: sameDay ? p.stoppedText : '–' };
}
