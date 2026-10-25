// The Home tab: the top of the page's main view. The hero, the banners (the scheduler is silent; an update is ready, running or failed, which
// opens My box), the setup list until it is done, the live picture's headline and numbers (which open Activity), the quick modes (Homework
// at once; Free time and Offline break through the timer sheet), and bedtime, which opens its own screen. Right after the parent chose the
// box's password the guided setup opens once.
import { router } from 'expo-router';
import { useEffect } from 'react';
import { ActivityIndicator, Pressable, Text as RNText, View } from 'react-native';

import { serverNowSec } from '../api';
import { updateBanner, type TimerMode } from '../core';
import { t } from '../i18n';
import { fmtHHMM, listText, ltr, weekdayNames } from '../i18n/format';
import { connection } from '../state/app';
import { appTooOld } from '../state/compat';
import { actionKey } from '../state/controls';
import type { Model } from '../state/model';
import { Card, Icon, Notice, Screen, Section, Text, TOUCH, descent, font, radius, space, useLargeText, useTheme, type IconName } from '../ui';
import { useBox, useSchedulerSilent } from './boxParts';
import { Hero } from './Hero';
import { UndoToast } from './linkParts';
import { LiveCard } from './liveParts';
import { SessionToast, SetupChecklist } from './setupParts';

/** One of the quick modes (the page's .mode button). `on`: its timer runs now (.mode-on). */
function Mode({ icon, name, desc, hint, on, busy, disabled, onPress, testID }:
  { icon: IconName; name: string; desc: string; hint: string; on: boolean; busy: boolean; disabled: boolean; onPress: () => void; testID: string }) {
  const { c } = useTheme();
  const large = useLargeText();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={name + ', ' + desc} accessibilityHint={hint} accessibilityState={{ selected: on, busy, disabled }}
      disabled={disabled} onPress={onPress} testID={testID}
      style={({ pressed }) => ({ flex: 1, flexBasis: large ? '100%' : undefined, minHeight: large ? undefined : 118, minWidth: 96, padding: space.md, gap: space.xs,
        borderRadius: radius.lg, borderWidth: 1,
        borderColor: on ? c.lagoon : c.line, backgroundColor: on ? c.lagoonSoft : c.surface, opacity: disabled && !busy ? 0.5 : pressed ? 0.75 : 1,
        boxShadow: '0 1px 2px rgba(18,44,41,0.06)' })}>
      <View style={{ height: 30, justifyContent: 'center' }}>
        {busy ? <ActivityIndicator color={c.lagoon} /> : <Icon name={icon} size={26} color={c.lagoon} />}
      </View>
      <RNText style={{ color: c.ink, fontSize: 15, ...font(700) }}>{name}</RNText>
      <RNText style={{ color: c.ink2, fontSize: 12.5, lineHeight: 17, ...font(400), ...descent(12.5, 17) }}>{desc}</RNText>
    </Pressable>
  );
}

/** The bedtime card: what is set, and the way to its screen. */
function BedtimeCard({ m }: { m: Model }) {
  const sc = m.state.schedule;
  const days = weekdayNames(true);
  const lines = !sc.enabled ? [t('bedIsOff')] : [
    t('bedSummary', { from: fmtHHMM(sc.start), until: fmtHHMM(sc.end) }),
    sc.days.length === 7 ? t('bedEveryNight') : t('bedNights', { d: listText(sc.days.map((d) => days[d])) }),
  ];
  return (
    <Card title={t('bedtime')} onPress={() => router.push('/home/bedtime')} label={[t('bedtime')].concat(lines).join(', ')}
      hint={t('hintOpens', { s: t('bedtime') })} testID="bedtime-card">
      {lines.map((l, i) => <Text key={i} variant="small">{l}</Text>)}
    </Card>
  );
}

export function Home() {
  const { session, view, controls, setup, watch, busy, action } = useBox();
  const box = connection.current.get().box;
  const m = view.model;
  const silent = useSchedulerSilent(watch);

  // The first model after the parent chose the password: the guided setup, unless the box says setup is done already.
  useEffect(() => {
    if (m && box && connection.takeFreshClaim(box.id) && !m.state.setup.done) router.push('/setup');
  }, [m, box]);

  if (!m || !session) return <Screen header><View /></Screen>;
  const info = view.boxInfo;
  const list = setup ? setup.list(view) : null;
  const banner = updateBanner(m.state, serverNowSec(), (info && info.version) || '');
  const tm = m.state.timer;
  const reload = () => { void session.load().catch(() => undefined); };
  const openTimer = (mode: TimerMode) => router.push({ pathname: '/timer', params: { mode } });

  return (
    <Screen header overlay={<><SessionToast /><UndoToast controls={controls} /></>} onRefresh={() => session.load()}>
      <Hero m={m} controls={controls} busy={busy} action={action} onReload={reload} />

      {appTooOld(info) ? <Notice kind="warn" icon="warn" testID="app-too-old">{t('appUpdateNeeded')}</Notice> : null}
      {silent ? <Notice kind="warn" icon="warn" testID="scheduler-down">{t('schedulerDown')}</Notice> : null}
      {banner ? (
        <Notice kind={banner.key === 'updateFailed' ? 'warn' : 'info'} icon="update" testID="update-banner"
          onPress={() => router.navigate('/box')} hint={t('hintOpens', { s: t('boxButton') })}>
          {banner.key === 'updateReady' ? t('updateReady', { v: ltr(banner.v) }) : t(banner.key)}
        </Notice>
      ) : null}

      {setup && list && !list.hide ? <SetupChecklist setup={setup} list={list} busy={busy} title={t('setupTitle')} /> : null}

      <LiveCard />

      <Section title={t('modes')}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm + 2 }}>
          <Mode icon="homework" name={t('homework')} desc={t('homeworkDesc')} hint={t('hintHomework')} on={false} busy={action === actionKey.homework} disabled={busy}
            onPress={() => { if (controls) void controls.homework(); }} testID="mode-homework" />
          <Mode icon="free" name={t('freeTime')} desc={t('freeTimeDesc')} hint={t('hintTimer')} on={!!tm && tm.mode === 'free'} busy={action === actionKey.timer('free')}
            disabled={busy} onPress={() => openTimer('free')} testID="mode-free" />
          <Mode icon="break" name={t('breakTime')} desc={t('breakTimeDesc')} hint={t('hintTimer')} on={!!tm && tm.mode === 'block'} busy={action === actionKey.timer('block')}
            disabled={busy} onPress={() => openTimer('block')} testID="mode-block" />
        </View>
      </Section>

      <View style={{ marginTop: space.sm, minHeight: TOUCH }}><BedtimeCard m={m} /></View>
    </Screen>
  );
}
