// Arabic text on Android, where the emulator showed "آيباد سارة" as "آيباد" and "علي" as "على" (CHANGELOG.md):
// - plugins/with-text-width.js: the text views break their lines where React Native measured them (no useBoundsForWidth);
// - descent() (src/ui/theme.ts): room under a text's last line for the dots of ي, on Android only, and every text that sets a line height
//   takes it (the Text component does it itself).
import { PixelRatio, Platform } from 'react-native';

import { descent } from '../src/ui/theme';
import { elements, source, sourceFiles } from './helpers';

// The phone of the screenshots: 420 dpi, so a point is 2.625 pixels.
jest.mock('react-native', () => ({
  Platform: { OS: 'android' },
  PixelRatio: { fontScale: 1, getFontScale() { return this.fontScale; }, roundToNearestPixel: (n: number) => Math.round(n * 2.625) / 2.625 },
  useColorScheme: () => 'light',
}));
const platform = Platform as { OS: string };
const ratio = PixelRatio as unknown as { fontScale: number };

afterEach(() => { platform.OS = 'android'; ratio.fontScale = 1; });

/** How far IBM Plex Sans Arabic draws under the baseline ("سي" in Bold, 521 of 1000), and what a line of this height leaves there. */
const DEEPEST = 0.53;
const given = (size: number, line: number) => 0.415 * size + (line - 1.5 * size) / 2;

test('nothing on iOS, which draws past a text’s edge', () => {
  platform.OS = 'ios';
  expect(descent(12, 15)).toEqual({});
});

test.each([[12, 15], [13, 19], [15, 22], [17, 24], [24, 32], [32, 42]])('%d on %d: room for the dots of ي, and nothing moves', (size, line) => {
  const { paddingBottom = 0, marginBottom = 0 } = descent(size, line);
  expect(given(size, line) + paddingBottom).toBeGreaterThanOrEqual(DEEPEST * size);
  expect(marginBottom).toBe(-paddingBottom);
  expect(Math.abs(paddingBottom * 2.625 - Math.round(paddingBottom * 2.625))).toBeLessThan(1e-9);    // a whole number of pixels
});

test('the room grows with the phone’s text size, up to the text’s own limit', () => {
  const at1 = descent(12, 15).paddingBottom!;
  ratio.fontScale = 1.3;
  const at13 = descent(12, 15);
  ratio.fontScale = 2;
  expect(descent(12, 15).paddingBottom!).toBeGreaterThan(at1);
  expect(given(24, 30) + descent(12, 15).paddingBottom!).toBeGreaterThanOrEqual(DEEPEST * 24);
  expect(descent(12, 15, 1.3)).toEqual(at13);
});

test('nothing where the line is tall enough', () => {
  expect(descent(12, 21)).toEqual({});
});

test.each(sourceFiles(['screens', 'ui']))('%s: a text in the app’s font with its own line height leaves room for ي', (f) => {
  elements(source(f), 'RNText')
    .filter((el) => /lineHeight:/.test(el) && /font\(/.test(el) && !/tabular-nums/.test(el))      // digits have nothing under the line
    .forEach((el) => expect(el).toMatch(/descent\(/));
});

test('Android’s text views break lines by advances, as React Native measures them', async () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const withTextWidth = require('../plugins/with-text-width');
  const config = withTextWidth({ name: 'Sinko', slug: 'sinko' });
  const styles = { resources: { style: [{ $: { name: 'AppTheme', parent: 'Theme.AppCompat.DayNight.NoActionBar' }, item: [] }] } };
  const out = await config.mods.android.styles({ modResults: styles, modRequest: {} });
  type Style = { $: { name: string; parent?: string }; item: { _: string; $: { name: string } }[] };
  const style = (name: string) => (out.modResults.resources.style as Style[]).find((s) => s.$.name === name)!;
  const item = (s: Style, name: string) => s.item.find((i) => i.$.name === name)?._;
  expect(item(style('AppTheme'), 'android:textViewStyle')).toBe('@style/SinkoTextView');
  expect(style('SinkoTextView').$.parent).toBe('android:Widget.Material.TextView');
  expect(item(style('SinkoTextView'), 'android:useBoundsForWidth')).toBe('false');
});
