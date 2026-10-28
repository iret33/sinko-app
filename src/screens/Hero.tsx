// The hero: the one loud element of the main screen (Sinko web/index.html #hero; app.js renderHero line 1186, tickClock line 1221, heroAction
// line 884). A timer runs (its countdown on the box's clock, and End now), the internet is off (bedtime or by hand, and Turn internet on), or
// children are online (Turn internet off, or Add device while there is no child's device).
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Text as RNText, View } from 'react-native';

import { serverNowSec } from '../api';
import { fmtClock, heroAct, heroText, heroView } from '../core';
import { t } from '../i18n';
import { fmtHHMM, fmtTime } from '../i18n/format';
import { actionKey, type Controls } from '../state/controls';
import type { Model } from '../state/model';
import { Button, descent, font, heroColors, radius, space, type, useTheme } from '../ui';

/** How long after a timer's end the page reads the box again (app.js tickClock, line 1228): the scheduler has ended it by then. */
export const RELOAD_AFTER_END_MS = 20000;

/** The seconds left until `until` on the box's clock, every second; `onEnd` once, 20 s after it reached 0. */
function useCountdown(until: number | null, onEnd: () => void): number {
  const [left, setLeft] = useState(until === null ? 0 : until - serverNowSec());
  useEffect(() => {
    if (until === null) return undefined;
    let reload: ReturnType<typeof setTimeout> | null = null;
    const tick = () => {
      const l = until - serverNowSec();
      setLeft(l);
      if (l <= 0 && reload === null) { clearInterval(every); reload = setTimeout(onEnd, RELOAD_AFTER_END_MS); }
    };
    const every = setInterval(tick, 1000);
    tick();
    return () => { clearInterval(every); if (reload !== null) clearTimeout(reload); };
  }, [until]);           // eslint-disable-line react-hooks/exhaustive-deps
  return left;
}

export function Hero({ m, controls, busy, action, onReload }:
  { m: Model; controls: Controls | null; busy: boolean; action: string | null; onReload: () => void }) {
  const { c } = useTheme();
  const h = heroView(m);
  const text = heroText(h, t, fmtTime, fmtHHMM);
  const tone = h.kind === 'timer' ? (h.mode === 'free' ? 'free' : 'block') : h.kind === 'off' ? 'off' : 'on';
  const [from, to] = heroColors(c, tone);
  const left = useCountdown(h.kind === 'timer' ? h.until : null, onReload);

  function press() {
    if (!controls) return;
    const act = heroAct(m);
    if (act === 'endTimer') void controls.endTimer();
    else if (act === 'addDevice') router.push('/add-device');
    else void controls.setInternet(act === 'turnOff');
  }

  const white = { color: '#FFFFFF' };
  return (
    <View testID="hero" style={{ borderRadius: radius.xl, padding: space.xl - 2, paddingTop: 26, gap: space.xs, overflow: 'hidden',
      backgroundColor: to, experimental_backgroundImage: `linear-gradient(140deg, ${from} 0%, ${to} 100%)`,
      boxShadow: '0 10px 28px rgba(18,44,41,0.12)' }}>
      <View accessible accessibilityLiveRegion="polite" accessibilityLabel={[text.kicker, text.title].join(', ')} style={{ gap: space.xs }}>
        {/* 0.92: a softer white that still reads at 4.5:1 on the lightest end of every hero (src/ui/palette.ts, test/contrast.test.ts). */}
        <RNText style={[white, { fontSize: 14, opacity: 0.92, ...font(600) }]} testID="hero-kicker">{text.kicker}</RNText>
        <RNText maxFontSizeMultiplier={2} style={[white, { fontSize: type.hero, lineHeight: 42, ...font(700), ...descent(type.hero, 42, 2) }]} testID="hero-title">{text.title}</RNText>
      </View>
      {h.kind === 'timer' ? (
        <RNText accessibilityLabel={t('heroClockLabel', { t: fmtClock(left) })} accessibilityRole="timer" testID="hero-clock"
          maxFontSizeMultiplier={1.6} numberOfLines={1} adjustsFontSizeToFit
          style={[white, { fontSize: type.clock, lineHeight: 60, marginTop: space.sm, fontVariant: ['tabular-nums'], writingDirection: 'ltr',
            alignSelf: 'flex-start', ...font(700) }]}>{fmtClock(left)}</RNText>
      ) : null}
      <RNText style={[white, { fontSize: type.body, lineHeight: 22, opacity: 0.92, marginTop: space.sm, ...font(400),
        ...descent(type.body, 22) }]} testID="hero-sub">{text.sub}</RNText>
      <View style={{ marginTop: space.lg, alignItems: 'flex-start' }}>
        <Button kind="hero" label={text.button} onPress={press} disabled={busy} busy={action === actionKey.hero}
          tone={tone === 'off' || tone === 'block' ? c.night : '#17302E'} testID="hero-button" />
      </View>
    </View>
  );
}
