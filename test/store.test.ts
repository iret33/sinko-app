// The store text drafts (store/drafts): within each field's limit, the same fields in both languages, nothing Sinko's selling guide rules
// out (docs/selling.md, "What you may claim" and "Privacy promise to buyers"), and no "Pi-hole" where TRADEMARK.md and the stores forbid it.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const DRAFTS = join(__dirname, '..', 'store', 'drafts');
const read = (p: string) => readFileSync(join(DRAFTS, p), 'utf8').trim();
/** Characters as the stores count them (code points). */
const length = (s: string) => Array.from(s).length;

const STORES = {
  'app-store': { locales: ['en-GB', 'ar-SA'], fields: { 'name.txt': 30, 'subtitle.txt': 30, 'promotional_text.txt': 170, 'description.txt': 4000, 'keywords.txt': 100, 'release_notes.txt': 4000 } },
  'google-play': { locales: ['en-GB', 'ar'], fields: { 'title.txt': 30, 'short_description.txt': 80, 'full_description.txt': 4000, 'changelogs/1.txt': 500 } },
} as const;

/** What docs/selling.md says never to write, in English and in the Arabic of its own privacy promise. */
const RULED_OUT = [/child[- ]?proof/i, /100\s*%\s*safe/i, /unbypassable/i, /protects? your children/i, /nothing leaves the box/i, /no data is sent/i,
  /browsing is private/i, /آمن تمامًا/, /لا يمكن تجاوزه/, /لا يخرج شيء من الصندوق/, /يحمي أطفالك/];

describe.each(Object.entries(STORES))('%s', (store, spec) => {
  test.each(spec.locales.flatMap((l) => Object.entries(spec.fields).map(([f, max]) => [l, f, max] as const)))('%s %s within %d characters', (locale, field, max) => {
    const text = read(join(store, locale, field));
    expect(text.length).toBeGreaterThan(0);
    expect(length(text)).toBeLessThanOrEqual(max);
  });

  test.each(spec.locales.flatMap((l) => readdirSync(join(DRAFTS, store, l), { recursive: true }).map((f) => [l, String(f)] as const)
    .filter(([l, f]) => statSync(join(DRAFTS, store, l, f)).isFile())))(
    '%s %s promises nothing the selling guide rules out', (locale, file) => {
      const text = read(join(store, locale, file));
      RULED_OUT.forEach((re) => expect(text).not.toMatch(re));
    });
});

test('no Pi-hole in a name, a subtitle or the keywords', () => {
  ['app-store/en-GB/name.txt', 'app-store/ar-SA/name.txt', 'app-store/en-GB/subtitle.txt', 'app-store/ar-SA/subtitle.txt', 'app-store/en-GB/keywords.txt',
    'app-store/ar-SA/keywords.txt', 'google-play/en-GB/title.txt', 'google-play/ar/title.txt', 'google-play/en-GB/short_description.txt',
    'google-play/ar/short_description.txt'].forEach((f) => expect(read(f)).not.toMatch(/pi-?hole/i));
});

test('keywords are separated by commas alone, and none repeats a word of the name', () => {
  ['app-store/en-GB/keywords.txt', 'app-store/ar-SA/keywords.txt'].forEach((f) => {
    const k = read(f);
    expect(k).not.toMatch(/,\s/);
    expect(k.toLowerCase()).not.toMatch(/sinko|سينكو/);
  });
});

test('the descriptions say what Sinko cannot do, and send parents to Screen Time (and, on Play, Family Link)', () => {
  for (const f of ['app-store/en-GB/description.txt', 'google-play/en-GB/full_description.txt']) {
    const d = read(f);
    expect(d).toMatch(/mobile data or a VPN/);
    expect(d).toMatch(/Screen Time/);
  }
  for (const f of ['app-store/ar-SA/description.txt', 'google-play/ar/full_description.txt']) {
    const d = read(f);
    expect(d).toMatch(/بيانات الجوال أو بشبكة VPN/);
    expect(d).toMatch(/مدة استخدام الجهاز/);
  }
  for (const f of ['google-play/en-GB/full_description.txt', 'google-play/ar/full_description.txt']) {
    expect(read(f)).toMatch(/Family Link/);
  }
});

// App Review rejected 1.0.0 under guideline 2.3.10 for naming Android in the description.
test('the App Store text names no other platform', () => {
  for (const locale of ['en-GB', 'ar-SA']) {
    for (const name of ['description', 'release_notes', 'promotional_text', 'keywords', 'subtitle', 'name']) {
      expect(read(`app-store/${locale}/${name}.txt`)).not.toMatch(/android|أندرويد|اندرويد|talkback|family link|google play/i);
    }
  }
});

test('store/metadata, what asc applies, says what the drafts say (npm run store-metadata)', () => {
  const root = join(__dirname, '..');
  const version: string = JSON.parse(readFileSync(join(root, 'app.json'), 'utf8')).expo.version;
  const json = (p: string) => JSON.parse(readFileSync(join(root, 'store', 'metadata', p), 'utf8'));
  for (const locale of STORES['app-store'].locales) {
    const info = json(join('app-info', locale + '.json'));
    expect(info.name).toBe(read(join('app-store', locale, 'name.txt')));
    expect(info.subtitle).toBe(read(join('app-store', locale, 'subtitle.txt')));
    const v = json(join('version', version, locale + '.json'));
    expect(v.description).toBe(read(join('app-store', locale, 'description.txt')));
    expect(v.keywords).toBe(read(join('app-store', locale, 'keywords.txt')));
    expect(v.promotionalText).toBe(read(join('app-store', locale, 'promotional_text.txt')));
    expect(v.whatsNew).toBe(version === '1.0.0' ? undefined : read(join('app-store', locale, 'release_notes.txt')));
  }
});

test('the review notes explain the box, the demo and the local network permission', () => {
  const notes = read('app-store/review_notes.txt');
  expect(length(notes)).toBeLessThanOrEqual(4000);
  expect(notes).toMatch(/Try without a box/);
  expect(notes).toMatch(/Local Network/);
  expect(notes).toMatch(/airplane mode/);
});
