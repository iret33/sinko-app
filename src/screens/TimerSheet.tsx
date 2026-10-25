// The timer sheet (Sinko web/index.html #timerDialog; app.js openTimer line 830, onChipClick line 1328, startTimer line 841): Free time or
// Offline break for 30 minutes, 1, 2 or 3 hours, or for any whole number of minutes from 5 to 720 typed in, which − and + step by 5 as the
// page's field does. Start closes the sheet and starts the timer on the box; its progress shows on the mode's button on Home.
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { I18nManager, ScrollView, TextInput, View } from 'react-native';

import { TIMER_CHOICES, stepMinutes, timerMinutes, type TimerMode } from '../core';
import { t } from '../i18n';
import { currentControls } from '../state/app';
import { useBox } from './boxParts';
import { Button, Chip, IconButton, Text, TOUCH, font, radius, space, type, useLargeText, useTheme } from '../ui';

const LABELS: Record<number, string> = { 30: 'min30', 60: 'hour1', 120: 'hours2', 180: 'hours3' };

export function TimerSheet() {
  const { c } = useTheme();
  const large = useLargeText();
  const params = useLocalSearchParams<{ mode?: string }>();
  const mode: TimerMode = params.mode === 'block' ? 'block' : 'free';
  const [picked, setPicked] = useState(0);
  const [typed, setTyped] = useState('');
  const [error, setError] = useState('');
  const { busy } = useBox();

  function close() { if (router.canGoBack()) router.back(); else router.replace('/'); }

  function pick(n: number) { setPicked(n); setTyped(''); setError(''); }
  function step(dir: 1 | -1) {
    const base = parseInt(typed, 10) > 0 ? parseInt(typed, 10) : picked;
    setTyped(String(stepMinutes(base, dir))); setPicked(0); setError('');
  }

  function start() {
    const minutes = timerMinutes(typed, picked);
    if (minutes === null) { setError(t('enterMinutes')); return; }       // the page says it in a toast, which the sheet would cover
    const controls = currentControls();
    close();                                           // the page closes the sheet first; the progress shows on Home
    if (controls) void controls.startTimer(mode, minutes);
  }

  const typedN = parseInt(typed, 10);
  return (
    // It scrolls: with the largest text sizes the sheet is taller than the screen, and Start must still be reachable.
    <ScrollView style={{ backgroundColor: c.surface }} keyboardShouldPersistTaps="handled" testID="timer-sheet"
      contentContainerStyle={{ padding: space.xl - 4, paddingBottom: space.xl + space.lg, gap: space.lg }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}>
        <Text variant="title" role="header">{t(mode === 'free' ? 'timerFreeTitle' : 'timerBlockTitle')}</Text>
        <IconButton icon="remove" label={t('close')} onPress={close} testID="timer-close" />
      </View>
      <Text color={c.ink2}>{t(mode === 'free' ? 'timerFreeDesc' : 'timerBlockDesc')}</Text>
      {/* Four in a row; two rows of two with large text, where four would cut the words. */}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }} accessibilityRole="radiogroup">
        {TIMER_CHOICES.map((n) => (
          <View key={n} style={{ flexGrow: 1, flexBasis: large ? '40%' : 0 }}>
            <Chip role="radio" label={t(LABELS[n])} selected={picked === n && !typed} onPress={() => pick(n)} testID={'timer-' + n} />
          </View>
        ))}
      </View>
      <View style={{ gap: space.xs }}>
        <Text variant="small">{t('customMinutes')}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <IconButton icon="minus" label={t('timerLess')} onPress={() => step(-1)} testID="timer-less" color={c.ink} />
          <TextInput value={typed} onChangeText={(v) => { setTyped(v.replace(/[^0-9]/g, '').slice(0, 3)); setError(''); }}
            keyboardType="number-pad" inputMode="numeric" maxLength={3} accessibilityLabel={t('customMinutes')} testID="timer-minutes"
            accessibilityValue={{ text: typedN > 0 ? t('timerMinutesValue', { n: typedN }) : t('timerMinutesNone') }}
            placeholder={String(picked || '')} placeholderTextColor={c.ink2} returnKeyType="done" onSubmitEditing={start}
            style={{ flex: 1, minHeight: TOUCH + 2, borderWidth: 1, borderColor: error ? c.coral : c.field, borderRadius: radius.sm,
              backgroundColor: c.pearl, color: c.ink, fontSize: type.heading, textAlign: 'center', writingDirection: 'ltr', ...font(600),
              direction: I18nManager.isRTL ? 'ltr' : undefined }} />
          <IconButton icon="add" label={t('timerMore')} onPress={() => step(1)} testID="timer-more" color={c.ink} />
        </View>
        {error ? <View accessibilityRole="alert" accessibilityLiveRegion="assertive"><Text variant="error" testID="timer-error">{error}</Text></View> : null}
      </View>
      <Button label={t('start')} onPress={start} disabled={busy} wide testID="timer-start" />
    </ScrollView>
  );
}

