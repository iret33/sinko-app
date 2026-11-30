// Reaching the box from away (REMOTE-ACCESS.md): the line above every screen while the app goes through the relay, the card in My box that
// pairs this phone, and the notice for what works at home only (the guided setup's router steps and "Check this device").
import { useFocusEffect } from 'expo-router';
import { useCallback, useState, type ReactNode } from 'react';
import { Text as RNText, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { t } from '../i18n';
import { connection, remote } from '../state/app';
import { useLang, useStore } from '../state/hooks';
import { NotTold } from '../state/remote';
import { Button, Card, Notice, Screen, Text, TOUCH, descent, font, space, type, useTheme } from '../ui';

/** The words of the line grow with the phone's text size only this far (as the demo's banner). */
const BANNER_TEXT_MAX = 1.3;

/** The selected box is reached through the relay now. */
export function useAway(): boolean {
  return useStore(connection.away);
}

export function AwayBanner() {
  useLang();
  const away = useAway();
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  if (!away) return null;
  return (
    <View style={{ paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right, backgroundColor: c.night }} testID="away-banner">
      <View accessible accessibilityLabel={t('remoteBadge') + '. ' + t('remoteBanner')}
        style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg, paddingVertical: space.xs, minHeight: TOUCH }}>
        <View style={{ backgroundColor: c.lagoonSoft, borderRadius: 999, paddingHorizontal: space.sm, paddingVertical: 1 }}>
          <RNText maxFontSizeMultiplier={BANNER_TEXT_MAX} style={{ color: c.lagoonInk, fontSize: type.small, ...font(700) }}>{t('remoteBadge')}</RNText>
        </View>
        <RNText maxFontSizeMultiplier={BANNER_TEXT_MAX} numberOfLines={2}
          style={{ flex: 1, color: '#FFFFFF', fontSize: type.small, lineHeight: 18, ...font(600), ...descent(type.small, 18, BANNER_TEXT_MAX) }}>{t('remoteBanner')}</RNText>
      </View>
    </View>
  );
}

/** A screen that only makes sense on the box's own network: away, a notice takes its place. */
export function HomeOnly({ children }: { children: ReactNode }) {
  useLang();
  const away = useAway();
  if (!away) return <>{children}</>;
  return (
    <Screen header>
      <Notice kind="warn" icon="home" testID="home-only">{t('remoteAtHomeOnly')}</Notice>
    </Screen>
  );
}

/**
 * My box: "Reach from away", shown when the box can do it (its box.json has `remote`) or this phone is paired with it already, and while the
 * box still lists this phone after its pairing went without telling the box (Box.stillListed), for the note that says so.
 */
export function RemoteCard() {
  useLang();
  const s = useStore(remote.status);
  const [error, setError] = useState('');
  const [notTold, setNotTold] = useState(false);       // "Turn off" could not tell the box: still on, and it can be turned off here only
  useFocusEffect(useCallback(() => { void remote.refresh(); }, []));
  if (!s.available && !s.paired && !s.stillListed) return null;

  async function run(work: () => Promise<unknown>) {
    setError(''); setNotTold(false);
    try {
      await work();
    } catch (e) {
      if (e instanceof NotTold) setNotTold(true);
      else setError(e instanceof Error ? e.message : String(e));
    }
  }
  return (
    <Card title={t('remoteTitle')} testID="box-remote">
      <Text variant="small">{t('remoteLead')}</Text>
      <Text variant="small">{t('remotePrivacy')}</Text>
      <View accessibilityLiveRegion="polite"><Text testID="remote-state">{t(s.paired ? 'remoteOn' : 'remoteOff')}</Text></View>
      {s.paired || s.available ? (
        <View style={{ flexDirection: 'row' }}>
          {s.paired ? (
            <Button kind="plain" label={t(s.busy ? 'remoteBusy' : 'remoteTurnOff')} hint={t('remoteTurnOffHint')} busy={s.busy}
              onPress={() => { void run(() => remote.unpair()); }} testID="remote-off" />
          ) : (
            <Button label={t(s.busy ? 'remoteBusy' : 'remoteTurnOn')} hint={t('remoteTurnOnHint')} busy={s.busy} disabled={s.away}
              onPress={() => { void run(() => remote.pair()); }} testID="remote-on" />
          )}
        </View>
      ) : null}
      {!s.paired && s.away ? <Text variant="small">{t('remoteAtHomeOnly')}</Text> : null}
      {notTold && s.paired ? <Notice kind="error" testID="remote-not-told">{t('remoteOffNotTold')}</Notice> : null}
      {notTold && s.paired ? (
        <View style={{ flexDirection: 'row' }}>
          <Button kind="plain" label={t('remoteTurnOffHere')} hint={t('remoteTurnOffHereHint')} disabled={s.busy}
            onPress={() => { void run(() => remote.forgetHere()); }} testID="remote-off-here" />
        </View>
      ) : null}
      {s.stillListed && !s.paired ? (
        <>
          <Notice kind="warn" testID="remote-still-listed">{(s.stillListed === 'keyLost' ? t('remoteKeyLost') + ' ' : '') + t('remoteStillListed')}</Notice>
          <Button kind="link" label={t('close')} hint={t('remoteStillListedClose')} onPress={() => { void run(() => remote.closeStillListed()); }}
            testID="remote-still-listed-close" />
        </>
      ) : null}
      {error ? <Notice kind="error" testID="remote-error">{error}</Notice> : null}
    </Card>
  );
}
