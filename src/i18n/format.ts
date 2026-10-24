// Times and addresses in words: the page's fmtAgo (Sinko web/app.js line 399), and keeping an address left to right inside Arabic.
import { boxWallTime, zoneInfo, type BoxInfo } from '../core/box';
import { list, locale, t } from './index';

/**
 * app.js fmtAgo (line 399): "Last online 5 minutes ago", or "Not seen yet". `epoch` and `nowSec` are seconds on the BOX's clock (the page
 * reads serverNowSec()). Without Intl.RelativeTimeFormat (an engine that lacks it) the date and time are written out, as the page does.
 */
export function fmtAgo(epoch: number | null | undefined, nowSec: number): string {
  if (!epoch) return t('neverSeen');
  const diff = Math.round((epoch - nowSec) / 60);
  const RTF = typeof Intl !== 'undefined' ? (Intl as { RelativeTimeFormat?: typeof Intl.RelativeTimeFormat }).RelativeTimeFormat : undefined;
  const rtf = RTF ? new RTF(locale(), { numeric: 'auto' }) : null;
  let txt: string;
  if (!rtf) txt = latinDigits(new Date(epoch * 1000).toLocaleString(locale()));
  else if (diff > -60) txt = latinDigits(rtf.format(diff, 'minute'));
  else if (diff > -1440) txt = latinDigits(rtf.format(Math.round(diff / 60), 'hour'));
  else txt = latinDigits(rtf.format(Math.round(diff / 1440), 'day'));
  return t('lastSeen', { t: txt });
}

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

/** app.js fmtTime (line 391): a time of day, from seconds since 1970 (the page passes a Date). */
export function fmtTime(epochSec: number): string {
  return latinDigits(new Date(epochSec * 1000).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' }));
}

/** app.js fmtHHMM (line 392): "21:00" as a time of day in the reader's way of writing it. */
export function fmtHHMM(hhmm: string): string {
  const d = new Date();
  d.setHours(+hhmm.slice(0, 2), +hhmm.slice(3), 0, 0);
  return latinDigits(d.toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' }));
}

/** app.js listText (line 1216): "A, B and C" in the current language. */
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
  if (z.kind === 'utc') return phoneOffsetMin !== 0 && now ? t('bedBoxUtc', { t: ltr(now) }) : '';
  if (z.kind === 'zone' && z.differs === true && now) return t('bedBoxClock', { z: ltr(z.label), t: ltr(now) });
  return '';
}
