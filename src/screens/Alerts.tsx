// The alerts' settings (My box, Alerts): one switch per alert, all off until the parent turns one on, and the permission to notify asked
// at that moment. It says plainly that alerts are best effort and can come late (src/state/alerts.ts says what each one looks for).
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { AppState, Linking } from 'react-native';

import { t } from '../i18n';
import type { AlertKind } from '../state/alerts';
import { alertSettings } from '../state/app';
import { backgroundAllowed, check, notificationPermission, runTaskNow, setAlert, type Permission } from '../state/background';
import { useLang, useStore } from '../state/hooks';
import { Button, Card, Notice, Screen, SwitchRow, Text } from '../ui';

const ROWS: { kind: AlertKind; label: string; note: string }[] = [
  { kind: 'offline', label: 'alertOffline', note: 'alertOfflineNote' },
  { kind: 'attention', label: 'alertAttention', note: 'alertAttentionNote' },
  { kind: 'update', label: 'alertUpdate', note: 'alertUpdateNote' },
  { kind: 'device', label: 'alertDevice', note: 'alertDeviceNote' },
];

export function Alerts() {
  useLang();
  const settings = useStore(alertSettings.state);
  const [permission, setPermission] = useState<Permission | null>(null);
  const [allowed, setAllowed] = useState(true);
  const [busy, setBusy] = useState<AlertKind | null>(null);

  // What the phone allows, read again whenever the screen is in front and when the parent comes back from Settings.
  useFocusEffect(useCallback(() => {
    const read = () => {
      notificationPermission().then(setPermission, () => undefined);
      backgroundAllowed().then(setAllowed, () => undefined);
    };
    read();
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') read(); });
    return () => sub.remove();
  }, []));

  async function flip(kind: AlertKind, on: boolean) {
    setBusy(kind);
    try { setPermission(await setAlert(kind, on)); } finally { setBusy(null); }
  }

  return (
    <Screen header>
      <Text>{t('alertsLead')}</Text>
      <Notice icon="info" testID="alerts-best-effort">{t('alertsBestEffort')}</Notice>
      {permission === 'denied' ? (
        <>
          <Notice kind="warn" icon="warn" testID="alerts-denied">{t('alertsDenied')}</Notice>
          <Button kind="plain" label={t('openSettings')} onPress={() => { void Linking.openSettings(); }} testID="alerts-open-settings" />
        </>
      ) : null}
      {!allowed ? <Notice kind="warn" icon="warn" testID="alerts-restricted">{t('alertsRestricted')}</Notice> : null}
      <Card>
        {ROWS.map((r) => (
          <SwitchRow key={r.kind} label={t(r.label)} note={t(r.note)} value={settings[r.kind]} disabled={busy !== null}
            onChange={(on) => { void flip(r.kind, on); }} testID={'alert-' + r.kind} />
        ))}
      </Card>
      {__DEV__ ? <DevChecks /> : null}
    </Screen>
  );
}

/** Development builds: run the background task now (a real phone), or the same look in the app; and what the last one did. */
function DevChecks() {
  const [out, setOut] = useState('');
  return (
    <Card title={t('devAlerts')}>
      <Button kind="plain" label="triggerTaskWorkerForTestingAsync()" testID="dev-run-task"
        onPress={() => { void runTaskNow().then((ran) => setOut('task ran: ' + ran)); }} />
      <Button kind="plain" label="check()" testID="dev-run-check"
        onPress={() => { void check().then((r) => setOut(JSON.stringify(r, null, 1))); }} />
      {out ? <Text variant="mono" selectable testID="dev-check-out">{out}</Text> : null}
    </Card>
  );
}
