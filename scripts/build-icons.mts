// npm run build-icons: the app's icons and splash, and the stores' icon and feature graphics, from Sinko's own logo and wordmarks
// (../sinko/web/icon.svg, docs/img/wordmark-en.svg and wordmark-ar.svg: the project's marks, see Sinko's TRADEMARK.md). The logo's paths
// are read from Sinko's file, so a change of the logo there reaches the app by running this again. macOS only: the SVGs are drawn by
// AppKit (scripts/brand/render.swift).
//
//   assets/icon.png                     iOS (light) and the fallback: the logo, full bleed (iOS rounds the corners itself), no alpha channel
//   assets/icon-dark.png                iOS dark: the house in the dark scheme's lagoon on nothing (iOS puts its own dark behind it)
//   assets/icon-tinted.png              iOS tinted: the house in white on nothing (iOS colours it)
//   assets/android-icon-foreground.png  Android adaptive icon: the house inside the safe circle (66 of 108 dp)
//   assets/android-icon-background.png  lagoon
//   assets/android-icon-monochrome.png  Android 13's themed icon: the house alone
//   assets/splash-icon.png              the splash: the house in white, on lagoon (app.json's expo-splash-screen)
//   assets/notification-icon.png        Android's notification icon: the house in white on nothing
//   assets/favicon.png                  the web favicon (unused by the phones)
//   store/assets/play-icon-512.png      Google Play's hi-res icon
//   store/assets/feature-graphic-<lang>.png  Google Play's feature graphic (1024 × 500), the logo and the wordmark
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sinko = resolve(root, process.env.SINKO_DIR || '../sinko');
const LAGOON = '#0F766E', LAGOON_DARK = '#2BA597';

const logo = readFileSync(join(sinko, 'web', 'icon.svg'), 'utf8');
const paths = [...logo.matchAll(/<path d="([^"]+)"/g)].map((m) => m[1]);
if (paths.length !== 3) throw new Error('Sinko’s web/icon.svg is not the logo this script knows (a house, its door and the signal): ' + paths.length + ' paths');
const [HOUSE, DOOR, WAVES] = paths;
/** The house and the signal fit in a circle of this radius about this centre, in the logo's 512 units (the house's corners are farthest). */
const CX = 256, CY = 254.5, R = 210;

/**
 * The house, its door, and the signal, in `color`; on `bg` (the door painted in it, as Sinko's own SVG does) or on nothing (the door cut
 * out). `radius`: how much of the shorter side the glyph's circle takes.
 */
function glyph(color: string, opts: { bg?: string; radius: number; size?: [number, number]; rounded?: boolean }): string {
  const [w, h] = opts.size || [512, 512];
  // The view is R / radius logo units across its shorter side, so the glyph's circle takes `radius` of it.
  const vw = (R / opts.radius) * (w / Math.min(w, h)), vh = (R / opts.radius) * (h / Math.min(w, h));
  const vx = CX - vw / 2, vy = CY - vh / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vx} ${vy} ${vw} ${vh}" width="${w}" height="${h}">
<defs><mask id="door" maskUnits="userSpaceOnUse" x="${vx}" y="${vy}" width="${vw}" height="${vh}">
<rect x="${vx}" y="${vy}" width="${vw}" height="${vh}" fill="#fff"/><path d="${DOOR}" fill="#000"/></mask></defs>
${opts.bg ? `<rect x="${vx}" y="${vy}" width="${vw}" height="${vh}" fill="${opts.bg}"${opts.rounded ? ` rx="${112 * vw / 512}"` : ''}/>` : ''}
<path d="${HOUSE}" fill="${color}" stroke="${color}" stroke-width="30" stroke-linejoin="round"${opts.bg ? '' : ' mask="url(#door)"'}/>
${opts.bg ? `<path d="${DOOR}" fill="${opts.bg}"/>` : ''}
<path d="${WAVES}" fill="none" stroke="${color}" stroke-width="26" stroke-linecap="round"/>
</svg>`;
}

/** A wordmark of Sinko's in one colour (its own style asks for lagoon, or the dark scheme's). */
function wordmark(lang: 'en' | 'ar', color: string): { body: string; w: number; h: number } {
  const svg = readFileSync(join(sinko, 'docs', 'img', 'wordmark-' + lang + '.svg'), 'utf8');
  const box = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg);
  if (!box) throw new Error('wordmark-' + lang + '.svg has no viewBox');
  const body = svg.replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '').replace(/<title[^>]*>.*?<\/title>/, '').replace(/<style>.*?<\/style>/, '')
    .replace(/currentColor/g, color);
  return { body, w: +box[1], h: +box[2] };
}

/** The feature graphic: the logo and the wordmark, white on lagoon, centred (Arabic: the wordmark first, from the right). */
function feature(lang: 'en' | 'ar'): string {
  const W = 1024, H = 500, logoSize = 200, gap = 44;
  const m = wordmark(lang, '#FFFFFF');
  const markH = lang === 'ar' ? 150 : 118, markW = m.w * markH / m.h;
  const total = logoSize + gap + markW, x0 = (W - total) / 2;
  const logoX = lang === 'ar' ? x0 + markW + gap : x0, markX = lang === 'ar' ? x0 : x0 + logoSize + gap;
  const g = glyph('#FFFFFF', { radius: 0.5 }).replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '');
  const s = logoSize / (2 * R);        // the glyph's viewBox is 2R wide at radius 0.5
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
<rect width="${W}" height="${H}" fill="${LAGOON}"/>
<g transform="translate(${logoX} ${(H - logoSize) / 2}) scale(${s}) translate(${R - CX} ${R - CY})">${g}</g>
<g transform="translate(${markX} ${(H - markH) / 2}) scale(${markH / m.h})">${m.body}</g>
</svg>`;
}

const tmp = mkdtempSync(join(tmpdir(), 'sinko-icons-'));
const render = join(root, 'scripts', 'brand', 'render.swift');
function png(name: string, svg: string, w: number, h: number, opaque?: boolean) {
  const file = join(tmp, name.replace(/\//g, '_') + '.svg');
  writeFileSync(file, svg);
  mkdirSync(dirname(join(root, name)), { recursive: true });
  execFileSync('swift', [render, file, join(root, name), String(w), String(h)].concat(opaque ? ['opaque'] : []), { stdio: 'inherit' });
  console.log(name + ' ' + w + '×' + h);
}

png('assets/icon.png', glyph('#FFFFFF', { bg: LAGOON, radius: 0.41 }), 1024, 1024, true);
png('assets/icon-dark.png', glyph(LAGOON_DARK, { radius: 0.41 }), 1024, 1024);
png('assets/icon-tinted.png', glyph('#FFFFFF', { radius: 0.41 }), 1024, 1024);
png('assets/android-icon-foreground.png', glyph('#FFFFFF', { radius: 0.29 }), 1024, 1024);
png('assets/android-icon-background.png', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8" width="8" height="8"><rect width="8" height="8" fill="${LAGOON}"/></svg>`, 1024, 1024, true);
png('assets/android-icon-monochrome.png', glyph('#FFFFFF', { radius: 0.29 }), 1024, 1024);
png('assets/splash-icon.png', glyph('#FFFFFF', { radius: 0.48 }), 1024, 1024);
png('assets/notification-icon.png', glyph('#FFFFFF', { radius: 0.46 }), 96, 96);
png('assets/favicon.png', glyph('#FFFFFF', { bg: LAGOON, radius: 0.41, rounded: true }), 48, 48);
png('store/assets/play-icon-512.png', glyph('#FFFFFF', { bg: LAGOON, radius: 0.41 }), 512, 512, true);
png('store/assets/feature-graphic-en.png', feature('en'), 1024, 500, true);
png('store/assets/feature-graphic-ar.png', feature('ar'), 1024, 500, true);
