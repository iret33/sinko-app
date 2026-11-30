// "Reach from away" (REMOTE-ACCESS.md): this phone's key for each box, and pairing with the box's agent at home.
//
// The key pair is made on the phone and its private half never leaves the keychain (expo-secure-store, this device only), one per box.
// Pairing sends the public half to the box's agent (on the box's home address, port from box.json's `remote`), with the session, and keeps
// what the agent answers (the relay's routing id and the box's key) in the box's entry (Box.remote). From then on the connection can reach
// the box through the relay when its home address does not answer (src/state/connection.ts).
//
// Turning it off tells the box first, and forgets the pairing only once the box has it: a phone forgotten here only would stay on the box's
// list, its key still accepted, with nobody told. When the box cannot be told, the parent decides: try again, or turn it off on this phone
// only. Whenever a pairing goes without the box being told (that, or a key the keychain lost), Box.stillListed keeps it, and My box says
// the box still lists the phone until it is paired again or the note is closed.
import { ApiError, createClient, type HostGuard } from '../api';
import { t } from '../i18n';
import { fromBase64, keyPairFrom, newKeyPair, ROUTE_RE, toBase64, type KeyPair, type Random } from '../remote/noise';
import { isPairing, type Pairing } from '../remote/relay';
import type { Box, BoxesStore, StillListed } from './boxes';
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

/**
 * "Turn off" could not tell the box: box.json said nothing of its agent, the agent or the relay did not answer, or the box refused. Nothing
 * is forgotten, so the box and this phone still agree. The parent can try again, or turn it off on this phone only (Remote.forgetHere).
 */
export class NotTold extends Error {
  /** What went wrong on the way, for the tests and a developer. Never shown: remoteNotAvailable, say, would tell the parent that a later Sinko adds it. */
  readonly reason: unknown;
  constructor(reason: unknown) {
    super(t('remoteOffNotTold'));
    this.name = 'NotTold';
    this.reason = reason;
  }
}

/** How "Turn off" ended. 'off': the box was told, or no longer knew this phone. 'stillListed': only this phone forgot; the box still lists it. */
export type TurnedOff = 'off' | 'stillListed';

export interface RemoteStatus {
  /** The box has the agent (box.json `remote`). */
  available: boolean;
  /** This phone is paired with the selected box. */
  paired: boolean;
  /** The app reaches the box through the relay now. */
  away: boolean;
  /** Pairing or unpairing is on its way. */
  busy: boolean;
  /** This phone forgot its pairing without telling the box, which still lists it, and why (Box.stillListed): the card says so. */
  stillListed: StillListed | null;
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
  /**
   * "Turn off for this phone": tells the box (at home its agent, away through the relay), then forgets the pairing and the key. When the box
   * cannot be told, nothing is forgotten and NotTold is thrown. 'stillListed': there was no key to tell the box with (the keychain lost it),
   * so the pairing, which cannot work without it, is forgotten here only.
   */
  unpair(): Promise<TurnedOff>;
  /** "Turn off on this phone only", for a box that cannot be told: forgets the pairing and the key here. The box still lists this phone. */
  forgetHere(): Promise<void>;
  /** Closes the card's note that the box still lists this phone. */
  closeStillListed(): Promise<void>;
}

export function createRemote(deps: RemoteDeps): Remote {
  const { connection, boxes, sessions, keys } = deps;
  const status = createStore<RemoteStatus>({ available: false, paired: false, away: false, busy: false, stillListed: null });
  let agent: { port: number } | null = null;
  let agentBox = '';                      // the box `agent` was read for: it is read again for another box, not after a change to this one

  const selected = (): Box | null => {
    const b = connection.current.get().box;
    return b ? boxes.state.get().boxes.find((x) => x.id === b.id) || b : null;
  };
  const pairingOf = (boxId: string) => {
    const b = boxes.state.get().boxes.find((x) => x.id === boxId);
    return (b && b.remote) || null;
  };
  function sync(): void {
    const box = selected();
    status.update((s) => ({
      ...s, available: !!agent && !connection.inDemo(), paired: !!(box && box.remote), away: connection.away.get(),
      stillListed: (box && box.stillListed) || null,
    }));
  }
  // Forgetting a pairing updates the selected box too: the box can still do it then, and the card stays, offering to turn it on again.
  connection.current.subscribe(() => {
    const b = connection.current.get().box;
    if ((b ? b.id : '') !== agentBox) { agentBox = b ? b.id : ''; agent = null; }
    sync();
  });
  connection.away.subscribe(sync);
  boxes.state.subscribe(sync);

  /** box.json's `remote`: whether the selected box can do it, and the agent's port. */
  async function readAgent(): Promise<void> {
    const { client } = connection.current.get();
    if (!client || connection.inDemo()) { agent = null; sync(); return; }
    const j = await client.call<unknown>('GET', '/pb/box.json', { noSid: true, quiet401: true }).catch(() => null);
    if (connection.current.get().client !== client) return;          // another box was chosen meanwhile
    if (j !== null) agent = agentOf(j);
    sync();
  }

  /** A client for the agent's own endpoints on the box's home address. */
  async function agentClient(box: Box) {
    // With no agent known, box.json once more: My box's own read may not have come back, or the box was not ready then (Sinko 3.4.0 and
    // 3.4.1 leave `remote` out of box.json for a few minutes after Pi-hole did not answer). So trying again works once it is back.
    if (!agent && !connection.away.get()) await readAgent();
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
    refresh: readAgent,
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
      await boxes.update(box.id, { remote: pairing, stillListed: null });         // on again: the note about the old pairing goes
    }),
    unpair: () => busy(async (): Promise<TurnedOff> => {
      const box = selected();
      if (!box) throw new ApiError(0, t('noBoxSelected'));
      const phone = await keys.get(box.id);
      if (!phone) {
        // No key to tell the box with (the keychain lost it): the pairing cannot work without it either, so it goes, here only.
        const wasPaired = !!pairingOf(box.id);
        await connection.forgetPairing(box.id, wasPaired ? 'keyLost' : undefined);
        return wasPaired ? 'stillListed' : 'off';
      }
      const body = { v: 1, phoneKey: toBase64(phone.publicKey) };
      try {
        if (connection.away.get()) {
          // Away the agent takes its own path through the relay; at home it is on its own port.
          const client = connection.current.get().client;
          if (!client) throw new ApiError(0, t('noBoxSelected'));
          await client.call('POST', '/remote/v1/unpair', { body });
        } else {
          await (await agentClient(box)).call('POST', '/remote/v1/unpair', { body });
        }
      } catch (e) {
        // Away, a box that answered that it does not know this phone any more has had its pairing forgotten already, before the request
        // failed (src/remote/relay.ts): nothing is left on the box. Anything else, and the box was not told: the pairing stays.
        if (!pairingOf(box.id)) return 'off';
        throw new NotTold(e);
      }
      await connection.forgetPairing(box.id);
      return 'off';
    }),
    forgetHere: () => busy(async () => {
      const box = selected();
      if (!box) throw new ApiError(0, t('noBoxSelected'));
      await connection.forgetPairing(box.id, 'turnedOffHere');
    }),
    async closeStillListed() {
      const box = selected();
      if (box && box.stillListed) await boxes.update(box.id, { stillListed: null });
    },
  };
}
