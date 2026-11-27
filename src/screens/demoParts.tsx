// The demo's banner: on every screen while the demo runs (the root layout puts it above the screens), it says the box is pretend and
// offers the way out. Night blue, like the hero when the internet is off, so it does not pass for one of the box's own messages.
import { Pressable, Text as RNText, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { t } from '../i18n';
import { demo } from '../state/app';
import { useLang, useStore } from '../state/hooks';
import { TOUCH, descent, font, space, type, useTheme } from '../ui';

/**
 * The banner is on every screen: its words grow with the phone's text size only this far, and its sentence keeps to two lines, so it never
 * takes the screen from what it is about. Screen readers hear all of it, whatever is drawn.
 */
const BANNER_TEXT_MAX = 1.3;

/** The demo runs now. */
export function useDemo(): boolean {
  return useStore(demo.active);
}

export function DemoBanner() {
  useLang();
  const on = useDemo();
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  if (!on) return null;
  return (
    <View style={{ paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right, backgroundColor: c.night }} testID="demo-banner">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingStart: space.lg, paddingEnd: space.sm, minHeight: TOUCH }}>
        <View accessible accessibilityLabel={t('demoBadge') + '. ' + t('demoBanner')}
          style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.xs }}>
          <View style={{ backgroundColor: c.dune, borderRadius: 999, paddingHorizontal: space.sm, paddingVertical: 1 }}>
            <RNText maxFontSizeMultiplier={BANNER_TEXT_MAX} style={{ color: c.duneInk, fontSize: type.small, ...font(700) }}>{t('demoBadge')}</RNText>
          </View>
          <RNText maxFontSizeMultiplier={BANNER_TEXT_MAX} numberOfLines={2}
            style={{ flex: 1, color: '#FFFFFF', fontSize: type.small, lineHeight: 18, ...font(600), ...descent(type.small, 18, BANNER_TEXT_MAX) }}>{t('demoBanner')}</RNText>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={t('demoLeave')} accessibilityHint={t('demoLeaveHint')} testID="demo-leave"
          onPress={() => { void demo.leave(); }}
          style={({ pressed }) => ({ minHeight: TOUCH, minWidth: TOUCH, paddingHorizontal: space.sm, justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
          {/* The dark scheme's lagoon ink: on night blue in both schemes. */}
          <RNText maxFontSizeMultiplier={BANNER_TEXT_MAX} style={{ color: '#7FD3C8', fontSize: type.body, ...font(700) }}>{t('demoLeaveShort')}</RNText>
        </Pressable>
      </View>
    </View>
  );
}
