import { HomeOnly } from '../../src/screens/remoteParts';
import { ByHand } from '../../src/screens/ByHand';

/** The box's own network only (REMOTE-ACCESS.md): away, a notice takes its place. */
export default function ByHandRoute() {
  return <HomeOnly><ByHand /></HomeOnly>;
}
