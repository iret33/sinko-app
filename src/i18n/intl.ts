// The parts of Intl the page uses that Hermes (the app's JavaScript engine) does not have: RelativeTimeFormat ("Last online 5 minutes ago",
// app.js fmtAgo), ListFormat ("YouTube and TikTok", app.js listText) and NumberFormat's units ("3 days, 4 hours", pb-box.js durationText),
// with what they stand on (Locale, PluralRules). FormatJS's polyfills, each installed only where the engine lacks it, with the data of
// English and Arabic only. Imported once, first, by app/_layout.tsx; the tests run on Node, whose Intl has everything.
import '@formatjs/intl-getcanonicallocales/polyfill.js';
import '@formatjs/intl-locale/polyfill.js';
import '@formatjs/intl-pluralrules/polyfill.js';
import '@formatjs/intl-pluralrules/locale-data/en.js';
import '@formatjs/intl-pluralrules/locale-data/ar.js';
import '@formatjs/intl-numberformat/polyfill.js';
import '@formatjs/intl-numberformat/locale-data/en.js';
import '@formatjs/intl-numberformat/locale-data/ar.js';
import '@formatjs/intl-relativetimeformat/polyfill.js';
import '@formatjs/intl-relativetimeformat/locale-data/en.js';
import '@formatjs/intl-relativetimeformat/locale-data/ar.js';
import '@formatjs/intl-listformat/polyfill.js';
import '@formatjs/intl-listformat/locale-data/en.js';
import '@formatjs/intl-listformat/locale-data/ar.js';
