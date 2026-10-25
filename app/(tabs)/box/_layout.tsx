import { t } from '../../../src/i18n';
import { TabStack } from '../../../src/screens/boxParts';

export default function BoxLayout() {
  return <TabStack title={t('boxTitle')} screens={[{ name: 'alerts', title: t('alertsTitle') }]} />;
}
