# The development box: what it imitates, and what it does not

`npm run mock` runs Sinko's own mock Pi-hole (`../sinko/tests/mock_pihole.py --setup --web`, unchanged) behind a small proxy
(`mock/proxy.mts`). The proxy adds what the app needs and the mock leaves out. This file lists both: what the proxy adds, and what
neither of them does, so nobody mistakes a pass against the mock for a pass against a real box.

## Added by the proxy

| What | How | Dev endpoint |
|---|---|---|
| `Set-Cookie: sid=…` | On the sign-in answer and on every signed-in answer (`SameSite=Strict; Path=/; Max-Age=1800; HttpOnly`), deleted on sign-out, like FTL. A request with the cookie and no `sid` header is a cookie sign-in: reads work, anything else is `401` (no CSRF token). Every request that carries a cookie is counted and logged. | `GET /__dev__/status`, `GET /__dev__/cookie-probe` |
| Two-factor errors | With a code switched on: `400 {"error":{"message":"No 2FA token found in JSON payload"}}` when the code is missing, `401` with only `{"error":{"message":"Invalid 2FA token"}}` when it is wrong and `"Reused 2FA token"` when it was accepted once already (a new code from the dev menu is fresh), and `session.totp: true` in every answer that carries a session, as FTL answers (`src/api/auth.c`). | `POST /__dev__/totp {"code":"123456"}` / `{"code":null}` |
| Too many sessions | `429 api_seats_exceeded` for every sign-in while switched on. | `POST /__dev__/seats {"full":true}` |
| Too many wrong tries | `429 rate_limiting` "Rate-limiting login attempts" for every sign-in while switched on. | `POST /__dev__/rate-limit {"on":true}` |
| box.json of other versions | Any field of `/pb/box.json` set or taken out: Sinko 3.2's `api`, `boxId` and `hostname` (which the mock of a Sinko checkout older than `ec04916a` lacks), a newer contract (`api: 2`), another `version`. | `POST /__dev__/box-info {"boxId":"…","api":2}` / `{"api":null}` / `{"reset":true}` |
| The terms of use | Answered at the start (`terms.agreed` 1), as Sinko's own tests leave them, so the app opens on its tabs; `--no-terms` leaves them unanswered, as on a box just updated to 3.2.1, and a fresh box (`--open`) answers them after the claim. | `POST /__dev__/terms {"agreed":0}` / `{"agreed":1}` |
| Setup not finished | `GET /api/groups` shows no `pb-*` group, as on a ready-made box during its first start (with `--open`: the app waits instead of offering the claim). | `POST /__dev__/installed {"done":false}` |
| Devices that asked just now | Moves a device's `lastQuery` (by MAC or address, or all of them) to the box's now, minus `ago` seconds; adds devices to the network table. | `POST /__dev__/devices/touch {"hwaddr"?, "ip"?, "ago"?}`, `POST /__dev__/devices/add {"hwaddr","ip","name"?,"macVendor"?}` |
| A device asks the box something | A query from that address is in `/api/queries` at once (merged into the mock's own log, newest first, with `from`, `until` and `length`), stamped on the box's clock minus `ago` seconds. Like FTL, the device's `lastQuery` does not move with it; `touch: true` moves it too. | `POST /__dev__/queries/add {"ip", "domain"?, "status"?, "ago"?, "touch"?}` |
| Privacy levels and blocking | FTL's privacy level as FTL answers it: level 1 every domain in `/api/queries` is `hidden` and `/api/stats/top_domains` answers `total_queries: -1`; level 2 every client is `0.0.0.0` too (and `top_clients` answers -1); level 3 `/api/queries` is `{ queries: [], cursor: null }`. `GET /api/dns/blocking` can say `disabled` or `failure`. Only these answers change: the summary, the history and the mock's own log underneath stay as they are. | `POST /__dev__/privacy {"level":2}`, `POST /__dev__/blocking {"blocking":"disabled"}` / `{"blocking":null}` |
| `/api/info/client` | Answers any address (the mock always says `192.168.1.21`, a child's iPad). | `POST /__dev__/client {"ip":"192.168.1.9"}` / `{"ip":null}` |
| Timers and bedtime | `bin/sinko Controller.tick`: a timer that is over restores the rules saved with it, bedtime switches the internet off and on, on the box's wall clock (box.json's `utcOffset`, `+03:00`), every 5 s and on demand. | `POST /__dev__/tick`, `POST /__dev__/scheduler {"tickSeconds":…}` |
| Ending a timer, starting bedtime | "End the timer now": the stored timer's time is up, and the pass that follows ends it as the box does. "Start bedtime now" and "End bedtime now": the passes act as if the box's clock were inside (or outside) the bedtime window, whatever the stored schedule says, until "Follow the clock". Each runs a pass at once. | `POST /__dev__/timer/end`, `POST /__dev__/bedtime {"now":"on"}` / `"off"` / `"clock"` |
| Update and check requests | The request protocol (store the marker, clear it, act), 1 s after the app writes the state. Update: `ok`, `failed` (with `rolledBack` true, false or null and an `error`), `never` (never picked up), `hang` (running for ever), and seconds of silence while it installs. Check: finds the version on offer, or "the box is offline" (nothing changes). A successful update changes `/pb/version.txt` and box.json's `version`. | `POST /__dev__/scheduler {"latest":"3.2.0","update":{…},"check":{…}}` |
| Restart and shut down | Restart: the box stops answering for `restartSeconds` (25). Shut down: it stops answering until "plug back in". Either can sign every phone out (`endSessions`; off by default, because Pi-hole v6 restores its sessions after a restart). A request while an update runs is dropped, as `bin/sinko` does. The box can also "not react" (the request is never picked up). | `POST /__dev__/scheduler {"power":{…}}`, `POST /__dev__/power/plug-in`, `POST /__dev__/outage {"seconds":30}` |
| The box's clock | The `Date` header, box.json's `at` and the scheduler's clock can be skewed; box.json's heartbeat can be made late. | `POST /__dev__/clock {"skewSec":10800}`, `POST /__dev__/heartbeat {"ageSec":1500}` |
| The web server's caching | Files outside `/api/` answer `Cache-Control: max-age=3600` like Pi-hole's web server, and the proxy counts how many requests asked for a fresh copy. | `GET /__dev__/status` (`boxFiles`) |
| A new password | After a claim or a password change through the app, the proxy signs in with the new password to keep playing the scheduler. | |

A dev menu with buttons for all of this is at `http://127.0.0.1:8080/__dev__/`.

## Not imitated (by the mock or the proxy)

**Signing in and sessions**
- Sessions never expire and their `validity` never counts down; `GET /api/auth` with a session answers `sid: null`. There is no
  `/api/auth/sessions`, no application password and no CSRF token (`csrf` is `null`), so a cookie sign-in can never write.
- The two-factor code is a fixed six digits set in the dev menu, not a TOTP. A code that is not a number is treated as wrong (FTL's own
  answer for that case was not checked).
- No delay or lock-out after wrong passwords, and no rate limit on codes: "too many wrong tries" and "too many sessions" are switches, not
  counts. FTL's own answer to too many codes ("Rate-limiting 2FA token requests") is not imitated.
- FTL 6.8's rule for a box without a password (it answers as open only for a `Host` that is an address or one of its own names, and 401
  for any other name) is not imitated: the mock is open by every name. The app always talks to the address, which FTL accepts.

**The network and the box**
- No Bonjour announcement (`_sinko._tcp`): see README.md for announcing the mock box with `dns-sd` to test it.
- http only: Pi-hole v6 also serves https on 443 with a self-signed certificate. No mDNS (`sinko.local`), no DNS: the app is pointed at an
  address. The mock listens on 127.0.0.1 only; the proxy can listen on every interface (`npm run mock -- --host 0.0.0.0`) for a real phone.
- One HTTP/1.0 answer per connection. Streamed answers (`POST /api/action/gravity`) are read whole by the proxy and passed on at once,
  and the mock's rebuild takes no time.
- No ETag or `304` on files, no Content-Security-Policy header (the mock has them only behind switches that have no HTTP endpoint).
- No Pi-hole web interface: `/admin/` (which My box's Advanced opens in the in-app browser) answers `404`.
- Not GitHub: the update alert asks `api.github.com` for the latest release while the app is not signed in. The tests pass a fake answer
  (`test/state/alerts.test.ts`); a development build asks the real GitHub.
- The skewed clock moves only the `Date` header, box.json, the scheduler and what the dev endpoints write (`devices/touch`, `queries/add`): the
  mock's own `lastQuery` times, its own query log, `/api/history` and the uptime stay on this computer's clock.

**DNS and filtering**
- Nothing is filtered. With `--live`, a child's query for an app is answered `GRAVITY` while that app's group is enabled, but the mock
  ignores client groups, `pb-offline`, `pb-paused` and the `^.*$` rule: an offline or paused child still shows normal traffic.
- `lastQuery` of a device never moves by itself, not even with `--live` traffic or a query sent from the dev menu: only `devices/touch` (or
  `queries/add` with `touch`) moves it. FTL writes it now and then, a while after the query.
- The hidden per-client history, failing `/api/info/*` calls, temperature, memory and the like are switches of the mock's `Store` with no
  HTTP endpoint, so they cannot be changed while it runs. (The proxy imitates the privacy levels' answers itself, above.)
- The summary (`/api/stats/summary`) and `/api/history` count only the mock's own log: queries sent from the dev menu are in `/api/queries`
  only, so the app's numbers count them on top of the summary until the next one, as the page does, and the next summary drops them again.

**The scheduler**
- Not run: learning new addresses (`Learner`), automatic updates at night, the daily check, the 5-minute gap between update runs, the
  self-check and repair, the address watch, the anonymous counter (`community` is never written) and box.json's own refresh (it is always
  fresh unless the dev menu makes it late).
- "A request is for now" (architecture.md): a marker more than 15 minutes away from the box's clock is acted on anyway.
- What was handled is kept in memory only, and a restart of the box does not restart anything: groups, sessions and the state survive it.

**Backups**
- The Teleporter archive is the mock's own (JSON tables in a zip), not FTL's (an SQLite database): a backup of a real box cannot be restored
  on the mock, nor the other way round.

**Reaching the box from away** (`mock/remote.mts`, REMOTE-ACCESS.md)
- The relay is the real one (`relay/server.mts`), on 127.0.0.1 without TLS; the box agent is a TypeScript stand-in for the one proposed for
  Sinko (`proposals/sinko-remote-access.md`), not Sinko's. Its keys and phones live in memory: a restart of the mock forgets every pairing.
- "Away" makes the proxy drop every request that the agent did not pass on; the phone's own network does not change. The agent calls the
  proxy (marked `X-Mock-Relay`), not Pi-hole on 127.0.0.1, so `/api/info/client` would answer the proxy's own idea of the client.
- No rate limits on the relay in the mock, and no page on the box to list or remove phones (the dev menu can make the agent forget all).
- The agent can be stopped (`POST /__dev__/remote {"down":true}`: its port drops every connection and it keeps no link to the relay) and
  `remote` taken out of box.json (`{"advertised":false}`), each on its own. Sinko's box.json follows its agent by itself, at its next
  write (`remote: null` while the agent is not ready); the mock's does not.
