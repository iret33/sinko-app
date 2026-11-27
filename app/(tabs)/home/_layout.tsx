import { t } from '../../../src/i18n';
import { TabStack } from '../../../src/screens/boxParts';
import { connection } from '../../../src/state/app';
import { useStore } from '../../../src/state/hooks';

export default function HomeLayout() {
  const box = useStore(connection.current).box;
  return <TabStack title={(box && box.name) || t('appName')} screens={[{ name: 'bedtime', title: t('bedtime') }]} />;
}
