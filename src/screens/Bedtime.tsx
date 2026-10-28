// Bedtime (Sinko web/index.html's bedtime section; app.js renderBedtime line 1300, saveBedtime line 1048): switched on or off, the time the
// internet goes off and the time it comes back, the nights (0 = Sunday, named by Intl in the current language), and Save. The times are the
// box's own: the box switches on its wall clock (bin/sinko in_schedule), so when its time zone is not the phone's, the screen says so.
//
// The form shows what is stored, and follows it (another phone's change shows up on the next load) until the parent changes something;
// then it keeps the parent's edit. After a save it follows the stored state again. The page keeps the parent's edit for good once anything
// was changed (bedDirty is never cleared after a save), so it never shows another phone's change again; that is not copied.
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { useState } from 'react';
import { Platform, View } from 'react-native';

import { serverNowSec } from '../api';
import type { BedtimeForm, Schedule } from '../core';
import { getLang, locale, t } from '../i18n';
import { fmtHHMM, weekdayNames, zoneNote } from '../i18n/format';
import { actionKey } from '../state/controls';
import { Button, Card, Chip, Notice, Screen, SwitchRow, Text, TOUCH, space, useTheme } from '../ui';
import { useBox } from './boxParts';
import { SessionToast } from './setupParts';

function formOf(sc: Schedule): BedtimeForm { return { enabled: sc.enabled, start: sc.start, end: sc.end, days: sc.days.slice() }; }

/** HH:MM as a Date on 1 January 2000 in UTC, and back: the pickers show it in UTC, so no time zone of the phone's moves it. */
function toDate(hhmm: string): Date { return new Date(Date.UTC(2000, 0, 1, +hhmm.slice(0, 2), +hhmm.slice(3))); }
function fromDate(d: Date): string {
  const p = (n: number) => (n < 10 ? '0' : '') + n;
  return p(d.getUTCHours()) + ':' + p(d.getUTCMinutes());
}

function TimeRow({ label, value, onChange, disabled, testID }:
  { label: string; value: string; onChange: (v: string) => void; disabled: boolean; testID: string }) {
  const { c, scheme } = useTheme();
  const shown = fmtHHMM(value);
  const ios = Platform.OS === 'ios';
  function pick(_e: unknown, d: Date) { onChange(fromDate(d)); }
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: TOUCH, gap: space.md }}>
      <Text>{label}</Text>
      {ios ? (
        <DateTimePicker value={toDate(value)} mode="time" display="compact" timeZoneName="UTC" onValueChange={pick} disabled={disabled}
          locale={getLang() === 'ar' ? 'ar_BH@numbers=latn' : 'en_GB'} accentColor={c.lagoon} themeVariant={scheme}
          accessibilityLabel={label} testID={testID} />
      ) : (
        <Button kind="plain" label={shown} accessibilityLabel={label + ', ' + shown} disabled={disabled} testID={testID}
          onPress={() => DateTimePickerAndroid.open({ value: toDate(value), mode: 'time', is24Hour: getLang() !== 'ar', timeZoneName: 'UTC', onValueChange: pick })} />
      )}
    </View>
  );
}

export function Bedtime() {
  const { session, view, controls, busy, action } = useBox();
  const m = view.model;
  // What is stored, while the parent has not changed anything (app.js renderBedtime: "don't clobber what the parent is editing"); the
  // parent's edit from the first change until a save works.
  const [edited, setEdited] = useState<BedtimeForm | null>(null);
  if (!m || !session) return <Screen header><View /></Screen>;
  const form = edited || formOf(m.state.schedule);
  const dirty = edited !== null;
  const edit = (p: Partial<BedtimeForm>) => { setEdited({ ...form, ...p }); };
  const toggleDay = (d: number) => edit({ days: form.days.indexOf(d) >= 0 ? form.days.filter((x) => x !== d) : form.days.concat([d]).sort((a, b) => a - b) });
  const short = weekdayNames(true), long = weekdayNames(false);
  const note = zoneNote(view.boxInfo, -new Date().getTimezoneOffset(), serverNowSec(), locale());

  async function save() {
    if (!controls) return;
    // A save that worked makes the form follow the stored state again (it was just loaded); one that did not keeps the parent's edit.
    if (await controls.saveBedtime(form)) setEdited(null);
  }

  return (
    <Screen header overlay={<SessionToast />} onRefresh={() => session.load()}>
      <Text variant="small">{t('bedtimeDesc')}</Text>
      <Card>
        <SwitchRow heading label={t('bedtimeOn')} value={form.enabled} onChange={(v) => edit({ enabled: v })} disabled={busy} testID="bed-on" />
        <View style={{ gap: space.xs, opacity: form.enabled ? 1 : 0.45 }}>
          <TimeRow label={t('from')} value={form.start} onChange={(v) => edit({ start: v })} disabled={busy} testID="bed-start" />
          <TimeRow label={t('until')} value={form.end} onChange={(v) => edit({ end: v })} disabled={busy} testID="bed-end" />
          {note ? <Notice kind="warn" icon="warn" testID="bed-zone">{note}</Notice> : null}
          <Text variant="small" role="header">{t('nights')}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs + 2 }}>
            {[0, 1, 2, 3, 4, 5, 6].map((d) => (
              <Chip key={d} label={short[d]} name={long[d]} selected={form.days.indexOf(d) >= 0} onPress={() => toggleDay(d)} disabled={busy}
                testID={'bed-day-' + d} />
            ))}
          </View>
        </View>
      </Card>
      {dirty ? <Text variant="small" testID="bed-unsaved">{t('bedUnsaved')}</Text> : null}
      <Button label={t('saveBedtime')} onPress={() => { void save(); }} disabled={busy} busy={action === actionKey.bedtime} wide testID="bed-save" />
    </Screen>
  );
}
