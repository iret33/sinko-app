// The app's one connection, wired to the phone: the boxes list and the language in AsyncStorage, the session ids and the kept password
// in the keychain (expo-secure-store, this device only), names looked up by the app's native module (modules/sinko-net), and the
// discovery with Bonjour, the network and the Local Network permission (src/state/native.ts).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { reloadAppAsync } from 'expo';
import { getRandomBytes } from 'expo-crypto';
import { getLocales } from 'expo-localization';
import * as SecureStore from 'expo-secure-store';
import { AppState, I18nManager, Platform } from 'react-native';

import { lookupIpv4 } from '../../modules/sinko-net';
import { createHostGuard, isDevBuild, setDefaultLookup } from '../api';
import { createDemoBox, DEMO_HOST, DEMO_SID } from '../demo/box';
import { relayOrigin } from '../remote/config';
import { createAlertSettings } from './alerts';
import { createBoxesStore } from './boxes';
import { createConnection } from './connection';
import { createControls, type Controls } from './controls';
import { createDemoMode } from './demo';
import { createDeviceCheck, type DeviceCheck } from './deviceCheck';
import { createDiscovery } from './discovery';
import { createLanguage } from './language';
import { phoneFiles } from './files';
import { createIntents } from './intents';
import { createLive, type Live } from './live';
import type { BoxSession } from './model';
import { createMyBox, type MyBox } from './myBox';
import { bonjour, localNetworkAccess, MOCK_HOST, network } from './native';
import { createRemote, createRemoteKeys } from './remote';
import { createSessions } from './session';
import { createSetup, type Setup } from './setup';
import { createWatch, type BoxWatch } from './watch';

setDefaultLookup(lookupIpv4);

export const hosts = createHostGuard({ lookup: lookupIpv4, dev: isDevBuild() });
export const boxes = createBoxesStore(AsyncStorage);
export const sessions = createSessions(SecureStore, SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY);
/** This phone's keys for reaching boxes from away (REMOTE-ACCESS.md), in the keychain like the sessions. */
export const remoteKeys = createRemoteKeys(SecureStore, getRandomBytes, SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY);
export const connection = createConnection({
  boxes, sessions, hosts,
  remote: { origin: relayOrigin(isDevBuild(), Platform.OS === 'android'), keys: remoteKeys, random: getRandomBytes },
});
/** "Reach from away" for the selected box (My box). */
export const remote = createRemote({
  connection, boxes, sessions, keys: remoteKeys, hosts, deviceName: () => (Platform.OS === 'ios' ? 'iPhone' : 'Android'),
});
export const language = createLanguage({
  storage: AsyncStorage,
  phoneTag: () => getLocales()[0]?.languageTag,
  direction: {
    get isRTL() { return I18nManager.isRTL; },
    allowRTL: (b) => I18nManager.allowRTL(b),
    forceRTL: (b) => I18nManager.forceRTL(b),
  },
  reload: () => reloadAppAsync('language'),
});
/** Which alerts are on (src/state/background.ts does the rest). */
export const alertSettings = createAlertSettings(AsyncStorage);
/** What the app was opened for from outside: the widgets' links and the alerts' taps (app/+native-intent.tsx). */
export const intents = createIntents();
/** "Try without a box": the app against a pretend box in its own memory (src/state/demo.ts). */
export const demo = createDemoMode({
  connection, storage: AsyncStorage, host: DEMO_HOST, sid: DEMO_SID, createBox: (lang) => createDemoBox({ lang }),
});

/** A new search (the find screen makes one each time it opens). */
export function newDiscovery() {
  return createDiscovery({
    hosts, bonjour, network, access: localNetworkAccess,
    saved: () => boxes.state.get().boxes,
    devHosts: isDevBuild() ? [MOCK_HOST] : [],
  });
}

const setups = new WeakMap<BoxSession, Setup>();
/** The guided setup of the selected box (one per box session, shared by Home and the setup screens); null when no box is selected. */
export function currentSetup(): Setup | null {
  const { session, client } = connection.current.get();
  if (!session || !client) return null;
  let s = setups.get(session);
  if (!s) { s = createSetup({ session, client, address: () => connection.address(), appState: AppState }); setups.set(session, s); }
  return s;
}

const controls = new WeakMap<BoxSession, Controls>();
/** The main page's actions on the selected box (one per box session); null when no box is selected. */
export function currentControls(): Controls | null {
  const { session, client } = connection.current.get();
  if (!session || !client) return null;
  let c = controls.get(session);
  if (!c) { c = createControls(session, client); controls.set(session, c); }
  return c;
}

const watches = new WeakMap<BoxSession, BoxWatch>();
/** What the selected box's loads are watched for (the scheduler silent, requests nobody picks up); null when no box is selected. */
export function currentWatch(): BoxWatch | null {
  const { session, client } = connection.current.get();
  if (!session || !client) return null;
  let w = watches.get(session);
  if (!w) { w = createWatch({ session, client }); watches.set(session, w); }
  return w;
}

const lives = new WeakMap<BoxSession, Live>();
/** The live picture of the selected box (one per box session, shared by Activity, Home's card and the detail sheet); null when none is selected. */
export function currentLive(): Live | null {
  const { session, client } = connection.current.get();
  if (!session || !client) return null;
  let l = lives.get(session);
  if (!l) { l = createLive({ session, client, appState: AppState }); lives.set(session, l); }
  return l;
}

const myBoxes = new WeakMap<BoxSession, MyBox>();
// A session that ended anywhere (signed out, or a 401 on another tab) resets My box, as app.js endSession resets the page's sheet.
connection.gate.subscribe(() => {
  const session = connection.current.get().session;
  const b = session ? myBoxes.get(session) : undefined;
  if (b && connection.gate.get().phase !== 'ready') b.reset();
});
/** My box of the selected box (one per box session, so what it waits for outlives a switch of tabs); null when none is selected. */
export function currentMyBox(): MyBox | null {
  const { session, client } = connection.current.get();
  const watch = currentWatch();
  if (!session || !client || !watch) return null;
  let b = myBoxes.get(session);
  if (!b) { b = createMyBox({ session, client, watch, account: connection, files: phoneFiles, appState: AppState }); myBoxes.set(session, b); }
  return b;
}

/** A "Check this device" for the selected box. */
export function newDeviceCheck(): DeviceCheck | null {
  const client = connection.current.get().client;
  return client ? createDeviceCheck({ call: client.call, clock: client.clock }) : null;
}

/** At start: the language (and its layout direction, which can restart the app), then the demo if it was on, else the selected box. */
export async function boot(): Promise<void> {
  await language.start().catch(() => undefined);
  if (await demo.restore().catch(() => false)) return;
  await connection.start();
}
