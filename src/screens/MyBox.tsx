// The My box tab: Sinko web/pb-box.js's sheet, its cards in the order of build() (src/screens/myBoxParts.tsx), followed by what the page has
// elsewhere and the app keeps here: the language, Keep me signed in, the alerts (their own screen), Setup help, Pi-hole's own page
// (Advanced), another box and Sign out,
// and in a development build the shared state as parseState reads it. My box reads the box only while this tab is in front (its focus) and
// the app is not in the background. Apps' "See them" opens it with the learning card first.
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { View } from 'react-native';

import { baseUrlFor } from '../api';
import { getLang, t, type Lang } from '../i18n';
import { isolate, ltr } from '../i18n/format';
import { ALERT_KINDS } from '../state/alerts';
import { alertSettings, connection, currentMyBox, demo, hosts, sessions } from '../state/app';
import { PROBLEM_TEXT } from '../state/auth';
import { boxFeatures } from '../state/compat';
import { useLang, useStore } from '../state/hooks';
import type { MyBoxView } from '../state/myBox';
import { createStore } from '../state/store';
import { Button, Card, Field, Notice, Row, Screen, SwitchRow, Text, space } from '../ui';
import { useBox } from './boxParts';
import { askLanguage } from './common';
import { useDemo } from './demoParts';
import { RemoteCard } from './remoteParts';
import {
  AboutCard, AddressesCard, BackupCard, CounterCard, HealthCard, LearnCard, PasswordCard, PowerCard, UpdatesCard, openInApp,
} from './myBoxParts';
import { SessionToast } from './setupParts';

const EMPTY = createStore<MyBoxView | null>(null);

/** The language: the phone's by default (the page's language switch). Choosing another starts the app again in it, once the parent says so. */
function LanguageCard() {
  useLang();
  return (
    <Card title={t('language')}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }} accessibilityRole="radiogroup">
        {(['en', 'ar'] as const).map((l: Lang) => (
          <View key={l} style={{ flexGrow: 1, flexBasis: 140 }}>
            <Button label={l === 'en' ? t('langEnglish') : t('langArabic')} kind={getLang() === l ? 'primary' : 'plain'} onPress={() => askLanguage(l)}
              role="radio" selected={getLang() === l} hint={getLang() === l ? undefined : t('langRestart')} testID={'lang-' + l} />
          </View>
        ))}
      </View>
      <Text variant="small">{t('langRestart')}</Text>
    </Card>
  );
}

/** "Keep me signed in": switched on with the password typed once more (it is proved by signing in), off at once. */
function SignInCard({ boxId }: { boxId: string }) {
  const kept = useStore(sessions.kept);
  const isKept = !!kept[boxId];
  const totp = connection.totp();
  const [asking, setAsking] = useState(false);
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function keepNow() {
    setError(''); setBusy(true);
    try {
      const r = await connection.keepSignedIn(pw);
      if (r.ok) { setAsking(false); setPw(''); return; }
      setError(r.problem === 'needCode' && totp ? t('keepSignedInTotp') : t(PROBLEM_TEXT[r.problem], { e: r.message }));
    } finally { setBusy(false); }
  }
  function onKeep(on: boolean) {
    setError('');
    if (on) { setAsking(true); return; }
    setAsking(false);
    void connection.forgetPassword();
  }
  return (
    <Card title={t('signInSection')}>
      <SwitchRow label={t('keepSignedIn')} value={isKept || asking} onChange={onKeep} disabled={totp && !isKept}
        note={totp ? t('keepSignedInTotp') : t('keepSignedInNote')} testID="settings-keep" />
      {asking && !isKept ? (
        <>
          <Text variant="small">{t('keepSignedInAsk')}</Text>
          <Field label={t('password')} value={pw} onChangeText={setPw} secureTextEntry textContentType="password" autoComplete="current-password"
            onSubmitEditing={() => { void keepNow(); }} testID="settings-password" />
          <Button label={t('keepSignedInSave')} busy={busy} disabled={!pw} onPress={() => { void keepNow(); }} testID="settings-keep-save" />
        </>
      ) : null}
      {error ? <Notice kind="error">{error}</Notice> : null}
    </Card>
  );
}

/** The alerts: how many are on, and the way to their screen. */
function AlertsCard() {
  const settings = useStore(alertSettings.state);
  const on = ALERT_KINDS.filter((k) => settings[k]).length;
  const line = on ? t('alertsCardOn', { n: on }) : t('alertsCardOff');
  return (
    <Card title={t('alertsTitle')} onPress={() => router.push('/box/alerts')} label={t('alertsTitle') + ', ' + line}
      hint={t('hintOpens', { s: t('alertsTitle') })} testID="alerts-card">
      <Text variant="small">{line}</Text>
    </Card>
  );
}

/** Pi-hole's own page (the page's "Advanced settings" link), at the address the app is allowed to talk to, in the in-app browser. */
function openAdvanced(host: string): void {
  hosts.origin(baseUrlFor(host)).then((origin) => openInApp(origin + '/admin/'), () => undefined);
}

export function MyBox() {
  useLang();
  const { session, view } = useBox();
  const params = useLocalSearchParams<{ card?: string }>();
  const current = useStore(connection.current);
  const inDemo = useDemo();
  const my = session ? currentMyBox() : null;
  const v = useStore(my ? my.view : EMPTY);
  const [visits, setVisits] = useState(0);
  useFocusEffect(useCallback(() => {
    if (!my) return undefined;
    const blur = my.focus();
    return () => { blur(); setVisits((n) => n + 1); };
  }, [my]));

  const box = current.box;
  const client = current.client;
  if (!session || !my || !v || !box || !client) return <Screen header><View /></Screen>;
  const m = view.model;
  const info = view.boxInfo;
  const serverNow = client.clock.nowSec();
  const learned = m && boxFeatures(info).learning ? <LearnCard my={my} v={v} m={m} /> : null;

  return (
    <Screen header overlay={<SessionToast />} onRefresh={() => session.load()}>
      {params.card === 'learn' ? learned : null}
      <UpdatesCard my={my} v={v} m={m} serverNow={serverNow} />
      <HealthCard v={v} info={info} serverNow={serverNow} clockOffsetMs={client.clock.offsetMs} />
      {params.card === 'learn' ? null : learned}
      <AddressesCard v={v} info={info} host={box.host} session={session} />
      {inDemo ? null : <PasswordCard key={visits} my={my} v={v} />}
      <BackupCard my={my} v={v} />
      <PowerCard my={my} v={v} />
      {m && info && info.counter === true ? <CounterCard my={my} v={v} /> : null}
      <AboutCard v={v} />

      <LanguageCard />
      {inDemo ? <Notice testID="demo-not-here">{t('demoNotHere')}</Notice> : (
        <>
          <SignInCard boxId={box.id} />
          <RemoteCard />
          <AlertsCard />
        </>
      )}
      <Card title={t('helpTitle')}>
        <Button kind="plain" label={t('routerTitle')} onPress={() => router.push('/setup/router')} testID="help-router" />
        <Button kind="plain" label={t('byHandTitle')} onPress={() => router.push('/setup/by-hand')} testID="help-by-hand" />
      </Card>
      {inDemo ? null : (
        <Card title={t('advanced')}>
          <Text variant="small">{t('myBoxAdvancedNote')}</Text>
          <Button kind="plain" icon="external" label={t('advanced')} onPress={() => openAdvanced(box.host)} testID="advanced" />
        </Card>
      )}
      <Card title={t('boxSection')}>
        <Row label={t('boxName')} value={box.name ? isolate(box.name) : t('appName')} />
        <Row label={t('boxAddress')} value={ltr(box.host)} testID="home-address" />
        {inDemo ? (
          <Button kind="plain" label={t('demoLeave')} hint={t('demoLeaveHint')} onPress={() => { void demo.leave(); }} testID="settings-leave-demo" />
        ) : (
          <>
            <Button kind="plain" label={t('otherBox')} onPress={() => connection.findAgain()} testID="settings-other-box" />
            <Button kind="plain" label={t('signOut')} onPress={() => { void connection.signOut(); }} testID="sign-out" />
          </>
        )}
      </Card>
      {__DEV__ && m ? (
        <Card title={t('devState')}>
          <Text variant="mono" selectable testID="state-json">{JSON.stringify(m.state, null, 2)}</Text>
        </Card>
      ) : null}
    </Screen>
  );
}
