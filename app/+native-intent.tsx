// Links from outside the app: the widgets' (sinko://home, sinko://internet/off and sinko://internet/on; Android's provider opens them,
// plugins/with-widget-links.js). src/state/intents.ts says what each one asks for and where to go; any other link is left as it is (the
// development client's own).
import { connection, intents } from '../src/state/app';

export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }): string | null {
  try {
    return intents.arrive(path, connection.gate.get().phase === 'ready', initial);
  } catch {
    return path;
  }
}
