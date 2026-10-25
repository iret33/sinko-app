// The Devices tab: the page's children's devices (Sinko web/index.html #devices; app.js renderDevices line 1224, togglePause line 871,
// removeKid line 878). Each device: its name, Paused, "This device", its address, when it was last online on the box's clock, and the
// warning when another of Pi-hole's client rows overrides it (shadowRowsFor). Pause and Resume; Remove after the parent confirms it; Add
// device opens the add sheet.
import { router } from 'expo-router';
import { Alert, View } from 'react-native';

import { serverNowSec } from '../api';
import { isMine } from '../core';
import { t } from '../i18n';
import { fmtAgo, isolate, ltr } from '../i18n/format';
import { actionKey, type Controls } from '../state/controls';
import type { Kid } from '../state/model';
import { Button, Card, Icon, IconButton, Screen, Tag, Text, radius, space, useTheme } from '../ui';
import { useBox } from './boxParts';
import { SessionToast } from './setupParts';

function DeviceRow({ k, mine, nowSec, controls, busy, action }:
  { k: Kid; mine: boolean; nowSec: number; controls: Controls | null; busy: boolean; action: string | null }) {
  const { c } = useTheme();
  const name = isolate(k.name);
  const meta = [mine ? t('thisDevice') : '', ltr(k.row.client)].filter(Boolean).join('  ');
  function remove() {
    // The page's confirmBox: Cancel, or Remove in the colour of something that cannot be undone.
    Alert.alert('', t('confirmRemove', { n: name }), [
      { text: t('cancel'), style: 'cancel' },
      { text: t('remove'), style: 'destructive', onPress: () => { if (controls) void controls.removeKid(k.row.client); } },
    ]);
  }
  return (
    <Card testID={'kid-' + k.row.client}>
      <View style={{ flexDirection: 'row', gap: space.md, alignItems: 'flex-start' }}>
        <View style={{ width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center',
          backgroundColor: k.paused ? c.coralSoft : c.lagoonSoft }}>
          <Icon name="device" size={20} color={k.paused ? c.coral : c.lagoonInk} />
        </View>
        <View style={{ flex: 1, gap: 2 }} accessible
          accessibilityLabel={[name, k.paused ? t('paused') : '', meta, fmtAgo(k.dev && k.dev.lastQuery, nowSec)].filter(Boolean).join(', ')}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' }}>
            <Text variant="heading">{name}</Text>
            {k.paused ? <Tag label={t('paused')} /> : null}
          </View>
          <Text variant="small" testID={'kid-meta-' + k.row.client}>{meta}</Text>
          <Text variant="small" testID={'kid-seen-' + k.row.client}>{fmtAgo(k.dev && k.dev.lastQuery, nowSec)}</Text>
        </View>
      </View>
      {k.shadow.length ? (
        <View accessibilityRole="alert" style={{ backgroundColor: c.dune, borderRadius: radius.sm, paddingVertical: 6, paddingHorizontal: space.sm + 2 }}
          testID={'kid-warn-' + k.row.client}>
          <Text variant="small" color={c.duneInk}>{t('shadowed', { r: k.shadow.map((x) => ltr(x.client)).join(', ') })}</Text>
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: space.xs }}>
        <Button kind="plain" small icon={k.paused ? 'resume' : 'pause'} label={t(k.paused ? 'resume' : 'pause')}
          accessibilityLabel={t(k.paused ? 'resume' : 'pause') + ' ' + name} disabled={busy} busy={action === actionKey.pause(k.row.client)}
          onPress={() => { if (controls) void controls.togglePause(k.row.client); }} testID={'pause-' + k.row.client} />
        <IconButton icon="remove" label={t('remove') + ' ' + name} hint={t('hintAsksFirst')} disabled={busy} busy={action === actionKey.remove(k.row.client)}
          onPress={remove} testID={'remove-' + k.row.client} />
      </View>
    </Card>
  );
}

export function Devices() {
  const { session, view, controls, busy, action } = useBox();
  const m = view.model;
  if (!m || !session) return <Screen header><View /></Screen>;
  const nowSec = serverNowSec();
  return (
    <Screen header overlay={<SessionToast />} onRefresh={() => session.load()}>
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
        <Button kind="plain" small icon="add" label={t('addDevice')} disabled={busy} onPress={() => router.push('/add-device')} testID="devices-add" />
      </View>
      {m.kids.length ? m.kids.map((k) => (
        <DeviceRow key={k.row.client} k={k} mine={isMine(k, m.myIp)} nowSec={nowSec} controls={controls} busy={busy} action={action} />
      )) : <Card testID="devices-empty"><Text variant="small">{t('noDevices')}</Text></Card>}
    </Screen>
  );
}
