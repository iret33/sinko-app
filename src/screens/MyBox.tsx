// The My box tab, until the page's My box sheet (Sinko web/pb-box.js) comes to the app: the box (name, address, version), what it learned
// (the list of pb-box.js's learning card, read only; the Apps tab's "See them" leads here), Setup help, the settings and signing out, and in
// a development build the shared state as parseState reads it. The Activity tab waits for the live picture the same way.
import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';

import { getLang, t } from '../i18n';
import { ltr } from '../i18n/format';
import { connection } from '../state/app';
import { boxFeatures } from '../state/compat';
import type { Model } from '../state/model';
import { Button, Card, Row, Screen, Text, space } from '../ui';
import { useBox } from './boxParts';
import { SessionToast } from './setupParts';

/** The list of pb-box.js's learning card ("Learned so far"): each address the box learned, with its app and the day. */
function LearnedCard({ m }: { m: Model }) {
  const names: Record<string, string> = {};
  m.services.forEach((s) => { names[s.meta.id] = getLang() === 'ar' ? s.meta.ar : s.meta.name; });
  const rules = m.learned.filter((r) => !r.back);
  return (
    <Card title={t('boxLearnTitle')} testID="learned-card">
      <Text variant="small" role="header">{t('boxLearnListTitle')}</Text>
      {rules.length ? rules.map((r) => (
        <View key={r.regex} style={{ gap: 2 }}>
          <Text>{ltr(r.zone)}</Text>
          <Text variant="small">{[names[r.app] || r.app, ltr(r.day)].join('  ')}</Text>
        </View>
      )) : <Text variant="small">{t('boxLearnNone')}</Text>}
    </Card>
  );
}

export function MyBox() {
  const { session, view } = useBox();
  const params = useLocalSearchParams<{ card?: string }>();
  const box = connection.current.get().box;
  const name = (box && box.name) || t('appName');
  const info = view.boxInfo;
  const m = view.model;
  const learned = m && boxFeatures(info).learning ? <LearnedCard m={m} /> : null;
  return (
    <Screen header overlay={<SessionToast />} onRefresh={session ? () => session.load() : undefined}>
      {params.card === 'learn' ? learned : null}
      <Card title={t('boxSection')}>
        <Row label={t('boxName')} value={name} />
        <Row label={t('boxAddress')} value={box ? ltr(box.host) : ''} testID="home-address" />
        <Row label={t('boxVersion')} value={info && info.version ? t('boxAboutVersion', { v: info.version }) : '…'} />
      </Card>
      <Text variant="small">{t('boxLater')}</Text>
      {params.card === 'learn' ? null : learned}
      <Card title={t('helpTitle')}>
        <Button kind="plain" label={t('routerTitle')} onPress={() => router.push('/setup/router')} testID="help-router" />
        <Button kind="plain" label={t('byHandTitle')} onPress={() => router.push('/setup/by-hand')} testID="help-by-hand" />
      </Card>
      {__DEV__ && m ? (
        <Card title={t('devState')}>
          <Text variant="mono" selectable testID="state-json">{JSON.stringify(m.state, null, 2)}</Text>
        </Card>
      ) : null}
      <View style={{ gap: space.sm }}>
        <Button label={t('settingsTitle')} kind="plain" onPress={() => router.push('/settings')} testID="open-settings-screen" />
        <Button label={t('signOut')} kind="plain" onPress={() => { void connection.signOut(); }} testID="sign-out" />
      </View>
    </Screen>
  );
}

export function Activity() {
  const { session } = useBox();
  return (
    <Screen header onRefresh={session ? () => session.load() : undefined}>
      <Text variant="small">{t('activityLater')}</Text>
    </Screen>
  );
}
