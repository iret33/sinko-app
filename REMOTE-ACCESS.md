# Reaching the box from away

A parent can control their Sinko box from the app when the phone is not on the home Wi‑Fi (mobile data, work, a hotel). This file is
the design as agreed with the maintainer on 2026-11-27: what was chosen and why, the protocol, what the app does, and what has to change
outside this repository. The box's side is a proposal for Sinko ([proposals/sinko-remote-access.md](proposals/sinko-remote-access.md)),
because Sinko is the source of truth and is read only from here.

**State:** the app side is built and tested against a mock relay and a mock box agent (`mock/remote.mts`). It stays dormant: the app
offers it only when a box's `/pb/box.json` says the box can do it (`remote`), and no Sinko release says so yet. No relay is deployed.

## The choice

| | Tailscale | Cloudflare Tunnel + Access | WireGuard on the box | **Our own relay (chosen)** |
|---|---|---|---|---|
| On the phone | Tailscale app + account | nothing (token in the app) | WireGuard app | **nothing** |
| On the router | nothing | nothing | port forward, public IP, DDNS | **nothing** |
| Who can read the traffic | nobody | Cloudflare (TLS ends there) | nobody | **nobody (end-to-end)** |
| What we run | nothing | nothing | nothing | **a small relay (VPS or Workers)** |
| Account for the parent | Tailscale's | Cloudflare's + a domain | none | **none** |

The relay gives families the simplest experience (nothing to install, sign up for or configure) at the price of a server we run. To keep the
app's promise honest, the relay passes only ciphertext: the app and the box agree on keys at home, and every request away is encrypted
end to end between them. The relay sees which box is asked for (a random routing id), the phone's and the box's internet addresses, when,
and how many bytes. Never the password, the session, the rules or the answers.

## How it works

```
 phone (app)                         relay (ours)                       box (Sinko agent → Pi-hole on 127.0.0.1)
 ───────────                         ────────────                       ────────────────────────────────────────
                                                   ◄── wss: route + secret ── agent keeps one connection open
 POST /v1/r/<route>  [0x01|Noise msg1] ──►  forwards bytes  ──►  decrypts, checks time and replay, calls Pi-hole
                     [0x01|Noise msg2] ◄──  forwards bytes  ◄──  encrypts the answer (status, Date, body)
```

### Pairing (at home, signed in)

1. `/pb/box.json` carries `remote: { "v": 1, "port": 8790 }` on a box whose agent is installed. The app shows "Reach from away" then.
2. The app makes an X25519 key pair for this box (private key in the keychain, `sinko.rk.<boxId>`, this device only) and sends
   `POST http://<box address>:8790/remote/v1/pair` with the `sid` header and `{ "v": 1, "phoneKey": <base64>, "name": "iPhone" }`.
3. The agent checks the session with Pi-hole (`GET http://127.0.0.1/api/auth` with that `sid`), stores the phone's key, starts its relay
   connection if it was not running, and answers `{ "v": 1, "boxKey": <base64>, "route": <32 hex> }`.
4. The app keeps `{ route, boxKey }` in the box's entry (`Box.remote`). Turning it off sends `POST /remote/v1/unpair` (home or away) and
   forgets both keys once the box has answered it (or, away, answered that it does not know this phone any more). When the box cannot be
   told (box.json without `remote`, no answer from the agent or the relay, a refusal), the pairing stays and the card says so: the parent
   tries again, or turns it off on this phone only, and the card then says the box still lists the phone. The box's page can also remove
   a phone.

**Trust:** pairing is plain http on the home network, like signing in is today: someone on the home network at that moment could swap the
keys. That is no worse than the password, which crosses the same network. After pairing, keys are fixed (no trust on first use later).

### Requests away: one Noise handshake per request

`Noise_IK_25519_ChaChaPoly_SHA256`, prologue `sinko-remote/1`. The phone knows the box's static key (from pairing), so the request rides in
the first handshake message and the answer in the second:

- Message 1 (phone → box): `e, es, s, ss` + the request. The box learns which phone it is from `s` and refuses unknown keys.
- Message 2 (box → phone): `e, ee, se` + the answer, which is forward secret.

Inside, both are JSON (UTF‑8):

```
request  { "v": 1, "ts": <box clock, s>, "m": "GET", "p": "/api/stats/summary", "h": { "sid": "...", "content-type": "..." }, "b": <base64> }
answer   { "v": 1, "s": 200, "h": { "date": "...", "content-type": "..." }, "b": <base64> }
```

The answer carries the box's own `Date`, so the app's box clock (`BoxClock`) works away as at home. No `Set-Cookie` crosses the tunnel.

**Frames.** The first byte says what follows: `0x01` a Noise message, `0x02` a clear error from the agent as JSON (`{ "e": "damaged" }`
when it could not read message 1, `{ "e": "busy" }`). Clear errors are not authenticated, so the app takes them only as "this request
failed". What changes the app's state is said inside message 2, where only the box can have written it: `{ "v": 1, "e": "stale", "now":
<box s> }` (the time was off or the message was played before: the app corrects its clock and tries once more) and `{ "v": 1, "e":
"unknown" }` (this phone is not paired any more: the app forgets the pairing). The relay can drop requests, but it cannot unpair a
phone or move its clock. A pairing this phone has no key for (one set up from a backup, say: the key stays on the phone that made it)
is forgotten before anything is sent; the box was not asked, so it still lists the phone, and My box says so (`Box.stillListed`, kept
until the phone is paired again or the parent closes the note).

**Replay.** The box accepts `ts` within ±300 s of its own clock and remembers every message-1 ephemeral key for 600 s, refusing a repeat.
So a recorded "internet off" cannot be played again later.

**Relay API** (HTTPS only; the box side is a WebSocket):

- `POST /v1/r/<route>`, body `application/octet-stream` (at most 1 MiB): 200 with the box's frame, 404 `{"error":"offline"}` when the
  box is not connected, 504 after 25 s, 413, 429.
- `GET /v1/box` (WebSocket): the agent's first text message is `{ "route": <32 hex>, "secret": <64 hex> }`; the relay takes it when
  `hex(sha256(secret))[0:32] == route`. Then binary frames `[16-byte id][frame]` both ways.

The routing id is a hash of a secret only the box holds, not its `boxId` or its key, so the relay cannot link it to anything else, and
nobody but the box can take it.

## What the app does

- **Which way.** `connection.check()` (start, "Try again") first asks for `/pb/box.json` at home with a short
  timeout (2.5 s), and checks it is the same box (`boxId`). If that fails and the box is paired, it asks through the relay. Every request
  then takes that way. A request that gets no answer looks for the way again (at most every 15 s), and while away the app asks the home address again at most once a minute, since through the relay nothing fails. Nothing reads the Wi‑Fi's
  name (that needs the location permission on both systems).
- **The host rule is unchanged.** Away, requests do not go to an address at all: the client is given the relay's `fetch` and a host rule
  that only knows a placeholder origin. The relay's address is a constant in the app (`src/remote/config.ts`), never read from storage or
  from the box. Private IPv4 only stays the rule for everything at home.
- **Everything works away** (as agreed), with these exceptions, which make no sense from away:
  - choosing the box's first password (claim) and the guided setup's router steps;
  - finding a box, the "is this phone using the box" check and "this device" in Add a device;
  - restoring a backup (a multipart upload) — downloads work;
  - **Shut down** asks once more: nobody can switch the box back on from away.
- **A line on every tab** says "Away from home · through Sinko's relay", like the demo's banner.
- **Widgets and alerts** keep to the home network in this version: the background check does not use the relay (less traffic for the
  relay, and nothing runs through it without the parent opening the app). Away, widgets show the last state they had.

## Outside this repository

- **Sinko**: the agent, the `remote` field in box.json, a "Reach from away" section on the page (list and remove phones), the relay
  connection. See [proposals/sinko-remote-access.md](proposals/sinko-remote-access.md).
- **The relay**: a small service (spec in the same proposal) on a VPS (about $5 a month) or Cloudflare Workers + Durable Objects. Its
  address goes in `src/remote/config.ts` (`https://relay.sayedho.me`, a VPS). We own its uptime, updates and security reports.
- **Native build**: `expo-crypto` (random bytes) is a new native module: a new development build and store build are needed.
- **Export compliance**: `app.json` says `usesNonExemptEncryption: false`. The app now encrypts with its own (standard) cryptography,
  which likely changes that answer (mass-market exemption, possibly an annual self-classification report). Decide before the release that
  ships this; it is not changed here.
- **Store and privacy text**: `store/privacy-app.md` has a drafted section (English and Arabic) for the release that turns this on. Until
  then the store text stays as it is.

## Files

- `src/remote/noise.ts` Noise IK (both sides), frames and the request/answer envelopes; pure, no React Native.
- `src/remote/relay.ts` the relay's `fetch` and host rule for one paired box.
- `src/remote/config.ts` the relay's address and the limits.
- `src/state/remote.ts` pairing, unpairing and the keys.
- `src/state/connection.ts` the way to the box (home or away) and `away`.
- `mock/remote.mts` the mock relay and box agent (`npm run mock` starts them; the dev menu switches "away").
- `test/remote/*`, `test/state/remote.test.ts`.
