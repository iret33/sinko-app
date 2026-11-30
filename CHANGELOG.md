# Changelog

What changed in the Sinko app, version by version, newest first. Sinko itself (the box) has its own changelog in
[its repository](https://github.com/iret33/sinko); the app follows Sinko's `master` from commit `ec04916a` on (see README.md, "Keeping up
with Sinko").

## Unreleased

### Reach from away

- **Turn off for this phone** forgets the pairing only once the box has been told. Before, a box that could not be told (its agent not
  ready, as on Sinko 3.4.0 and 3.4.1 for a few minutes after Pi-hole did not answer, or the relay or the box offline) kept listing the
  phone and accepting its key, while the app said Off. Now the pairing stays and the card says the box did not answer: try again, or
  **Turn off on this phone only**, after which the card says the box still lists the phone and where to remove it on the box's page.
- Trying again reads box.json again by itself, and after turning it off the card stays, offering to turn it on again (it disappeared until
  My box was opened again).
- A pairing this phone has no key for (a phone set up from a backup, for example) still goes at the first try from away, but no longer
  silently: My box says it went off without telling the box, which still lists the phone. That note, like the one after Turn off on this
  phone only, stays until the phone is turned on again or the parent closes it.

## 1.1.0 (not released yet)

### Reach from away

- **Reach from away** (My box): pairs this phone with the box at home, then controls it from mobile data or another Wi‑Fi through Sinko's
  relay. Every request is encrypted end to end between the phone and the box (Noise IK: X25519, ChaCha20‑Poly1305, SHA‑256), so the relay
  passes along what it cannot read; the phone's key stays in its keychain. Off unless the parent turns it on; offered only by a box whose
  Sinko has the remote agent (box.json `remote`). REMOTE-ACCESS.md has the design, proposals/sinko-remote-access.md the box's part.
- Home first: the app asks the box at home and goes through the relay only when home does not answer, and looks for home again while away.
  A line says "Away from home" on every screen. Choosing the first password, the router steps, "Check this device" and restoring a backup
  stay home only; shutting the box down from away asks once more.
- The host rule is unchanged: at home, private home-network addresses only; away, requests go to the relay's fixed address and nowhere else.

## 1.0.0 (not released yet)

The first version, for iPhone, iPad and Android, in English and Arabic.

### The way in

- Finds the box on the home Wi‑Fi (Bonjour, `sinko.local`, a scan of the Wi‑Fi) or at an address typed by hand, and knows it again by its
  number when the router gives it a new address.
- Chooses the parent password of a new box, or signs in, with two-factor codes; Keep me signed in keeps the password in the phone's secure
  storage, on this phone only.
- The terms of use of Sinko 3.2.1, before the tabs, until the parent agrees on that box: the same four points as the box's page, its
  links to the full terms and the privacy statement, and the two choices that start switched on (learning new addresses of blocked apps,
  and the anonymous counter where the box has one). One write stores the answer. A box older than 3.2.1 never asks.
- Talks only to private home-network addresses (10/8, 172.16/12, 192.168/16), whatever a name resolves to.
- **Try without a box**: the whole app against a pretend box in the app's own memory, with the development box's family, apps and
  traffic and its scheduler, a "Demo" banner on every screen and no network at all (it works in airplane mode). For store reviewers, and for
  parents deciding whether to buy a box. It survives the restart for a language and leaves to the find screen.

### Setting up

- The guided setup, then the page's setup list on Home until it is done: the router (with a live check that a device uses the box), Sinko on
  one device by hand (with Check this device) and the first child's device. (The counter question moved to the terms of use, as on Sinko
  3.2.1's page.)

### Every day

- Home: the hero (a timer counting down on the box's clock, the internet off at bedtime or by hand, children online), the box's banners, the
  live picture's headline and numbers, Homework, Free time and Offline break, and bedtime.
- Apps: every app of the catalogue by category, blocked or allowed with a tap, Allow all and Block all, and what the box learned.
- Devices: the children's devices, paused, resumed or removed, with the warning when another rule overrides one.
- Activity: the live picture, its board, Checked, Stopped and Share stopped over 24 hours, each device's state and why, what just happened
  (never a site's name), and the detail sheet.
- My box: updates, how the box is doing, what it learned, its addresses, the parent password, backup and restore, restart and shut down,
  the counter and About; the language, Keep me signed in, Alerts, Setup help and Pi-hole's own page.
- A change applies at once and never stops the internet: like Sinko 3.3.2's page, the app no longer restarts the box's Pi-hole after an
  Allow or Block, the big key, a timer, a pause or a device added or removed (`POST /api/action/restartdns`). On an Orange Pi Zero 3 each
  restart left every device at home without answers for about two seconds.
- Widgets for the Home Screen and the Lock Screen, with Turn internet off or on and Undo; never a child's or a device's name.
- Alerts, each off until switched on: the box stops answering, needs attention, has a new version, or a new device joins the Wi‑Fi. Local
  notifications only, looked for in the background only while on the box's Wi‑Fi.

### Keeping up with Sinko 3.2.1

- The shared state's new `terms` field is read and written back like every other (until now any change from the app dropped it, and the
  box's page asked for the terms again). A restore keeps the box's own answer. My box's About links to the terms of use.
- The page's words, the contract's test cases and the line numbers in the port's comments are Sinko 3.2.1's. The development box answers
  the terms at the start, unless `--no-terms`.

### Arabic, right to left, and accessibility

- Arabic laid out right to left. Changing the language asks first, then starts the app again (the direction only changes at start).
- Addresses, versions, MAC addresses and percentages stay left to right inside Arabic sentences; names and times keep the direction of
  their own words ("03:28 م" stays in its Arabic order); arrows that point the way the text reads turn in Arabic, on Android too.
- IBM Plex Sans Arabic, the page's font, in three weights.
- Every control says what it is to VoiceOver and TalkBack, and what it does where its name alone does not (a hint).
- Dynamic Type and Android's font size: reading text grows all the way; tiles that sit two or three across become one a row at the largest
  sizes; titles, the hero's clock and the live board stop growing before they would be cut off.
- Contrast checked in light and dark against WCAG 2.2 (`test/contrast.test.ts`): a paused device's state in dark mode, the warning state,
  the edges of text fields and switches, and the hero's Free time green were too faint and are darker or lighter now.
- Reduce Motion: the live board's packets stand still, numbers do not count up and the update bar does not move; the system's own
  transitions follow the phone's setting.
- Found on the simulators and the emulator, and fixed: the timer sheet scrolls at the largest text sizes (Start was out of reach); the demo
  banner keeps to two lines there instead of filling the screen; the tabs' headers no longer leave a gap under the demo banner on Android.
- Arabic on Android, fixed: a text no longer loses its last word ("إضافة جهاز" showed "إضافة", "آيباد سارة" on the live board showed
  "آيباد"), because Android 15 breaks lines by the letters' drawn shapes and React Native measures them by their advances, and the app's theme
  now has Android break them by advances too (`plugins/with-text-width.js`); a final ي keeps its dots under a short line ("علي" read
  "على"), with room under the last line of every text that sets its line height. iOS was not affected.

### The stores

- The icons and the splash from Sinko's logo: iOS light, dark and tinted, Android's adaptive and themed (monochrome) icons, the
  notification icon, and the splash on lagoon (`npm run build-icons`, from Sinko's own SVGs). Google Play's hi-res icon and feature graphics
  in English and Arabic.
- iOS privacy manifest with only the required-reason APIs the app and its libraries use (user defaults, also in the widgets' App Group;
  file timestamps; system boot time; disk space, which expo-file-system contains), no tracking and no data collected.
  `ITSAppUsesNonExemptEncryption` is `NO`. Android no longer asks for the external-storage permissions the template added.
- The privacy statement for the app, in English and Arabic (`store/privacy-app.md`), and the store texts (`store/drafts`), checked against
  the stores' limits and Sinko's selling guide (`test/store.test.ts`).
- Screenshots of every size the stores ask for, in both languages, through the demo (`npm run screenshots`, with Maestro).
