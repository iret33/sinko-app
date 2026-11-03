# Releasing

How a version of the app reaches testers: TestFlight's internal testing on iPhone and iPad, and Google Play's internal testing track on
Android. The flow stops there. Submitting for App Review, or releasing on Play beyond internal testing, is the maintainer's own step:
nothing below does it.

Two rules hold throughout:

- **A dry run before every change to App Store Connect.** Each asc command that changes something runs first with `--dry-run` (or its
  plan step), and runs for real only once the plan is what was meant. Where asc has no dry run, it says so below: read the command and its
  target before running it.
- **No key in this repository, ever.** The keys and where they live are in the next section. Before pushing, the secret scan at the end
  finds nothing.

The App Store side uses [asc](https://github.com/rorkai/App-Store-Connect-CLI), an unofficial command line for Apple's App Store Connect API
(not made by Apple). Its skills (`asc install-skills`, in `~/.agents/skills/asc-*`) describe each workflow; read the one that covers a step
before running it.

## The keys, and where they live

| Key | Where | Used by |
|---|---|---|
| App Store Connect API key (team key, App Manager) | `~/.appstoreconnect/AuthKey_<KEY_ID>.p8`, mode 600. `asc auth login` copies it into the macOS keychain | asc |
| Google Play service account (JSON) | `~/.config/sinko/play-service-account.json`, mode 600, named by `GOOGLE_SERVICE_ACCOUNT_KEY_PATH` in the shell's profile | `eas submit`: eas.json reads `$GOOGLE_SERVICE_ACCOUNT_KEY_PATH`, and EAS sends the key with each submission |
| iOS distribution certificate, the app's and the widget's provisioning profiles, Android's upload keystore | EAS (`eas credentials` lists them) | `eas build` |
| Android's app signing key | Google (Play App Signing) | Google Play |

`.gitignore` keeps out `*.p8`, `*.p12`, `*.jks`, `*.key`, `*.pem`, `*.mobileprovision`, `*service-account*.json`, `.asc/` (asc's local
review files) and the builds (`*.ipa`, `*.aab`, `*.apk`).

Why the iOS build goes up with `asc builds upload` and not EAS Submit: the API key then stays on this Mac, in the keychain asc already
uses, instead of being sent to EAS with each submission; and one tool does the whole App Store side (upload, processing, TestFlight group,
metadata, screenshots, validation).

## Before the Developer Program: your own iPhone

With a free Apple ID (Xcode's "Personal Team"), a Release build goes onto one's own iPhone by cable, with no store and no EAS. It gets
identifiers of its own (`bh.ioai.sinko.dev`, and its widgets and App Group: `app.config.ts`), so the store's `bh.ioai.sinko` is never
registered by a personal team and stays free for the paid one.

Once: add the Apple ID in Xcode > Settings > Accounts, and note its team's id (`teamID` in
`defaults read com.apple.dt.Xcode IDEProvisioningTeamByIdentifier`). On the iPhone, by cable: unlock it, Trust This Computer, and switch on
Settings > Privacy & Security > Developer Mode (it restarts).

Each time, with the team's id on the command line (never in the shell's profile: eas-cli would read it too):

```bash
export LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8
```

```bash
SINKO_PERSONAL_TEAM=<team id> npx expo prebuild --clean -p ios
```

```bash
SINKO_PERSONAL_TEAM=<team id> npx expo run:ios --device "<the iPhone's name>" --configuration Release
```

The first time, the iPhone asks to trust the developer: Settings > General > VPN & Device Management > Apple Development: the Apple ID >
Trust. A free team's limits: the app stops opening after 7 days (build it again), at most 3 such apps on one device, and about 10 new
App IDs a week (this build takes 2). Afterwards put `ios/` back for the simulator and the screenshots (`demo.yaml` opens `bh.ioai.sinko`):

```bash
npx expo prebuild --clean -p ios
```

## Once

### The tools

```bash
brew install asc gitleaks
asc install-skills
asc telemetry disable
npm install -g eas-cli
eas login
eas init
```

`eas init` links the project to EAS and writes its id into `app.json` (`extra.eas.projectId`): commit that. If it says it cannot write
to the dynamic config (`app.config.ts`), add `"extra": { "eas": { "projectId": "<the id it shows>" } }` to `app.json`'s `expo` by hand:
`app.config.ts` passes `app.json` through unchanged.

### App Store Connect

1. **The API key.** In App Store Connect, Users and Access > Integrations > App Store Connect API > Team Keys > Generate API Key: name
   "Sinko", access **App Manager**. Download the `.p8` (Apple offers it once) into `~/.appstoreconnect/`, `chmod 600` it, and note the
   Key ID and the Issuer ID (shown above the list of keys). Then:

   ```bash
   asc auth login --name "Sinko" --key-id "<KEY_ID>" --issuer-id "<ISSUER_ID>" --private-key ~/.appstoreconnect/AuthKey_<KEY_ID>.p8
   ```

   ```bash
   asc auth status --validate
   ```

2. **The identifiers and the signing.** The first iOS build, in a terminal of your own (not `--non-interactive`): it signs in to Apple with
   an account that may make certificates (the Account Holder, an Admin, or an App Manager with access to Certificates, Identifiers &
   Profiles), registers `bh.ioai.sinko`, `bh.ioai.sinko.widgets` and the App Group `group.bh.ioai.sinko`, and makes the distribution
   certificate and both profiles. Later builds reuse them.

   ```bash
   eas build --platform ios --profile production
   ```

3. **The app record.** Apple's API cannot create one; App Store Connect's website does. Apps > + > New App: platform **iOS**, name
   **Sinko**, primary language **English (U.K.)**, bundle ID **bh.ioai.sinko** (listed once step 2 registered it), SKU **sinko-ios**, user
   access **Full Access**, then Create. If the name is taken, use the drafts' fallback (`store/drafts/README.md`, "The name"), put it in
   both `name.txt` drafts and run `npm run store-metadata`. Then find its id:

   ```bash
   asc apps list --bundle-id bh.ioai.sinko --output table
   ```

   ```bash
   export APP_ID="<the app's id>"
   ```

   The Arabic (ar-SA) localisation is added by the first metadata apply below.

4. **The version's name.** A new record's first version is called 1.0; the app's is 1.0.0. Rename it. asc has no dry run for this: check
   the version id in the list first.

   ```bash
   asc versions list --app "$APP_ID" --output table
   ```

   ```bash
   asc versions update --version-id "<VERSION_ID>" --version 1.0.0
   ```

5. **The internal testing group.** Internal testers must be users of the team first (Users and Access > +, any role). The group is
   internal, so its builds never go to Beta App Review. asc has no dry run for this: it creates one group.

   ```bash
   asc testflight groups create --app "$APP_ID" --name "Internal" --internal
   ```

   Then add each tester, in App Store Connect (TestFlight > Internal > Testers) or with asc:

   ```bash
   asc testflight testers add --app "$APP_ID" --email "<tester's Apple Account email>" --group "Internal"
   ```

### Google Play: the first upload is by hand

Google's API can upload to an app only after the app's first release was made in Play Console by hand.

1. **The build.** `eas build --platform android --profile production` (the first time in a terminal of your own: EAS offers to make the
   upload keystore; say yes). Download the `.aab` from the build's page on expo.dev.
2. **The app.** Play Console > Home > Create app: name **Sinko**, default language **English (United Kingdom) – en-GB**, App, Free; accept
   the declarations, then Create app.
3. **The testers.** Test and release > Testing > Internal testing > Testers: create an email list with the testers' Google accounts, save,
   and keep the "Join on the web" link for them.
4. **The release.** Internal testing > Create new release. Play App Signing: keep "Use Google-generated key". Upload the `.aab`. Release
   notes: `store/drafts/google-play/en-GB/changelogs/1.txt` under `<en-GB>`, and `store/drafts/google-play/ar/changelogs/1.txt` under `<ar>`.
   Next > Save > Start rollout to Internal testing. If Play asks for an app content declaration first (App access, Ads, Content rating,
   Target audience, Data safety), the answers are in `store/drafts/README.md`.
5. **The service account, for `eas submit` from then on.**
   - Google Cloud Console (any project): enable the **Google Play Android Developer API**. IAM & Admin > Service Accounts > Create service
     account (for example `sinko-play`), Create and close. Its menu > Manage keys > Add key > Create new key > JSON. Move the download to
     `~/.config/sinko/play-service-account.json` and `chmod 600` it.
   - Play Console > Users and permissions > Invite new users: the service account's email. App permissions: **Sinko** only, with **View app
     information**, **Release apps to testing tracks** and **Manage testing tracks and edit tester lists**. Nothing for production: this
     key cannot release beyond testing. Invite user.
   - In the shell's profile (`~/.zshrc`): `export GOOGLE_SERVICE_ACCOUNT_KEY_PATH="$HOME/.config/sinko/play-service-account.json"`.

## Each release

### 1. The version

Set the new version in `app.json` (`expo.version`) and `package.json` (`version`), give it its heading in `CHANGELOG.md`, and write what
is new in `store/drafts/app-store/<locale>/release_notes.txt` and `store/drafts/google-play/<locale>/changelogs/`. Build numbers are EAS's
(eas.json: `appVersionSource` remote, `autoIncrement`): leave `buildNumber` and `versionCode` out of `app.json`.

```bash
export VERSION="$(node -p "require('./app.json').expo.version")"
```

### 2. Sinko's newest release

`../sinko` stays read only for the app; moving it to a release is the maintainer's own step.

```bash
git -C ../sinko fetch --tags
```

```bash
git -C ../sinko checkout "$(git -C ../sinko describe --tags --abbrev=0 origin/master)"
```

```bash
npm run sync-contract
```

```bash
npm run sync-strings
```

```bash
npm run check
```

If Sinko's catalogue changed, `npm run build-demo` too (README.md, "The demo box, the icons and the store").

### 3. A real box

Before building for the stores, run the app (`npm run ios` / `npm run android`, or a Release build) on a phone on the Wi‑Fi of a real Sinko
box at that release: find the box, sign in, look at Home, Apps, Devices, Activity and My box, and change nothing on a family's box without
its parent's say.

### 4. The builds

```bash
eas build --platform all --profile production
```

For 1.0.0, the two first builds made under "Once" are this release's: go on to step 5.

EAS builds with the Xcode and Android SDK of the Expo SDK's image (`auto`). Apple takes uploads built with Xcode 26 or later and an
iOS 26 SDK or later ([since 28 April 2026](https://developer.apple.com/news/upcoming-requirements/)); Google Play takes apps that target
API level 36 or higher ([since 31 August 2026](https://developer.android.com/google/play/requirements/target-sdk)). Check both again before
each release, and the build log's "Spin up build environment" for the image used.

### 5. iOS: upload, process, TestFlight

```bash
mkdir -p build && curl -fL -o build/sinko.ipa "$(eas build:list --platform ios --build-profile production --app-version "$VERSION" --status finished --limit 1 --json --non-interactive | jq -r '.[0].artifacts.buildUrl')"
```

`--dry-run` reserves the upload on Apple's side without sending the file:

```bash
asc builds upload --app "$APP_ID" --ipa build/sinko.ipa --dry-run
```

```bash
asc builds upload --app "$APP_ID" --ipa build/sinko.ipa
```

Watch until the build is processed (VALID), then stop with Ctrl‑C:

```bash
asc status --app "$APP_ID" --watch
```

```bash
asc builds add-groups --app "$APP_ID" --latest --version "$VERSION" --group "Internal" --dry-run
```

```bash
asc builds add-groups --app "$APP_ID" --latest --version "$VERSION" --group "Internal"
```

### 6. Android: the internal track

```bash
eas submit --platform android --profile production --latest
```

eas.json sends it to the **internal** track, completed. Play's error "Only releases with status draft may be created on draft app" means the
first release (above) has not been rolled out yet.

### 7. The App Store's text

The drafts in `store/drafts/app-store` are the source; `npm run store-metadata` writes them where asc reads them (`store/metadata`), and
`test/store.test.ts` fails while the two disagree. The first version has no What's New.

```bash
npm run store-metadata
```

```bash
asc metadata validate --dir ./store/metadata --output table
```

```bash
asc metadata apply --app "$APP_ID" --version "$VERSION" --platform IOS --dir ./store/metadata --dry-run --output table
```

```bash
asc metadata apply --app "$APP_ID" --version "$VERSION" --platform IOS --dir ./store/metadata
```

The keyword audit reads what App Store Connect holds, so it comes after the apply:

```bash
asc metadata keywords audit --app "$APP_ID" --version "$VERSION" --output table
```

### 8. The App Store's screenshots

asc uploads screenshots from a reviewed, approved set, filed by App Store Connect's locale and then by device. The App Store's three sizes
are copied out of `store/screenshots-headed`, the screenshots with their headlines (`npm run store-headers`; the Android ones stay there): iPhone 6.9" (1320 × 2868, App Store Connect's `APP_IPHONE_67`),
iPhone 6.3" (1206 × 2622, `APP_IPHONE_61`) and iPad 13" (2064 × 2752, `APP_IPAD_PRO_3GEN_129`). They are not framed, so the same folder
serves as raw and framed.

```bash
rm -rf .asc/screenshots .asc/screenshots-review && mkdir -p .asc/screenshots/en-GB .asc/screenshots/ar-SA && for d in iphone-6.9 iphone-6.3 ipad-13; do cp -R store/screenshots-headed/en-GB/$d .asc/screenshots/en-GB/ && cp -R store/screenshots-headed/ar/$d .asc/screenshots/ar-SA/; done
```

```bash
asc screenshots review-generate --framed-dir .asc/screenshots --raw-dir .asc/screenshots --output-dir .asc/screenshots-review
```

Look at `.asc/screenshots-review/index.html`, then approve them (on this Mac only):

```bash
asc screenshots review-approve --all-ready --output-dir .asc/screenshots-review
```

The plan is the dry run. When the version already has screenshots and these replace them, add `--replace` to both commands (the plan then
lists the deletions).

```bash
asc screenshots plan --app "$APP_ID" --version "$VERSION" --review-output-dir .asc/screenshots-review --output table
```

```bash
asc screenshots apply --app "$APP_ID" --version "$VERSION" --review-output-dir .asc/screenshots-review --confirm
```

### 9. Validate

TestFlight's internal testing needs none of this section; App Review needs all of it.

```bash
asc validate --app "$APP_ID" --version "$VERSION" --platform IOS --strict --output table
```

```bash
asc review doctor --app "$APP_ID" --version "$VERSION" --output table
```

Each blocker has its repair in the asc skill `asc-submission-health` (`references/readiness-repairs.md`). The ones a first version meets,
set once. None of these asc commands has a dry run: run its `view` first, read the command, then run it.

- **Category:** Utilities (`store/drafts/README.md`, "Category and audience").

  ```bash
  asc categories list --output table
  ```

  ```bash
  asc app-setup categories set --app "$APP_ID" --primary UTILITIES
  ```

- **Age rating:** 4+: nothing objectionable, no unrestricted web access. `--all-none` answers every question no, among them In-App
  Controls > Parental Controls, which asks whether the app has controls of its own over what it shows: the maintainer's answer to give.

  ```bash
  asc age-rating view --app "$APP_ID" --output table
  ```

  ```bash
  asc age-rating edit --app "$APP_ID" --all-none
  ```

- **Content rights:** whether the app shows content that belongs to others (the Apps screen names other companies' apps, without their
  logos): the maintainer's answer to give.

  ```bash
  asc apps content-rights view --app "$APP_ID" --output table
  ```

  ```bash
  asc apps content-rights edit --app "$APP_ID" --uses-third-party-content=<true or false>
  ```

- **App Review information:** the contact, and the notes from `store/drafts/app-store/review_notes.txt` once its two placeholders (the
  privacy statement's URL, the contact) are filled in. No sign-in is needed: the notes explain Try without a box.

  ```bash
  asc review details-for-version --version-id "<VERSION_ID>" --output table
  ```

  ```bash
  asc review details-create --version-id "<VERSION_ID>" --contact-first-name "<first>" --contact-last-name "<last>" --contact-email "<email>" --contact-phone "<+973 …>" --notes "$(cat store/drafts/app-store/review_notes.txt)"
  ```

- **Pricing and availability:** free, in the countries chosen. If Apple refuses this first record through the API, set it in App Store
  Connect (Pricing and Availability).

  ```bash
  asc pricing availability view --app "$APP_ID" --output table
  ```

  ```bash
  asc pricing availability create --app "$APP_ID" --territory "<BHR,SAU,GBR,…>" --available true --available-in-new-territories true
  ```

- **Privacy policy URL:** once `store/privacy-app.md` is published, set `PRIVACY_URL` in `scripts/store-metadata.mts`, then step 7 again.
- **App Privacy**, on App Store Connect's website: App Privacy > Get Started > "No, we do not collect data from this app" > Save > Publish
  (`store/drafts/README.md`, "Privacy answers"). asc can do it too (`asc web privacy`), and `asc validate --deep` can confirm it is
  published, but both need an Apple Account web session (`asc web auth login`): the maintainer's to allow.
- **Encryption:** nothing to answer. `ITSAppUsesNonExemptEncryption` is NO in the build (`app.json` `ios.config.usesNonExemptEncryption`).

Submitting for review is then the maintainer's own step.

## The secret scan

Before pushing a release commit, over the whole history:

```bash
gitleaks git --redact --verbose .
```

```bash
git log --all --name-only --format= | grep -E '\.(p8|p12|jks|keystore|pem|mobileprovision)$|service-account' | sort -u
```

Both find nothing.
