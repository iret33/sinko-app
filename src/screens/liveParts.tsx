// What the Activity tab and Home's summary card share: the live picture of the selected box, watched while the screen has the focus; the
// headline with its icon and pill (Sinko web/index.html .live-head and .live-pill; pb-picture.js renderHead line 323); the three numbers,
// counting up to each new value as the page's tickNumber does (pb-live.js line 303), unless Reduce Motion is on; and the card on Home.
import { router, useIsFocused } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, Text as RNText, View } from 'react-native';

import { easeInOut, explainStat, lerp, pillOf, verdict, type Pill, type PicModel, type Verdict } from '../core';
import { t } from '../i18n';
import { fmtShare, fmtTileNum } from '../i18n/format';
import { currentLive } from '../state/app';
import { useLang, useStore } from '../state/hooks';
import type { Live } from '../state/live';
import { createStore } from '../state/store';
import { Icon, descent, font, radius, space, type, useLargeText, useReduceMotion, useTheme, type IconName } from '../ui';
import { useBox } from './boxParts';

const ZERO = createStore(0), OFF = createStore(false);

/**
 * The selected box's live picture and the family as it sees it now; drawn again after every poll and every load of the model. `at` is the
 * phone's time of the last poll.
 */
export function useLive(): { live: Live | null; m: PicModel | null; active: boolean; at: number } {
  const { view } = useBox();
  useLang();
  const live = view.model ? currentLive() : null;
  const at = useStore(live ? live.version : ZERO);
  const active = useStore(live ? live.active : OFF);
  return { live, m: live ? live.model() : null, active, at };
}

/** The live picture is polled while this screen has the focus (and the app is in front). */
export function useLiveWatch(live: Live | null): void {
  const focused = useIsFocused();
  useEffect(() => (focused && live ? live.watch() : undefined), [focused, live]);
}

/** The headline and the pill for the picture at `now` (the phone's clock, ms). */
export function liveHead(live: Live, m: PicModel, active: boolean, now: number): { v: Verdict; pill: Pill; pillText: string } {
  const pic = live.picture;
  const v = verdict(m, pic.states(m, now), pic.blockingOff, t);
  const p = pillOf({ queriesHidden: pic.queriesHidden, stale: pic.stale(), active });
  return { v, pill: p.pill, pillText: t(p.key) };
}

const TONE_ICON: Record<Verdict['tone'], IconName> = { good: 'shield', warn: 'warn', off: 'bedtime', none: 'info' };

/** The page's .live-head: the icon in the verdict's tone, the headline and what it means, and the pill (Live, Not updating, ...). */
export function LiveHead({ v, pill, pillText, testID }: { v: Verdict; pill: Pill; pillText: string; testID?: string }) {
  const { c } = useTheme();
  const tone = v.tone === 'warn' ? { bg: c.dune, ink: c.duneInk } : v.tone === 'off' ? { bg: c.night, ink: '#FFFFFF' }
    : v.tone === 'none' ? { bg: c.line, ink: c.ink2 } : { bg: c.lagoonSoft, ink: c.lagoonInk };
  // The page's grey (pearl) is the screen's own colour here: the line colour shows on the screen and on a card.
  const pillTone = pill === 'stale' ? { bg: c.dune, ink: c.duneInk } : pill === 'live' ? { bg: c.lagoonSoft, ink: c.lagoonInk } : { bg: c.line, ink: c.ink2 };
  return (
    <View style={{ gap: space.sm + 2 }} testID={testID}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.md }}>
        <View style={{ width: 46, height: 46, borderRadius: 15, backgroundColor: tone.bg, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={TONE_ICON[v.tone]} size={26} color={tone.ink} />
        </View>
        <View style={{ flex: 1, gap: 3 }} accessible accessibilityRole="header" accessibilityLiveRegion="polite" accessibilityLabel={v.title + '. ' + v.sub}>
          <RNText style={{ color: c.ink, fontSize: 19, lineHeight: 25, ...font(700), ...descent(19, 25) }} testID={testID ? testID + '-title' : undefined}>{v.title}</RNText>
          <RNText style={{ color: c.ink2, fontSize: 14, lineHeight: 20, ...font(400), ...descent(14, 20) }} testID={testID ? testID + '-sub' : undefined}>{v.sub}</RNText>
        </View>
      </View>
      <View style={{ flexDirection: 'row' }}>
        <View accessible accessibilityLabel={pillText} testID={testID ? testID + '-pill' : undefined}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 7, borderRadius: 999, paddingVertical: 3, paddingStart: 9, paddingEnd: 11,
            backgroundColor: pillTone.bg }}>
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: pillTone.ink }} />
          <RNText style={{ color: pillTone.ink, fontSize: 12.5, ...font(700) }}>{pillText}</RNText>
        </View>
      </View>
    </View>
  );
}

/**
 * pb-live.js tickNumber (line 303): counts from the value counted to before to `to` over 700 ms; with Reduce Motion, or `still` (the share,
 * which is shown exactly), it just shows it. The first value counts up from 0, as on the page.
 */
export function useTicker(to: number | null, still: boolean): number | null {
  const reduce = useReduceMotion();
  const target = useRef(0);
  const [shown, setShown] = useState<number | null>(null);
  useEffect(() => {
    if (to === null) return undefined;
    const from = target.current;
    target.current = to;
    if (reduce || still) return undefined;
    let frame = 0, t0: number | null = null;
    const step = (now: number) => {
      if (t0 === null) t0 = now;
      const e = from === to ? 1 : Math.min(1, (now - t0) / 700);
      setShown(e >= 1 ? to : Math.round(lerp(from, to, easeInOut(e))));      // the last frame is the exact value
      frame = e < 1 ? requestAnimationFrame(step) : 0;
    };
    frame = requestAnimationFrame(step);
    return () => { if (frame) cancelAnimationFrame(frame); };
  }, [to, still, reduce]);
  if (to === null) return null;
  if (reduce || still) return to;
  return shown === null ? 0 : shown;
}

type StatName = 'checked' | 'stopped' | 'share';
const STAT_LABEL: Record<StatName, string> = { checked: 'lvChecked', stopped: 'lvStopped', share: 'lvShare' };

/** One of the page's .stat tiles. Screen readers hear the value it is counting to, never the numbers on the way. */
function Stat({ name, value, onPress, testID }: { name: StatName; value: number | null; onPress?: () => void; testID?: string }) {
  const { c } = useTheme();
  const still = name === 'share';
  const shown = useTicker(value, still);
  const fmt = (n: number | null) => (n === null ? '–' : still ? fmtShare(n) : fmtTileNum(n));
  const label = t(STAT_LABEL[name]);
  const bar = name === 'checked' ? c.lagoon : name === 'stopped' ? c.coral : c.night2;
  const body = (
    <>
      <View style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 3, backgroundColor: bar }} />
      <RNText numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.6} testID={testID}
        style={{ color: name === 'stopped' ? c.coral : c.ink, fontSize: 22, lineHeight: 27, fontVariant: ['tabular-nums'], writingDirection: 'ltr',
          textAlign: 'left', ...font(700) }}>{fmt(shown)}</RNText>
      <RNText style={{ color: c.ink2, fontSize: 12, lineHeight: 17, ...font(600), ...descent(12, 17) }}>{label}</RNText>
    </>
  );
  const box = { flex: 1, minWidth: 0, gap: 2, paddingTop: 13, paddingBottom: 10, paddingHorizontal: space.md, borderRadius: 16, borderWidth: 1,
    borderColor: c.line, backgroundColor: c.surface, overflow: 'hidden' as const };
  const a11y = label + ', ' + fmt(value);
  if (!onPress) return <View style={box} accessible accessibilityLabel={a11y}>{body}</View>;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={a11y} accessibilityHint={explainStat(name, t)} onPress={onPress}
      style={({ pressed }) => [box, { opacity: pressed ? 0.75 : 1 }]}>
      {body}
    </Pressable>
  );
}

/** The page's .live-stats: Checked, Stopped and Share stopped for the whole home over the last 24 hours. */
export function LiveNumbers({ n, onPress, testID }:
  { n: { total: number; blocked: number; share: number } | null; onPress?: (which: StatName) => void; testID?: string }) {
  // With large text the three tiles stand one under the other, each the whole width: side by side, their labels would be cut.
  const large = useLargeText();
  return (
    <View style={{ flexDirection: large ? 'column' : 'row', gap: space.sm }} testID={testID}>
      <Stat name="checked" value={n ? n.total : null} onPress={onPress ? () => onPress('checked') : undefined} testID={testID ? testID + '-checked' : undefined} />
      <Stat name="stopped" value={n ? n.blocked : null} onPress={onPress ? () => onPress('stopped') : undefined} testID={testID ? testID + '-stopped' : undefined} />
      <Stat name="share" value={n ? n.share : null} onPress={onPress ? () => onPress('share') : undefined} testID={testID ? testID + '-share' : undefined} />
    </View>
  );
}

/** Home's summary of the live picture: the headline and the three numbers. The whole card opens the Activity tab. */
export function LiveCard() {
  const { c } = useTheme();
  const { live, m, active, at } = useLive();
  useLiveWatch(live);
  if (!live || !m) return null;
  const { v, pill, pillText } = liveHead(live, m, active, at);
  const n = live.picture.numbers();
  const fmt = (x: number) => fmtTileNum(x);
  const said = n ? [t('lvChecked') + ' ' + fmt(n.total), t('lvStopped') + ' ' + fmt(n.blocked), t('lvShare') + ' ' + fmtShare(n.share)] : [];
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={[v.title, v.sub, pillText].concat(said, [t('lvScope')]).join('. ')}
      accessibilityHint={t('liveCardHint')} onPress={() => router.navigate('/activity')} testID="live-card"
      style={({ pressed }) => ({ backgroundColor: c.surface, borderColor: c.line, borderWidth: 1, borderRadius: radius.xl, padding: space.lg,
        gap: space.md, opacity: pressed ? 0.8 : 1, boxShadow: '0 1px 2px rgba(18,44,41,0.06)' })}>
      <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={{ gap: space.md }}>
        <LiveHead v={v} pill={pill} pillText={pillText} testID="live-card-head" />
        <LiveNumbers n={n} testID="live-card-numbers" />
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}>
          <RNText style={{ flex: 1, color: c.ink2, fontSize: type.small, ...font(600) }}>{t('lvScope')}</RNText>
          <Icon name="forward" size={16} color={c.ink2} />
        </View>
      </View>
    </Pressable>
  );
}
