// The way to a paired box through the relay (REMOTE-ACCESS.md): a fetch() and a host rule that src/api/client.ts uses instead of the
// phone's network when the box is away, the way the demo box gives its own (src/state/demo.ts).
//
// The host rule (src/api/hosts.ts) is not widened: away, a request does not go to an address at all. The client asks the host rule
// below for an origin and gets a placeholder that only this fetch() takes; the fetch() encrypts the request for the box (src/remote/noise.ts)
// and posts it to the relay, whose address is a constant (src/remote/config.ts). The box's answer comes back with the box's own status,
// Date and body, so the client cannot tell the difference, and its box clock keeps working.
import { HostRefused, type HostGuard } from '../api/hosts';
import { MAX_REQUEST_BYTES } from './config';
import {
  encodeJson, fromBase64, fromUtf8, initiate, noiseFrame, parseFrame, parseReply, REQUEST_HEADERS, ROUTE_RE, toBase64, utf8,
  type KeyPair, type Random, type RemoteRequest,
} from './noise';

/** The origin the client is given away. `.invalid` can never be a real name (RFC 6761), so nothing could ever be sent to it. */
export const RELAY_PLACEHOLDER = 'http://sinko-relay.invalid';

/** What the app keeps of a pairing (Box.remote): the relay's routing id and the box's static key (base64). */
export interface Pairing { route: string; boxKey: string }

export function isPairing(x: unknown): x is Pairing {
  const p = x as Pairing;
  if (!p || typeof p !== 'object' || typeof p.route !== 'string' || !ROUTE_RE.test(p.route) || typeof p.boxKey !== 'string') return false;
  try { return fromBase64(p.boxKey).length === 32; } catch { return false; }
}

/** The relay could not take the request to the box, or the box refused it before reading it. Becomes "no connection" in the client. */
export class RelayError extends Error {
  reason: 'offline' | 'unknown' | 'stale' | 'busy' | 'refused' | 'damaged' | 'unsupported';
  constructor(reason: RelayError['reason'], message?: string) {
    super(message || 'relay: ' + reason);
    this.name = 'RelayError';
    this.reason = reason;
  }
}

export interface RelayDeps {
  /** The relay (relayOrigin()); a constant of the build. */
  origin: string;
  pairing: () => Pairing | null;
  /** This phone's key for the box; null when there is none (the pairing is then forgotten). */
  phoneKey: () => Promise<KeyPair | null>;
  random: Random;
  /** Now on the box's clock (s): the client's BoxClock. */
  boxNow: () => number;
  /** The box said the time was off and what its clock says (s): the clock learns it before the one retry. */
  noteBoxNow: (sec: number) => void;
  /**
   * The pairing cannot be used any more, and is forgotten: 'boxForgot' the box said it does not know this phone (removed on the box's
   * page); 'noKey' this phone has no key for it (set up from a backup, say), and the box, which was not asked, still lists it. The request
   * fails only once that is done: "Turn off" (src/state/remote.ts) tells by the pairing being gone that the box no longer lists this phone.
   */
  onUnknown?: (why: 'boxForgot' | 'noKey') => void | Promise<void>;
  fetch?: typeof fetch;
}

export interface RelayTransport { fetch: typeof fetch; hosts: HostGuard }

/** A Response with what the client reads (status, ok, headers.get, text, arrayBuffer, blob), made from the box's answer. */
function answerResponse(status: number, headers: Record<string, string>, body: Uint8Array): Response {
  const lower: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) lower[k.toLowerCase()] = v;
  const copy = () => body.slice().buffer as ArrayBuffer;
  const r = {
    status,
    ok: status >= 200 && status < 300,
    headers: { get: (name: string) => (Object.prototype.hasOwnProperty.call(lower, name.toLowerCase()) ? lower[name.toLowerCase()] : null) },
    text: async () => fromUtf8(body),
    arrayBuffer: async () => copy(),
    blob: async () => new Blob([copy()], { type: lower['content-type'] || '' }),
  };
  return r as unknown as Response;
}

function requestHeaders(init: RequestInit | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  // The client gives a plain object (src/api/client.ts); anything else carries no header through.
  const h = init && init.headers;
  if (!h || Array.isArray(h) || Object.getPrototypeOf(h) !== Object.prototype) return out;
  for (const [k, v] of Object.entries(h as Record<string, string>)) {
    if (REQUEST_HEADERS.indexOf(k.toLowerCase()) >= 0) out[k.toLowerCase()] = String(v);
  }
  return out;
}

export function createRelayTransport(deps: RelayDeps): RelayTransport {
  const doFetch = deps.fetch || ((input: RequestInfo, init?: RequestInit) => fetch(input, init));
  const unknown = async (why: 'boxForgot' | 'noKey') => { if (deps.onUnknown) await Promise.resolve(deps.onUnknown(why)).catch(() => undefined); };

  async function once(req: Omit<RemoteRequest, 'ts'>, signal: AbortSignal | null | undefined): Promise<Response | 'stale'> {
    const pairing = deps.pairing();
    if (!pairing) throw new RelayError('unknown');
    const phone = await deps.phoneKey();
    if (!phone) { await unknown('noKey'); throw new RelayError('unknown'); }
    const payload = encodeJson({ ...req, ts: Math.round(deps.boxNow()) });
    const hs = initiate({ phone, boxKey: fromBase64(pairing.boxKey), payload, random: deps.random });
    const frame = noiseFrame(hs.message);
    if (frame.length > MAX_REQUEST_BYTES) throw new RelayError('unsupported', 'The request is too big for the relay.');
    const r = await doFetch(deps.origin + '/v1/r/' + pairing.route, {
      method: 'POST', headers: { 'Content-Type': 'application/octet-stream', Accept: 'application/octet-stream' },
      body: frame as unknown as BodyInit, credentials: 'omit', cache: 'no-store', signal: signal || undefined,
    });
    if (r.status === 404) throw new RelayError('offline');
    if (!r.ok) throw new RelayError('refused', 'relay: HTTP ' + r.status);
    const got = parseFrame(new Uint8Array(await r.arrayBuffer()));
    if (!got) throw new RelayError('damaged');
    // A clear error is not authenticated (the relay could have written it): the request failed, and nothing else changes.
    if (got.kind === 'error') throw new RelayError(got.error.e === 'busy' ? 'busy' : 'refused');
    let reply;
    try { reply = parseReply(hs.finish(got.message)); } catch { reply = null; }
    if (!reply) throw new RelayError('damaged');              // not made by this box for this request: nothing of it is used
    if ('refusal' in reply) {
      // The box itself says so (message 2 is authenticated): only then is the clock corrected or the pairing forgotten.
      const r = reply.refusal;
      if (r.e === 'stale' && typeof r.now === 'number') { deps.noteBoxNow(r.now); return 'stale'; }
      if (r.e === 'unknown') await unknown('boxForgot');
      throw new RelayError(r.e === 'unknown' ? 'unknown' : 'stale');
    }
    const answer = reply.answer;
    return answerResponse(answer.s, answer.h, answer.b ? fromBase64(answer.b) : new Uint8Array(0));
  }

  const relayFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    if (url.indexOf(RELAY_PLACEHOLDER + '/') !== 0) throw new RelayError('refused', 'Not a request for the relay.');
    const body = init && init.body;
    if (body !== undefined && body !== null && typeof body !== 'string') throw new RelayError('unsupported', 'Only text bodies travel through the relay.');
    // Away, the phone has no address on the box's network: Pi-hole would see the agent's 127.0.0.1, which is no device ("This device").
    if (url === RELAY_PLACEHOLDER + '/api/info/client') return answerResponse(200, { 'content-type': 'application/json' }, utf8('{}'));
    const req: Omit<RemoteRequest, 'ts'> = { v: 1, m: ((init && init.method) || 'GET').toUpperCase(), p: url.slice(RELAY_PLACEHOLDER.length), h: requestHeaders(init) };
    if (typeof body === 'string') req.b = toBase64(utf8(body));
    const first = await once(req, init && init.signal);
    if (first !== 'stale') return first;
    const second = await once(req, init && init.signal);     // once more with the box's clock
    if (second === 'stale') throw new RelayError('stale');
    return second;
  };

  const hosts: HostGuard = {
    origin: async () => RELAY_PLACEHOLDER,
    address: async (host) => { throw new HostRefused('notFound', host); },
  };

  return { fetch: relayFetch as typeof fetch, hosts };
}
