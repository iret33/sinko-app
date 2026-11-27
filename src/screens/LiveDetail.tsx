// The live picture's detail sheet (Sinko pb-picture.js openDetail line 715, renderDetailNumbers line 785): how the box works in four steps;
// the numbers (what was answered from memory, how many places were asked, the block lists, the devices, when the lists were updated); the
// busy hours of the last 24 hours, drawn with react-native-svg (hourly(), counted back from the box's newest slot); "Stopped the most": the
// five apps blocked for children that were stopped most, and every other place together (topByApp, never a domain name); what the box
// cannot do; and the words a parent may hear. The two lists are read once, when the sheet opens, as on the page.
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Text as RNText, View, type LayoutChangeEvent } from 'react-native';
import Svg, { G, Line, Path } from 'react-native-svg';

import { percent, type Detail, type HourBucket, type PicModel, type Summary } from '../core';
import { t } from '../i18n';
import { fmtNum, relTime } from '../i18n/format';
import { currentLive } from '../state/app';
import { useLang } from '../state/hooks';
import { Header, Screen, Section, Text, descent, font, radius, space, type, useLargeText, useTheme } from '../ui';

const CHART_H = 84;

/** A bar with rounded top corners (the page's .hour-total and .hour-blocked: border-radius 3px 3px 0 0). */
function bar(x: number, w: number, bottom: number, h: number): string {
  const r = Math.min(3, w / 2, h);
  const top = bottom - h;
  return 'M' + x + ' ' + bottom + 'V' + (top + r) + 'Q' + x + ' ' + top + ' ' + (x + r) + ' ' + top + 'H' + (x + w - r) +
    'Q' + (x + w) + ' ' + top + ' ' + (x + w) + ' ' + (top + r) + 'V' + bottom + 'Z';
}

/** The page's .hours: 24 bars, oldest first, the stopped part of each in coral at its foot. Left to right in Arabic too, like the page's. */
function Hours({ hours }: { hours: HourBucket[] }) {
  const { c } = useTheme();
  const [w, setW] = useState(0);
  const onLayout = (e: LayoutChangeEvent) => setW(Math.round(e.nativeEvent.layout.width));
  const max = Math.max(1, ...hours.map((h) => h.total));
  const gap = 3, pad = 4, base = CHART_H - 1, room = CHART_H - 7;
  const bw = w ? (w - 2 * pad - gap * (hours.length - 1)) / hours.length : 0;
  return (
    <View onLayout={onLayout} accessible accessibilityRole="image" accessibilityLabel={t('lvHours')} style={{ height: CHART_H, direction: 'ltr' }}
      testID="live-hours">
      {w ? (
        <Svg width={w} height={CHART_H}>
          {hours.map((h, i) => {
            const x = pad + i * (bw + gap), th = Math.max(2, Math.round(room * h.total / max));
            const bh = h.total ? Math.round(th * h.blocked / h.total) : 0;
            return (
              <G key={i}>
                <Path d={bar(x, bw, base, th)} fill={c.lagoon} opacity={0.85} />
                {bh > 0 ? <Path d={bar(x, bw, base, bh)} fill={c.coral} /> : null}
              </G>
            );
          })}
          <Line x1={0} y1={CHART_H - 0.5} x2={w} y2={CHART_H - 0.5} stroke={c.line} strokeWidth={1} />
        </Svg>
      ) : null}
    </View>
  );
}

/** One of the page's .fact tiles. */
function Fact({ label, value }: { label: string; value: string }) {
  const { c } = useTheme();
  const large = useLargeText();
  return (
    <View accessible accessibilityLabel={label + ', ' + value}
      style={{ flexBasis: large ? '100%' : '47%', flexGrow: 1, gap: 1, paddingVertical: space.sm + 2, paddingHorizontal: space.md, borderRadius: 14, backgroundColor: c.surface,
        borderWidth: 1, borderColor: c.line }}>
      <RNText style={{ color: c.ink, fontSize: 20, lineHeight: 26, fontVariant: ['tabular-nums'], writingDirection: 'ltr', textAlign: 'left', ...font(700) }}>{value}</RNText>
      <RNText style={{ color: c.ink2, fontSize: 12.5, lineHeight: 17, ...font(400), ...descent(12.5, 17) }}>{label}</RNText>
    </View>
  );
}

/** The numbers of renderDetailNumbers (line 795), from the last summary. */
function Facts({ summary, m }: { summary: Summary | null; m: PicModel }) {
  if (!summary) return <View style={{ flexDirection: 'row' }}><Fact label={t('lvLoading')} value="–" /></View>;
  const total = summary.total || 0;
  const at = summary.listAt ? relTime(summary.listAt, m.serverNow) : '';
  return (
    <View style={{ gap: space.sm }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }} testID="live-facts">
        <Fact label={t('lvFactMemory')} value={total ? fmtNum(percent(summary.cached, total)) + '%' : '–'} />
        <Fact label={t('lvFactPlaces')} value={fmtNum(summary.unique)} />
        <Fact label={t('lvFactList')} value={fmtNum(summary.listSize)} />
        <Fact label={t('lvFactDevices')} value={fmtNum(summary.clients)} />
      </View>
      {at ? <Text variant="small">{t('lvFactListAt', { t: at })}</Text> : null}
    </View>
  );
}

/** The page's .toplist: a badge in the app's colour (·, for every other place), its name, a bar, and how many. */
function Top({ top, m }: { top: Detail['top'] | undefined; m: PicModel }) {
  const { c } = useTheme();
  if (top === undefined) return <Text variant="small">{t('lvLoading')}</Text>;
  if (top === 'hidden') return <Text variant="small" testID="live-top-note">{t('lvPrivacyNames')}</Text>;
  if (top === null) return <Text variant="small" testID="live-top-note">{t('lvUnavailable')}</Text>;
  if (!top.length) return <Text variant="small" testID="live-top-note">{t('lvTopEmpty')}</Text>;
  const peak = Math.max(1, ...top.map((x) => x.count));
  return (
    <View style={{ gap: space.sm + 2 }} testID="live-top">
      {top.map((r, i) => {
        const a = r.app && Object.prototype.hasOwnProperty.call(m.apps, r.app) ? m.apps[r.app] : null;
        const name = a ? a.name : t('lvOther');
        return (
          <View key={r.app || 'other'} accessible accessibilityLabel={name + ', ' + fmtNum(r.count)} testID={'live-top-' + i}
            style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm + 2 }}>
            <View style={{ width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center',
              backgroundColor: a ? a.color : c.surface, borderWidth: a ? 0 : 1, borderColor: c.line }}>
              <RNText style={{ color: a ? '#FFFFFF' : c.ink2, fontSize: 12, writingDirection: 'ltr', ...font(700) }}>{a ? a.mono : '·'}</RNText>
            </View>
            <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
              <RNText numberOfLines={1} style={{ color: c.ink, fontSize: 14.5, ...font(600) }} testID={'live-top-name-' + i}>{name}</RNText>
              <View style={{ height: 6, borderRadius: 999, backgroundColor: c.line, overflow: 'hidden' }}>
                <View style={{ height: 6, borderRadius: 999, backgroundColor: c.coral, width: Math.max(4, Math.round(100 * r.count / peak)) + '%' }} />
              </View>
            </View>
            <RNText style={{ color: c.ink2, fontSize: 13.5, fontVariant: ['tabular-nums'], writingDirection: 'ltr', ...font(600) }}>{fmtNum(r.count)}</RNText>
          </View>
        );
      })}
    </View>
  );
}

function Sub({ children }: { children: string }) {
  const { c } = useTheme();
  return <RNText accessibilityRole="header" style={{ color: c.ink2, fontSize: 14.5, marginTop: space.md, ...font(700) }}>{children}</RNText>;
}

export function LiveDetail() {
  const { c } = useTheme();
  useLang();
  const live = currentLive();
  const m = live ? live.model() : null;
  const [detail, setDetail] = useState<Detail | null>(null);

  useEffect(() => {
    let alive = true;
    if (live) live.detail().then((d) => { if (alive) setDetail(d); }, () => { if (alive) setDetail({ hours: null, top: null }); });
    return () => { alive = false; };
  }, [live]);

  function close() { if (router.canGoBack()) router.back(); else router.replace('/'); }
  // The page's sheet is white with grey boxes; this one is the screen's grey, so the boxes are white.
  const pearl = { padding: space.md, borderRadius: 14, backgroundColor: c.surface, borderWidth: 1, borderColor: c.line, gap: 2 };

  return (
    <Screen>
      <Header title={t('lvDetailTitle')} back={t('close')} onBack={close} />

      <Section title={t('lvHowTitle')}>
        {['lvHow1', 'lvHow2', 'lvHow3', 'lvHow4'].map((k) => (
          <View key={k} style={pearl} accessible>
            <RNText style={{ color: c.ink, fontSize: type.body, lineHeight: 22, ...font(700), ...descent(type.body, 22) }}>{t(k + 'T')}</RNText>
            <RNText style={{ color: c.ink2, fontSize: 14, lineHeight: 20, ...font(400), ...descent(14, 20) }}>{t(k)}</RNText>
          </View>
        ))}
      </Section>

      {live && m ? (
        <Section title={t('lvNumbersTitle')}>
          <Text variant="small">{t('lvScope')}</Text>
          <Facts summary={live.picture.summary} m={m} />
          <Sub>{t('lvHours')}</Sub>
          {!detail ? <Text variant="small">{t('lvLoading')}</Text> : detail.hours ? (
            <View style={{ gap: space.xs }}>
              <Hours hours={detail.hours} />
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm, direction: 'ltr' }}
                importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
                <RNText style={{ color: c.ink2, fontSize: 12, ...font(400) }}>{t('lvEarlier')}</RNText>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                  <View style={{ width: 9, height: 9, borderRadius: 3, backgroundColor: c.lagoon }} />
                  <RNText style={{ color: c.ink2, fontSize: 12, ...font(400) }}>{t('lvChecked')}</RNText>
                  <View style={{ width: 9, height: 9, borderRadius: 3, backgroundColor: c.coral, marginStart: 6 }} />
                  <RNText style={{ color: c.ink2, fontSize: 12, ...font(400) }}>{t('lvStopped')}</RNText>
                </View>
                <RNText style={{ color: c.ink2, fontSize: 12, ...font(400) }}>{t('lvNowShort')}</RNText>
              </View>
            </View>
          ) : <Text variant="small">{t('lvUnavailable')}</Text>}
          <Sub>{t('lvTopTitle')}</Sub>
          <Top top={detail ? detail.top : undefined} m={m} />
        </Section>
      ) : null}

      <Section title={t('lvCannotTitle')}>
        {['lvCannot1', 'lvCannot2', 'lvCannot3', 'lvCannot4'].map((k) => (
          <View key={k} style={{ flexDirection: 'row', gap: space.sm }} accessible accessibilityLabel={t(k)}>
            <RNText style={{ color: c.ink2, fontSize: type.body, lineHeight: 22 }}>•</RNText>
            <View style={{ flex: 1 }}><Text>{t(k)}</Text></View>
          </View>
        ))}
      </Section>

      <Section title={t('lvWordsTitle')}>
        {['lvWord1', 'lvWord2', 'lvWord3', 'lvWord4', 'lvWord5'].map((k) => (
          <View key={k} style={{ gap: 2, paddingVertical: space.xs, borderRadius: radius.sm }} accessible>
            <RNText style={{ color: c.ink, fontSize: type.body, ...font(700) }}>{t(k + 'T')}</RNText>
            <Text variant="small">{t(k)}</Text>
          </View>
        ))}
      </Section>
    </Screen>
  );
}
