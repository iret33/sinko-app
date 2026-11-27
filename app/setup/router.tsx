import { HomeOnly } from '../../src/screens/remoteParts';
import { RouterGuide } from '../../src/screens/RouterGuide';

/** The box's own network only (REMOTE-ACCESS.md): away, a notice takes its place. */
export default function RouterGuideRoute() {
  return <HomeOnly><RouterGuide /></HomeOnly>;
}
