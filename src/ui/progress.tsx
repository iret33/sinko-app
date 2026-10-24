// The page's .box-bar: a bar that says something is going on without saying how far (an update starting or running). It is a progress bar
// to screen readers, named by `label`. With Reduce Motion it stands still.
import { useEffect } from 'react';
import { I18nManager, View } from 'react-native';
import Animated, { Easing, cancelAnimation, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';

import { useReduceMotion } from './motion';
import { useTheme } from './theme';

export function ProgressBar({ label }: { label: string }) {
  const { c } = useTheme();
  const still = useReduceMotion();
  const x = useSharedValue(0), width = useSharedValue(0);
  const dir = I18nManager.isRTL ? -1 : 1;
  useEffect(() => {
    if (still) { cancelAnimation(x); x.value = 0; return undefined; }
    x.value = withRepeat(withTiming(1, { duration: 1400, easing: Easing.inOut(Easing.quad) }), -1, false);
    return () => cancelAnimation(x);
  }, [still, x]);
  const moving = useAnimatedStyle(() => ({ transform: [{ translateX: dir * (x.value * 1.4 - 0.4) * width.value }] }));
  return (
    <View accessibilityRole="progressbar" accessibilityLabel={label} onLayout={(e) => { width.value = e.nativeEvent.layout.width; }}
      style={{ height: 6, borderRadius: 3, backgroundColor: c.lagoonSoft, overflow: 'hidden' }}>
      <Animated.View style={[{ width: still ? '100%' : '40%', height: '100%', borderRadius: 3, backgroundColor: c.lagoon, opacity: still ? 0.5 : 1 },
        still ? null : moving]} />
    </View>
  );
}
