# Proposal for Sinko: reaching the box from away

For the maintainer of [Sinko](https://github.com/iret33/sinko). The app's side is built ([REMOTE-ACCESS.md](../REMOTE-ACCESS.md) has the
design and the protocol); this is what the box and a small relay need so that it works. Nothing here is in Sinko yet, and the app keeps
the feature hidden until a box's `box.json` has `remote`.

## 1. The box agent (`sinko-remote`)

A small service on the box, in Python like `bin/sinko` (it can be a subcommand: `sinko remote`), with its own systemd unit, sandboxed like
`sinko.service`. Dependencies: X25519, ChaCha20-Poly1305 and SHA-256, from `cryptography` (Debian's `python3-cryptography`), with the
Noise IK handshake written out (about 150 lines; the app's `src/remote/noise.ts` is the reference, and
`test/remote/noise-vector.json` in the app is a fixed-key vector the box's tests must reproduce byte for byte). A Noise library such as
`noiseprotocol` would do too.

**Keys and state** in `/etc/sinko/remote/` (root only, 0600):

- `box.key`: the box's X25519 private key, made on first use. A sealed card (tools/seal.sh) removes it, like Pi-hole's TLS key, so
  every box makes its own (tools/firstboot.sh).
- `route.secret`: 32 random bytes; the routing id is `hex(sha256(secret))[0:32]`.
- `phones.json`: `[{ "key": <base64>, "name": "iPhone", "added": <unix s>, "lastUsed": <unix s> }]`, at most 10.

**At home (pairing):** an HTTP server on port 8790, on the home network's interface only (the one `dns.interface` names), never on the
relay side:

- `POST /remote/v1/pair` with header `sid` and body `{ "v": 1, "phoneKey": <base64 32 bytes>, "name": <≤ 40 chars> }`. The agent checks
  the session with Pi-hole (`GET /api/auth` on 127.0.0.1, with that `sid`, at the port `bin/sinko` already works out from
  `webserver.port`); valid → stores the phone (replacing one with the same key), starts the relay connection, answers
  `{ "v": 1, "boxKey": <base64>, "route": <32 hex> }`. No valid session → 401 `{ "error": { "key": "unauthorized" } }`.
- `POST /remote/v1/unpair` with `sid` and `{ "v": 1, "phoneKey": <base64> }` → `{ "v": 1 }`. The last phone gone → the relay connection
  is closed.
- `GET /remote/v1/phones` with `sid` → the list without keys (for the page).
- At most 5 pairing tries a minute.

**box.json:** `"remote": { "v": 1, "port": 8790 }` when the agent is installed (whether or not a phone is paired). The app's contract
number (`api`) does not change: this is box.json, not pb-state.

**From away:** while at least one phone is paired, the agent keeps one WebSocket to `wss://<relay>/v1/box`, sends
`{ "route": ..., "secret": ... }` first, reconnects with backoff (5 s doubling to 5 minutes, with jitter). For every binary frame
`[16-byte id][0x01 | Noise message 1]`:

1. Run the responder side of `Noise_IK_25519_ChaChaPoly_SHA256` (prologue `sinko-remote/1`). Message 1 does not decrypt →
   `[id][0x02]{"e":"damaged"}` (clear: nothing better is possible). From here on every refusal goes **inside message 2**, so the phone
   knows the box said it: unknown phone key → `[id][0x01 | message 2 of {"v":1,"e":"unknown"}]`.
2. Parse the request JSON (`v`, `ts`, `m`, `p`, `h`, `b`). `|ts - now| > 300`, or message 1's ephemeral key seen in the last 600 s (a
   replay) → message 2 of `{"v":1,"e":"stale","now":<now>}`. (The app ignores `unknown` or `stale` in a clear frame: the relay could forge
   those.)
3. Only these go to Pi-hole: paths starting `/api/` or `/pb/`, methods GET, POST, PUT, PATCH, DELETE; headers `sid`, `content-type`,
   `accept` and nothing else. Paths starting `/remote/v1/` are the agent's own (`unpair`, with the same session check).
4. Call Pi-hole on 127.0.0.1 and answer `[id][0x01 | Noise message 2]` with `{ "v": 1, "s": status, "h": { "date", "content-type",
   "content-disposition" }, "b": <base64> }`. No `Set-Cookie`.
5. More than 4 requests at once → `{"e":"busy"}`. Answers over 8 MiB → 502 in the envelope.
6. Update the phone's `lastUsed` at most once an hour (the memory card).

**Every relayed request arrives at Pi-hole from 127.0.0.1.** Pi-hole v6 can let local clients use the API without a session
(`webserver.api.localAPIauth`; check the exact key with `pihole-FTL --config webserver.api` on the box's FTL version). It must stay `true`
(the default), and the installer should say so, or anyone who can reach the relay route would get a session-free API. Check too that nothing
else trusts 127.0.0.1 (FTL's rate limit for sign-ins counts per client address: every relayed sign-in counts as 127.0.0.1, so a stranger
guessing passwords through the relay would lock the parent out of remote sign-in for a while; the handshake already stops strangers,
because only paired phones get past message 1).

## 2. The page

A section in the box's own page (My box): "Reach from away", the phones that can (name, added, last used), and "Remove". Words in English
and Arabic as for everything else. The page talks to the agent at `:8790` with its session.

## 3. Sealing, updates, uninstalling

- `tools/seal.sh`: remove `/etc/sinko/remote/` (keys and phones), like the TLS key.
- `uninstall.sh`: stop and remove the unit and the folder.
- Updates keep the folder.

## 4. Privacy and security text (Sinko's docs)

- `docs/privacy.md`: a section "Reaching the box from away" (off until a phone is paired): what the relay sees (the box's internet
  address, the routing id, when and how many bytes) and does not see (anything inside), and that nothing is kept beyond a day's counts.
- `SECURITY.md`: the relay is in scope; "anything that lets a stranger on the internet reach the box" now includes the agent.
- The ready-made box's "no remote access, no back door" stays true for the seller and the project: only the parent's paired phones can
  get through, and the relay cannot read or send anything of its own.

## 5. The relay (a separate small service)

- `POST /v1/r/<route>` (`application/octet-stream`, at most 1 MiB): forwards to the box's WebSocket with a fresh 16-byte id, waits 25 s
  for the frame with that id, answers 200 with it (`application/octet-stream`, `Cache-Control: no-store`). Box not connected → 404
  `{"error":"offline"}`; no answer → 504; too big → 413.
- `GET /v1/box` (WebSocket): the first text message `{ "route", "secret" }`, taken when `hex(sha256(secret))[0:32] == route`; a second
  connection for the same route replaces the first. Ping every 30 s.
- Limits: 300 requests a minute per route and per client address (the live board alone asks about 40 a minute per phone), 8 MiB per answer.
- Logs: counts per hour only (requests, bytes, boxes connected). No addresses, no routes, no bodies.
- Runs on a small VPS (Caddy for TLS in front of a Node or Go process) or on Cloudflare Workers with a Durable Object per route. It sets no
  cookies and has no accounts.
- The address goes into the app as a constant (`src/remote/config.ts` `RELAY_ORIGIN`) and into the agent's settings.

## 6. Tests for Sinko

- The agent against the app's vector (`test/remote/noise-vector.json`), the replay and time window, unknown phones, the path and header
  filter, the session check for pairing.
- `tests/mock_pihole.py` could serve `remote` in box.json; the app's mock (`mock/remote.mts`) is a working agent and relay in TypeScript
  to compare with.
