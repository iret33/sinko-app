// The relay's fetch() against a box made here (src/remote/noise.ts's own responder), with a relay that can lie: only what the box says
// inside message 2 changes the phone's state; a clear frame from the relay is a failed request and nothing more.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

import { encodeJson, errorFrame, newKeyPair, noiseFrame, parseFrame, parseRequest, respond, toBase64, type KeyPair } from '../../src/remote/noise';
import { createRelayTransport, RELAY_PLACEHOLDER, RelayError } from '../../src/remote/relay';

const random = (n: number) => new Uint8Array(randomBytes(n));
const route = 'ab'.repeat(16);

/** `forget`: what the app does when the pairing is unusable (slow, to show it is waited for); `noKey`: the phone has no key for the pairing. */
function setup(answer: (box: KeyPair, frame: Uint8Array) => Uint8Array, o: { forget?: () => Promise<void>; noKey?: boolean } = {}) {
  const box = newKeyPair(random), phone = newKeyPair(random);
  const log = { unknown: 0, why: [] as string[], noted: [] as number[], posts: 0 };
  let now = 1000;
  const t = createRelayTransport({
    origin: 'https://relay.test',
    pairing: () => ({ route, boxKey: toBase64(box.publicKey) }),
    phoneKey: async () => (o.noKey ? null : phone),
    random,
    boxNow: () => now,
    noteBoxNow: (sec) => { log.noted.push(sec); now = sec; },
    onUnknown: (why) => { log.unknown++; log.why.push(why); return o.forget && o.forget(); },
    fetch: (async (url: string, init: RequestInit) => {
      log.posts++;
      assert.equal(url, 'https://relay.test/v1/r/' + route);
      return new Response(answer(box, new Uint8Array(init.body as Uint8Array)) as unknown as BodyInit, { status: 200 });
    }) as unknown as typeof fetch,
  });
  return { t, log };
}
const get = (t: ReturnType<typeof setup>['t'], path = '/api/x') => t.fetch(RELAY_PLACEHOLDER + path, { method: 'GET', headers: { sid: 's' } });

test('a forged clear "unknown" or "stale" from the relay fails the request and changes nothing', async () => {
  for (const e of [{ e: 'unknown' }, { e: 'stale', now: 99999 }]) {
    const { t, log } = setup(() => errorFrame(e));
    await assert.rejects(get(t), RelayError);
    assert.equal(log.unknown, 0);
    assert.deepEqual(log.noted, []);
    assert.equal(log.posts, 1);
  }
});

test('the box itself saying "unknown" (inside message 2) forgets the pairing', async () => {
  const { t, log } = setup((box, f) => {
    const hs = respond({ box, message: (parseFrame(f) as { message: Uint8Array }).message, random });
    return noiseFrame(hs.reply(encodeJson({ v: 1, e: 'unknown' })));
  });
  await assert.rejects(get(t), (e: RelayError) => e.reason === 'unknown');
  assert.equal(log.unknown, 1);
  assert.deepEqual(log.why, ['boxForgot']);
});

test('the request fails only once the pairing is forgotten, so "Turn off" can tell that the box no longer knows this phone', async () => {
  let forgotten = false;
  const { t } = setup((box, f) => {
    const hs = respond({ box, message: (parseFrame(f) as { message: Uint8Array }).message, random });
    return noiseFrame(hs.reply(encodeJson({ v: 1, e: 'unknown' })));
  }, { forget: async () => { await new Promise((r) => setTimeout(r, 30)); forgotten = true; } });
  await assert.rejects(get(t), (e: RelayError) => e.reason === 'unknown' && forgotten);
});

test('a pairing the phone has no key for is forgotten as such (the box was not asked, so it still lists it), before anything is sent', async () => {
  let forgotten = false;
  const { t, log } = setup(() => { throw new Error('nothing is sent'); },
    { noKey: true, forget: async () => { await new Promise((r) => setTimeout(r, 30)); forgotten = true; } });
  await assert.rejects(get(t), (e: RelayError) => e.reason === 'unknown' && forgotten);
  assert.deepEqual(log.why, ['noKey']);
  assert.equal(log.posts, 0);
});

test('the box saying "stale" corrects the clock, and the one retry carries the box\'s time', async () => {
  const times: number[] = [];
  const { t, log } = setup((box, f) => {
    const hs = respond({ box, message: (parseFrame(f) as { message: Uint8Array }).message, random });
    const req = parseRequest(hs.payload)!;
    times.push(req.ts);
    if (req.ts < 5000) return noiseFrame(hs.reply(encodeJson({ v: 1, e: 'stale', now: 5000 })));
    return noiseFrame(hs.reply(encodeJson({ v: 1, s: 200, h: { date: 'Fri, 27 Nov 2026 12:00:00 GMT', 'content-type': 'application/json' }, b: toBase64(new TextEncoder().encode('{"ok":1}')) })));
  });
  const r = await get(t);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('Date'), 'Fri, 27 Nov 2026 12:00:00 GMT');
  assert.deepEqual(JSON.parse(await r.text()), { ok: 1 });
  assert.deepEqual(times, [1000, 5000]);
  assert.deepEqual(log.noted, [5000]);
});

test('an answer the box did not make is refused; only the allowed headers travel; a file body does not', async () => {
  const other = newKeyPair(random);
  const { t } = setup((box, f) => {
    const msg = (parseFrame(f) as { message: Uint8Array }).message;
    const hs = respond({ box, message: msg, random });
    const req = parseRequest(hs.payload)!;
    assert.deepEqual(req.h, { sid: 's' });
    void other;
    const reply = hs.reply(encodeJson({ v: 1, s: 200, h: {} }));
    reply[reply.length - 1] ^= 1;
    return noiseFrame(reply);
  });
  await assert.rejects(t.fetch(RELAY_PLACEHOLDER + '/api/x', { headers: { sid: 's', Cookie: 'sid=s', 'X-Other': '1' } }), (e: RelayError) => e.reason === 'damaged');
  await assert.rejects(t.fetch(RELAY_PLACEHOLDER + '/api/x', { method: 'POST', body: new FormData() }), (e: RelayError) => e.reason === 'unsupported');
  await assert.rejects(t.fetch('http://192.168.1.50/api/x'), RelayError);
  assert.equal(await t.hosts.origin('http://192.168.1.50'), RELAY_PLACEHOLDER);
});
