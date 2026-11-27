// The Activity tab: the page's live card (Sinko web/index.html #live, pb-picture.js) with the room a phone screen gives it. The headline and
// its pill; the picture (LiveBoard) and what it means, or what a tapped block means; Checked, Stopped and Share stopped for the whole home
// over the last 24 hours, each explained on a tap; every child's device with its state, and why on a tap (the page's lvEx_ explanations);
// what just happened, 20 lines with repeats merged as "×n" (the page keeps 5); the note on what the box can see, or the privacy setting
// that hides it; and More detail, the page's detail sheet. The box is polled while the tab is in front (src/state/live.ts).
import { router, useIsFocused } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Pressable, Text as RNText, View } from 'react-native';

import {
  EXPLAIN_TEXT, STATE_TEXT, buildSlots, defaultCaption, explain, explainStat, kidName, recentRows, type DeviceStateName, type PicKid,
} from '../core';
import { t } from '../i18n';
import { isolate } from '../i18n/format';
import { Button, Icon, Screen, Section, Text, TOUCH, descent, font, radius, space, type, useReduceMotion, useTheme, type Palette } from '../ui';
import { useBox } from './boxParts';
import { LiveBoard } from './LiveBoard';
import { LiveHead, LiveNumbers, liveHead, useLive, useLiveWatch } from './liveParts';
import { SessionToast } from './setupParts';

/** How long a tapped explanation stays (pb-picture.js explain: 14 s; explainStat: 16 s). */
const HOLD_MS = 14000, STAT_HOLD_MS = 16000;
type StatName = 'checked' | 'stopped' | 'share';

/** The colour of a device's state (the page's .st-* classes, on the light card instead of the board): its dot. */
function stateColor(st: DeviceStateName, c: Palette): string {
  if (st === 'active') return c.lagoon;
  if (st === 'paused' || st === 'offline') return c.night2;
  if (st === 'overridden' || st === 'unreachable') return c.warn;
  return c.ink2;
}
/** The words of a state, in a colour of the same family that reads at 4.5:1 on the card in both schemes (test/contrast.test.ts). */
function stateInk(st: DeviceStateName, c: Palette): string {
  if (st === 'active') return c.lagoonInk;
  if (st === 'paused' || st === 'offline') return c.nightInk;
  if (st === 'overridden' || st === 'unreachable') return c.duneInk;
  return c.ink2;
}

/** One child's device: its name and state; a tap shows what that state means. */
function KidRow({ k, st, open, onPress, first }: { k: PicKid; st: DeviceStateName; open: boolean; onPress: () => void; first: boolean }) {
  const { c } = useTheme();
  const name = kidName(k, t), state = t(STATE_TEXT[st]);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={isolate(name) + ', ' + state} accessibilityHint={t('liveWhyHint')}
      accessibilityState={{ expanded: open }} onPress={onPress} testID={'live-kid-' + k.key}
      style={({ pressed }) => ({ minHeight: TOUCH, paddingVertical: space.sm + 2, gap: space.xs, borderTopWidth: first ? 0 : 1, borderTopColor: c.line,
        opacity: pressed ? 0.7 : 1 })}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        <View style={{ width: 36, height: 36, borderRadius: 11, alignItems: 'center', justifyContent: 'center',
          backgroundColor: st === 'paused' || st === 'offline' ? c.night2 : c.lagoonSoft }}>
          <Icon name="device" size={19} color={st === 'paused' || st === 'offline' ? '#FFFFFF' : c.lagoonInk} />
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
          <RNText numberOfLines={1} style={{ color: c.ink, fontSize: type.body, ...font(600) }}>{isolate(name)}</RNText>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: stateColor(st, c) }} />
            <RNText style={{ color: stateInk(st, c), fontSize: type.small, ...font(600) }} testID={'live-kid-state-' + k.key}>{state}</RNText>
          </View>
        </View>
      </View>
      {open ? <Text variant="small" testID={'live-kid-why-' + k.key}>{t(EXPLAIN_TEXT[st], { n: name })}</Text> : null}
    </Pressable>
  );
}

export function Activity() {
  const { c } = useTheme();
  const { session } = useBox();
  const { live, m, active, at } = useLive();
  useLiveWatch(live);
  const focused = useIsFocused();
  const reduce = useReduceMotion();
  const [held, setHeld] = useState<string | null>(null);
  const [stat, setStat] = useState<StatName | null>(null);
  const [openKid, setOpenKid] = useState<string | null>(null);
  const [tickAt, setTickAt] = useState(0);
  const timers = useRef({ held: null as ReturnType<typeof setTimeout> | null, stat: null as ReturnType<typeof setTimeout> | null });
  const stale = !!live && live.picture.stale();

  // pb-picture.js recentTick (line 903): "20 s ago" moves on while the list is shown.
  useEffect(() => {
    if (!focused) return undefined;
    const id = setInterval(() => setTickAt(Date.now()), 10000);
    return () => clearInterval(id);
  }, [focused]);
  // A stall is announced, not only drawn (renderHead, line 337).
  useEffect(() => { if (stale && focused) AccessibilityInfo.announceForAccessibility(t('lvStale')); }, [stale]);      // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const tm = timers.current;
    return () => { if (tm.held) clearTimeout(tm.held); if (tm.stat) clearTimeout(tm.stat); };
  }, []);

  if (!live || !m || !session) return <Screen header><View /></Screen>;
  const pic = live.picture;
  const nowMs = Math.max(at, tickAt);
  const kidState = pic.states(m, nowMs);
  const { v, pill, pillText } = liveHead(live, m, active, nowMs);
  const slots = buildSlots(m.kids);
  const rows = recentRows(pic.recent, pic, m, nowMs, t, isolate);

  /** pb-picture.js setCaption with a hold (line 397): the words stay a while, and screen readers hear them. */
  function hold(text: string) {
    if (!text) return;
    setHeld(text);
    AccessibilityInfo.announceForAccessibility(text);
    if (timers.current.held) clearTimeout(timers.current.held);
    timers.current.held = setTimeout(() => setHeld(null), HOLD_MS);
  }
  function onExplain(which: string) {
    if (which === slots[0].id && slots[0].kind === 'add') { router.push('/add-device'); return; }      // the page's openAdd
    hold(explain(which, slots, kidState, pic.clientsHidden, t));
  }
  function showStat(which: StatName) {
    setStat(which);
    if (timers.current.stat) clearTimeout(timers.current.stat);
    timers.current.stat = setTimeout(() => setStat(null), STAT_HOLD_MS);
  }

  return (
    <Screen header overlay={<SessionToast />} onRefresh={() => session.load()}>
      <LiveHead v={v} pill={pill} pillText={pillText} testID="live-head" />

      <LiveBoard live={live} m={m} kidState={kidState} active={active && focused} reduce={reduce} onExplain={onExplain} />
      <View accessibilityLiveRegion="polite" style={{ minHeight: 40 }}>
        <Text variant="small" testID="live-caption">{held || defaultCaption(pic.queriesHidden, t)}</Text>
      </View>

      <LiveNumbers n={pic.numbers()} onPress={showStat} testID="live-numbers" />
      {stat ? <View accessibilityLiveRegion="polite"><Text variant="small" testID="live-stat-note">{explainStat(stat, t)}</Text></View> : null}
      <RNText style={{ color: c.ink2, fontSize: type.small, ...font(600) }} testID="live-scope">{t('lvScope')}</RNText>

      <Section title={t('devices')} testID="live-kids">
        <View style={{ backgroundColor: c.surface, borderColor: c.line, borderWidth: 1, borderRadius: radius.lg, paddingHorizontal: space.lg,
          paddingVertical: space.xs }}>
          {m.kids.length ? m.kids.map((k, i) => (
            <KidRow key={k.key} k={k} st={kidState[k.key]} first={i === 0} open={openKid === k.key}
              onPress={() => setOpenKid(openKid === k.key ? null : k.key)} />
          )) : (
            <View style={{ paddingVertical: space.md, gap: space.sm, alignItems: 'flex-start' }}>
              <Text variant="small">{t('lvExAdd')}</Text>
              <Button kind="plain" small icon="add" label={t('addDevice')} onPress={() => router.push('/add-device')} testID="live-add" />
            </View>
          )}
        </View>
      </Section>

      <Section title={t('lvRecentTitle')} testID="live-recent">
        <View style={{ backgroundColor: c.surface, borderColor: c.line, borderWidth: 1, borderRadius: radius.lg, paddingHorizontal: space.lg,
          paddingVertical: space.xs }}>
          {rows.map((r, i) => ('empty' in r ? (
            <View key="empty" style={{ paddingVertical: space.md }}><Text variant="small" testID="live-recent-empty">{r.empty}</Text></View>
          ) : (
            <View key={i} accessible accessibilityLabel={r.text + ', ' + r.when} testID={'live-recent-' + i}
              style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm + 2, paddingVertical: space.sm + 1, borderTopWidth: i === 0 ? 0 : 1,
                borderTopColor: c.line }}>
              <Icon name={r.kind === 'stop' ? 'stop' : 'resume'} size={16} color={r.kind === 'stop' ? c.coral : c.lagoon} />
              <RNText numberOfLines={2} style={{ flex: 1, minWidth: 0, color: c.ink, fontSize: 14, lineHeight: 19, ...font(400), ...descent(14, 19) }}
                testID={'live-recent-text-' + i}>{r.text}</RNText>
              <RNText style={{ color: c.ink2, fontSize: 12, ...font(400) }}>{r.when}</RNText>
            </View>
          )))}
        </View>
      </Section>

      <Text variant="small" testID="live-note">{pic.queriesHidden ? t('lvPrivacy') : t('lvNote')}</Text>
      <Button kind="plain" label={t('lvDetail')} onPress={() => router.push('/live-detail')} testID="live-detail-open" />
    </Screen>
  );
}
