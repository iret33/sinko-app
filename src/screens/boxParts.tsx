// What the signed-in screens share: the selected box with its model, controls and watcher; the haptic for how an action ended; the screen
// that says Sinko's groups are missing; and the native header of each tab.
import { getLocales } from 'expo-localization';
import { Stack } from 'expo-router';
import { useEffect, useRef } from 'react';
import { I18nManager } from 'react-native';

import { t } from '../i18n';
import { connection, currentControls, currentSetup, currentWatch } from '../state/app';
import type { Controls } from '../state/controls';
import { useStore } from '../state/hooks';
import type { BoxSession, BoxView } from '../state/model';
import type { Setup } from '../state/setup';
import { createStore } from '../state/store';
import type { BoxWatch } from '../state/watch';
import { Button, Notice, Screen, font, hapticOutcome, useTheme } from '../ui';
import { Top } from './common';
import { useDemo } from './demoParts';
import { EMPTY_VIEW, SessionToast } from './setupParts';

export interface BoxScreen {
  session: BoxSession | null;
  view: BoxView;
  controls: Controls | null;
  setup: Setup | null;
  watch: BoxWatch | null;
  /** An action runs: every control is disabled until it is done. */
  busy: boolean;
  /** The key of the control whose action runs (it shows the progress). */
  action: string | null;
}

/** The selected box, kept current. */
export function useBox(): BoxScreen {
  const current = useStore(connection.current);
  const view = useStore(current.session ? current.session.view : EMPTY_VIEW);
  const has = !!current.session;
  return {
    session: current.session, view, busy: view.busy, action: view.action,
    controls: has ? currentControls() : null, setup: has ? currentSetup() : null, watch: has ? currentWatch() : null,
  };
}

const NOT_SILENT = createStore(false);
/** The page's schedulerDown banner is shown. */
export function useSchedulerSilent(watch: BoxWatch | null): boolean {
  return useStore(watch ? watch.silent : NOT_SILENT);
}

/** The phone taps under the finger when an action on the box has ended: one way when it worked, another when it did not. */
export function useOutcomeHaptic(view: BoxView): void {
  const seen = useRef(view.outcome ? view.outcome.at : 0);
  useEffect(() => {
    const o = view.outcome;
    if (!o || o.at === seen.current) return;
    seen.current = o.at;
    hapticOutcome(o.ok);
  }, [view.outcome]);
}

/**
 * Signed in, but Sinko's groups (pb-kids, pb-offline, pb-paused, pb-state) are not all there: the page's notInstalled banner, in the app's
 * words, since the app looks again by itself every 30 s.
 */
export function NotInstalled({ session }: { session: BoxSession | null }) {
  return (
    <Screen overlay={<SessionToast />} onRefresh={session ? () => session.load() : undefined}>
      <Top title={t('waitTitle')} sub={t('tagline')} />
      <Notice kind="warn" testID="not-installed" icon="warn">{t('waitBody')}</Notice>
      <Button kind="plain" label={t('checkNow')} onPress={() => { if (session) void session.load().catch(() => undefined); }} testID="check-now" />
      <Button kind="link" label={t('signOut')} onPress={() => { void connection.signOut(); }} testID="sign-out" />
    </Screen>
  );
}

/**
 * iOS lays its own bars out for the phone's language. When the app speaks another direction (Arabic chosen in the app on an English phone,
 * or the other way round) the bars follow the app's (app/_layout.tsx), but a large title is then drawn mirrored: such a bar keeps a
 * standard title.
 */
const LARGE_TITLE = I18nManager.isRTL === ((getLocales()[0] && getLocales()[0].textDirection) === 'rtl');

/**
 * A tab's native stack: a large title over its first screen, in the brand's font and ink, and the screens it pushes. The bar keeps the
 * system's own background (the screen's pearl shows through it): with a background colour of its own, iOS hides the large title once the
 * bar follows the scroll view.
 */
export function TabStack({ title, screens }: { title: string; screens?: { name: string; title: string }[] }) {
  const { c } = useTheme();
  // Under the demo's banner the bar is not at the top of the screen: Android's would add the status bar's height again (iOS works it out).
  const inDemo = useDemo();
  return (
    <Stack screenOptions={{
      unstable_nativeProps: { headerConfig: { disableTopInsetApplication: inDemo } },
      headerLargeTitle: LARGE_TITLE,
      headerTitleStyle: { ...font(600), color: c.ink }, headerLargeTitleStyle: { ...font(700), color: c.ink },
      headerBackButtonDisplayMode: 'minimal', contentStyle: { backgroundColor: c.pearl },
    }}>
      <Stack.Screen name="index" options={{ title }} />
      {(screens || []).map((s) => <Stack.Screen key={s.name} name={s.name} options={{ title: s.title, headerLargeTitle: false }} />)}
    </Stack>
  );
}

