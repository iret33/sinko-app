import '../src/i18n/intl';
import { LocaleProvider, Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { AppState, View } from 'react-native';

import { dir, t } from '../src/i18n';
import { DemoBanner, useDemo } from '../src/screens/demoParts';
import { openPath } from '../src/screens/linkParts';
import { AwayBanner, useAway } from '../src/screens/remoteParts';
import { boot, connection, intents } from '../src/state/app';
// Also defines the background check, so it is there before the system can run it.
import { onAlertTaps, openCheck, startBackground, widgetsWithoutBox } from '../src/state/background';
import { useLang } from '../src/state/hooks';
import { HeaderBadge, useTheme } from '../src/ui';

export default function RootLayout() {
  useLang();
  const { c } = useTheme();
  const inDemo = useDemo();
  const away = useAway();
  useEffect(() => {
    boot().then(startBackground)
      .catch((e: unknown) => connection.gate.set({ phase: 'unreachable', message: e instanceof Error ? e.message : String(e) }));
  }, []);
  // An alert's tap: its screen now when signed in, else once the tabs are up (src/state/intents.ts).
  useEffect(() => onAlertTaps((url) => {
    const path = intents.arrive(url, connection.gate.get().phase === 'ready', false);
    if (path) openPath(path);
  }), []);
  // The alerts' look as the app comes back to the front; the widgets when no box is known any more.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') void openCheck(); });
    const off = connection.gate.subscribe(() => { if (connection.gate.get().phase === 'find') widgetsWithoutBox(); });
    return () => { sub.remove(); off(); };
  }, []);
  // The native bars take the app's direction from here (expo-router's own default is left to right whatever React Native's is): the
  // language is the app's choice, not the phone's, so UIKit alone would lay them out for the phone's language. While the demo runs its
  // banner sits above every screen (the screens then start under it), and the sheets' headers carry its word too.
  return (
    <LocaleProvider direction={dir()}>
      <StatusBar style={inDemo || away ? 'light' : 'auto'} />
      <HeaderBadge.Provider value={inDemo ? t('demoBadge') : ''}>
        <View style={{ flex: 1, backgroundColor: inDemo || away ? c.night : c.pearl }}>
          <DemoBanner />
          <AwayBanner />
          <View style={{ flex: 1, backgroundColor: c.pearl }}>
            <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.pearl } }}>
              <Stack.Screen name="index" />
              <Stack.Screen name="(tabs)" options={{ animation: 'fade' }} />
              <Stack.Screen name="add-device" options={{ presentation: 'modal' }} />
              <Stack.Screen name="live-detail" options={{ presentation: 'modal' }} />
              <Stack.Screen name="timer" options={{ presentation: 'formSheet', sheetAllowedDetents: 'fitToContents', sheetGrabberVisible: true,
                sheetCornerRadius: 22, contentStyle: { backgroundColor: c.surface } }} />
            </Stack>
          </View>
        </View>
      </HeaderBadge.Provider>
    </LocaleProvider>
  );
}
