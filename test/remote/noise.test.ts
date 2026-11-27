// The end-to-end encryption between the app and the box's agent (src/remote/noise.ts): a request and its answer, what fails when anything
// is changed, and the fixed-key vector (noise-vector.json) that the box's agent must reproduce. The vector is checked against a second,
// independent Noise IK written here on Node's own crypto (OpenSSL), so the app's handshake is not only checked against itself.
import assert from 'node:assert/strict';
import { createCipheriv, createDecipheriv, createHash, createHmac, createPrivateKey, createPublicKey, diffieHellman, randomBytes } from 'node:crypto';

import {
  errorFrame, fromBase64, fromHex, fromUtf8, initiate, keyPairFrom, newKeyPair, noiseFrame, parseAnswer, parseFrame, parseRequest, respond,
  routeFor, toBase64, toHex, utf8,
} from '../../src/remote/noise';
import vector from './noise-vector.json';

const random = (n: number) => new Uint8Array(randomBytes(n));

test('a request and its answer go through, and each side learns who the other is', () => {
  const phone = newKeyPair(random), box = newKeyPair(random);
  const hs = initiate({ phone, boxKey: box.publicKey, payload: utf8('{"hello":1}'), random });
  const r = respond({ box, message: hs.message, random });
  assert.equal(toHex(r.phoneKey), toHex(phone.publicKey));
  assert.equal(fromUtf8(r.payload), '{"hello":1}');
  assert.equal(fromUtf8(hs.finish(r.reply(utf8('{"ok":true}')))), '{"ok":true}');
  assert.ok(!Buffer.from(hs.message).toString('latin1').includes('hello'));
});

test('a message for another box, a changed byte or another box\'s answer is refused', () => {
  const phone = newKeyPair(random), box = newKeyPair(random), other = newKeyPair(random);
  const hs = initiate({ phone, boxKey: box.publicKey, payload: utf8('x'), random });
  assert.throws(() => respond({ box: other, message: hs.message, random }));
  for (const at of [0, 40, hs.message.length - 1]) {
    const bad = hs.message.slice(); bad[at] ^= 1;
    assert.throws(() => respond({ box, message: bad, random }), 'byte ' + at);
  }
  const r = respond({ box, message: hs.message, random });
  const reply = r.reply(utf8('y'));
  const bad = reply.slice(); bad[reply.length - 1] ^= 1;
  assert.throws(() => hs.finish(bad));
  // An answer made for another request of the same phone does not open either.
  const hs2 = initiate({ phone, boxKey: box.publicKey, payload: utf8('x'), random });
  assert.throws(() => hs2.finish(reply));
  assert.throws(() => r.reply(utf8('again')));
});

test('UTF-8 by hand (no TextDecoder) reads what TextDecoder reads', () => {
  const saved = globalThis.TextDecoder;
  const text = 'Sinko سينكو 🙂 é';
  const bytes = utf8(text);
  try {
    (globalThis as { TextDecoder?: unknown }).TextDecoder = undefined;
    assert.equal(fromUtf8(bytes), text);
    assert.equal(fromUtf8(Uint8Array.of(0x61, 0xff, 0x62)), 'a\ufffdb');
    assert.equal(fromUtf8(Uint8Array.of(0xe2, 0x82)), '\ufffd\ufffd');
  } finally {
    globalThis.TextDecoder = saved;
  }
});

test('base64, hex, frames and the envelopes', () => {
  for (const n of [0, 1, 2, 3, 4, 31, 32, 100]) {
    const b = random(n);
    assert.equal(toBase64(b), Buffer.from(b).toString('base64'));
    assert.deepEqual(fromBase64(toBase64(b)), b);
    assert.deepEqual(fromHex(toHex(b)), b);
  }
  assert.throws(() => fromBase64('abc'));
  assert.equal(routeFor(new Uint8Array(32)), createHash('sha256').update(Buffer.alloc(32)).digest('hex').slice(0, 32));
  assert.deepEqual(parseFrame(errorFrame({ e: 'busy' })), { kind: 'error', error: { e: 'busy' } });
  assert.equal(parseFrame(noiseFrame(Uint8Array.of(9)))!.kind, 'noise');
  assert.equal(parseFrame(Uint8Array.of(3, 1)), null);
  assert.equal(parseFrame(new Uint8Array(0)), null);
  assert.ok(parseRequest(utf8(JSON.stringify({ v: 1, ts: 1, m: 'GET', p: '/api/x', h: { sid: 'a' } }))));
  assert.equal(parseRequest(utf8(JSON.stringify({ v: 1, ts: 1, m: 'GET', p: '/api/x', h: { sid: 1 } }))), null);
  assert.equal(parseAnswer(utf8(JSON.stringify({ v: 1, s: 99, h: {} }))), null);
  assert.ok(parseAnswer(utf8(JSON.stringify({ v: 1, s: 204, h: {} }))));
});

// ------------------------------------------------------------------ an independent Noise IK on node:crypto

const X25519_PKCS8 = Buffer.from('302e020100300506032b656e04220420', 'hex');
const X25519_SPKI = Buffer.from('302a300506032b656e032100', 'hex');
const priv = (raw: Buffer) => createPrivateKey({ key: Buffer.concat([X25519_PKCS8, raw]), format: 'der', type: 'pkcs8' });
const pub = (raw: Buffer) => createPublicKey({ key: Buffer.concat([X25519_SPKI, raw]), format: 'der', type: 'spki' });
const pubOf = (raw: Buffer) => (createPublicKey(priv(raw)).export({ format: 'der', type: 'spki' }) as Buffer).subarray(12);
const DH = (s: Buffer, p: Buffer) => diffieHellman({ privateKey: priv(s), publicKey: pub(p) });
const sha = (b: Buffer) => createHash('sha256').update(b).digest();
const hmac = (k: Buffer, d: Buffer) => createHmac('sha256', k).update(d).digest();

function nodeNoise(name: string, prologue: string) {
  let h = Buffer.alloc(32); Buffer.from(name).copy(h);
  let ck = Buffer.from(h), k: Buffer | null = null, n = 0;
  const nonce = () => { const b = Buffer.alloc(12); b.writeBigUInt64LE(BigInt(n), 4); return b; };
  const st = {
    mixHash(d: Buffer) { h = sha(Buffer.concat([h, d])); },
    mixKey(ikm: Buffer) {
      const temp = hmac(ck, ikm); const o1 = hmac(temp, Buffer.of(1)); const o2 = hmac(temp, Buffer.concat([o1, Buffer.of(2)]));
      ck = o1; k = o2; n = 0;
    },
    enc(p: Buffer) {
      const c = createCipheriv('chacha20-poly1305', k as Buffer, nonce(), { authTagLength: 16 }); c.setAAD(h, { plaintextLength: p.length });
      const ct = Buffer.concat([c.update(p), c.final(), c.getAuthTag()]); n++; st.mixHash(ct); return ct;
    },
    dec(ct: Buffer) {
      const d = createDecipheriv('chacha20-poly1305', k as Buffer, nonce(), { authTagLength: 16 }); d.setAAD(h, { plaintextLength: ct.length - 16 });
      d.setAuthTag(ct.subarray(ct.length - 16)); const p = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]); n++; st.mixHash(ct); return p;
    },
  };
  st.mixHash(Buffer.from(prologue));
  return st;
}

test('the fixed vector: the app makes exactly these bytes, and an independent Noise IK on node:crypto makes and reads the same', () => {
  const hx = (s: string) => Buffer.from(s, 'hex');
  const phone = keyPairFrom(fromHex(vector.phoneSecret)), box = keyPairFrom(fromHex(vector.boxSecret));
  const e1 = keyPairFrom(fromHex(vector.phoneEphemeralSecret)), e2 = keyPairFrom(fromHex(vector.boxEphemeralSecret));
  const none = () => { throw new Error('no randomness'); };
  const hs = initiate({ phone, boxKey: box.publicKey, payload: utf8(vector.request), random: none, ephemeral: e1 });
  assert.equal(toHex(hs.message), vector.message1);
  const r = respond({ box, message: hs.message, random: none, ephemeral: e2 });
  assert.equal(toHex(r.reply(utf8(vector.answer))), vector.message2);
  assert.equal(toHex(box.publicKey), vector.boxPublic);

  // Initiator, independently: e, es, s, ss, payload; then e, ee, se, payload.
  const s = hx(vector.phoneSecret), rs = pubOf(hx(vector.boxSecret)), e = hx(vector.phoneEphemeralSecret);
  const a = nodeNoise(vector.protocol, vector.prologue);
  a.mixHash(rs);
  a.mixHash(pubOf(e)); a.mixKey(DH(e, rs));
  const m1 = Buffer.concat([pubOf(e), a.enc(pubOf(s))]);
  a.mixKey(DH(s, rs));
  assert.equal(Buffer.concat([m1, a.enc(Buffer.from(vector.request))]).toString('hex'), vector.message1);
  const m2 = hx(vector.message2), re = m2.subarray(0, 32);
  a.mixHash(re); a.mixKey(DH(e, re)); a.mixKey(DH(s, re));
  assert.equal(a.dec(m2.subarray(32)).toString(), vector.answer);
});
