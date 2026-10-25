// npm run store-metadata: the App Store's text in the files `asc metadata apply` reads (store/metadata), from the reviewed drafts
// (store/drafts/app-store). The drafts stay the one source: change them, run this again and commit both; test/store.test.ts fails while
// the two disagree. See RELEASING.md for the dry run and the apply.
//
//   store/metadata/app-info/<locale>.json            name, subtitle, and the privacy policy's URL once it is published (PRIVACY_URL)
//   store/metadata/version/<version>/<locale>.json   description, keywords, promotional text, the support and marketing URLs, What's New
//
// <version> is app.json's expo.version. The first version has no What's New: App Store Connect does not take one for an app's first
// version.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DRAFTS = join(root, 'store', 'drafts', 'app-store');
const META = join(root, 'store', 'metadata');
/** App Store Connect's locales: en-GB is the primary language, ar-SA the Arabic. */
const LOCALES = ['en-GB', 'ar-SA'];
const SUPPORT_URL = 'https://github.com/iret33/sinko/issues';
const MARKETING_URL = 'https://github.com/iret33/sinko';
/** Where store/privacy-app.md is published; null until it is (App Review needs it, TestFlight does not). */
const PRIVACY_URL: string | null = null;
const FIRST_VERSION = '1.0.0';

const version: string = JSON.parse(readFileSync(join(root, 'app.json'), 'utf8')).expo.version;
const draft = (locale: string, file: string) => readFileSync(join(DRAFTS, locale, file), 'utf8').trim();
/** Writes the fields that have a value: JSON leaves the undefined ones out, and asc leaves a missing field alone (never clears it). */
const write = (path: string, fields: Record<string, string | undefined>) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(fields, null, 2) + '\n');
};

// Only this version's folder: asc reads version/<the version it is given>/, and an old one would only mislead.
rmSync(join(META, 'version'), { recursive: true, force: true });
for (const locale of LOCALES) {
  write(join(META, 'app-info', locale + '.json'), {
    name: draft(locale, 'name.txt'),
    subtitle: draft(locale, 'subtitle.txt'),
    privacyPolicyUrl: PRIVACY_URL ?? undefined,
  });
  write(join(META, 'version', version, locale + '.json'), {
    description: draft(locale, 'description.txt'),
    keywords: draft(locale, 'keywords.txt'),
    promotionalText: draft(locale, 'promotional_text.txt'),
    supportUrl: SUPPORT_URL,
    marketingUrl: MARKETING_URL,
    whatsNew: version === FIRST_VERSION ? undefined : draft(locale, 'release_notes.txt'),
  });
}
console.log('store/metadata: ' + LOCALES.join(', ') + ', version ' + version);
