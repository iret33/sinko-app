// What the app was opened for, from outside: a widget's button (sinko://internet/off, sinko://internet/on), a widget itself (sinko://home),
// or an alert (sinko://box, sinko://add-device?addr=<the device>). app/+native-intent.tsx and the alerts' taps hand every such link here.
// What can be done at once is done at once; what needs the box (the internet switch, a screen behind the sign-in) waits here until the
// tabs are up, for two minutes at most: a tap from long ago is not acted on.
//
// After the internet was switched from a widget, Home offers Undo for 5 seconds.
import { normalizeAddr } from '../core/addresses';
import { createStore, type Store } from './store';

export type Intent = { kind: 'internet'; off: boolean } | { kind: 'open'; path: string };
export type Pending = Intent & { at: number };

/** How long a link waits for the tabs (ms). */
export const INTENT_MS = 2 * 60000;
/** How long Undo is offered (ms). */
export const UNDO_MS = 5000;

/** A sinko:// link (or the path expo-router makes of it) as what it asks for; null when it is not one of Sinko's. */
export function parseLink(url: string): Intent | null {
  const m = /^(?:sinko:\/\/|\/)([a-z-]+)(?:\/([a-z]+))?\/?(?:\?(.*))?$/i.exec(url.trim());
  if (!m) return null;
  const [, host, sub, query] = m;
  const what = host.toLowerCase(), act = (sub || '').toLowerCase();
  if (what === 'internet' && (act === 'off' || act === 'on')) return { kind: 'internet', off: act === 'off' };
  if (sub) return null;
  if (what === 'home') return { kind: 'open', path: '/home' };
  if (what === 'box') return { kind: 'open', path: '/box' };
  if (what === 'add-device') {
    const raw = /(?:^|&)addr=([^&]*)/.exec(query || '');
    let addr: string | null = null;
    try { addr = raw ? normalizeAddr(decodeURIComponent(raw[1])) : null; } catch { addr = null; }
    return { kind: 'open', path: addr ? '/add-device?addr=' + encodeURIComponent(addr) : '/add-device' };
  }
  return null;
}

export interface Undo { off: boolean; until: number }

export interface Intents {
  pending: Store<Pending | null>;
  undo: Store<Undo | null>;
  /**
   * A link came in. Returns where expo-router should go now: `ready` is whether the tabs are up (signed in). The internet switch is left
   * for the tabs to take; a screen is opened at once when the tabs are up, else it waits too.
   */
  arrive(url: string, ready: boolean, initial: boolean): string | null;
  /** What is waiting, if it is still fresh; it is taken. */
  take(): Pending | null;
  /** The internet was switched from a link: Home offers to switch it back. */
  offerUndo(off: boolean): void;
  dropUndo(): void;
}

export function createIntents(now: () => number = Date.now): Intents {
  const pending = createStore<Pending | null>(null);
  const undo = createStore<Undo | null>(null);
  return {
    pending,
    undo,
    arrive(url, ready, initial) {
      const i = parseLink(url);
      if (!i) return url;                              // not Sinko's (the development client's own links, say): left alone
      if (i.kind === 'open' && ready) return i.path;
      pending.set({ ...i, at: now() });
      if (ready) return '/home';
      return initial ? '/' : null;                    // the way in is showing: it stays, and the link waits for the sign-in
    },
    take() {
      const p = pending.get();
      if (!p) return null;
      pending.set(null);
      return now() - p.at <= INTENT_MS ? p : null;
    },
    offerUndo(off) { undo.set({ off, until: now() + UNDO_MS }); },
    dropUndo() { undo.set(null); },
  };
}
