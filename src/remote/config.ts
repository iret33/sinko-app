// Where the relay is, and the limits (REMOTE-ACCESS.md). The relay's address is a constant of the app: it is never read from storage, from
// the box or from anything the network says, so nothing can point the app's requests elsewhere.

/** The relay of a release build. Points at the VPS (149.104.121.102) (proposals/sinko-remote-access.md, section 5). */
export const RELAY_ORIGIN = 'https://relay.sayedho.me';
/** The mock relay (npm run mock, mock/remote.mts) as the iOS Simulator and the Android emulator reach this computer. */
export const DEV_RELAY_PORT = 8091;

/** The relay for this build: the real one, or in a development build the mock one. */
export function relayOrigin(dev: boolean, android: boolean): string {
  return dev ? 'http://' + (android ? '10.0.2.2' : '127.0.0.1') + ':' + DEV_RELAY_PORT : RELAY_ORIGIN;
}

/** How long the home address gets to answer before the app tries the relay (ms). */
export const HOME_PROBE_MS = 2500;
/** A request that got no answer makes the app look for the way again, at most this often (ms). */
export const REPROBE_MS = 15000;
/** Away, every answer through the relay works, so nothing would ever fail: the home address is asked again at most this often (ms). */
export const AWAY_REPROBE_MS = 60000;
/** The largest request the relay takes (bytes, after encryption). */
export const MAX_REQUEST_BYTES = 1024 * 1024;
