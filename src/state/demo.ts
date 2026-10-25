// "Try without a box": the app against the demo box (src/demo/box.ts), which lives in the app's memory, with a banner on every screen that
// says so. Store reviewers use it, and so can parents deciding whether to buy a box. Nothing of it goes to the network: the connection
// gives the client the demo box's fetch() and host rule (connection.enterDemo), the widgets are not fed and the alerts do not look while it
// runs (src/state/background.ts).
//
// That the demo is on is kept (AsyncStorage), so the restart that a change of language needs comes back to the demo; the demo box itself
// starts afresh then, as it does every time the demo starts.
import type { DemoBox } from '../demo/box';
import { getLang, type Lang } from '../i18n';
import type { Box, KeyValueStorage } from './boxes';
import type { Connection } from './connection';
import { createStore, type Store } from './store';

export const DEMO_KEY = 'sinko.demo';

/** The demo box in the boxes list's shape. It is never saved in the list. */
export function demoBoxEntry(host: string): Box {
  return { id: 'demo', host, name: '', lastSeen: 0, boxId: '', hostname: '' };
}

export interface DemoDeps {
  connection: Connection;
  storage: KeyValueStorage;
  /** A fresh demo box, its children's devices named in `lang`. */
  createBox: (lang: Lang) => DemoBox;
  host: string;
  sid: string;
}

export interface DemoMode {
  /** The demo runs now (the banner shows). */
  active: Store<boolean>;
  start(): Promise<void>;
  /** Back to the find screen, and to the saved box if there is one. */
  leave(): Promise<void>;
  /** At start: the demo again if it was on (the restart for a language). Resolves whether it is. */
  restore(): Promise<boolean>;
}

export function createDemoMode(deps: DemoDeps): DemoMode {
  const active = createStore(false);
  let box: DemoBox | null = null;

  async function start(): Promise<void> {
    if (box) box.stop();
    box = deps.createBox(getLang());
    await deps.storage.setItem(DEMO_KEY, '1').catch(() => undefined);
    active.set(true);
    await deps.connection.enterDemo({ box: demoBoxEntry(deps.host), fetch: box.fetch, hosts: box.hosts, sid: deps.sid });
  }

  async function leave(): Promise<void> {
    if (!active.get()) return;
    active.set(false);
    if (box) { box.stop(); box = null; }
    await deps.storage.removeItem(DEMO_KEY).catch(() => undefined);
    await deps.connection.leaveDemo();
  }

  // "Use another box" or "Look for the box" while in the demo: that is the way out of it.
  deps.connection.gate.subscribe(() => {
    if (active.get() && deps.connection.gate.get().phase === 'find') void leave();
  });

  return {
    active,
    start,
    leave,
    async restore() {
      const on = (await deps.storage.getItem(DEMO_KEY).catch(() => null)) === '1';
      if (on) await start();
      return on;
    },
  };
}
