// Sinko's relay (REMOTE-ACCESS.md, proposals/sinko-remote-access.md section 5): it passes frames between a parent's phone and their box,
// and cannot read them (they are encrypted end to end between the two, src/remote/noise.ts). It has no accounts, sets no cookies and logs
// counts only: no addresses, no routes, no bodies.
//
//   POST /v1/r/<route>   a phone's frame (at most 1 MiB) -> the box's frame, or 404 {"error":"offline"}, 504, 413, 429
//   GET  /v1/box          WebSocket from a box agent: first a text message {"route","secret"} with hex(sha256(secret))[0:32] == route,
//                         then binary frames [16-byte id][frame] both ways
//   GET  /health          "ok"
//
// Plain Node (it runs the TypeScript itself) with one dependency, ws. Behind Caddy, which does TLS; it listens on 127.0.0.1 only there.
// The mock box (mock/remote.mts) and the tests run this same file.
import { createHash, randomBytes } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

import { WebSocketServer, type WebSocket } from 'ws';

export const MAX_REQUEST = 1024 * 1024;
export const MAX_ANSWER = 8 * 1024 * 1024;
export const ANSWER_TIMEOUT_MS = 25000;
const ROUTE_RE = /^[0-9a-f]{32}$/;
const SECRET_RE = /^[0-9a-f]{64}$/;
const ID_LEN = 16;

export interface RelayOptions {
  port: number;
  host: string;
  /** Requests a minute per route and per client address. */
  perRoute?: number;
  perClient?: number;
  /** Trust X-Forwarded-For from this address (Caddy on the same machine). */
  proxy?: string;
  answerTimeoutMs?: number;
  /** Counts once an hour (stdout); off in the tests. */
  logEveryMs?: number;
}

export interface Relay {
  port: number;
  url: string;
  /** What passed through: the tests check that nothing readable did. */
  seen: Buffer[];
  keepSeen: boolean;
  boxes(): number;
  close(): Promise<void>;
}

/** A fixed one-minute window per key. */
function limiter(max: number) {
  const counts = new Map<string, number>();
  let window = Math.floor(Date.now() / 60000);
  return (key: string): boolean => {
    const w = Math.floor(Date.now() / 60000);
    if (w !== window) { counts.clear(); window = w; }
    const n = (counts.get(key) || 0) + 1;
    counts.set(key, n);
    return n <= max;
  };
}

export async function startRelay(o: RelayOptions): Promise<Relay> {
  const boxes = new Map<string, WebSocket>();
  const pending = new Map<string, { resolve: (b: Buffer) => void; route: string }>();
  const routeOk = limiter(o.perRoute ?? 300);           // a phone on the live board makes about 40 a minute; a family has a few phones
  const clientOk = limiter(o.perClient ?? 300);
  const timeoutMs = o.answerTimeoutMs ?? ANSWER_TIMEOUT_MS;
  const stats = { requests: 0, offline: 0, timeouts: 0, bytesIn: 0, bytesOut: 0 };
  const relay: Relay = { port: 0, url: '', seen: [], keepSeen: false, boxes: () => boxes.size, close: async () => undefined };
  const note = (b: Buffer) => { if (relay.keepSeen) relay.seen.push(b); };

  const reply = (res: http.ServerResponse, status: number, body: Buffer | object) => {
    const data = Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body));
    res.writeHead(status, {
      'Content-Type': Buffer.isBuffer(body) ? 'application/octet-stream' : 'application/json',
      'Content-Length': data.length, 'Cache-Control': 'no-store',
    });
    res.end(data);
  };

  function clientOf(req: http.IncomingMessage): string {
    const direct = req.socket.remoteAddress || '';
    const fwd = req.headers['x-forwarded-for'];
    if (o.proxy && direct === o.proxy && typeof fwd === 'string' && fwd) return fwd.split(',')[0].trim();
    return direct;
  }

  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://relay');
    if (req.method === 'GET' && url.pathname === '/health') { res.writeHead(200, { 'Content-Type': 'text/plain' }); res.end('ok'); return; }
    const m = /^\/v1\/r\/([0-9a-f]{32})$/.exec(url.pathname);
    if (!m || req.method !== 'POST') { reply(res, 404, { error: 'not found' }); return; }
    const route = m[1];
    if (!clientOk(clientOf(req)) || !routeOk(route)) { reply(res, 429, { error: 'too many' }); req.resume(); return; }
    const chunks: Buffer[] = [];
    let size = 0, tooBig = false;
    req.on('data', (c: Buffer) => { size += c.length; if (size > MAX_REQUEST) tooBig = true; else chunks.push(c); });
    req.on('end', () => {
      if (tooBig) { reply(res, 413, { error: 'too big' }); return; }
      stats.requests++;
      const frame = Buffer.concat(chunks);
      stats.bytesIn += frame.length;
      note(frame);
      const ws = boxes.get(route);
      if (!ws) { stats.offline++; reply(res, 404, { error: 'offline' }); return; }
      const id = randomBytes(ID_LEN);
      const key = id.toString('hex');
      const timer = setTimeout(() => {
        pending.delete(key);
        stats.timeouts++;
        reply(res, 504, { error: 'no answer' });
      }, timeoutMs);
      pending.set(key, {
        route,
        resolve: (answer) => { clearTimeout(timer); stats.bytesOut += answer.length; note(answer); reply(res, 200, answer); },
      });
      ws.send(Buffer.concat([id, frame]), { binary: true });
    });
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_ANSWER + ID_LEN });
  server.on('upgrade', (req, socket, head) => {
    if (new URL(req.url || '/', 'http://relay').pathname !== '/v1/box') { socket.destroy(); return; }
    wss.handleUpgrade(req, socket, head, (ws) => {
      let route = '';
      const hello = setTimeout(() => ws.close(4001, 'hello'), 10000);
      ws.on('message', (data: Buffer, binary: boolean) => {
        if (!route) {
          if (binary) { ws.close(4002, 'hello'); return; }
          let j: { route?: unknown; secret?: unknown } = {};
          try { j = JSON.parse(data.toString('utf8')) as typeof j; } catch { /* not JSON */ }
          const r = typeof j.route === 'string' ? j.route : '', s = typeof j.secret === 'string' ? j.secret : '';
          if (!ROUTE_RE.test(r) || !SECRET_RE.test(s) || createHash('sha256').update(Buffer.from(s, 'hex')).digest('hex').slice(0, 32) !== r) {
            ws.close(4003, 'route'); return;
          }
          clearTimeout(hello);
          route = r;
          const before = boxes.get(route);
          boxes.set(route, ws);
          if (before && before !== ws) before.close(4004, 'replaced');
          ws.send(JSON.stringify({ ok: true }));
          return;
        }
        if (!binary || data.length <= ID_LEN) return;
        const key = data.subarray(0, ID_LEN).toString('hex');
        const p = pending.get(key);
        if (!p || p.route !== route) return;                 // a box answers only its own requests
        pending.delete(key);
        p.resolve(Buffer.from(data.subarray(ID_LEN)));
      });
      ws.on('close', () => { clearTimeout(hello); if (route && boxes.get(route) === ws) boxes.delete(route); });
      ws.on('error', () => ws.terminate());
    });
  });
  const ping = setInterval(() => { for (const ws of boxes.values()) ws.ping(); }, 30000);
  const log = o.logEveryMs ? setInterval(() => {
    console.log(JSON.stringify({ at: new Date().toISOString(), boxes: boxes.size, ...stats }));
    stats.requests = stats.offline = stats.timeouts = stats.bytesIn = stats.bytesOut = 0;
  }, o.logEveryMs) : null;

  await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(o.port, o.host, resolve); });
  relay.port = (server.address() as AddressInfo).port;
  relay.url = `http://${o.host}:${relay.port}`;
  relay.close = () => new Promise<void>((resolve) => {
    clearInterval(ping);
    if (log) clearInterval(log);
    for (const ws of boxes.values()) ws.terminate();
    wss.close();
    server.closeAllConnections();
    server.close(() => resolve());
  });
  return relay;
}

// `node relay/server.mts [--port 8787] [--host 127.0.0.1]`: the service itself (systemd runs it on the VPS).
if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const value = (name: string, fallback: string) => { const i = args.indexOf(name); return i >= 0 && args[i + 1] ? args[i + 1] : fallback; };
  const r = await startRelay({ port: Number(value('--port', '8787')), host: value('--host', '127.0.0.1'), proxy: '127.0.0.1', logEveryMs: 3600000 });
  console.log(`Sinko relay on ${r.url}`);
  const stop = () => { void r.close().then(() => process.exit(0)); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}
