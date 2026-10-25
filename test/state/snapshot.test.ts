// The widgets' props (src/state/snapshot.ts): the status line and button the hero has, the changes the box makes by itself in the next day
// (played as bin/sinko Controller.tick plays them), "as of", the timeline's dates, today's stopped count; and the widgets' own code
// (src/widgets/layouts.ios.tsx and layouts.android.tsx, which runs in a runtime of its own) run here on a fake runtime, saying what
// widgetAt says at every moment.
import assert from 'node:assert/strict';

import { defaultState, type SinkoState, type Timer } from '../../src/core';
import { setLang, t } from '../../src/i18n';
import { fmtHHMM, fmtTime } from '../../src/i18n/format';
import {
  LINK, STALE_MS, boxSteps, inSchedule, midnightOnBox, noBoxProps, stoppedSince, timelineDates, widgetAt, widgetProps, type SnapshotInput,
  type WidgetProps,
} from '../../src/state/snapshot';
import * as androidLayouts from '../../src/widgets/layouts.android';
import * as iosLayouts from '../../src/widgets/layouts.ios';

jest.mock('expo-widgets', () => ({ createWidget: (name: string, layout: string, initial: unknown) => ({ name, layout, initial }) }));
jest.mock('@expo/ui/swift-ui', () => ({}));
jest.mock('@expo/ui/swift-ui/modifiers', () => ({}));
jest.mock('@expo/ui/jetpack-compose', () => ({}));
jest.mock('@expo/ui/jetpack-compose/modifiers', () => ({}));

const H = 3600;
/** 24 October 2026 (a Saturday) at `hh:mm` on the box's wall clock, which is UTC+3: seconds since 1970. */
const wall = (hh: number, mm = 0, day = 24) => Date.UTC(2026, 9, day, hh, mm) / 1000 - 3 * H;
const BEDTIME = { enabled: true, start: '21:00', end: '06:00', days: [0, 1, 2, 3, 4, 5, 6] };

function input(over: Partial<SnapshotInput> & { st?: Partial<SinkoState> } = {}): SnapshotInput {
  const state = { ...defaultState(), schedule: BEDTIME, ...over.st };
  const boxNowSec = over.boxNowSec ?? wall(17);
  return { state, offline: false, kids: 2, boxName: 'sinko', stoppedToday: 1234, boxNowSec, phoneNowMs: boxNowSec * 1000, wallOffsetMin: 180,
    ...over };
}
const timer = (mode: Timer['mode'], until: number, offline = false): Timer => ({ mode, until, snapshot: { services: {}, offline } });
const ms = (sec: number) => sec * 1000;

beforeAll(() => setLang('en'));

test('bin/sinko in_schedule, with Sinko\'s own cases (tests/test_core.py): the day a window starts owns it', () => {
  const sameDay = { enabled: true, start: '14:00', end: '17:00', days: [0] };
  const at = (y: number, mo: number, d: number, h: number, mi = 0) => Date.UTC(y, mo - 1, d, h, mi) / 1000;     // read as the wall clock
  assert.equal(inSchedule(sameDay, at(2026, 9, 20, 15)), true);            // Sunday
  assert.equal(inSchedule(sameDay, at(2026, 9, 21, 15)), false);           // Monday
  assert.equal(inSchedule(sameDay, at(2026, 9, 20, 17)), false);
  const overnight = { enabled: true, start: '22:00', end: '05:00', days: [6] };
  assert.equal(inSchedule(overnight, at(2026, 9, 19, 23)), true);          // Saturday 23:00
  assert.equal(inSchedule(overnight, at(2026, 9, 20, 4, 59)), true);       // Sunday 04:59
  assert.equal(inSchedule(overnight, at(2026, 9, 20, 23)), false);         // Sunday 23:00
  assert.equal(inSchedule({ ...overnight, enabled: false }, at(2026, 9, 19, 23)), false);
  assert.equal(inSchedule({ ...overnight, end: '22:00' }, at(2026, 9, 19, 22, 30)), false, 'the same start and end is no window');
});

test('the status, its line and its button, as the hero has them', () => {
  let p = widgetProps(input());
  assert.deepEqual([p.status, p.line, p.button], ['on', 'Internet on', { label: t('turnOff'), url: LINK.off }]);
  assert.equal(p.until, 0);
  assert.equal(p.boxName, 'sinko');
  assert.equal(p.stoppedText, '1,234');

  p = widgetProps(input({ kids: 0 }));
  assert.deepEqual(p.button, { label: t('addDevice'), url: LINK.addDevice }, 'no child\'s device yet: the hero offers Add device');

  p = widgetProps(input({ offline: true }));
  assert.deepEqual([p.status, p.line, p.button.url], ['off', 'Internet off', LINK.on]);
  assert.equal(p.button.label, t('turnOn'));

  p = widgetProps(input({ offline: true, st: { scheduleActive: true }, boxNowSec: wall(23) }));
  assert.deepEqual([p.status, p.line, p.button.url], ['bedtime', 'Bedtime until ' + fmtHHMM('06:00'), LINK.on]);
  assert.equal(p.until, ms(wall(6, 0, 25)), 'it ends at 06:00 on the box\'s clock');

  p = widgetProps(input({ st: { timer: timer('free', wall(20)) } }));
  assert.deepEqual([p.status, p.line, p.button], ['free', 'Free time until ' + fmtTime(wall(20)), { label: t('widgetOpen'), url: LINK.home }]);
  assert.equal(p.until, ms(wall(20)));

  p = widgetProps(input({ offline: true, st: { timer: timer('block', wall(18)) } }));
  assert.deepEqual([p.status, p.line, p.button.url], ['block', 'Offline break until ' + fmtTime(wall(18)), LINK.home]);
  assert.equal(p.stoppedText, '1,234');
  assert.equal(widgetProps(input({ stoppedToday: -1 })).stoppedText, '–', 'not known');
});

test('what the box will switch by itself: bedtime starting and ending, a timer ending, each once, at the phone\'s time', () => {
  const lines = (steps: ReturnType<typeof boxSteps>) => steps.map((s) => [s.at, s.status, s.line]);
  const bed = 'Bedtime until ' + fmtHHMM('06:00');
  assert.deepEqual(lines(boxSteps(input())), [[ms(wall(21)), 'bedtime', bed], [ms(wall(6, 0, 25)), 'on', 'Internet on']]);

  // Free time to 20:00: the rules from before it (internet on), then bedtime.
  assert.deepEqual(lines(boxSteps(input({ st: { timer: timer('free', wall(20)) } }))),
    [[ms(wall(20)), 'on', 'Internet on'], [ms(wall(21)), 'bedtime', bed], [ms(wall(6, 0, 25)), 'on', 'Internet on']]);
  // Free time to 22:00: bedtime at 21:00 ends it early (Controller.tick: "free-time timer ended early").
  assert.deepEqual(lines(boxSteps(input({ st: { timer: timer('free', wall(22)) } }))),
    [[ms(wall(21)), 'bedtime', bed], [ms(wall(6, 0, 25)), 'on', 'Internet on']]);
  // An Offline break to 22:00 goes on through 21:00 (nothing the widget shows changes), then bedtime keeps the internet off.
  assert.deepEqual(lines(boxSteps(input({ offline: true, st: { timer: timer('block', wall(22)) } }))),
    [[ms(wall(22)), 'bedtime', bed], [ms(wall(6, 0, 25)), 'on', 'Internet on']]);
  // A break that started inside bedtime and outlasts it: bedtime's end leaves it running, and after it the internet is on.
  assert.deepEqual(lines(boxSteps(input({ boxNowSec: wall(5), offline: true, st: { scheduleActive: true, timer: timer('block', wall(7), true) } }))),
    [[ms(wall(7)), 'on', 'Internet on'], [ms(wall(21)), 'bedtime', bed]]);
  // Internet off by hand, no bedtime: it stays off.
  assert.deepEqual(boxSteps(input({ offline: true, st: { schedule: { ...BEDTIME, enabled: false } } })), []);
});

test('a timer that is over already is the box\'s to end, and the box\'s clock is not the phone\'s', () => {
  const over = boxSteps(input({ st: { timer: timer('free', wall(16)), schedule: { ...BEDTIME, enabled: false } } }));
  assert.deepEqual(over, [], 'the scheduler may be silent: the widget goes on saying what the box says');
  // The box is 10 minutes ahead of the phone: its 20:00 is the phone's 19:50.
  const ahead = input({ st: { timer: timer('free', wall(20)), schedule: { ...BEDTIME, enabled: false } } });
  ahead.phoneNowMs -= 600000;
  assert.deepEqual(boxSteps(ahead).map((s) => s.at), [ms(wall(20)) - 600000]);
  assert.equal(widgetProps(ahead).until, ms(wall(20)) - 600000);
});

test('what a widget says at a moment: the box\'s changes once they happened, "as of" after half an hour, today\'s count only today', () => {
  const p = widgetProps(input({ st: { timer: timer('free', wall(20)) } }));
  const now = p.at;
  assert.deepEqual(widgetAt(p, now), { line: p.line, button: p.button, asOf: '', stopped: '1,234' });
  assert.equal(widgetAt(p, now + STALE_MS).asOf, '', 'half an hour exactly: still fresh');
  assert.equal(widgetAt(p, now + STALE_MS + 1).asOf, 'as of ' + fmtTime(now / 1000));
  const after = widgetAt(p, ms(wall(20)));
  assert.deepEqual([after.line, after.button.url], ['Internet on', LINK.off]);
  const tomorrow = widgetAt(p, ms(wall(12, 0, 25)));
  assert.match(tomorrow.asOf, /^as of 24 Oct$/);
  assert.equal(tomorrow.stopped, '–', 'yesterday\'s count is not today\'s');
  assert.deepEqual(widgetAt(noBoxProps(), now), { line: t('widgetNone'), button: { label: t('widgetOpen'), url: LINK.home }, asOf: '', stopped: '–' });
});

test('the timeline: now, when it turns "as of", each change of the box, midnight; in order, once each, never in the past', () => {
  const p = widgetProps(input({ st: { timer: timer('free', wall(20)) } }));
  const midnight = new Date(p.at); midnight.setHours(24, 0, 0, 0);
  const dates = timelineDates(p, p.at);
  assert.deepEqual(dates, [p.at, p.at + STALE_MS, ms(wall(20)), ms(wall(21)), midnight.getTime(), ms(wall(6, 0, 25))].sort((a, b) => a - b));
  assert.deepEqual(timelineDates(p, ms(wall(20, 30))), [ms(wall(20, 30)), ms(wall(21)), midnight.getTime(), ms(wall(6, 0, 25))].sort((a, b) => a - b));
  assert.deepEqual(timelineDates(noBoxProps(), 5), [5]);
});

test('today\'s stopped lookups from /api/history: the slots from the phone\'s midnight on', () => {
  const since = wall(0);
  const history = { history: [{ timestamp: since - 600, total: 50, blocked: 40 }, { timestamp: since, total: 9, blocked: 3 },
    { timestamp: since + 600, total: 20, blocked: 7 }, { timestamp: since + 1200, blocked: 'x' }, null] };
  assert.equal(stoppedSince(history, since), 10);
  assert.equal(stoppedSince({}, since), -1);
  assert.equal(stoppedSince(null, since), -1);
  const phone = Date.UTC(2026, 9, 24, 12, 34);
  const midnight = new Date(phone); midnight.setHours(0, 0, 0, 0);
  assert.equal(midnightOnBox(phone / 1000 + 90, phone), midnight.getTime() / 1000 + 90, 'on the box\'s clock, 90 s ahead');
});

// ------------------------------------------------------------------ the widgets' own code, on a fake runtime

interface Node { type: string; props: Record<string, unknown> }
/** Runs a widget's layout string as the widget runtime does: components are their names, modifiers record themselves. */
function render(layout: string, props: object, env: object): Node {
  const element = (type: string, p: Record<string, unknown>) => ({ type, props: p });
  const scope = new Proxy({}, {
    has: (_, k) => typeof k === 'string' && !(k in globalThis),
    get: (_, k) => {
      if (typeof k !== 'string') return undefined;
      if (/^_?jsx(s|DEV)?$/.test(k)) return element;
      if (k === '_jsxFileName') return 'widget';
      if (k === 'shapes') return { capsule: () => ({ shape: 'capsule' }) };
      if (/^[A-Z]/.test(k)) return k;
      return (...args: unknown[]) => ({ modifier: k, args });
    },
  });
  const fn = new Function('scope', 'with (scope) { return (' + layout + '); }')(scope) as (p: object, e: object) => Node;
  return fn(props, env);
}
/** Every text in a tree, and every link: Link's destination, widgetURL's, a Button's target. */
function read(n: unknown, out: { texts: string[]; links: string[] } = { texts: [], links: [] }) {
  if (n === null || n === undefined || n === false) return out;
  if (typeof n === 'string' || typeof n === 'number') { out.texts.push(String(n)); return out; }
  if (Array.isArray(n)) { n.forEach((c) => read(c, out)); return out; }
  const node = n as Node;
  if (node.type === 'Link') out.links.push(node.props.destination as string);
  if (node.props.target) out.links.push(node.props.target as string);
  ((node.props.modifiers as { modifier?: string; args?: unknown[] }[]) || []).forEach((m) => {
    if (m && m.modifier === 'widgetURL') out.links.push(m.args![0] as string);
  });
  read(node.props.children, out);
  return out;
}

// createWidget is the mock above: each widget is { name, layout, initial }.
type Registered = { statusWidget: { layout: string }; controlWidget: { layout: string } };
const layouts = { ios: iosLayouts as unknown as Registered, android: androidLayouts as unknown as Registered };

test('the widgets\' code is a string with no reference to the module around it, and says what widgetAt says at every moment', () => {
  for (const os of ['ios', 'android'] as const) {
    const L = layouts[os];
    assert.equal(typeof L.statusWidget.layout, 'string', os);
    for (const base of [widgetProps(input({ st: { timer: timer('free', wall(20)) } })), widgetProps(input({ offline: true })), noBoxProps()]) {
      for (const at of [base.at || ms(wall(17)), (base.at || 0) + STALE_MS + 60000, ms(wall(20, 5)), ms(wall(12, 0, 25))]) {
        const expect = widgetAt(base, at);
        const realNow = Date.now;
        Date.now = () => at;                               // Android's widget draws by the phone's clock; iOS's by its entry's date
        try {
          for (const kind of ['status', 'control'] as const) {
            const env = os === 'ios' ? { date: new Date(at), widgetFamily: kind === 'status' ? 'systemSmall' : 'systemMedium', colorScheme: 'light' }
              : { colorScheme: 'dark' };
            const r = read(render(L[kind === 'status' ? 'statusWidget' : 'controlWidget'].layout, { ...base, kind }, env));
            const all = r.texts.join(' | ');
            assert.ok(all.includes(expect.line), os + ' ' + kind + ': ' + expect.line + ' in ' + all);
            if (expect.asOf) assert.ok(all.includes(expect.asOf), os + ' ' + kind + ': ' + expect.asOf);
            else assert.ok(!/as of/.test(all), os + ' ' + kind + ': no "as of" in ' + all);
            assert.ok(r.links.includes(LINK.home), os + ' ' + kind + ': the widget opens Home');
            if (kind === 'control') {
              assert.ok(all.includes(expect.button.label), os + ': the button says ' + expect.button.label);
              assert.ok(r.links.includes(expect.button.url), os + ': the button opens ' + expect.button.url);
              assert.ok(all.includes(expect.stopped), os + ': stopped today ' + expect.stopped);
            }
            assert.ok(!all.includes('undefined'), os + ' ' + kind + ': ' + all);
          }
          if (os === 'ios') {
            for (const family of ['accessoryRectangular', 'accessoryInline']) {
              const all = read(render(L.statusWidget.layout, { ...base, kind: 'status' }, { date: new Date(at), widgetFamily: family })).texts.join(' ');
              assert.ok(all.includes(expect.line), family + ': ' + all);
            }
          }
        } finally {
          Date.now = realNow;
        }
      }
    }
  }
});

test('nothing on a widget names a child or a device: only the status, the count, the box\'s name and the time', () => {
  const p: WidgetProps = widgetProps(input());
  const words = JSON.stringify(p);
  assert.ok(!/kids|client|device|hwaddr|\d+\.\d+\.\d+\.\d+/i.test(words.replace(/sinko:\/\/add-device/g, '')), words);
});
