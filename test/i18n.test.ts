// The strings: the ones copied from Sinko's page, the app's own (src/i18n/en.ts and ar.ts), and t(). The first test is Sinko
// tests/box.test.js "both languages have exactly the same strings, with the same placeholders", run on every string the app has.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { ar, appAr } from '../src/i18n/ar';
import { appEn, en } from '../src/i18n/en';
import strings from '../src/i18n/sinko-strings.json';
import { getLang, guessLang, list, setLang, t } from '../src/i18n';
import { fmtAgo, fmtHHMM, isolate, latinDigits, listText, ltr, weekdayNames, zoneNote } from '../src/i18n/format';
import { EXPLAIN_TEXT, STATE_TEXT, parseBoxInfo } from '../src/core';
import { PROBLEM_TEXT } from '../src/state/auth';

const S = strings as unknown as { en: Record<string, unknown>; ar: Record<string, unknown> };
const ROOT = join(__dirname, '..');

test('both languages have exactly the same strings, with the same placeholders: the page\'s, and the app\'s', () => {
  const ph = (s: unknown) => (typeof s === 'string' ? s.match(/\{\w+\}/g) || [] : []).sort().join();
  for (const [a, b] of [[S.en, S.ar], [en, ar]] as const) {
    assert.deepEqual(Object.keys(a).sort(), Object.keys(b).sort());
    for (const k of Object.keys(a)) assert.equal(ph(a[k]), ph(b[k]), k);
  }
});

test('the app\'s own words never replace the page\'s: a word that means the same is the page\'s, under its own name', () => {
  const clash = Object.keys(appEn).filter((k) => k in S.en);
  assert.deepEqual(clash, []);
  assert.deepEqual(Object.keys(appAr).sort(), Object.keys(appEn).sort());
  for (const k of Object.keys(S.en)) assert.equal(en[k], S.en[k], k);
});

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? sources(p) : /\.tsx?$/.test(n) ? [p] : [];
  });
}

test('every word the app asks for is there in English and Arabic', () => {
  const asked = new Set<string>([...Object.values(PROBLEM_TEXT), ...Object.values(STATE_TEXT), ...Object.values(EXPLAIN_TEXT)]);
  for (const file of [...sources(join(ROOT, 'app')), ...sources(join(ROOT, 'src'))]) {
    const text = readFileSync(file, 'utf8');
    for (const m of text.matchAll(/\bt\(\s*'([A-Za-z0-9_]+)'/g)) asked.add(m[1]);
    for (const m of text.matchAll(/\bt\([^)]*\?\s*'([A-Za-z0-9_]+)'\s*:\s*'([A-Za-z0-9_]+)'/g)) { asked.add(m[1]); asked.add(m[2]); }
  }
  assert.ok(asked.size > 60, 'the scan found the words (' + asked.size + ')');
  const missing = [...asked].filter((k) => typeof en[k] !== 'string' || typeof ar[k] !== 'string');
  assert.deepEqual(missing, []);
});

test('the Local Network prompt: the same English in app.json and locales/en.json, and Arabic in locales/ar.json', () => {
  const app = JSON.parse(readFileSync(join(ROOT, 'app.json'), 'utf8')).expo;
  const loc = (l: string) => JSON.parse(readFileSync(join(ROOT, app.locales[l]), 'utf8')).ios.NSLocalNetworkUsageDescription as string;
  assert.equal(loc('en'), app.ios.infoPlist.NSLocalNetworkUsageDescription);
  assert.match(loc('ar'), /^[\u0600-\u06FF\s،.]+$/, 'Arabic words only');
  assert.deepEqual(app.ios.infoPlist.NSBonjourServices, ['_sinko._tcp', '_http._tcp']);
  assert.deepEqual(app.ios.infoPlist.NSAppTransportSecurity, { NSAllowsLocalNetworking: true }, 'never NSAllowsArbitraryLoads');
});

test('the "boxes online" line says the number only when it is not two (Sinko tests/box.test.js)', () => {
  for (const lang of ['en', 'ar'] as const) {
    assert.ok((S[lang].boxCounterOnline as string).includes('{n}'), lang);
    assert.ok(!(S[lang].boxCounterOnlineTwo as string).includes('{n}'), lang + ': two is said in words, so the number is not repeated');
  }
});

test('t() is the page\'s t(): placeholders, Arabic, English when a word is missing, the key when both are', () => {
  setLang('en');
  assert.equal(t('deviceAdded', { n: 'Sara-iPad' }), 'Sara-iPad added');
  assert.equal(t('subBlocked', { n: 3, t: 19 }), '3 of 19 apps blocked.');
  assert.equal(t('no-such-key'), 'no-such-key');
  setLang('ar');
  assert.equal(getLang(), 'ar');
  assert.equal(t('deviceAdded', { n: 'Sara-iPad' }), 'تمت إضافة Sara-iPad');
  assert.deepEqual(list('days'), ['أحد', 'اثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت']);
  setLang('en');
  assert.equal(list('days')[0], 'Sun');
  assert.deepEqual(list('noConnection'), [], 'not a list');
});

test('the phone\'s language picks Arabic or English', () => {
  assert.equal(guessLang('ar-BH'), 'ar');
  assert.equal(guessLang('AR'), 'ar');
  assert.equal(guessLang('en-GB'), 'en');
  assert.equal(guessLang('fr'), 'en');
  assert.equal(guessLang(null), 'en');
});

test('numbers and addresses in Arabic: Latin digits whatever the engine writes, addresses and names kept whole', () => {
  assert.equal(latinDigits('٣:٢٨:٢٣ م'), '3:28:23 م', 'Hermes ignores -u-nu-latn: the page writes Latin digits');
  assert.equal(latinDigits('۱۲٫٥'), '12.5');
  assert.equal(ltr('A4:83:E7:12:34:56'), '⁦A4:83:E7:12:34:56⁩', 'left to right, isolated from the Arabic around it');
  assert.equal(isolate('Apple, Inc.'), '⁨Apple, Inc.⁩', 'a name keeps its own direction (it can be Arabic)');
  assert.equal(ltr(''), '');
  setLang('ar');
  const ago = fmtAgo(1800000000 - 3 * 3600, 1800000000);
  assert.ok(/3/.test(ago) && !/[٠-٩]/.test(ago), ago);
  setLang('en');
  assert.equal(fmtAgo(0, 1800000000), 'Not seen yet');
  assert.equal(fmtAgo(1800000000 - 120, 1800000000), 'Last online 2 minutes ago', 'on the box\'s clock (app.js fmtAgo)');
});

test('the names of the nights come from Intl in the current language, Sunday first (Sinko numbers the days 0 = Sunday)', () => {
  setLang('en');
  assert.deepEqual(weekdayNames(true), ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);
  assert.equal(weekdayNames(false)[4], 'Thursday');
  setLang('ar');
  const ar = weekdayNames(false);
  assert.equal(ar.length, 7);
  assert.match(ar[0], /الأحد/);
  assert.match(ar[5], /الجمعة/);
  assert.ok(!ar.some((n) => /[0-9٠-٩]/.test(n)));
  setLang('en');
  assert.equal(listText(['Sun', 'Thu']), 'Sun and Thu');
  assert.match(fmtHHMM('06:00'), /^0?6:00$/, 'en-GB, as the page (with or without the 0, as the engine writes it)');
});

test('bedtime says when the box keeps another time than the phone, with the time on the box', () => {
  setLang('en');
  const bahrain = parseBoxInfo({ v: 1, tz: 'Asia/Bahrain', utcOffset: '+03:00', at: 1 });
  const at = Date.UTC(2026, 9, 23, 18, 5) / 1000;          // 21:05 in Bahrain
  assert.equal(zoneNote(bahrain, 180, at, 'en-GB'), '', 'the same offset: nothing to say');
  // The zone is left to right (it is code); the time keeps the direction of its own words (first-strong isolate, U+2068).
  assert.equal(zoneNote(bahrain, 60, at, 'en-GB'),
    'These times are on the box’s clock (⁦Asia/Bahrain, UTC+03:00⁩), and this phone is set to another time zone. On the box it is \u206821:05\u2069 now.');
  const utc = parseBoxInfo({ v: 1, tz: 'Etc/UTC', utcOffset: '+00:00', at: 1 });
  assert.match(zoneNote(utc, 180, at, 'en-GB'), /universal time \(UTC\).*\u206818:05\u2069/);
  assert.equal(zoneNote(utc, 0, at, 'en-GB'), '', 'a phone on UTC');
  assert.equal(zoneNote(parseBoxInfo({ v: 1, tz: 'Asia/Bahrain', at: 1 }), 60, at, 'en-GB'), '', 'no offset: not known whether it differs');
  assert.equal(zoneNote(null, 60, at, 'en-GB'), '', 'an older box');
});

test('a time of day in Arabic keeps its Arabic order (never forced left to right), an address does not', () => {
  setLang('ar');
  const bahrain = parseBoxInfo({ v: 1, tz: 'Asia/Bahrain', utcOffset: '+03:00', at: 1 });
  const at = Date.UTC(2026, 9, 23, 18, 5) / 1000;
  const note = zoneNote(bahrain, 60, at, 'ar-BH-u-nu-latn');
  // "9:05 م": with a left-to-right isolate the م would be drawn before the digits, read from the right.
  const time = /\u2068([^\u2069]*)\u2069/.exec(note);
  assert.ok(time, note);
  assert.match(time![1], /^0?9:05\s?م$/);
  assert.ok(!/\u2066[^\u2069]*م/.test(note), 'no left-to-right isolate around Arabic words');
  assert.match(note, /\u2066Asia\/Bahrain/);
  setLang('en');
});
