# The QR code on the box

It opens **<https://iret33.github.io/sinko-app/>**: the box's page (the App Store, Google Play, the setup guide and the message for an AI),
which is `docs/` in this repository. The code names only that page, so the store links, the guide and the help contact can change at any
time without reprinting a box. The page's address is what can never change: keep this repository's name and the `iret33` account as they are
(GitHub does not forward a renamed account's or repository's pages), or, if the site ever moves to a domain of its own, set it as the Pages
site's custom domain so that GitHub forwards the old address.

| File | For |
|---|---|
| `sinko-qr.svg` | The box's artwork: the code alone, vector, black on white, with its quiet zone (the white border, 4 modules). 30 mm wide as it opens. |
| `sinko-qr.png` | The same as a picture, 1312 × 1312 pixels. |
| `sinko-qr-label.pdf` | A ready label, 46 × 62 mm: the code, "Scan to set up Sinko" in English and Arabic, and the address to type. Fonts embedded. |
| `sinko-qr-label.png` | The label at 600 dpi. |

For the printer:

- **At least 25 mm wide, 30 mm or more is better**, the white border included. Bigger is fine.
- Dark on light only: black (or a very dark colour) on white or a pale background. Never white on dark, never on a photo or a pattern.
- Keep the white border clear of anything else, and do not stretch, round or put a logo over the code.
- Flat, not across a fold or an edge of the box, and not under a shiny film that reflects light.
- Before printing a batch, print one, and scan it with an iPhone and an Android phone (the camera app is enough): it must open the page.

The code is version 4 (33 × 33 modules) at error correction level Q: a quarter of it can be scuffed or covered and it still scans.
`npm run box-qr` makes the four files again (macOS: `scripts/box-qr.swift`), and reads each one back, refusing any that does not scan as
exactly the address in `package.json`.
