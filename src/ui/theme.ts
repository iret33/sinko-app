// The design tokens, from Sinko's page (web/style.css :root and its dark scheme), so the app and the page look like one product. The
// colours follow the phone's dark mode. The font is the page's, IBM Plex Sans Arabic (assets/fonts, SIL OFL: assets/fonts/OFL.txt),
// built into the app by expo-font's config plugin (app.json).
import { Platform, useColorScheme } from 'react-native';

export interface Palette {
  pearl: string; surface: string; ink: string; ink2: string; line: string;
  lagoon: string; lagoonInk: string; lagoonSoft: string;
  night: string; night2: string; coral: string; coralSoft: string; coralInk: string; onCoral: string; primary: string;
  dune: string; duneInk: string; focus: string; warn: string;
  /** The hero's gradient ends (--hero-on, --hero-end) and the colour of a chosen day and a switch that is on (--pick-on). */
  heroOn: string; heroEnd: string; pickOn: string;
}

export const light: Palette = {
  pearl: '#F1F4F2', surface: '#FFFFFF', ink: '#17302E', ink2: '#4D625F', line: '#D9E2DF',
  lagoon: '#0F766E', lagoonInk: '#0B5A54', lagoonSoft: '#E1F1EE',
  night: '#1E2547', night2: '#2B3463', coral: '#C7432F', coralSoft: '#FBE9E5', coralInk: '#A8341F', onCoral: '#FFFFFF', primary: '#0F766E',
  dune: '#F3E6C9', duneInk: '#6B4E12', focus: '#2563EB', warn: '#B7791F',
  heroOn: '#0F766E', heroEnd: '#0B5A54', pickOn: '#1E2547',
};

export const dark: Palette = {
  pearl: '#0E1615', surface: '#15201E', ink: '#E3ECE9', ink2: '#9DB0AC', line: '#26332F',
  lagoon: '#2BA597', lagoonInk: '#7FD3C8', lagoonSoft: '#12302C',
  night: '#1A2040', night2: '#262E5A', coral: '#F0735E', coralSoft: '#3A1E19', coralInk: '#F0735E', onCoral: '#0E1615', primary: '#12726A',
  dune: '#3A3120', duneInk: '#EBD29C', focus: '#7AA7FF', warn: '#E3B04B',
  heroOn: '#12726A', heroEnd: '#0A4742', pickOn: '#4652A0',
};

/** The hero's backgrounds (web/style.css .hero, .hero-off, .hero-block, .hero-free): the two ends of each gradient, start first. */
export function heroColors(c: Palette, tone: 'on' | 'off' | 'free' | 'block'): [string, string] {
  if (tone === 'off') return [c.night2, c.night];
  if (tone === 'block') return ['#3A4580', c.night2];
  if (tone === 'free') return ['#14867C', c.heroEnd];
  return [c.heroOn, c.heroEnd];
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

export function useTheme(): { c: Palette; scheme: 'light' | 'dark' } {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  return { c: scheme === 'dark' ? dark : light, scheme };
}
