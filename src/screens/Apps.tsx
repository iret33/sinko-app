// The Apps tab: the page's "Apps and sites" (Sinko web/index.html #services; app.js renderServices line 1184, toggleService line 804, setAll
// line 811). Every app of services.json that has its pb-svc-<id> group, by category in the file's order: its monogram on its colour, its
// name in the current language, Allowed or Blocked. A tap blocks or allows it. While a timer runs nothing here can change (svcLocked). Under
// the apps, on a box of 3.1.0 or later, what the box learned for them, with the way to My box's list.
import { router } from 'expo-router';
import { ActivityIndicator, Pressable, Text as RNText, View } from 'react-native';

import { formatCount, learnedCounts, monogram, serviceSections, timerActive } from '../core';
import { getLang, locale, t } from '../i18n';
import { listText } from '../i18n/format';
import { boxFeatures } from '../state/compat';
import { actionKey } from '../state/controls';
import type { ServiceEntry } from '../state/model';
import { Button, Notice, Screen, Section, Text, descent, font, radius, space, useLargeText, useTheme } from '../ui';
import { useBox } from './boxParts';
import { SessionToast } from './setupParts';

/** app.js svcName (line 410). */
function svcName(s: { name: string; ar: string }): string { return getLang() === 'ar' ? s.ar : s.name; }

/** One app (the page's .tile): a toggle button; blocked, it is struck through on coral. */
function Tile({ s, locked, busy, working, onPress }: { s: ServiceEntry; locked: boolean; busy: boolean; working: boolean; onPress: () => void }) {
  const { c } = useTheme();
  const large = useLargeText();
  const name = svcName(s.meta);
  const state = t(s.blocked ? 'blocked' : 'allowed');
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={name + ', ' + state} accessibilityHint={locked ? undefined : t(s.blocked ? 'svcAllowHint' : 'svcBlockHint')}
      accessibilityState={{ selected: s.blocked, disabled: locked || busy, busy: working }} disabled={locked || busy} onPress={onPress}
      testID={'svc-' + s.meta.id}
      style={({ pressed }) => ({ flexBasis: large ? '100%' : '47%', flexGrow: 1, minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: space.sm + 2,
        paddingVertical: space.sm + 2, paddingHorizontal: space.md, borderRadius: radius.lg, borderWidth: 1,
        borderColor: s.blocked ? 'transparent' : c.line, backgroundColor: s.blocked ? c.coralSoft : c.surface,
        opacity: locked ? 0.55 : busy && !working ? 0.7 : pressed ? 0.75 : 1 })}>
      <View style={{ width: 36, height: 36, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center',
        backgroundColor: s.meta.color || '#667', opacity: s.blocked ? 0.55 : 1 }}>
        {working ? <ActivityIndicator color="#FFFFFF" size="small" />
          : <RNText maxFontSizeMultiplier={1.3} style={{ color: '#FFFFFF', fontSize: 13, letterSpacing: 0.3, writingDirection: 'ltr', ...font(700) }}>
            {monogram(s.meta.name)}</RNText>}
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <RNText numberOfLines={2} style={{ color: c.ink, fontSize: 15, lineHeight: 20, ...font(600), ...descent(15, 20),
          textDecorationLine: s.blocked ? 'line-through' : 'none', textDecorationColor: c.coral }}>{name}</RNText>
        <RNText style={{ color: s.blocked ? c.coralInk : c.lagoonInk, fontSize: 12.5, ...font(600) }}>{state}</RNText>
      </View>
    </Pressable>
  );
}

export function Apps() {
  const { session, view, controls, busy, action } = useBox();
  const m = view.model, catalog = view.catalog;
  if (!m || !catalog || !session) return <Screen header><View /></Screen>;
  const locked = timerActive(m);
  const lang = getLang();
  const learned = boxFeatures(view.boxInfo).learning ? learnedCounts(m.learned, m.services) : [];

  return (
    <Screen header overlay={<SessionToast />} onRefresh={() => session.load()}>
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: space.md }}>
        <Button kind="link" label={t('allowAll')} disabled={locked || busy} busy={action === actionKey.all(false)}
          onPress={() => { if (controls) void controls.setAll(false); }} testID="allow-all" />
        <Button kind="link" label={t('blockAll')} disabled={locked || busy} busy={action === actionKey.all(true)}
          onPress={() => { if (controls) void controls.setAll(true); }} testID="block-all" />
      </View>
      {locked ? <Notice kind="warn" icon="lock" testID="svc-locked">{t('svcLocked')}</Notice> : <Text variant="small">{t('svcNote')}</Text>}

      {serviceSections(catalog, m.services).map((cat) => (
        <Section key={cat.id} title={cat[lang] || cat.en}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {cat.items.map((s) => (
              <Tile key={s.meta.id} s={s} locked={locked} busy={busy} working={action === actionKey.service(s.meta.id)}
                onPress={() => { if (controls) void controls.toggleService(s.meta.id); }} />
            ))}
          </View>
        </Section>
      ))}

      {learned.length ? (
        <View style={{ gap: space.xs, marginTop: space.md }} testID="learned-note">
          <Text variant="small">
            {t('boxLearnSummary', { apps: listText(learned.map((x) => svcName(x.service.meta) + ' (' + formatCount(x.count, locale()) + ')')) })}
          </Text>
          <Button kind="link" label={t('boxLearnSee')} onPress={() => router.navigate({ pathname: '/box', params: { card: 'learn' } })}
            testID="learned-see" />
        </View>
      ) : null}
    </Screen>
  );
}
