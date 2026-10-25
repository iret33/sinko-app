// The phone's side of the alerts (src/state/alerts.ts) and of the widgets' data: local notifications (expo-notifications; no push, no
// server), the background check (expo-background-task with expo-task-manager: every 15 minutes at the soonest, when the system allows it),
// the same check as the app opens, and the widgets fed from the selected box's loads. Only the app imports this file, from
// app/_layout.tsx at the top, so the task is defined before the system can run it; the tests run alerts.ts with fakes.
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as BackgroundTask from 'expo-background-task';
import { getLocales } from 'expo-localization';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';

import { isDevBuild } from '../api';
import { getLang, guessLang, setLang, t } from '../i18n';
import { publish, redraw } from '../widgets';
import { anyAlert, askGitHub, runChecks, type AlertKind, type AlertNotice, type CheckReport } from './alerts';
import { alertSettings, boxes, connection, demo, hosts } from './app';
import { createBoxesStore } from './boxes';
import { LANG_KEY } from './language';
import { network } from './native';
import { createSessions } from './session';
import { noBoxProps } from './snapshot';
import { startWidgetFeed } from './widgetFeed';

export const CHECK_TASK = 'sinko-check';
/** The system's own pace is at least this (minutes). */
export const CHECK_EVERY_MIN = 15;
/** The look as the app opens (or comes back to the front) happens at most this often. */
const OPEN_EVERY_MS = 10 * 60000;
const CHANNEL = 'alerts';

// ------------------------------------------------------------------ notifications

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

/** Android puts every notification in a channel, and asks for the permission only once there is one. */
async function channel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(CHANNEL, { name: t('alertsTitle'), importance: AndroidImportance.DEFAULT });
}

export type Permission = 'granted' | 'denied' | 'undetermined';

export async function notificationPermission(): Promise<Permission> {
  const p = await Notifications.getPermissionsAsync();
  return p.granted ? 'granted' : p.canAskAgain ? 'undetermined' : 'denied';
}

/** Asks for the permission (the system's question, the first time only): when the parent switches an alert on. */
export async function askPermission(): Promise<Permission> {
  await channel();
  const now = await notificationPermission();
  if (now !== 'undetermined') return now;
  const r = await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowSound: true, allowBadge: false } });
  return r.granted ? 'granted' : 'denied';
}

async function notify(n: AlertNotice): Promise<void> {
  await channel();
  await Notifications.scheduleNotificationAsync({
    identifier: n.id,
    content: { title: n.title, body: n.body, data: { url: n.url }, sound: true },
    trigger: Platform.OS === 'android' ? { channelId: CHANNEL } : null,
  });
}

async function dismiss(id: string): Promise<void> {
  await Notifications.dismissNotificationAsync(id);
}

/** The link an alert was tapped for, if any: the last one (the app may have been started by it), and every later one. Returns stop(). */
export function onAlertTaps(open: (url: string) => void): () => void {
  const take = (r: Notifications.NotificationResponse | null) => {
    const url = r && r.notification.request.content.data ? r.notification.request.content.data.url : null;
    if (typeof url === 'string') open(url);
  };
  const last = Notifications.getLastNotificationResponse();
  if (last) { Notifications.clearLastNotificationResponse(); take(last); }
  const sub = Notifications.addNotificationResponseReceivedListener((r) => { Notifications.clearLastNotificationResponse(); take(r); });
  return () => sub.remove();
}

// ------------------------------------------------------------------ the check

/** In the background the app may not have started: its language is read the way language.start() reads it (nothing is laid out). */
async function language(): Promise<void> {
  const saved = await AsyncStorage.getItem(LANG_KEY).catch(() => null);
  const lang = saved === 'ar' || saved === 'en' ? saved : guessLang(getLocales()[0]?.languageTag);
  if (lang !== getLang()) setLang(lang);
}

/** One look at the selected box (src/state/alerts.ts runChecks), with the phone's storage, keychain, network and notifications. */
export async function check(): Promise<CheckReport | null> {
  await language();
  const settings = await alertSettings.restore();
  const list = createBoxesStore(AsyncStorage);           // read only: the app's own list may not be read yet in the background
  await list.restore();
  const box = list.active();
  if (!box) return null;
  const keychain = createSessions(SecureStore, SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY);     // read only, apart from the app's
  return runChecks({
    box, settings, storage: AsyncStorage, hosts, dev: isDevBuild(), network, notify, dismiss, publish, redraw,
    secrets: async () => ({ sid: await keychain.restore(box.id), password: await keychain.password(box.id) }),
    latestRelease: (ms) => askGitHub(fetch, ms),
  });
}

TaskManager.defineTask(CHECK_TASK, async () => {
  try {
    await check();
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

/** The background check runs while at least one alert is on, and not otherwise. */
export async function syncTask(): Promise<void> {
  const on = anyAlert(alertSettings.state.get());
  const registered = await TaskManager.isTaskRegisteredAsync(CHECK_TASK).catch(() => false);
  if (on && !registered) await BackgroundTask.registerTaskAsync(CHECK_TASK, { minimumInterval: CHECK_EVERY_MIN });
  else if (!on && registered) await BackgroundTask.unregisterTaskAsync(CHECK_TASK);
}

/**
 * Development builds: the system runs the background task now (BackgroundTask.triggerTaskWorkerForTestingAsync; a real phone only, the iOS
 * Simulator has no background tasks). Resolves whether it ran.
 */
export function runTaskNow(): Promise<boolean> {
  return BackgroundTask.triggerTaskWorkerForTestingAsync().catch(() => false);
}

/** The phone lets apps work in the background (iOS Background App Refresh, Android's battery rules allow it). */
export async function backgroundAllowed(): Promise<boolean> {
  return (await BackgroundTask.getStatusAsync().catch(() => BackgroundTask.BackgroundTaskStatus.Available)) === BackgroundTask.BackgroundTaskStatus.Available;
}

/** Switches one alert; switching one on asks for the permission to notify first. Resolves what the permission is then. */
export async function setAlert(kind: AlertKind, on: boolean): Promise<Permission> {
  const permission = on ? await askPermission() : await notificationPermission();
  if (on && permission !== 'granted') return permission;
  await alertSettings.set(kind, on);
  await syncTask().catch(() => undefined);
  if (on) void openCheck(true);
  return permission;
}

let lastOpen = 0;
/** The same look as the app opens or comes back to the front (at most every 10 minutes; `now` for a switch just turned on). */
export async function openCheck(now?: boolean): Promise<CheckReport | null> {
  if (!anyAlert(alertSettings.state.get()) || demo.active.get()) return null;      // the demo makes no request to anything
  if (!now && Date.now() - lastOpen < OPEN_EVERY_MS) return null;
  lastOpen = Date.now();
  return check().catch(() => null);
}

/** At start, after boot(): the switches, the task as they want it, the first look; then the widgets follow the selected box. */
export async function startBackground(): Promise<void> {
  await alertSettings.restore();
  await syncTask().catch(() => undefined);
  void openCheck();
}

/** Feeds the widgets from the selected box's loads while the tabs are up; returns stop(). */
export function feedWidgets(): () => void {
  const { session, client } = connection.current.get();
  if (!session || !client || connection.inDemo()) return () => undefined;           // the widgets never show the demo box
  return startWidgetFeed({ session, client, publish, boxName: () => { const b = connection.current.get().box; return (b && b.name) || t('appName'); } });
}

/** No box is known any more (the list is empty): the widgets say so. */
export function widgetsWithoutBox(): void {
  if (!boxes.state.get().boxes.length) publish(noBoxProps());
}
