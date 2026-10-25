// Signed in: the native tabs (Home, Apps, Devices, Activity, My box). While they are up the box's model is kept current (every 30 s in
// front, on coming back, after every action), what each load says is watched (the scheduler silent, requests nobody picks up), the setup
// list writes setup.done once it is done, every load goes to the widgets, a link from a widget or an alert is acted on, and the phone taps
// under the finger when an action has ended. When the session ends the app goes back to the way in; when Sinko's groups are missing, the
// notInstalled screen stands in for the tabs.
import { NativeTabs } from 'expo-router/native-tabs';
import { Redirect } from 'expo-router';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { dir, t } from '../../src/i18n';
import { NotInstalled, useBox, useOutcomeHaptic } from '../../src/screens/boxParts';
import { useLinks } from '../../src/screens/linkParts';
import { connection } from '../../src/state/app';
import { feedWidgets } from '../../src/state/background';
import { useStore } from '../../src/state/hooks';
import { startRefresh } from '../../src/state/refresh';
import { font, useTheme } from '../../src/ui';

export default function TabsLayout() {
  const { c } = useTheme();
  const gate = useStore(connection.gate);
  const { session, view, setup, watch, controls } = useBox();

  useEffect(() => (session ? startRefresh({ session, appState: AppState }) : undefined), [session]);
  useEffect(() => (watch ? watch.start() : undefined), [watch]);
  useEffect(() => (setup ? setup.watch() : undefined), [setup]);
  useEffect(() => (session ? feedWidgets() : undefined), [session]);
  useOutcomeHaptic(view);
  useLinks(view, controls);

  if (gate.phase !== 'ready' || !session) return <Redirect href="/" />;
  if (!view.model && view.banner) return <NotInstalled session={session} />;
  return (
    <NativeTabs tintColor={c.lagoon} labelStyle={{ ...font(600) }} backgroundColor={c.surface} indicatorColor={c.lagoonSoft}
      labelVisibilityMode="labeled" unstable_nativeProps={{ direction: dir() }}>
      <NativeTabs.Trigger name="home">
        <NativeTabs.Trigger.Label>{t('tabHome')}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'house', selected: 'house.fill' }} md="home" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="apps">
        <NativeTabs.Trigger.Label>{t('tabApps')}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'square.grid.2x2', selected: 'square.grid.2x2.fill' }} md="apps" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="devices">
        <NativeTabs.Trigger.Label>{t('tabDevices')}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'iphone', selected: 'iphone' }} md="smartphone" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="activity">
        <NativeTabs.Trigger.Label>{t('tabActivity')}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'chart.bar', selected: 'chart.bar.fill' }} md="bar_chart" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="box">
        <NativeTabs.Trigger.Label>{t('boxButton')}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'shippingbox', selected: 'shippingbox.fill' }} md="package_2" />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
