# Store text drafts

Drafts of what the App Store and Google Play show, in English and Arabic, for the maintainer to review. A later step turns them into App
Store Connect and Play Console metadata: the folders follow fastlane's layout (`deliver` for the App Store, `supply` for Google Play), one
file per field, so they can be uploaded as they are. `test/store.test.ts` checks every file against the stores' limits and against the
claims Sinko's [selling guide](https://github.com/iret33/sinko/blob/master/docs/selling.md) rules out. For the App Store, `npm run
store-metadata` writes the App Store drafts into the files asc applies (`store/metadata`, see [RELEASING.md](../../RELEASING.md)); the same
test fails while the two disagree.

| Store | Field | File | Limit |
|---|---|---|---|
| App Store | Name | `app-store/<locale>/name.txt` | 30 |
| App Store | Subtitle | `app-store/<locale>/subtitle.txt` | 30 |
| App Store | Promotional text | `app-store/<locale>/promotional_text.txt` | 170 |
| App Store | Description | `app-store/<locale>/description.txt` | 4000 |
| App Store | Keywords | `app-store/<locale>/keywords.txt` | 100, commas without spaces |
| App Store | What's New | `app-store/<locale>/release_notes.txt` | 4000 |
| App Store | Review notes (English only, for Apple) | `app-store/review_notes.txt` | 4000 |
| Google Play | App name | `google-play/<locale>/title.txt` | 30 |
| Google Play | Short description | `google-play/<locale>/short_description.txt` | 80 |
| Google Play | Full description | `google-play/<locale>/full_description.txt` | 4000 |
| Google Play | Release notes (version code 1) | `google-play/<locale>/changelogs/1.txt` | 500 |

Locales: `en-GB` (the app speaks British English) and Arabic (`ar-SA` in App Store Connect, `ar` in Play Console).

## The name

**Sinko**, and **سينكو** in Arabic: both are the project's marks ([TRADEMARK.md](https://github.com/iret33/sinko/blob/master/TRADEMARK.md)),
and this is the project's own app, published by the maintainer. Neither name nor subtitle nor keywords use "Pi-hole" (TRADEMARK.md and
Pi-hole's brand rules: never in a product name; App Review guideline 2.3.7: no trademarks of others in keywords). The descriptions name it
once, as what Sinko is built on, with the trademark line. If "Sinko" is already taken on a store, the fallback is **Sinko: family Wi‑Fi**
(Arabic **سينكو: واي فاي العائلة**), both within 30 characters.

## Category and audience

* **App Store:** primary category **Utilities**. Not the Kids category, and "Made for Kids" is **no**: the app is for parents, who control
  their own box with it. Age rating **4+** (no objectionable content, no web view of open content: the in-app browser only opens the
  project's pages, release notes and Pi-hole's page on the parent's own box).
* **Google Play:** category **Tools** (Play's equivalent of Utilities). Target audience **18 and over** only, so the app is not in the
  Families programme. Content rating questionnaire: a utility, no violence, no user-generated content, no sharing of location, no purchases.

## Privacy answers

* **App Store privacy label: Data Not Collected.** The app sends nothing to the developer or to third parties. Its one internet request
  (the *A new version of Sinko* alert asking `api.github.com` for the latest version, only if switched on) carries no data about the user.
* **Google Play Data safety:** no data collected, no data shared. "Data encrypted in transit": not applicable (nothing is collected). The
  app talks to the parent's own box over the home network.
* **Privacy policy URL:** where the maintainer publishes [`store/privacy-app.md`](../privacy-app.md) (for example
  `https://github.com/iret33/sinko/blob/master/docs/privacy-app.md`).
* **Export compliance (iOS):** `ITSAppUsesNonExemptEncryption` is `NO` (app.json `ios.config.usesNonExemptEncryption: false`): the app uses
  only the system's own networking.

## URLs

* Support: `https://github.com/iret33/sinko/issues`
* Marketing: `https://github.com/iret33/sinko`
* Privacy policy: see above.

## Screenshots and graphics

* Screenshots: `store/screenshots/<locale>/<device>/`, made by `npm run screenshots` (see [store/screenshots/README.md](../screenshots/README.md)).
* Google Play's hi-res icon (512 × 512) and feature graphics (1024 × 500, English and Arabic): `store/assets/`, made by `npm run build-icons`
  from Sinko's logo and wordmarks.
