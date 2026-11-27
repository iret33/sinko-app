// Reaching the box from away (REMOTE-ACCESS.md), against the development box with its relay and box agent (mock/remote.mts, which runs
// the relay's own code, relay/server.mts): pairing at home, the way chosen home or away, everything working through the relay with the
// box's own clock, nothing readable passing the relay, the box forgetting the phone, and the host rule unchanged.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

import { ApiError, createHostGuard, HostRefused } from '../../src/api';
import { setLang } from '../../src/i18n';
import { relayOrigin, RELAY_ORIGIN } from '../../src/remote/config';
import { RELAY_PLACEHOLDER } from '../../src/remote/relay';
import { createBoxesStore, type KeyValueStorage } from '../../src/state/boxes';
import { createConnection, type Connection } from '../../src/state/connection';
import { createRemote, createRemoteKeys, agentOf, type Remote } from '../../src/state/remote';
import { createSessions, type SecretStorage } from '../../src/state/session';
import { startMockBox, type MockBox } from '../mockBox';

const random = (n: number) => new Uint8Array(randomBytes(n));
const memory = (): KeyValueStorage => {
  const m = new Map<string, string>();
  return { getItem: async (k) => m.get(k) ?? null, setItem: async (k, v) => { m.set(k, v); }, removeItem: async (k) => { m.delete(k); } };
};
const secrets = (): SecretStorage & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, getItemAsync: async (k) => data.get(k) ?? null, setItemAsync: async (k, v) => { data.set(k, v); }, deleteItemAsync: async (k) => { data.delete(k); } };
};

let box: MockBox;
beforeAll(async () => { box = await startMockBox(); setLang('en'); });
afterAll(async () => { await box.stop(); });

interface Phone { conn: Connection; remote: Remote; keychain: ReturnType<typeof secrets>; boxes: ReturnType<typeof createBoxesStore>; storage: KeyValueStorage; urls: string[] }

async function phone(storage = memory(), keychain = secrets(), now: () => number = Date.now): Promise<Phone> {
  const boxes = createBoxesStore(storage);
  const sessions = createSessions(keychain);
  const keys = createRemoteKeys(keychain, random);
  const urls: string[] = [];
  const spy = ((input: RequestInfo | URL, init?: RequestInit) => { urls.push(String(input)); return fetch(input, init); }) as typeof fetch;
  const hosts = createHostGuard({ dev: true });
  const conn = createConnection({ boxes, sessions, hosts, fetch: spy, now, remote: { origin: box.relayUrl, keys, random } });
  const remote = createRemote({ connection: conn, boxes, sessions, keys, hosts, fetch: spy, deviceName: () => 'Test phone' });
  return { conn, remote, keychain, boxes, storage, urls };
}

async function signedIn(p: Phone): Promise<void> {
  await p.conn.start();
  if (!p.conn.current.get().box) await p.conn.chooseBox(box.url.replace('http://', ''), null);
  if (p.conn.gate.get().phase !== 'ready') {
    const r = await p.conn.signIn('test');
    assert.ok(r.ok, JSON.stringify(r));
  }
  assert.equal(p.conn.gate.get().phase, 'ready');
}

afterEach(async () => {
  await box.dev('/away', { on: false });
  await box.dev('/remote', { skewSec: 0 });
  await box.dev('/relay-seen', { keep: false });
});

test('box.json says the box can be reached from away; the relay is a constant of the build', async () => {
  const j = await (await fetch(box.url + '/pb/box.json')).json();
  assert.ok(agentOf(j));
  assert.equal(agentOf({ remote: { v: 2, port: 1 } }), null);
  assert.equal(agentOf({}), null);
  assert.equal(relayOrigin(false, false), RELAY_ORIGIN);
  assert.ok(RELAY_ORIGIN.startsWith('https://'));
  assert.equal(relayOrigin(true, true), 'http://10.0.2.2:8091');
});

test('an unpaired box stays home only: away, it does not answer, and nothing goes to the relay', async () => {
  const p = await phone();
  await signedIn(p);
  await box.dev('/away', { on: true });
  await p.conn.check();
  assert.equal(p.conn.gate.get().phase, 'unreachable');
  assert.equal(p.conn.away.get(), false);
  assert.ok(p.urls.every((u) => !u.startsWith(box.relayUrl)));
});

test('paired at home, the app goes through the relay when home does not answer, with the box\'s clock, and back home again', async () => {
  const p = await phone();
  await signedIn(p);
  await p.remote.refresh();
  assert.equal(p.remote.status.get().available, true);
  await p.remote.pair();
  assert.equal(p.remote.status.get().paired, true);
  const saved = p.boxes.state.get().boxes[0];
  assert.match(saved.remote!.route, /^[0-9a-f]{32}$/);
  assert.equal(Array.from(p.keychain.data.keys()).filter((k) => k.startsWith('sinko.rk.')).length, 1);

  // At home the relay is not used.
  p.urls.length = 0;
  await p.conn.check();
  assert.equal(p.conn.away.get(), false);
  assert.ok(p.urls.every((u) => !u.startsWith(box.relayUrl)));

  // Away: the same session, through the relay.
  await box.dev('/relay-seen', { keep: true });
  await box.dev('/away', { on: true });
  await p.conn.check();
  assert.equal(p.conn.away.get(), true);
  assert.equal(p.conn.gate.get().phase, 'ready');
  const { session, client } = p.conn.current.get();
  const model = await session!.load();
  assert.ok(model && model.state);
  assert.ok(client!.clock.known);
  // A write goes through too, and so does the box's own answer to a wrong request.
  await client!.call('GET', '/api/dns/blocking');
  await assert.rejects(client!.call('GET', '/api/nothing-here'), (e: ApiError) => e.status === 404);
  // "This device" means nothing away.
  assert.deepEqual(await client!.call('GET', '/api/info/client'), {});

  // Nothing readable passed the relay: no session id, no password, no JSON key, no path.
  const sid = (p.keychain.data.get('sinko.sid.' + saved.id) || '');
  assert.ok(sid.length > 4);
  const seen = ((await box.dev<{ frames: string[] }>('/relay-seen')).frames).map((f) => Buffer.from(f, 'base64').toString('latin1'));
  assert.ok(seen.length >= 6, String(seen.length));
  for (const f of seen) for (const word of [sid, 'test', '"sid"', '/api/', 'pb-state', 'session', 'Date']) assert.ok(!f.includes(word), word);

  // Home again: a request that gets no answer looks for the way again.
  await box.dev('/away', { on: false });
  await p.conn.check();
  assert.equal(p.conn.away.get(), false);
});

test('away, the app looks for home again now and then, though every answer through the relay works', async () => {
  let t = Date.now();
  const p = await phone(memory(), secrets(), () => t);
  await signedIn(p);
  await p.remote.refresh();
  await p.remote.pair();
  await box.dev('/away', { on: true });
  await p.conn.check();
  assert.equal(p.conn.away.get(), true);
  await box.dev('/away', { on: false });
  const client = p.conn.current.get().client!;
  await client.call('GET', '/api/dns/blocking');
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(p.conn.away.get(), true, 'not yet: looked a moment ago');
  t += 61000;
  await client.call('GET', '/api/dns/blocking');
  for (let i = 0; i < 50 && p.conn.away.get(); i++) await new Promise((r) => setTimeout(r, 50));
  assert.equal(p.conn.away.get(), false);
});

test('a box clock that is off: the agent says so once and the request goes through with its time', async () => {
  const p = await phone();
  await signedIn(p);
  await p.remote.refresh();
  await p.remote.pair();
  await box.dev('/away', { on: true });
  await p.conn.check();
  assert.equal(p.conn.away.get(), true);
  await box.dev('/remote', { skewSec: 3600 });
  const j = await p.conn.current.get().client!.call<{ blocking?: string }>('GET', '/api/dns/blocking');
  assert.ok(j.blocking);
});

test('claiming is at home only; restoring is a file the relay does not carry', async () => {
  const p = await phone();
  await signedIn(p);
  await p.remote.refresh();
  await p.remote.pair();
  await box.dev('/away', { on: true });
  await p.conn.check();
  const client = p.conn.current.get().client!;
  const form = new FormData();
  form.append('file', new Blob([Buffer.from('x')]), 'x.zip');
  await assert.rejects(client.call('POST', '/api/teleporter', { form }), (e: ApiError) => e.status === 0);
  await assert.rejects(p.remote.pair(), /home/);
});

test('turning it off away tells the box and forgets the keys; a box that forgot the phone ends the pairing too', async () => {
  const p = await phone();
  await signedIn(p);
  await p.remote.refresh();
  await p.remote.pair();
  await box.dev('/away', { on: true });
  await p.conn.check();
  const before = (await box.dev<{ phones: number }>('/remote')).phones;
  await p.remote.unpair();
  assert.equal((await box.dev<{ phones: number }>('/remote')).phones, before - 1);
  assert.equal(p.boxes.state.get().boxes[0].remote, undefined);
  assert.equal(Array.from(p.keychain.data.keys()).filter((k) => k.startsWith('sinko.rk.')).length, 0);
  assert.equal(p.conn.away.get(), false);

  await box.dev('/away', { on: false });
  const q = await phone();
  await signedIn(q);
  await q.remote.refresh();
  await q.remote.pair();
  await box.dev('/away', { on: true });
  await q.conn.check();
  assert.equal(q.conn.away.get(), true);
  await box.dev('/remote', { forgetPhones: true });
  await assert.rejects(q.conn.current.get().client!.call('GET', '/api/dns/blocking'), (e: ApiError) => e.status === 0);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(q.boxes.state.get().boxes[0].remote, undefined);
});

test('the host rule is not widened: public addresses are still refused, and the relay placeholder is not an address', async () => {
  const hosts = createHostGuard({ dev: false });
  await assert.rejects(hosts.origin('http://8.8.8.8'), (e: HostRefused) => e.reason === 'notPrivate');
  await assert.rejects(hosts.origin('http://100.64.1.2'), (e: HostRefused) => e.reason === 'notPrivate');
  await assert.rejects(hosts.origin(RELAY_PLACEHOLDER), HostRefused);
});
