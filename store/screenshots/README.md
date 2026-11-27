# Store screenshots

Made by `npm run screenshots` (`scripts/screenshots.mts`), which runs the Maestro flow `demo.yaml` through **Try without a box** on every
device below, once in English and once in Arabic (the flow switches the language with the find screen's link, as a parent would). The demo
box has the same family every time, and makes no request to any network. Each set has six screens: Home, Apps, Activity, Devices, Bedtime
and My box. The "Demo" banner stays on them: it is what the app shows.

| Folder | Device | Size (portrait) | Store, and why |
|---|---|---|---|
| `<locale>/iphone-6.9` | iPhone 17 Pro Max | 1320 × 2868 | App Store: the 6.9" set (required unless a 6.5" set is given) |
| `<locale>/iphone-6.3` | iPhone 17 Pro | 1206 × 2622 | App Store: "iPhone with Dynamic Island, medium", now required too |
| `<locale>/ipad-13` | iPad Pro 13-inch (M5) | 2064 × 2752 | App Store: required, because the app runs on iPad |
| `<locale>/android-phone` | emulator, 420 dpi | 1080 × 1920 | Google Play phones: 9:16 at 1080 px, so the app can be shown in recommendations |
| `<locale>/android-tablet-7` | emulator, 240 dpi | 1080 × 1920 | Google Play 7" tablets (large screens: 4 or more, 9:16, at least 1080 px) |
| `<locale>/android-tablet-10` | emulator, 280 dpi | 1440 × 2560 | Google Play 10" tablets |

Locales: `en-GB` and `ar` (upload `ar` as App Store Connect's Arabic, `ar-SA`). Both stores take PNG without transparency; the simulator's
and the emulator's screenshots have none. The status bars are set to 9:41, full battery and full signal for the run.

Requirements checked on 25 October 2026 against Apple's
[screenshot specifications](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications) and Google
Play's [preview assets](https://support.google.com/googleplay/android-developer/answer/9866151). Check them again before each submission.

## With headlines, for the store listings

`npm run store-headers` (`scripts/store-headers.mts`) puts a short headline above each of these screenshots and writes them, at the same
sizes, to `store/screenshots-headed/<locale>/<device>/`: the app's lagoon behind, the headline in IBM Plex Sans Arabic Bold, and the
screenshot in Apple's device frame for the App Store sizes (iPhone 17 Pro Max, iPhone 17 Pro, iPad Pro 13), unframed for Google Play. These
are the ones to upload. The headlines are in `store/drafts/screenshot-headlines.json`, one per screen and language, kept to a short phrase
that adds to the picture, as Apple's [asset best practices](https://developer.apple.com/app-store/asset-best-practices/) ask.

It needs Koubou 0.20.0 (`pip install koubou==0.20.0`, then `kou setup-frames` once) in the Python named by `KOUBOU_PYTHON` (default
`python3`), and runs it through `scripts/koubou-tall.py`: Koubou's text lines are otherwise too short for Arabic, and cut off the dots and
tails below the line. Check a set with `asc screenshots validate --path store/screenshots-headed/en-GB/iphone-6.9 --device-type
APP_IPHONE_67` (`APP_IPHONE_61` for 6.3", `APP_IPAD_PRO_3GEN_129` for the iPad).
