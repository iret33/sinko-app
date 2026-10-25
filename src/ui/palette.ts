// The colours, light and dark, from Sinko's page (web/style.css :root and its dark scheme), and the hero's gradients. No React Native here:
// test/contrast.test.ts reads these and checks every pair of colours the screens draw against WCAG's contrast ratios.

export interface Palette {
  pearl: string; surface: string; ink: string; ink2: string; line: string;
  lagoon: string; lagoonInk: string; lagoonSoft: string;
  night: string; night2: string; coral: string; coralSoft: string; coralInk: string; onCoral: string; primary: string;
  dune: string; duneInk: string; focus: string; warn: string;
  /** The hero's gradient ends (--hero-on, --hero-end) and the colour of a chosen day and a switch that is on (--pick-on). */
  heroOn: string; heroEnd: string; pickOn: string;
  /**
   * The app's own, for contrast (WCAG 2.2, 1.4.3 and 1.4.11): the edge of a text field and a switch that is off (3:1 on a card and on the
   * screen), and night as words (a paused device's state: night2 itself is the dark scheme's background of a chip, not a colour to read).
   */
  field: string; nightInk: string;
}

export const light: Palette = {
  pearl: '#F1F4F2', surface: '#FFFFFF', ink: '#17302E', ink2: '#4D625F', line: '#D9E2DF',
  lagoon: '#0F766E', lagoonInk: '#0B5A54', lagoonSoft: '#E1F1EE',
  night: '#1E2547', night2: '#2B3463', coral: '#C7432F', coralSoft: '#FBE9E5', coralInk: '#A8341F', onCoral: '#FFFFFF', primary: '#0F766E',
  dune: '#F3E6C9', duneInk: '#6B4E12', focus: '#2563EB', warn: '#B7791F',
  heroOn: '#0F766E', heroEnd: '#0B5A54', pickOn: '#1E2547',
  field: '#7A8C88', nightInk: '#2B3463',
};

export const dark: Palette = {
  pearl: '#0E1615', surface: '#15201E', ink: '#E3ECE9', ink2: '#9DB0AC', line: '#26332F',
  lagoon: '#2BA597', lagoonInk: '#7FD3C8', lagoonSoft: '#12302C',
  night: '#1A2040', night2: '#262E5A', coral: '#F0735E', coralSoft: '#3A1E19', coralInk: '#F0735E', onCoral: '#0E1615', primary: '#12726A',
  dune: '#3A3120', duneInk: '#EBD29C', focus: '#7AA7FF', warn: '#E3B04B',
  heroOn: '#12726A', heroEnd: '#0A4742', pickOn: '#4652A0',
  field: '#667A76', nightInk: '#AAB4E6',
};

/**
 * The hero's backgrounds (web/style.css .hero, .hero-off, .hero-block, .hero-free): the two ends of each gradient, start first. Free time
 * starts a little darker than the page's #14867C, which white words on it miss 4.5:1 by a hair.
 */
export const HERO_FREE = '#107A71';
export function heroColors(c: Palette, tone: 'on' | 'off' | 'free' | 'block'): [string, string] {
  if (tone === 'off') return [c.night2, c.night];
  if (tone === 'block') return ['#3A4580', c.night2];
  if (tone === 'free') return [HERO_FREE, c.heroEnd];
  return [c.heroOn, c.heroEnd];
}
