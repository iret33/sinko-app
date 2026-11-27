# Sinko for iPhone and Android

A free app for parents that controls a [Sinko](https://github.com/iret33/sinko) box: the parental-controls page and scheduler on top
of Pi-hole v6. This repository holds the app; Sinko itself is the source of truth for how a box behaves.

So far it has the way in, the guided setup, the main controls, the live picture, My box, widgets and alerts, the demo, and the groundwork. The way in goes from "the app is opened for the first
time" to "signed in": it finds the box on the home Wi-Fi (Bonjour, `sinko.local`, a scan of the Wi-Fi, or an address typed by hand), lets
the parent choose the password of a new box or sign in, keeps the session (and, when asked, the password) on the phone, and speaks English
and Arabic. A box from Sinko 3.2.1 on shows its terms of use first, with the choices for learning and the counter, until the parent agrees.
The guided setup opens right after the password is chosen and stays on Home as the page's checklist until it is done: telling the router
to use Sinko (with a live check that a device uses the box), setting Sinko on one device by hand (with "Check this device") and adding the
first child's device.

Signed in, the app has five native tabs. **Home**: the hero (a timer counting down on the box's clock with End now, the internet off at
bedtime or by hand with Turn internet on, or children online with Turn internet off), the banners (the box's scheduler is silent; an update
is ready, running or failed), the setup list, the live picture's headline with its three numbers (which opens Activity), the quick modes
(Homework, Free time, Offline break, with the timer sheet) and bedtime, which opens its own screen. **Apps**: every app by category, blocked
or allowed with a tap, Allow all and Block all, and what the box learned. **Devices**: the children's devices, paused, resumed or removed.
**Activity**: the page's live picture. Its headline (the page's verdict: blocking off, no devices, free time, devices that need a look, the
internet off, the rules set, everything paused, the rules working), a board where a light travels each query's way (into the black hole
for a no, back from the box's memory, out to the internet and back for a yes; still with Reduce Motion), Checked, Stopped and Share stopped
for the whole home over 24 hours, each child's device with its state and why, what just happened (never a domain name), the privacy notes
when the box hides names or queries, and the detail sheet (busy hours, the apps stopped most, how it works). It is polled only while
Activity or Home is in front. **My box**: the page's My box sheet, card by card. Updates (Update now, Check again, the automatic
updates at night, every phase from "starting" to "updated" or "did not work", with the page's waits: "could not reach the internet" at
20 s, a late start at 90 s, a request nobody takes withdrawn after 6 minutes, "may have stopped" after 15), how the box is doing (read
every 15 s), what it learned, its addresses with Copy, the parent password (two-factor included), backup through the share sheet and
restore from a file (with the page's safety copy), restart and shut down (each asked first, with the red button), the counter, and
About; then the language, Keep me signed in, Alerts, Setup help, Pi-hole's own page (Advanced), another box and Sign out. It reads the box
only while it is in front. Every control does on the box exactly what the page does
(`test/state/controls.test.ts`); unlike the page, the app never drops a tap while another action runs, and its bedtime form shows another
phone's change after a save.

**Widgets** (expo-widgets, iOS and Android). Small: the status line (Internet on, Internet off, Bedtime until 06:00, Free time until 18:30)
and the box's name; a tap opens Home. Medium: the status, how many lookups were stopped today, and one button, Turn internet off or Turn
internet on (Open Sinko while a timer runs), which opens the app with `sinko://internet/off` or `/on`: the app switches at once and Home
offers Undo for 5 seconds. iOS's Lock Screen (rectangular and inline): the status line. They never show a child's or a device's name. Every
load, every action and the background check give them fresh props; on iOS a timeline also redraws them when a timer ends and bedtime starts
or ends, and half an hour after the props were true they say "as of 14:05". Android has no timelines: its widgets work out what to say when
they are drawn, and the background check redraws them.

**Alerts** (My box, Alerts; local notifications only, each off until switched on, the permission asked then): the box stops answering (and
answers again), the box needs attention (box.json's heartbeat late in two looks 20 minutes apart, never during an update or right after the
box's clock jumped), a new version of Sinko, and a new device on the Wi-Fi (with the way to add it as a child's device). The phone looks in
the background (expo-background-task: every 15 minutes at the soonest, when the system allows) and as the app opens, for at most 10 seconds
and a handful of requests, and only while it is in the box's /24. A session the look opens (Keep me signed in, only for a new device and only
when no stored session is valid) is closed before it ends. Nothing leaves the home network but the update alert's question to GitHub
(`api.github.com`, only while not signed in, at most every 6 hours): the store's privacy label can say "Data Not Collected".

**Try without a box** (the find screen's last link): the whole app against a pretend box that lives in the app's memory (`src/demo/box.ts`),
with the development box's family, apps and traffic (`src/demo/seed.json`, made by `npm run build-demo`) and the development box's own
scheduler (`mock/scheduler.ts`, shared). A banner on every screen says so; nothing goes to the network (it works in airplane mode); the widgets
and the alerts leave it alone. It survives the restart for a language, and Leave goes back to the find screen. Store reviewers use it.

**Arabic and accessibility.** Arabic is laid out right to left; changing the language asks first, then starts the app again. Addresses,
versions and MAC addresses stay left to right inside Arabic sentences, names and times keep their own direction (`ltr` and `isolate` in
`src/i18n/format.ts`), and arrows that point the way the text reads turn in Arabic. Every control has a role and a name for VoiceOver and
TalkBack, and a hint where its name does not say what it does. Reading text grows with Dynamic Type and Android's font size; rows of tiles
become one a row at the largest sizes. Colours are checked against WCAG's contrast ratios in light and dark (`test/contrast.test.ts`), and
Reduce Motion stills every animation of the app's own.

Under it: the logic ported from Sinko's page (`src/core`), the API client and its host rule (`src/api`), the data model, the sign-in and the
controls (`src/state`), the strings (`src/i18n`), the design system (`src/ui`: Sinko's colours, light and dark, IBM Plex Sans Arabic, SF
Symbols and Material Symbols, haptics), the screens (`src/screens`), the widgets (`src/widgets`) and a development box (`mock/`).

## What you need

- Node 22.18 or newer (the mock box and the scripts are TypeScript that Node runs directly), npm, python3.
- Sinko next to this folder, read only: `git clone https://github.com/iret33/sinko ../sinko` (or set `SINKO_DIR`).
- For iOS: Xcode with an iOS Simulator, and CocoaPods. CocoaPods needs a UTF-8 locale: if `pod install` fails with
  `Unicode Normalization not appropriate for ASCII-8BIT`, run `export LANG=en_US.UTF-8` first. For Android: JDK 17 and the Android SDK
  (platform `android-37.0`, build tools 37.0.0, NDK 27.1.12297006, CMake 3.22.1, the emulator and a system image), with `JAVA_HOME` and
  `ANDROID_HOME` set. Android Studio brings all of it. Without it, Homebrew does: `brew install openjdk@17` and
  `brew install --cask android-commandlinetools`, then `export JAVA_HOME=/usr/local/opt/openjdk@17
  ANDROID_HOME=/usr/local/share/android-commandlinetools` (under `/opt/homebrew` on Apple silicon), `sdkmanager --licenses`, and those
  packages with `sdkmanager`.

```bash
npm install
```

## The development box

```bash
npm run mock
```

Starts Sinko's own mock Pi-hole (`../sinko/tests/mock_pihole.py --setup --web`, unchanged) behind a small proxy that fills what the
mock does not do: Pi-hole's cookie, its two-factor answers, devices that asked just now, the scheduler's timers and bedtime, the outcomes
of updates, restarts and shut-downs, and more (see [MOCK-GAPS.md](MOCK-GAPS.md)). The password is `test`.

- iOS Simulator: `127.0.0.1:8080`. Android emulator: `10.0.2.2:8080`. A development build lists the mock box on the find screen by itself.
- Dev menu: <http://127.0.0.1:8080/__dev__/> in a browser on this computer. Among other things it ends a running timer and starts and
  ends bedtime now (Clock and scheduler), and sends a child's queries, sets a privacy level or switches blocking off (Live picture).
- The parent page itself: <http://127.0.0.1:8080/> (Sinko's own `web/`), to compare with the app: both change the same box.
- Options: `npm run mock -- --open` (no password set, for the claim screen), `-- --live` (demo traffic), `-- --update 3.2.0` (a newer
  version on offer), `-- --old-box` (no `/pb/box.json`), `-- --no-terms` (the terms of use not answered yet), `-- --no-remote` (no relay and no box agent:
  box.json without `remote`), `-- --relay-port 8092` (the mock relay, 8091 by default: REMOTE-ACCESS.md), `-- --port 8090`,
  `-- --host 0.0.0.0` (lets a real phone on the Wi-Fi in).
- The mock box does not announce itself. To see the app find a box by Bonjour, start it with `-- --host 0.0.0.0` and announce it from
  this computer the way Sinko 3.2 does (`dns-sd -R sinko-test _sinko._tcp local 8080 v=1 path=/ info=/pb/box.json`): the find screen
  then lists it at this computer's Wi-Fi address, port 8080, which only Bonjour can find.

## The app

The app runs as a development build (expo-dev-client), not in Expo Go. Build and install it once, and again whenever a native module or
`app.json` changes:

```bash
npm run ios
```

```bash
npm run android
```

Each builds the native project (`ios/` and `android/` are generated and not kept in git), installs it on the simulator or emulator and
starts the JavaScript server. The native code includes react-native-zeroconf (Bonjour; on Android it also compiles mDNSResponder with the
NDK, so the first Android build takes a while), the app's own module in `modules/sinko-net`, the widgets (an iOS widget extension,
`ExpoWidgetsTarget`, sharing the App Group `group.bh.ioai.sinko` with the app; Android's providers, written over by
`plugins/with-widget-links.js` so a widget's button can open the app), local notifications and the background task. On a real iPhone the App
Group needs a signing team whose profiles carry it. Later, when only JavaScript changed, starting the server is enough:

```bash
npm start
```

The background check can be run at once in a development build on a real phone (the iOS Simulator has no background tasks). On an
iPhone: My box, Alerts, then `triggerTaskWorkerForTestingAsync()` at the bottom (`check()` there runs the same look in the app, and shows what
it did). On Android the task does not run while the app is in front, so put the app in the background and force its job: the one with a
`CONNECTIVITY` constraint in `adb shell dumpsys jobscheduler bh.ioai.sinko`, run with `adb shell cmd jobscheduler run -f bh.ioai.sinko
<job id>` (the id changes after every run). For the mock box to answer a real phone, start it with `npm run mock -- --host 0.0.0.0`.

## Tests and checks

```bash
npm test
```

- `test/core`: the ported logic, against Sinko's own fixtures (`test/fixtures`) and the cases of Sinko's own tests (`controls.test.ts`: the
  rules, Homework in and outside bedtime, the timers and their snapshot, pausing and removing a device, bedtime's checks, the hero, the banners).
- `test/api`: the API client, and the proof that it never stores or sends a cookie although the box sets one.
- `test/state`: the model against the development box (it starts one per test file, so it needs `../sinko` and python3), the way in
  (`signin.test.ts`: claim, sign in and out, two-factor, the 429s, Keep me signed in across a restart), finding the box, the language, the
  guided setup (`setup.test.ts`: every step of the list against the box, setup.done written once, adding a device, "Check this device" on a box
  whose clock is not the phone's), the check's timing on its own (`deviceCheck.test.ts`), every control of the main screens against the box
  (`controls.test.ts`: the exact writes the page sends, the box ending a timer and starting bedtime), the 30-second refresh (`refresh.test.ts`),
  and My box: against a fake box (`myBox.test.ts`: what a restore sends and says, every two-factor answer to the password check, when
  the box is read) and against the development box (`myBoxBox.test.ts`: Update now to the end, a check while offline, a restart, backups).
- `test/state/snapshot.test.ts`: the widgets' props (the hero's line and button, the box's own changes in the next day as its scheduler
  plays them, "as of", the timeline), and the widgets' own code run on a fake widget runtime, saying the same at every moment;
  `widgetFeed.test.ts`: every load and action feeds the widgets; `intents.test.ts`: the sinko:// links and Undo; `alerts.test.ts`: each alert's
  decision on a fake clock, then whole looks against the development box (fired once, cleared when over, nothing away from home, a session
  opened only when needed and closed again, the 10-second budget).
- `test/core/flows.test.ts`: what My box waits for, every way an update, a check, a restart and a shut-down can go, on a fake clock.
- `test/i18n.test.ts`: both languages have the same words, every word a screen asks for exists, and the Local Network prompt.
- `test/content.test.ts`: the router guides are bundled and up to date, and one is shown only once it is filled in.
- `test/state/demo.test.ts`: the demo box against the app's own connection, model, controls and live picture (the family, the controls, the
  scheduler ending a timer, the traffic and a child's lookups stopped as Pi-hole stops them, a restart, a backup), demo mode starting,
  surviving a restart and leaving; and the phone's own fetch() is never called.
- `test/contrast.test.ts`: every pair of colours the screens draw, light and dark, against WCAG 2.2's ratios. `test/a11y.test.ts`: every
  control of the screens has a role and a name. `test/store.test.ts`: the store texts within the stores' limits and Sinko's selling guide.

```bash
npm run check
```

Types (the app, the tests, and the mock and scripts, each with its own tsconfig), lint, and the tests.

## Keeping up with Sinko

```bash
npm run sync-contract
```

Copies `tests/fixtures/state-cases.json` and `tests/fixtures/learned-rule-cases.json` from `../sinko` into `test/fixtures`, and records
Sinko's version, commit and a checksum of each file in `test/fixtures/sinko-contract.json`. A test fails when a fixture was edited by hand.
The app follows Sinko's `master` from commit `ec04916a` on (box.json's `api`, `boxId` and `hostname`, and Bonjour): keep `../sinko` at
least there.

```bash
npm run sync-strings
```

Copies the page's words (English and Arabic) into `src/i18n/sinko-strings.json`.

## The demo box, the icons and the store

```bash
npm run build-demo
```

Starts the development box, sets it up as a parent would (two children's devices, three apps blocked, bedtime on school nights, an address the
box learned) and writes what the app reads to `src/demo/seed.json`, the demo box's data. Run it again when Sinko's catalogue or the mock changes.

```bash
npm run build-icons
```

Draws the app's icons (iOS light, dark and tinted; Android adaptive, background and monochrome; the notification icon), the splash and Google
Play's icon and feature graphics from Sinko's own `web/icon.svg` and wordmarks (macOS: AppKit draws the SVGs). Native config changes need a new
native build (`npx expo prebuild --clean`, then `npm run ios` / `npm run android`).

```bash
npm run screenshots
```

The stores' screenshots through the demo, in English and Arabic, with Maestro (`store/screenshots/demo.yaml`), for every size the stores ask
for: `store/screenshots/<locale>/<device>/`. It needs Release builds (`npx expo run:ios --configuration Release`, `npx expo run:android
--variant release`), the iOS Simulators it names, an Android emulator and Maestro with JDK 17 (see the script's header).

`store/` also holds the store texts (`store/drafts`, see its README), the app's privacy statement for the maintainer to publish
(`store/privacy-app.md`) and Google Play's graphics (`store/assets`). The iOS privacy manifest and `ITSAppUsesNonExemptEncryption` are in
`app.json` (`ios.privacyManifests`, `ios.config`). What changed, version by version: [CHANGELOG.md](CHANGELOG.md). How a version reaches
the testers (EAS Build, TestFlight's internal testing with asc, Google Play's internal track): [RELEASING.md](RELEASING.md).

## The box's page and its QR code

The QR code printed on the box opens <https://iret33.github.io/sinko-app/>: the App Store, Google Play, a setup guide for someone who has never
set up a gadget (English and Arabic, with the app's own words for every button) and a message to copy into an AI that helps one step at a
time. It is `docs/`, which GitHub Pages serves from the `gh-pages` branch (`git subtree push --prefix docs origin gh-pages`, see
[docs/README.md](docs/README.md)); the store links are in `docs/links.js`, so they change without reprinting a box.

```bash
npm run box-qr
```

Makes the code and a label with it in `print/` (SVG, PNG, PDF; macOS: CoreImage, CoreText and Vision, which reads every file back) for the
address in `package.json`. What to send the printer, and how big: [print/README.md](print/README.md).

## Router guides

The router screen has room for a guide of its own for the routers Batelco, Zain and stc give to homes: `src/content/routers/<brand>.<lang>.md`,
with pictures in `src/content/routers/screenshots/`. They are placeholders until someone writes them from a real router (the format, and
what "ready" means, are in [src/content/routers/README.md](src/content/routers/README.md)); until then the screen shows the steps for every
router. After any change there:

```bash
npm run build-guides
```

## Layout

| Folder | What |
|---|---|
| `app/` | Routes (expo-router): `index.tsx` shows the screen of the way in that the connection is at; `(tabs)/` the five tabs once signed in (`home/` with `bedtime`, `apps/`, `devices/`, `activity/`, `box/` with `alerts`), `timer.tsx` the timer sheet, `+native-intent.tsx` the sinko:// links, `live-detail.tsx` the live picture's detail sheet, `setup/` the guided setup (the list, `router`, `by-hand`), `add-device.tsx` adding a child's device. |
| `src/core` | Sinko's logic, ported from `web/pb-core.js`, `web/pb-box.js` and `web/app.js`. No React. Each function names its original. |
| `src/api` | `call(method, path, options)`, the box's clock, `ApiError`, and the host rule (`hosts.ts`): only private IPv4 addresses. |
| `src/state` | The model of a box (`load`, `run`, `putGroup`, `putClient`, `flushDns`, `writeState`), the list of boxes, the sessions, the way in (`connection.ts`, `auth.ts`), finding the box (`discovery.ts`, `native.ts`), what a box's version allows (`compat.ts`), the language (`language.ts`), the guided setup (`setup.ts`), "Check this device" (`deviceCheck.ts`), the main screens' actions (`controls.ts`), the 30-second refresh (`refresh.ts`), what each load is watched for (`watch.ts`: the scheduler silent, requests nobody picks up), the live picture (`live.ts`), My box (`myBox.ts`, with the phone's side of backups in `files.ts`), the widgets' props (`snapshot.ts`, fed by `widgetFeed.ts`), links from outside (`intents.ts`, taken by `app/+native-intent.tsx`), the alerts (`alerts.ts`, with the phone's side, notifications and the background task, in `background.ts`) and the demo (`demo.ts`). |
| `src/widgets` | The widgets (expo-widgets): `layouts.ios.tsx` (SwiftUI) and `layouts.android.tsx` (Glance), each one function that runs in the widget's own runtime, and `index.ts`, which gives them their props. |
| `plugins/` | The app's own config plugins: `with-widget-links.js` (Android widgets' buttons open sinko:// links), `with-text-width.js` (Android's text views break lines where React Native measured them). |
| `src/content` | The router guides (`routers/`, bundled into `routers/guides.ts` by `npm run build-guides`) and how they are read (`guide.ts`). |
| `src/demo` | The demo box (`box.ts`: Pi-hole's API, the traffic and the scheduler, in memory), its data (`seed.json`, from `npm run build-demo`) and its backup file (`zip.ts`). |
| `src/i18n` | The strings (`en.ts`, `ar.ts`: the page's, then the app's own) and `t()`, the times, lists and day names in words (`format.ts`), and the Intl parts Hermes lacks (`intl.ts`: RelativeTimeFormat, ListFormat and NumberFormat's units, English and Arabic). |
| `src/ui` | Design tokens (Sinko's colours, light and dark, radii, the font), the components, the icons (SF Symbols on iOS, Material Symbols on Android) and the haptics. |
| `src/screens` | The screens: find the box, the box does not answer, setup not finished, choose the password, sign in, the five tabs (My box's cards are in `myBoxParts.tsx`), the guided setup, the router guide, Sinko on one device, adding a child's device. |
| `assets/fonts` | IBM Plex Sans Arabic 400, 600 and 700, the page's font, as TrueType from IBM's release (`@ibm/plex-sans-arabic@1.1.0`), with its licence (`OFL.txt`, SIL Open Font License 1.1). Built into the app by expo-font (`app.json`). |
| `modules/sinko-net` | The app's own native module (Expo Modules API): the IPv4 addresses a name resolves to, for the host rule. |
| `locales/` | The Local Network prompt in English and Arabic (iOS). |
| `mock/` | The development box. `scheduler.ts` is shared with the demo box. |
| `store/` | The store texts, the app's privacy statement, Google Play's graphics, and the screenshots with their Maestro flow. |
| `docs/` | The box's page, served by GitHub Pages from `gh-pages`: the store links, the setup guide and the message for an AI. |
| `print/` | The QR code on the box and its label, from `npm run box-qr`. |
| `scripts/` | `sync-contract`, `sync-strings`, `build-guides`, `build-demo`, `build-icons` (with `brand/render.swift`), `box-qr.swift` and `screenshots`. |
| `test/` | The tests and Sinko's fixtures. |
