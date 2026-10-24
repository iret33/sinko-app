import '../src/i18n/intl';
import { LocaleProvider, Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';

import { dir } from '../src/i18n';
import { boot, connection } from '../src/state/app';
import { useLang } from '../src/state/hooks';
import { useTheme } from '../src/ui';

export default function RootLayout() {
  useLang();
  const { c } = useTheme();
  useEffect(() => {
    boot().catch((e: unknown) => connection.gate.set({ phase: 'unreachable', message: e instanceof Error ? e.message : String(e) }));
  }, []);
  // The native bars take the app's direction from here (expo-router's own default is left to right whatever React Native's is): the
  // language is the app's choice, not the phone's, so UIKit alone would lay them out for the phone's language.
  return (
    <LocaleProvider direction={dir()}>
      <StatusBar style="auto" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.pearl } }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="(tabs)" options={{ animation: 'fade' }} />
        <Stack.Screen name="settings" options={{ presentation: 'modal' }} />
        <Stack.Screen name="add-device" options={{ presentation: 'modal' }} />
        <Stack.Screen name="live-detail" options={{ presentation: 'modal' }} />
        <Stack.Screen name="timer" options={{ presentation: 'formSheet', sheetAllowedDetents: 'fitToContents', sheetGrabberVisible: true,
          sheetCornerRadius: 22, contentStyle: { backgroundColor: c.surface } }} />
      </Stack>
    </LocaleProvider>
  );
}
