// Contrast, light and dark: every pair of colours the screens draw words or controls in (src/ui/palette.ts), against WCAG 2.2's ratios:
// 4.5:1 for text (1.4.3), 3:1 for large text (24 px, or 19 px bold) and for what tells a control apart (1.4.11). Text drawn with an
// opacity (the hero's softer white) is checked as the colour it really is on its background.
import { dark, HERO_FREE, heroColors, light, type Palette } from '../src/ui/palette';

function luminance(hex: string): number {
  const n = parseInt(hex.slice(1, 7), 16);
  return [n >> 16, (n >> 8) & 255, n & 255].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
}
export function ratio(a: string, b: string): number {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
/** `fg` at opacity `alpha` over `bg`. */
function over(fg: string, bg: string, alpha: number): string {
  const f = parseInt(fg.slice(1), 16), b = parseInt(bg.slice(1), 16);
  const ch = (s: number) => Math.round(((f >> s) & 255) * alpha + ((b >> s) & 255) * (1 - alpha));
  return '#' + [16, 8, 0].map((s) => ch(s).toString(16).padStart(2, '0')).join('');
}

const TEXT = 4.5, LARGE = 3, UI = 3;
const WHITE = '#FFFFFF';

/** [what, foreground, background, the ratio it needs]. */
function pairs(c: Palette): [string, string, string, number][] {
  const heroes = (['on', 'off', 'free', 'block'] as const).flatMap((tone) => heroColors(c, tone).map((bg, i) => [tone + ' ' + i, bg] as const));
  return [
    ['words on the screen', c.ink, c.pearl, TEXT],
    ['words on a card', c.ink, c.surface, TEXT],
    ['small words on the screen', c.ink2, c.pearl, TEXT],
    ['small words on a card', c.ink2, c.surface, TEXT],
    ['a link on the screen', c.lagoonInk, c.pearl, TEXT],
    ['a link on a card', c.lagoonInk, c.surface, TEXT],
    ['a notice', c.lagoonInk, c.lagoonSoft, TEXT],
    ['a warning', c.duneInk, c.dune, TEXT],
    ['an error notice, a blocked app', c.coralInk, c.coralSoft, TEXT],
    ['an error under a field', c.coralInk, c.surface, TEXT],
    ['the primary button', WHITE, c.primary, TEXT],
    ['the red button, the Paused tag', c.onCoral, c.coral, TEXT],
    ['a chosen chip, a night', WHITE, c.pickOn, TEXT],
    ['a chosen length of the timer', WHITE, c.primary, TEXT],
    ['the toast', c.pearl, c.ink, TEXT],
    ['the red toast', c.onCoral, c.coral, TEXT],
    ['a device that is working', c.lagoonInk, c.surface, TEXT],
    ['a device that is paused or offline', c.nightInk, c.surface, TEXT],
    ['a device that needs a look', c.duneInk, c.surface, TEXT],
    ['the live pill', c.ink2, c.line, TEXT],
    ['the demo banner', WHITE, c.night, TEXT],
    ['the demo banner’s Leave', '#7FD3C8', c.night, TEXT],
    ['the demo badge', c.duneInk, c.dune, TEXT],
    ['a tab', c.lagoon, c.surface, TEXT],
    ['the hero’s button (on)', '#17302E', WHITE, TEXT],
    ['the hero’s button (off)', c.night, WHITE, TEXT],
    ['Stopped, big', c.coral, c.surface, LARGE],
    ['the edge of a text field on a card', c.field, c.surface, UI],
    ['the edge of a text field on the screen', c.field, c.pearl, UI],
    ['a switch that is off, on a card', c.field, c.surface, UI],
    ['a step not done yet', c.ink2, c.surface, UI],
    ...heroes.flatMap(([tone, bg]) => [
      ['the hero’s title (' + tone + ')', WHITE, bg, TEXT] as [string, string, string, number],
      ['the hero’s softer lines (' + tone + ')', over(WHITE, bg, 0.92), bg, TEXT] as [string, string, string, number],
    ]),
  ];
}

describe.each([['light', light], ['dark', dark]] as const)('%s', (_name, c) => {
  test.each(pairs(c))('%s', (_what, fg, bg, need) => {
    expect(Math.floor(ratio(fg, bg) * 100) / 100).toBeGreaterThanOrEqual(need);
  });
});

test('the action toast’s link (each scheme’s own colour on its ink)', () => {
  expect(ratio('#7FD3C8', light.ink)).toBeGreaterThanOrEqual(TEXT);
  expect(ratio('#0B5A54', dark.ink)).toBeGreaterThanOrEqual(TEXT);
});

test('free time starts dark enough for white words', () => {
  expect(ratio(WHITE, HERO_FREE)).toBeGreaterThanOrEqual(TEXT);
});
