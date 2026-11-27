import { HomeOnly } from '../../src/screens/remoteParts';
import { Setup } from '../../src/screens/Setup';

/** The box's own network only (REMOTE-ACCESS.md): away, a notice takes its place. */
export default function SetupRoute() {
  return <HomeOnly><Setup /></HomeOnly>;
}
