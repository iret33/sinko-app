// Reaching the box from away, in the development box (REMOTE-ACCESS.md): the real relay (relay/server.mts) and a box agent as
// proposals/sinko-remote-access.md describes it, here in TypeScript. The agent pairs phones at home on its own port, keeps a WebSocket
// to the relay while a phone is paired, and hands what comes through to the mock box (the proxy) as if from 127.0.0.1.
//
// "Away" is a switch of the proxy (dev menu, or POST /__dev__/away {on}): the proxy then stops answering the phone at home, as a box does
// when the phone is on mobile data, and answers only what the agent passes on (it marks those with X-Mock-Relay; the real agent calls
// Pi-hole on 127.0.0.1). What the relay passed along can be read at /__dev__/relay-seen, so the tests can prove nothing readable did.
import { randomBytes } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

import { WebSocket } from 'ws';

import { startRelay, type Relay } from '../relay/server.mts';
import {
  ANSWER_HEADERS, errorFrame, fromBase64, newKeyPair, noiseFrame, parseFrame, parseRequest, REQUEST_HEADERS, respond, routeFor, toBase64,
  toHex, encodeJson, type KeyPair,
} from '../src/remote/noise.ts';

export const TIME_WINDOW_S = 300;
export const REPLAY_MS = 600000;

export interface RemoteOptions {
  /** The mock box (the proxy) the agent passes requests to. */
  boxPort: number;
  host: string;
  relayPort: number;
  agentPort: number;
}

export interface Remote {
  relay: Relay;
  agentPort: number;
  /** Phones paired (base64 keys). */
  phones: Map<string, string>;
  /** Seconds added to the agent's clock (a box whose clock is off). */
  skewSec: number;
  /** The agent does not answer (Sinko's not running): its port drops every connection, and it keeps no link to the relay. */
  down: boolean;
  setDown(on: boolean): void;
  close(): Promise<void>;
}

const random = (n: number) => new Uint8Array(randomBytes(n));

function readBody(req: http.IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

/** A request to the mock box as the agent makes it: from "127.0.0.1", only the headers allowed through. */
function toBox(port: number, method: string, path: string, headers: Record<string, string>, body?: Buffer): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path, headers: { ...headers, 'X-Mock-Relay': '1', ...(body ? { 'Content-Length': body.length } : {}) } }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode || 502, headers: res.headers, body: Buffer.concat(chunks) }));
      res.on('error', reject);
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

export async function startRemote(o: RemoteOptions): Promise<Remote> {
  const relay = await startRelay({ port: o.relayPort, host: o.host, perRoute: 10000, perClient: 10000 });
  const box: KeyPair = newKeyPair(random);
  const secret = random(32);
  const route = routeFor(secret);
  const phones = new Map<string, string>();             // base64 key -> name
  const seenEphemeral = new Map<string, number>();
  let ws: WebSocket | null = null;
  let closing = false;
  const remote: Remote = { relay, agentPort: 0, phones, skewSec: 0, down: false, setDown: () => undefined, close: async () => undefined };
  const nowSec = () => Date.now() / 1000 + remote.skewSec;

  async function sessionValid(sid: string): Promise<boolean> {
    if (!sid) return false;
    const r = await toBox(o.boxPort, 'GET', '/api/auth', { sid, Accept: 'application/json' }).catch(() => null);
    if (!r || r.status !== 200) return false;
    try { return (JSON.parse(r.body.toString('utf8')) as { session?: { valid?: boolean } }).session?.valid === true; } catch { return false; }
  }

  function connect(): void {
    if (closing || ws || !phones.size || remote.down) return;
    const sock = new WebSocket(`ws://127.0.0.1:${relay.port}/v1/box`);
    ws = sock;
    sock.on('open', () => sock.send(JSON.stringify({ route, secret: toHex(secret) })));
    sock.on('message', (data: Buffer, binary: boolean) => {
      if (!binary || data.length <= 16) return;
      const id = data.subarray(0, 16);
      void handle(new Uint8Array(data.subarray(16))).then((answer) => { if (sock.readyState === WebSocket.OPEN) sock.send(Buffer.concat([id, Buffer.from(answer)])); });
    });
    sock.on('close', () => { if (ws === sock) ws = null; if (!closing && phones.size) setTimeout(connect, 200); });
    sock.on('error', () => undefined);
  }
  function disconnect(): void { if (ws) { const s = ws; ws = null; s.close(); } }
  /** Resolves once the relay has taken the box's route (pairing answers after that, so the phone can use it at once). */
  async function connected(): Promise<void> {
    connect();
    for (let i = 0; i < 100 && relay.boxes() === 0; i++) await new Promise((r) => setTimeout(r, 20));
  }

  /** One frame from the relay: a Noise message 1 -> message 2, or a clear error. */
  async function handle(frame: Uint8Array): Promise<Uint8Array> {
    const f = parseFrame(frame);
    if (!f || f.kind !== 'noise') return errorFrame({ e: 'damaged' });
    let hs;
    try { hs = respond({ box, message: f.message, random }); } catch { return errorFrame({ e: 'damaged' }); }
    // Refusals of a request the agent could read go inside message 2, so the phone knows the box said it (not the relay).
    const refuse = (x: object) => noiseFrame(hs.reply(encodeJson({ v: 1, ...x })));
    const phone = toBase64(hs.phoneKey);
    if (!phones.has(phone)) return refuse({ e: 'unknown' });
    const req = parseRequest(hs.payload);
    if (!req) return errorFrame({ e: 'damaged' });
    const now = nowSec();
    for (const [k, until] of seenEphemeral) if (until < Date.now()) seenEphemeral.delete(k);
    const eph = toBase64(hs.ephemeral);
    if (Math.abs(req.ts - now) > TIME_WINDOW_S || seenEphemeral.has(eph)) return refuse({ e: 'stale', now: Math.round(now) });
    seenEphemeral.set(eph, Date.now() + REPLAY_MS);

    const answer = async (s: number, h: Record<string, string>, b: Buffer) => noiseFrame(hs.reply(encodeJson({ v: 1, s, h, b: toBase64(new Uint8Array(b)) })));
    const json = (s: number, x: unknown) => answer(s, { 'content-type': 'application/json', date: new Date(now * 1000).toUTCString() }, Buffer.from(JSON.stringify(x)));
    if (req.p === '/remote/v1/unpair' && req.m === 'POST') {
      if (!(await sessionValid(req.h.sid || ''))) return json(401, { error: { key: 'unauthorized', message: 'Unauthorized', hint: null } });
      phones.delete(phone);
      const out = await json(200, { v: 1 });
      if (!phones.size) setTimeout(disconnect, 50);
      return out;
    }
    if (!/^\/(api|pb)\//.test(req.p) || ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].indexOf(req.m) < 0) return json(404, { error: { key: 'not_found', message: 'Not found', hint: null } });
    const headers: Record<string, string> = {};
    for (const k of REQUEST_HEADERS) if (req.h[k]) headers[k] = req.h[k];
    const r = await toBox(o.boxPort, req.m, req.p, headers, req.b ? Buffer.from(fromBase64(req.b)) : undefined).catch(() => null);
    if (!r) return json(502, { error: { key: 'bad_gateway', message: 'The box did not answer', hint: null } });
    const h: Record<string, string> = {};
    for (const k of ANSWER_HEADERS) { const v = r.headers[k]; if (typeof v === 'string') h[k] = v; }
    return answer(r.status, h, r.body);
  }

  // ---- pairing at home, on the agent's own port
  const agent = http.createServer((req, res) => {
    if (remote.down) { req.socket.destroy(); return; }       // no answer at all, as from a port nobody listens on
    void (async () => {
      const send = (status: number, x: unknown) => { const d = Buffer.from(JSON.stringify(x)); res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': d.length }); res.end(d); };
      const path = new URL(req.url || '/', 'http://agent').pathname;
      const body = await readBody(req);
      if (req.method !== 'POST' || (path !== '/remote/v1/pair' && path !== '/remote/v1/unpair')) return send(404, { error: { key: 'not_found' } });
      const sid = typeof req.headers.sid === 'string' ? req.headers.sid : '';
      if (!(await sessionValid(sid))) return send(401, { error: { key: 'unauthorized', message: 'Unauthorized', hint: null } });
      let j: { v?: unknown; phoneKey?: unknown; name?: unknown } = {};
      try { j = JSON.parse(body.toString('utf8')) as typeof j; } catch { /* not JSON */ }
      let key: Uint8Array | null = null;
      try { key = typeof j.phoneKey === 'string' ? fromBase64(j.phoneKey) : null; } catch { key = null; }
      if (j.v !== 1 || !key || key.length !== 32) return send(400, { error: { key: 'bad_request', message: 'Bad request', hint: null } });
      if (path === '/remote/v1/unpair') {
        phones.delete(toBase64(key));
        if (!phones.size) disconnect();
        return send(200, { v: 1 });
      }
      phones.set(toBase64(key), typeof j.name === 'string' ? j.name.slice(0, 40) : '');
      await connected();
      return send(200, { v: 1, boxKey: toBase64(box.publicKey), route });
    })().catch(() => { if (!res.headersSent) { res.writeHead(500); res.end(); } });
  });
  await new Promise<void>((resolve, reject) => { agent.once('error', reject); agent.listen(o.agentPort, o.host, resolve); });
  remote.agentPort = (agent.address() as AddressInfo).port;
  remote.setDown = (on) => {
    remote.down = on;
    if (on) disconnect(); else connect();
  };
  remote.close = async () => {
    closing = true;
    disconnect();
    agent.closeAllConnections();
    await new Promise<void>((resolve) => agent.close(() => resolve()));
    await relay.close();
  };
  return remote;
}
