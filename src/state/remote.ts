// "Reach from away" (REMOTE-ACCESS.md): this phone's key for each box, and pairing with the box's agent at home.
//
// The key pair is made on the phone and its private half never leaves the keychain (expo-secure-store, this device only), one per box.
// Pairing sends the public half to the box's agent (on the box's home address, port from box.json's `remote`), with the session, and keeps
// what the agent answers (the relay's routing id and the box's key) in the box's entry (Box.remote). From then on the connection can reach
// the box through the relay when its home address does not answer (src/state/connection.ts).
import { ApiError, createClient, type HostGuard } from '../api';
import { t } from '../i18n';
import { fromBase64, keyPairFrom, newKeyPair, ROUTE_RE, toBase64, type KeyPair, type Random } from '../remote/noise';
import { isPairing, type Pairing } from '../remote/relay';
import type { Box, BoxesStore } from './boxes';
import type { Connection } from './connection';
import type { SecretOptions, SecretStorage, Sessions } from './session';
import { createStore, type Store } from './store';

const keyName = (boxId: string) => 'sinko.rk.' + boxId;

/** This phone's key pair for each box (the box's local id), in the keychain. */
export interface RemoteKeys {
  get(boxId: string): Promise<KeyPair | null>;
  /** The key pair for this box, made now if there is none. */
  ensure(boxId: string): Promise<KeyPair>;
  forget(boxId: string): Promise<void>;
}

export function createRemoteKeys(storage: SecretStorage, random: Random, thisDeviceOnly?: number): RemoteKeys {
  const options: SecretOptions | undefined = thisDeviceOnly === undefined ? undefined : { keychainAccessible: thisDeviceOnly };
  const cache = new Map<string, KeyPair>();
  async function get(boxId: string): Promise<KeyPair | null> {
    const hit = cache.get(boxId);
    if (hit) return hit;
    let stored = '';
    try { stored = (await storage.getItemAsync(keyName(boxId), options)) || ''; } catch { stored = ''; }
    if (!stored) return null;
    try {
      const pair = keyPairFrom(fromBase64(stored));
      cache.set(boxId, pair);
      return pair;
    } catch { return null; }
  }
  return {
    get,
    async ensure(boxId) {
      const have = await get(boxId);
      if (have) return have;
      const pair = newKeyPair(random);
      await storage.setItemAsync(keyName(boxId), toBase64(pair.secretKey), options);
      cache.set(boxId, pair);
      return pair;
    },
    async forget(boxId) {
      cache.delete(boxId);
      try { await storage.deleteItemAsync(keyName(boxId), options); } catch { /* nothing stored */ }
    },
  };
}

/** box.json's `remote` (a box whose Sinko has the agent): the agent's port at home. null: the box cannot be reached from away. */
export function agentOf(boxJson: unknown): { port: number } | null {
  const r = boxJson && typeof boxJson === 'object' ? (boxJson as { remote?: unknown }).remote : null;
  if (!r || typeof r !== 'object') return null;
  const { v, port } = r as { v?: unknown; port?: unknown };
  if (v !== 1 || typeof port !== 'number' || !Number.isInteger(port) || port < 1 || port > 65535) return null;
  return { port };
}

export interface RemoteStatus {
  /** The box has the agent (box.json `remote`). */
  available: boolean;
  /** This phone is paired with the selected box. */
  paired: boolean;
  /** The app reaches the box through the relay now. */
  away: boolean;
  /** Pairing or unpairing is on its way. */
  busy: boolean;
}

export interface RemoteDeps {
  connection: Connection;
  boxes: BoxesStore;
  sessions: Sessions;
  keys: RemoteKeys;
  /** The app's host rule: the agent is on the box's home address, so it passes the same rule. */
  hosts?: HostGuard;
  fetch?: typeof fetch;
  /** What the box's page lists this phone as ("iPhone", "Pixel 8"). */
  deviceName: () => string;
}

export interface Remote {
  status: Store<RemoteStatus>;
  /** Reads box.json again (My box opening): whether the box can do it. */
  refresh(): Promise<void>;
  /** Pairs this phone with the selected box. At home and signed in only. */
  pair(): Promise<void>;
  /** Unpairs (tells the box when it can, home or away) and forgets the keys either way. */
  unpair(): Promise<void>;
}

export function createRemote(deps: RemoteDeps): Remote {
  const { connection, boxes, sessions, keys } = deps;
  const status = createStore<RemoteStatus>({ available: false, paired: false, away: false, busy: false });
  let agent: { port: number } | null = null;

  const selected = (): Box | null => {
    const b = connection.current.get().box;
    return b ? boxes.state.get().boxes.find((x) => x.id === b.id) || b : null;
  };
  function sync(): void {
    const box = selected();
    status.update((s) => ({ ...s, available: !!agent && !connection.inDemo(), paired: !!(box && box.remote), away: connection.away.get() }));
  }
  connection.current.subscribe(() => { agent = null; sync(); });
  connection.away.subscribe(sync);
  boxes.state.subscribe(sync);

  /** A client for the agent's own endpoints on the box's home address. */
  async function agentClient(box: Box) {
    if (!agent) throw new ApiError(0, t('remoteNotAvailable'));
    if (connection.away.get()) throw new ApiError(0, t('remoteAtHomeOnly'));
    const ip = await connection.address();
    if (!ip) throw new ApiError(0, t('remoteAtHomeOnly'));
    const port = agent.port;
    return createClient({ baseUrl: () => 'http://' + ip + ':' + port, sid: () => sessions.sid(box.id), hosts: deps.hosts, fetch: deps.fetch });
  }

  async function busy<T>(work: () => Promise<T>): Promise<T> {
    status.update((s) => ({ ...s, busy: true }));
    try { return await work(); } finally { status.update((s) => ({ ...s, busy: false })); sync(); }
  }

  return {
    status,
    async refresh() {
      const { client } = connection.current.get();
      if (!client || connection.inDemo()) { agent = null; sync(); return; }
      const j = await client.call<unknown>('GET', '/pb/box.json', { noSid: true, quiet401: true }).catch(() => null);
      if (j !== null) agent = agentOf(j);
      sync();
    },
    pair: () => busy(async () => {
      const box = selected();
      if (!box) throw new ApiError(0, t('noBoxSelected'));
      const client = await agentClient(box);
      const phone = await keys.ensure(box.id);
      const j = await client.call<{ v?: number; boxKey?: unknown; route?: unknown }>('POST', '/remote/v1/pair', {
        body: { v: 1, phoneKey: toBase64(phone.publicKey), name: deps.deviceName().slice(0, 40) },
      });
      const pairing: Pairing = { route: String(j.route || ''), boxKey: String(j.boxKey || '') };
      if (j.v !== 1 || !ROUTE_RE.test(pairing.route) || !isPairing(pairing)) throw new ApiError(0, t('remotePairFail'));
      await boxes.update(box.id, { remote: pairing });
    }),
    unpair: () => busy(async () => {
      const box = selected();
      if (!box) return;
      const phone = await keys.get(box.id);
      if (phone) {
        const body = { v: 1, phoneKey: toBase64(phone.publicKey) };
        // Away the agent takes its own path through the relay; at home it is on its own port. Either way, forgetting goes on.
        const ask = connection.away.get()
          ? connection.current.get().client?.call('POST', '/remote/v1/unpair', { body })
          : agentClient(box).then((c) => c.call('POST', '/remote/v1/unpair', { body }));
        await Promise.resolve(ask).catch(() => undefined);
      }
      await connection.forgetPairing(box.id);
    }),
  };
}
