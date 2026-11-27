// Times, numbers and addresses in words: the page's fmtAgo (Sinko web/app.js line 419), the live picture's numbers (pb-picture.js fmt,
// fmtTile and the share, lines 61-65 and 375) and fmtAgoLong (line 700), and keeping an address left to right inside Arabic.
import { boxWallTime, durationParts, zoneInfo, type BoxInfo, type DurationUnit } from '../core/box';
import { formatCount } from '../core/controls';
import { fmtTile } from '../core/picture';
import { list, locale, t } from './index';

/**
 * app.js fmtAgo (line 419): "Last online 5 minutes ago", or "Not seen yet". `epoch` and `nowSec` are seconds on the BOX's clock (the page
 * reads serverNowSec()). Without Intl.RelativeTimeFormat (an engine that lacks it) the date and time are written out, as the page does.
 */
export function fmtAgo(epoch: number | null | undefined, nowSec: number): string {
  if (!epoch) return t('neverSeen');
  return t('lastSeen', { t: relTime(epoch, nowSec) || latinDigits(new Date(epoch * 1000).toLocaleString(locale())) });
}

/**
 * pb-picture.js fmtAgoLong (line 700): "5 minutes ago", "3 hours ago", "2 days ago", from seconds on the box's clock; '' without
 * Intl.RelativeTimeFormat.
 */
export function relTime(epoch: number, nowSec: number): string {
  const diff = Math.round((epoch - nowSec) / 60);
  const RTF = typeof Intl !== 'undefined' ? (Intl as { RelativeTimeFormat?: typeof Intl.RelativeTimeFormat }).RelativeTimeFormat : undefined;
  if (!RTF) return '';
  try {
    const rtf = new RTF(locale(), { numeric: 'auto' });
    if (diff > -60) return latinDigits(rtf.format(diff, 'minute'));
    if (diff > -1440) return latinDigits(rtf.format(Math.round(diff / 60), 'hour'));
    return latinDigits(rtf.format(Math.round(diff / 1440), 'day'));
  } catch { return ''; }
}

/**
 * pb-box.js agoText (line 857): "just now", "5 minutes ago", "3 hours ago", "2 days ago", from a number of seconds; always in numbers, never
 * "yesterday".
 */
export function agoText(sec: number): string {
  const s = Math.max(0, sec);
  if (s < 60) return t('boxJustNow');
  let n: number, unit: DurationUnit;
  if (s < 3600) { n = Math.floor(s / 60); unit = 'minute'; }
  else if (s < 2 * 86400) { n = Math.floor(s / 3600); unit = 'hour'; }
  else { n = Math.floor(s / 86400); unit = 'day'; }
  try { return latinDigits(new Intl.RelativeTimeFormat(locale(), { numeric: 'always' }).format(-n, unit)); } catch { return n + ' ' + unit.charAt(0); }
}

/** pb-box.js unitText (line 867): "3 days", "1 hour". */
function unitText(n: number, unit: DurationUnit): string {
  try { return latinDigits(new Intl.NumberFormat(locale(), { style: 'unit', unit, unitDisplay: 'long' }).format(n)); } catch { return n + ' ' + unit; }
}
/** pb-box.js durationText (line 871): "3 days, 4 hours", the two biggest units. */
export function durationText(sec: number): string {
  const parts = durationParts(sec).map((p) => unitText(p[0], p[1]));
  try { return new Intl.ListFormat(locale(), { style: 'narrow', type: 'unit' }).format(parts); } catch { return parts.join(' '); }
}

/** pb-picture.js fmt (line 61): a whole number in the reader's way of writing it, with Latin digits. */
export function fmtNum(n: number): string { return latinDigits(formatCount(n, locale())); }
/** pb-picture.js fmtTile (line 62): a number on a narrow tile (123456 becomes 123K). */
export function fmtTileNum(n: number): string { return latinDigits(fmtTile(n, locale())); }
/** The share tile (renderStats, line 375): shown exactly, one decimal below 10 %. */
export function fmtShare(n: number): string { return latinDigits(n.toLocaleString(locale())) + '%'; }

/**
 * An address (192.168.1.50, A4:83:E7:12:34:56) or a number inside a sentence, isolated left to right: in Arabic, the colons of a MAC
 * address and the dots of an IP address would otherwise let its parts change places.
 */
export function ltr(s: string): string {
  return s ? '\u2066' + s + '\u2069' : s;
}

/**
 * A name from the network (a device's host name or maker: "Apple, Inc.") isolated in the direction of its own first letter, so its
 * punctuation stays where it belongs inside a line of the other direction. A name can be Arabic too.
 */
export function isolate(s: string): string {
  return s ? '\u2068' + s + '\u2069' : s;
}

/** A time of day, with seconds (for "checked at"). */
export function clockTime(ms: number): string {
  return latinDigits(new Date(ms).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit', second: '2-digit' }));
}

/**
 * Latin digits, as the page writes numbers in Arabic too (locale(): ar-BH-u-nu-latn). Hermes does not honour the -u-nu-latn of a locale and
 * writes Arabic-Indic digits (٣:٢٨), so whatever toLocale…String returns goes through this.
 */
export function latinDigits(s: string): string {
  return s.replace(/[\u0660-\u0669\u06F0-\u06F9]/g, (d) => String((d.charCodeAt(0) & 0xf)))
    .replace(/\u066B/g, '.').replace(/\u066C/g, ',');
}

/** app.js fmtTime (line 411): a time of day, from seconds since 1970 (the page passes a Date). */
export function fmtTime(epochSec: number): string {
  return latinDigits(new Date(epochSec * 1000).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' }));
}

/** app.js fmtHHMM (line 412): "21:00" as a time of day in the reader's way of writing it. */
export function fmtHHMM(hhmm: string): string {
  const d = new Date();
  d.setHours(+hhmm.slice(0, 2), +hhmm.slice(3), 0, 0);
  return latinDigits(d.toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' }));
}

/** app.js listText (line 1265): "A, B and C" in the current language. */
export function listText(items: string[]): string {
  try { return new Intl.ListFormat(locale(), { style: 'long', type: 'conjunction' }).format(items); } catch { return items.join(', '); }
}

/**
 * The names of the days, Sunday (0) first as Sinko numbers them, from Intl in the current language: `short` for a chip, else the whole
 * name. Without Intl's weekday names, the page's own (days, daysLong).
 */
export function weekdayNames(short: boolean): string[] {
  try {
    const f = new Intl.DateTimeFormat(locale(), { weekday: short ? 'short' : 'long', timeZone: 'UTC' });
    const names = [0, 1, 2, 3, 4, 5, 6].map((d) => latinDigits(f.format(new Date(Date.UTC(2024, 0, 7 + d)))));     // 7 January 2024 was a Sunday
    if (names.every((n) => n && !/\d/.test(n)) && new Set(names).size === 7) return names;
  } catch { /* below */ }
  return list(short ? 'days' : 'daysLong');
}

/**
 * What the bedtime screen says next to its pickers when the box keeps another time than this phone (bedtime follows the box's wall clock,
 * bin/sinko in_schedule), with the time on the box now; '' when it keeps the same, or nobody knows. `phoneOffsetMin` is minutes east of UTC.
 */
export function zoneNote(info: BoxInfo | null, phoneOffsetMin: number, nowSec: number, loc: string): string {
  const z = zoneInfo(info, phoneOffsetMin);
  const now = latinDigits(boxWallTime(info, nowSec, loc));
  // A time of day keeps the direction of its own words (Arabic writes "03:28 م": forced left to right, the م would come first).
  if (z.kind === 'utc') return phoneOffsetMin !== 0 && now ? t('bedBoxUtc', { t: isolate(now) }) : '';
  if (z.kind === 'zone' && z.differs === true && now) return t('bedBoxClock', { z: ltr(z.label), t: isolate(now) });
  return '';
}
