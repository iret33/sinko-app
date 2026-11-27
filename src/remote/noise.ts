// Reaching the box from away (REMOTE-ACCESS.md): the end-to-end encryption between the app and the box's agent, and the frames that the
// relay passes along without being able to read them. One Noise_IK_25519_ChaChaPoly_SHA256 handshake per request
// (https://noiseprotocol.org/noise.html, rev. 34): the phone knows the box's static key from pairing, so the request rides in the first
// message and the answer, forward secret, in the second.
//
// Both sides are here: the phone's (initiate) and the box's (respond), which the mock agent (mock/remote.mts) and the tests use, and which
// the box's own agent must match (test/remote/noise-vector.json). The primitives are @noble's (audited, pure JavaScript, fine on Hermes);
// randomness is given by the caller (expo-crypto in the app, node:crypto in the mock and the tests).
//
// This file imports nothing of the app's, so the mock (plain Node) can import it as it is.
import { chacha20poly1305 } from '@noble/ciphers/chacha.js';
import { x25519 } from '@noble/curves/ed25519.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';

export const PROTOCOL = 'Noise_IK_25519_ChaChaPoly_SHA256';
export const PROLOGUE = 'sinko-remote/1';
/** The first byte of every frame: a Noise message, or a clear error from the agent (JSON). */
export const FRAME_NOISE = 1;
export const FRAME_ERROR = 2;

const DH_LEN = 32;
const TAG_LEN = 16;

export interface KeyPair { secretKey: Uint8Array; publicKey: Uint8Array }
/** n random bytes. */
export type Random = (n: number) => Uint8Array;

export function keyPairFrom(secretKey: Uint8Array): KeyPair {
  if (secretKey.length !== DH_LEN) throw new Error('A key is 32 bytes.');
  return { secretKey: secretKey.slice(), publicKey: x25519.getPublicKey(secretKey) };
}
export function newKeyPair(random: Random): KeyPair { return keyPairFrom(random(DH_LEN)); }

// ------------------------------------------------------------------ bytes

export function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
export function utf8(s: string): Uint8Array { return new TextEncoder().encode(s); }
/** UTF-8 -> text: TextDecoder where the runtime has one, else by hand (Hermes's globals vary by version). Bad bytes become U+FFFD. */
export function fromUtf8(b: Uint8Array): string {
  if (typeof TextDecoder !== 'undefined') return new TextDecoder().decode(b);
  let out = '';
  for (let i = 0; i < b.length;) {
    const c = b[i];
    const n = c < 0x80 ? 0 : c >= 0xf0 && c < 0xf8 ? 3 : c >= 0xe0 ? 2 : c >= 0xc0 ? 1 : -1;
    let cp = n === 0 ? c : n === 1 ? c & 0x1f : n === 2 ? c & 0x0f : c & 0x07;
    let ok = n >= 0 && i + n < b.length;
    for (let k = 1; ok && k <= n; k++) { const x = b[i + k]; if (x === undefined || (x & 0xc0) !== 0x80) ok = false; else cp = (cp << 6) | (x & 0x3f); }
    if (!ok || cp > 0x10ffff) { out += '\ufffd'; i++; continue; }
    out += String.fromCodePoint(cp);
    i += n + 1;
  }
  return out;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
export function toBase64(b: Uint8Array): string {
  let out = '';
  for (let i = 0; i < b.length; i += 3) {
    const n = (b[i] << 16) | ((b[i + 1] || 0) << 8) | (b[i + 2] || 0);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < b.length ? B64[(n >> 6) & 63] : '=') + (i + 2 < b.length ? B64[n & 63] : '=');
  }
  return out;
}
export function fromBase64(s: string): Uint8Array {
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(s) || s.length % 4 !== 0) throw new Error('Not base64.');
  const pad = s.endsWith('==') ? 2 : s.endsWith('=') ? 1 : 0;
  const out = new Uint8Array((s.length / 4) * 3 - pad);
  let o = 0;
  for (let i = 0; i < s.length; i += 4) {
    const n = (B64.indexOf(s[i]) << 18) | (B64.indexOf(s[i + 1]) << 12) | ((B64.indexOf(s[i + 2]) & 63) << 6) | (B64.indexOf(s[i + 3]) & 63);
    if (o < out.length) out[o++] = (n >> 16) & 255;
    if (o < out.length) out[o++] = (n >> 8) & 255;
    if (o < out.length) out[o++] = n & 255;
  }
  return out;
}
export function toHex(b: Uint8Array): string { return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join(''); }
export function fromHex(s: string): Uint8Array {
  if (!/^([0-9a-f]{2})*$/i.test(s)) throw new Error('Not hex.');
  const out = new Uint8Array(s.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(s.slice(i * 2, i * 2 + 2), 16);
  return out;
}

/** The relay's routing id for a box: hex(sha256(secret))[0:32]. Only the box knows the secret, so only the box can take the route. */
export function routeFor(secret: Uint8Array): string { return toHex(sha256(secret)).slice(0, 32); }
export const ROUTE_RE = /^[0-9a-f]{32}$/;

// ------------------------------------------------------------------ Noise (sections 5.1 and 5.2)

function nonce(n: number): Uint8Array {
  const out = new Uint8Array(12);
  let v = n;
  for (let i = 4; i < 12; i++) { out[i] = v % 256; v = Math.floor(v / 256); }
  return out;
}

class Symmetric {
  h: Uint8Array;
  ck: Uint8Array;
  k: Uint8Array | null = null;
  n = 0;

  constructor() {
    const name = utf8(PROTOCOL);
    this.h = name.length <= 32 ? concat(name, new Uint8Array(32 - name.length)) : sha256(name);
    this.ck = this.h.slice();
  }
  mixHash(data: Uint8Array): void { this.h = sha256(concat(this.h, data)); }
  mixKey(ikm: Uint8Array): void {
    const out = hkdf(sha256, ikm, this.ck, new Uint8Array(0), 64);
    this.ck = out.slice(0, 32);
    this.k = out.slice(32, 64);
    this.n = 0;
  }
  encryptAndHash(plain: Uint8Array): Uint8Array {
    const ct = this.k ? chacha20poly1305(this.k, nonce(this.n++), this.h).encrypt(plain) : plain;
    this.mixHash(ct);
    return ct;
  }
  decryptAndHash(ct: Uint8Array): Uint8Array {
    const plain = this.k ? chacha20poly1305(this.k, nonce(this.n++), this.h).decrypt(ct) : ct;
    this.mixHash(ct);
    return plain;
  }
}

function start(responderStatic: Uint8Array): Symmetric {
  const s = new Symmetric();
  s.mixHash(utf8(PROLOGUE));
  s.mixHash(responderStatic);                 // <- s (the responder's static key is known before the handshake)
  return s;
}

const dh = (secretKey: Uint8Array, publicKey: Uint8Array) => x25519.getSharedSecret(secretKey, publicKey);

export interface Initiated {
  /** Message 1: e, es, s, ss and the request. */
  message: Uint8Array;
  /** Message 2 -> the answer; throws when it was not made by the box for this request. */
  finish(reply: Uint8Array): Uint8Array;
}

/** The phone's side: message 1 for one request to the box whose static key is `boxKey`. `ephemeral` is for the test vector only. */
export function initiate(o: { phone: KeyPair; boxKey: Uint8Array; payload: Uint8Array; random: Random; ephemeral?: KeyPair }): Initiated {
  if (o.boxKey.length !== DH_LEN) throw new Error('A key is 32 bytes.');
  const s = start(o.boxKey);
  const e = o.ephemeral || newKeyPair(o.random);
  s.mixHash(e.publicKey);                                          // e
  s.mixKey(dh(e.secretKey, o.boxKey));                             // es
  const encStatic = s.encryptAndHash(o.phone.publicKey);           // s
  s.mixKey(dh(o.phone.secretKey, o.boxKey));                       // ss
  const encPayload = s.encryptAndHash(o.payload);
  let done = false;
  return {
    message: concat(e.publicKey, encStatic, encPayload),
    finish(reply) {
      if (done) throw new Error('This handshake is finished.');
      done = true;
      if (reply.length < DH_LEN + TAG_LEN) throw new Error('The answer is too short.');
      const re = reply.slice(0, DH_LEN);
      s.mixHash(re);                                               // e
      s.mixKey(dh(e.secretKey, re));                               // ee
      s.mixKey(dh(o.phone.secretKey, re));                         // se
      return s.decryptAndHash(reply.slice(DH_LEN));
    },
  };
}

export interface Responded {
  /** The phone's static key (the box refuses one it has not paired). */
  phoneKey: Uint8Array;
  /** Message 1's ephemeral key: the box remembers it for a while, so the same message cannot be played twice. */
  ephemeral: Uint8Array;
  payload: Uint8Array;
  /** Message 2 with the answer. */
  reply(payload: Uint8Array): Uint8Array;
}

/** The box's side of message 1. Throws when the message is damaged or was not made for this box. */
export function respond(o: { box: KeyPair; message: Uint8Array; random: Random; ephemeral?: KeyPair }): Responded {
  const m = o.message;
  if (m.length < DH_LEN + DH_LEN + TAG_LEN + TAG_LEN) throw new Error('The message is too short.');
  const s = start(o.box.publicKey);
  const re = m.slice(0, DH_LEN);
  s.mixHash(re);                                                   // e
  s.mixKey(dh(o.box.secretKey, re));                               // es
  const rs = s.decryptAndHash(m.slice(DH_LEN, DH_LEN + DH_LEN + TAG_LEN));      // s
  s.mixKey(dh(o.box.secretKey, rs));                               // ss
  const payload = s.decryptAndHash(m.slice(DH_LEN + DH_LEN + TAG_LEN));
  let done = false;
  return {
    phoneKey: rs,
    ephemeral: re,
    payload,
    reply(answer) {
      if (done) throw new Error('This handshake is finished.');
      done = true;
      const e = o.ephemeral || newKeyPair(o.random);
      s.mixHash(e.publicKey);                                      // e
      s.mixKey(dh(e.secretKey, re));                               // ee
      s.mixKey(dh(e.secretKey, rs));                               // se
      return concat(e.publicKey, s.encryptAndHash(answer));
    },
  };
}

// ------------------------------------------------------------------ what travels inside

/** A request to the box, as the agent hands it to Pi-hole. `ts` is the box's clock (seconds); `b` the body, base64. */
export interface RemoteRequest { v: 1; ts: number; m: string; p: string; h: Record<string, string>; b?: string }
/** The box's answer: status, the headers that matter (date, content-type, content-disposition) and the body, base64. */
export interface RemoteAnswer { v: 1; s: number; h: Record<string, string>; b?: string }
/** A clear error from the agent: it could not read message 1, or it is busy. Not encrypted, so never trusted beyond "this request failed". */
export interface RemoteError { e: 'damaged' | 'busy' | string }
/**
 * The agent read the request and refuses it, inside message 2 (so the phone knows it is the box speaking): `unknown` this phone is not
 * paired (any more), `stale` the time was off or the message was played before (`now`: the box's clock, s).
 */
export interface RemoteRefusal { v: 1; e: 'unknown' | 'stale'; now?: number }

/** The headers a request may carry through the tunnel, and the only ones the agent passes to Pi-hole. */
export const REQUEST_HEADERS = ['sid', 'content-type', 'accept'];
/** The headers an answer may carry back. Never Set-Cookie. */
export const ANSWER_HEADERS = ['date', 'content-type', 'content-disposition'];

export function encodeJson(x: unknown): Uint8Array { return utf8(JSON.stringify(x)); }

export function noiseFrame(message: Uint8Array): Uint8Array { return concat(Uint8Array.of(FRAME_NOISE), message); }
export function errorFrame(error: RemoteError): Uint8Array { return concat(Uint8Array.of(FRAME_ERROR), encodeJson(error)); }

export type Frame = { kind: 'noise'; message: Uint8Array } | { kind: 'error'; error: RemoteError };

/** A frame from the relay; null when it is neither kind or the error is not JSON. */
export function parseFrame(bytes: Uint8Array): Frame | null {
  if (!bytes.length) return null;
  if (bytes[0] === FRAME_NOISE) return { kind: 'noise', message: bytes.slice(1) };
  if (bytes[0] === FRAME_ERROR) {
    try {
      const j = JSON.parse(fromUtf8(bytes.slice(1))) as RemoteError;
      return j && typeof j === 'object' && typeof j.e === 'string' ? { kind: 'error', error: j } : null;
    } catch { return null; }
  }
  return null;
}

function headersOk(h: unknown): h is Record<string, string> {
  return !!h && typeof h === 'object' && !Array.isArray(h) && Object.values(h as object).every((v) => typeof v === 'string');
}

/** The request inside message 1, checked; null when it is not one. */
export function parseRequest(bytes: Uint8Array): RemoteRequest | null {
  try {
    const j = JSON.parse(fromUtf8(bytes)) as RemoteRequest;
    if (!j || j.v !== 1 || typeof j.ts !== 'number' || typeof j.m !== 'string' || typeof j.p !== 'string' || !headersOk(j.h)) return null;
    if (j.b !== undefined && typeof j.b !== 'string') return null;
    return j;
  } catch { return null; }
}

/** What message 2 carries: the box's answer, or its refusal; null when it is neither. */
export function parseReply(bytes: Uint8Array): { answer: RemoteAnswer } | { refusal: RemoteRefusal } | null {
  try {
    const j = JSON.parse(fromUtf8(bytes)) as RemoteRefusal;
    if (j && j.v === 1 && (j.e === 'unknown' || j.e === 'stale')) {
      if (j.now !== undefined && (typeof j.now !== 'number' || !isFinite(j.now))) return null;
      return { refusal: j };
    }
  } catch { return null; }
  const answer = parseAnswer(bytes);
  return answer ? { answer } : null;
}

/** The answer inside message 2, checked; null when it is not one. */
export function parseAnswer(bytes: Uint8Array): RemoteAnswer | null {
  try {
    const j = JSON.parse(fromUtf8(bytes)) as RemoteAnswer;
    if (!j || j.v !== 1 || typeof j.s !== 'number' || j.s < 100 || j.s > 599 || !headersOk(j.h)) return null;
    if (j.b !== undefined && typeof j.b !== 'string') return null;
    return j;
  } catch { return null; }
}
