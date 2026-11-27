// The design tokens, from Sinko's page (web/style.css :root and its dark scheme), so the app and the page look like one product. The
// colours follow the phone's dark mode (src/ui/palette.ts, where test/contrast.test.ts checks every pair the screens draw). The font is
// the page's, IBM Plex Sans Arabic (assets/fonts, SIL OFL: assets/fonts/OFL.txt), built into the app by expo-font's config plugin (app.json).
import { PixelRatio, Platform, useColorScheme } from 'react-native';

import { dark, light, type Palette } from './palette';

export { dark, HERO_FREE, heroColors, light, type Palette } from './palette';

/**
 * The live picture's board (web/style.css .stage, and its dark scheme): a printed circuit board with copper traces, chips for the devices
 * and the box, a connector for the internet, and the signals' colours (amber on its way, green with an answer, blue from the box's memory,
 * red for a no).
 */
export interface BoardPalette {
  pcb: string; pcbLine: string; copper: string; copperDim: string; copperHot: string; pad: string; drill: string;
  silk: string; silkDim: string; chip: string; chipEdge: string; leg: string;
  ask: string; yes: string; mem: string; no: string;
  /** .node-net's border and background, .wire.is-off and .wire.is-hole. */
  netEdge: string; net: string; off: string; hole: string;
}
const boardLight: BoardPalette = {
  pcb: '#1B4A3E', pcbLine: '#2C6A58', copper: '#C08A45', copperDim: '#8E6233', copperHot: '#F5B83D', pad: '#D9AC64', drill: '#0B1D18',
  silk: '#EEF6F2', silkDim: '#9FC2B7', chip: '#10251F', chipEdge: '#3A7564', leg: '#B9C6C1',
  ask: '#F5B83D', yes: '#3DDC97', mem: '#7FB0FF', no: '#FF5D52',
  netEdge: '#6C7AA6', net: '#0E1A33', off: '#5E6CA8', hole: '#A4533A',
};
export function boardColors(scheme: 'light' | 'dark'): BoardPalette {
  return scheme === 'dark' ? { ...boardLight, pcb: '#123A30', pcbLine: '#22574A', chip: '#0A1B17', chipEdge: '#2E6151' } : boardLight;
}

/** web/style.css --radius-xl, -lg, (default) and -sm. */
export const radius = { xl: 26, lg: 22, md: 14, sm: 10 };
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 };
export const type = { title: 24, heading: 17, body: 15, small: 13, mono: 12, address: 32, hero: 32, clock: 54 };
/** The smallest thing a finger is asked to hit (Apple's 44 pt; Android's 48 dp is reached with hitSlop where a control is drawn smaller). */
export const TOUCH = 44;

export type Weight = 400 | 600 | 700;
/**
 * The font of a weight. iOS names each face by its PostScript name (the SemiBold face is its own family there, "IBM Plex Sans Arabic
 * SmBld"); Android has one family, PlexArabic, with the three weights (app.json, expo-font's fontDefinitions).
 */
const IOS_FACES: Record<Weight, string> = { 400: 'IBMPlexSansArabic', 600: 'IBMPlexSansArabic-SmBld', 700: 'IBMPlexSansArabic-Bold' };
export interface FontStyle { fontFamily?: string; fontWeight?: '400' | '600' | '700' }
export function font(weight: Weight = 400): FontStyle {
  const w = String(weight) as FontStyle['fontWeight'];
  if (Platform.OS === 'ios') return { fontFamily: IOS_FACES[weight] };
  if (Platform.OS === 'android') return { fontFamily: 'PlexArabic', fontWeight: w };
  return { fontWeight: w };
}

/**
 * Room under a text's last line, on Android, for the dots of ي. Plex Arabic's letters reach 0.53 em under the baseline (ي's dots, and
 * its ligatures, "سي"), deeper than the font's own descent (0.415 em), and a lineHeight shorter than the font's 1.5 em takes half the
 * difference from there too. Android's text view cuts what it draws at its bottom edge, so a last line lost the dots of its ي ("علي" read
 * "على"); iOS draws past the edge. The room is padding inside an equal negative margin, so nothing around the text moves, and a whole
 * number of pixels: the text view only draws into its bottom padding when the padding and the text add up to its height exactly.
 * `maxScale` is the text's maxFontSizeMultiplier. Nothing on iOS, and nothing where the line is tall enough.
 */
export function descent(fontSize: number, lineHeight: number, maxScale?: number): { paddingBottom?: number; marginBottom?: number } {
  if (Platform.OS !== 'android') return {};
  const scale = Math.min(PixelRatio.getFontScale(), maxScale || Infinity);
  const missing = scale * (0.53 * fontSize - 0.415 * fontSize - (lineHeight - 1.5 * fontSize) / 2);
  if (missing <= 0) return {};
  const room = PixelRatio.roundToNearestPixel(Math.ceil(missing) + 1);     // and a point for Android's rounding of the line's metrics
  return { paddingBottom: room, marginBottom: -room };
}

export function useTheme(): { c: Palette; scheme: 'light' | 'dark' } {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  return { c: scheme === 'dark' ? dark : light, scheme };
}
