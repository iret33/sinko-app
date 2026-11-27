// The app's icons: SF Symbols on iOS and Material Symbols on Android (expo-symbols), one name for both. They stand for the page's own
// (web/index.html's sprite: i-home, i-book, i-play, i-stop, i-moon, i-device, i-pause, i-plus, i-close, i-box, i-alert, i-up, i-chevron,
// i-shield, i-info, i-globe, i-refresh, i-external, i-copy), so a parent who knows the page finds the same things. An icon is never the only way to say something: the
// text or the label next to it says it, and icons are hidden from screen readers.
import { SymbolView, type AndroidSymbol, type SFSymbol } from 'expo-symbols';
import { I18nManager, Platform, Text as RNText, View } from 'react-native';

export const ICONS = {
  home: { ios: 'house', android: 'home' },
  apps: { ios: 'square.grid.2x2', android: 'apps' },
  devices: { ios: 'iphone', android: 'smartphone' },
  activity: { ios: 'chart.bar', android: 'bar_chart' },
  box: { ios: 'shippingbox', android: 'package_2' },
  homework: { ios: 'book', android: 'menu_book' },
  free: { ios: 'play.circle', android: 'play_circle' },
  break: { ios: 'nosign', android: 'block' },
  bedtime: { ios: 'moon', android: 'bedtime' },
  device: { ios: 'iphone', android: 'smartphone' },
  pause: { ios: 'pause.fill', android: 'pause' },
  resume: { ios: 'play.fill', android: 'play_arrow' },
  remove: { ios: 'xmark', android: 'close' },
  add: { ios: 'plus', android: 'add' },
  minus: { ios: 'minus', android: 'remove' },
  forward: { ios: 'chevron.forward', android: 'chevron_right' },
  warn: { ios: 'exclamationmark.triangle', android: 'warning' },
  update: { ios: 'arrow.up.circle', android: 'upgrade' },
  check: { ios: 'checkmark', android: 'check' },
  lock: { ios: 'lock', android: 'lock' },
  shield: { ios: 'checkmark.shield', android: 'shield' },
  info: { ios: 'info.circle', android: 'info' },
  globe: { ios: 'globe', android: 'public' },
  stop: { ios: 'stop.fill', android: 'stop' },
  refresh: { ios: 'arrow.clockwise', android: 'refresh' },
  external: { ios: 'arrow.up.forward.square', android: 'open_in_new' },
  copy: { ios: 'doc.on.doc', android: 'content_copy' },
  power: { ios: 'power', android: 'power_settings_new' },
  file: { ios: 'doc.zipper', android: 'folder_zip' },
} satisfies Record<string, { ios: SFSymbol; android: AndroidSymbol }>;

export type IconName = keyof typeof ICONS;

/**
 * Pointing forward in the reading direction: SF Symbols turn by themselves in Arabic (chevron.forward, arrow.up.forward.square), Material
 * Symbols do not, so they are turned here. Icons of things in the world (a play button, a clock's arrow) are never turned.
 */
const MIRRORED: IconName[] = ['forward', 'external'];

export function Icon({ name, size = 22, color }: { name: IconName; size?: number; color: string }) {
  const n = ICONS[name];
  const flip = Platform.OS === 'android' && I18nManager.isRTL && MIRRORED.indexOf(name) >= 0;
  return (
    <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={flip ? { transform: [{ scaleX: -1 }] } : undefined}>
      <SymbolView name={{ ios: n.ios, android: n.android, web: n.android }} size={size} tintColor={color} type="monochrome"
        fallback={<RNText style={{ width: size, height: size }} />} />
    </View>
  );
}
