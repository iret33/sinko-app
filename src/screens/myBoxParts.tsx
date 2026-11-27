// The cards of My box, in the order of Sinko web/pb-box.js build() (line 756): updates, how the box is doing, new addresses of blocked apps,
// addresses, the parent password, backup and restore, restart or shut down, the counter, and about. Each draws what src/state/myBox.ts
// says and calls it; the questions before a restore, a restart and a shut-down are the phone's own, with the red button.
import * as Clipboard from 'expo-clipboard';
import Constants from 'expo-constants';
import * as DocumentPicker from 'expo-document-picker';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { Alert, I18nManager, Pressable, View } from 'react-native';

import { parseHost, baseUrlFor } from '../api';
import {
  addressRows, boxWallTime, counterOnlineKey, lastDevice, memory, reasonDetails, roundGap, temperature, zoneInfo,
  type BoxInfo, type LinkKey, type PowerAction, type UpdateCard,
} from '../core';
import { getLang, locale, t } from '../i18n';
import { agoText, durationText, fmtNum, isolate, latinDigits, ltr } from '../i18n/format';
import { pickedFile } from '../state/files';
import type { BoxSession, Model } from '../state/model';
import type { MyBox, MyBoxView, PasswordField } from '../state/myBox';
import { useAway } from './remoteParts';
import { Button, Card, Field, Icon, Notice, ProgressBar, SwitchRow, Text, space, useTheme, type FieldInput, type IconName } from '../ui';

type Tone = '' | 'ok' | 'warn' | 'bad' | 'busy' | 'new';

/** The ink of a reading or a status line in its tone (the page's data-tone and .is-*). */
function useToneInk(): (tone: Tone) => string {
  const { c } = useTheme();
  return (tone) => (tone === 'warn' ? c.duneInk : tone === 'bad' ? c.coralInk : tone === '' ? c.ink : c.lagoonInk);
}

/** Opens a page in the in-app browser (SFSafariViewController, Chrome Custom Tabs): release notes, the project's links, Pi-hole's page. */
export function openInApp(url: string): void {
  WebBrowser.openBrowserAsync(url).catch(() => undefined);
}

/** A label and its reading, with a note under it (the page's .box-row: label, value, note). */
function Reading({ label, value, note, tone = '', testID }: { label: string; value: string; note?: string; tone?: Tone; testID?: string }) {
  const ink = useToneInk();
  return (
    <View style={{ gap: 2 }} accessible accessibilityLabel={label + ', ' + value + (note ? '. ' + note : '')} testID={testID}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.md }}>
        <Text variant="small">{label}</Text>
        <View style={{ flexShrink: 1 }}><Text color={ink(tone)}>{value}</Text></View>
      </View>
      {note ? <Text variant="small">{note}</Text> : null}
    </View>
  );
}

/** A line under a card that says how something went (the page's .box-msg). */
function Message({ message, testID }: { message: { text: string; tone: '' | 'warn' | 'bad' } | null; testID?: string }) {
  if (!message || !message.text) return null;
  if (message.tone) return <Notice kind={message.tone === 'bad' ? 'error' : 'warn'} testID={testID}>{message.text}</Notice>;
  return <View accessibilityLiveRegion="polite" testID={testID}><Text variant="small">{message.text}</Text></View>;
}

/** A small heading inside a card (the page's h4). */
function Sub({ children }: { children: string }) {
  return <Text variant="heading" role="header" style={{ marginTop: space.sm }}>{children}</Text>;
}

// ------------------------------------------------------------------ updates (renderUpdate, line 884)
/** pb-box.js describeUpdate (line 949): the words, icon and tone of the update card's status line. */
function describeUpdate(card: UpdateCard, serverNow: number): { icon: IconName; text: string; tone: Tone } {
  const { phase, view, v } = card;
  if (phase === 'starting') return { icon: 'refresh', text: t('boxStarting'), tone: 'busy' };
  if (phase === 'running') return { icon: 'refresh', text: v ? t('boxRunning', { v: ltr(v) }) : t('boxRunningNoV'), tone: 'busy' };
  if (phase === 'stalled') return { icon: 'warn', text: t('boxStalled'), tone: 'warn' };
  if (phase === 'ok') return { icon: 'check', text: t('boxUpdated', { v: ltr(v) }), tone: 'ok' };
  if (phase === 'failed') return { icon: 'warn', text: t('boxFailedTitle'), tone: 'bad' };
  if (view.phase === 'available') return { icon: 'update', text: t('boxAvailable', { v: ltr(view.latest || '') }), tone: 'new' };
  const checked = view.phase === 'current' ? view.checked : 0;
  return checked ? { icon: 'check', text: t('boxUpToDate', { t: agoText(serverNow - checked) }), tone: 'ok' }
    : { icon: 'check', text: t('boxNeverChecked'), tone: '' };
}

/** The technical reason of a failed update, folded away: English, for whoever helps, never a command (reasonDetails). */
function Details({ reason }: { reason: string }) {
  const [open, setOpen] = useState(false);
  const { c } = useTheme();
  return (
    <View style={{ gap: space.xs }}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} testID="update-details"
        style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
        {/* Folded, the triangle points the way the text reads: right in English, left in Arabic. */}
        <Text color={c.lagoonInk}>{(open ? '▾ ' : I18nManager.isRTL ? '◂ ' : '▸ ') + t('boxDetailsTitle')}</Text>
      </Pressable>
      {open ? <Text variant="mono" selectable>{reason}</Text> : null}
    </View>
  );
}

export function UpdatesCard({ my, v, m, serverNow }: { my: MyBox; v: MyBoxView; m: Model | null; serverNow: number }) {
  const ink = useToneInk();
  const card = v.update;
  if (!m || !card || !v.st) {
    // Sinko's own groups are missing: nothing to read or write.
    return <Card title={t('boxUpdTitle')} testID="box-updates"><Notice kind="warn" icon="warn">{t('boxNeedsSetup')}</Notice></Card>;
  }
  const live = describeUpdate(card, serverNow);
  const { phase, view } = card;
  const updateButton = (key: string) => (
    <Button label={t(key)} disabled={card.locked} onPress={() => { void my.update(); }} testID="update-now" />
  );
  const checkButton = (
    <Button kind="plain" label={t(card.checking ? 'boxChecking' : 'boxCheckAgain')} busy={card.checking} disabled={card.locked}
      onPress={() => { void my.check(); }} testID="check-again" />
  );
  const notice = card.notice ? <View accessibilityLiveRegion="polite"><Text variant="small" testID="update-notice">{t(card.notice)}</Text></View> : null;
  const installed = v.installed ? <Text variant="small">{t('boxInstalled', { v: ltr(v.installed) })}</Text> : null;
  const auto = v.switching.auto ?? v.st.update.auto;
  let more = null;
  if (phase === 'starting' || phase === 'running') {
    more = (
      <>
        <ProgressBar label={t('boxRunningNoV')} />
        <Text variant="small">{t('boxRunningNote')}</Text>
        {card.lateStart ? <Text variant="small" testID="update-late">{t('boxLateStart')}</Text> : null}
        {card.signedOut ? (
          <View style={{ gap: space.sm }} testID="update-signed-out">
            <Notice kind="warn">{t('boxSignedOut')}</Notice>
            <Button label={t('boxSignInAgain')} onPress={() => my.signInAgain()} testID="update-sign-in" />
          </View>
        ) : card.longDown ? <Notice kind="warn">{t('boxLongWait')}</Notice>
          : card.waiting ? <Text variant="small" testID="update-waiting">{t('boxWaitingBox')}</Text> : null}
      </>
    );
  } else if (phase === 'stalled') {
    more = updateButton('boxTryAgain');
  } else if (phase === 'ok') {
    more = v.updatedTo ? <Text variant="small" testID="update-updated">{t('myBoxUpdated', { v: ltr(v.updatedTo) })}</Text> : installed;
  } else if (view.phase === 'failed') {
    // Recovery is claimed only when the box says so (rolledBack true); anything else says what is not known and what to do.
    const back = view.rolledBack;
    const reason = reasonDetails(view.error);
    more = (
      <>
        <Notice kind={back === true ? 'info' : 'warn'} testID="update-failed">
          {t(back === true ? 'boxFailedBack' : back === false ? 'boxFailedNotBack' : 'boxFailedUnknown')}
        </Notice>
        {reason ? <Details reason={reason} /> : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {view.latest ? updateButton('boxTryAgain') : null}
          {checkButton}
        </View>
        {notice}
      </>
    );
  } else if (view.phase === 'available') {
    const notes = view.notes;
    more = (
      <>
        {notes ? <Button kind="link" icon="external" label={t('boxNotes')} onPress={() => openInApp(notes)} testID="update-notes" /> : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>{updateButton('boxUpdateNow')}{checkButton}</View>
        {notice}
      </>
    );
  } else {
    more = <>{installed}<View style={{ flexDirection: 'row' }}>{checkButton}</View>{notice}</>;
  }
  return (
    <Card title={t('boxUpdTitle')} testID="box-updates">
      <View accessibilityLiveRegion="polite" accessible style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }} testID="update-status">
        <Icon name={live.icon} size={20} color={ink(live.tone)} />
        <View style={{ flex: 1 }}><Text variant="heading" color={ink(live.tone)}>{live.text}</Text></View>
      </View>
      {more}
      <SwitchRow label={t('boxAuto')} note={t('boxAutoNote')} value={auto} disabled={v.switching.auto !== undefined}
        onChange={(on) => { void my.setSwitch('auto', on); }} testID="update-auto" />
    </Card>
  );
}

// ------------------------------------------------------------------ how the box is doing (renderHealth, line 982)
type Dict = Record<string, unknown>;
const dict = (x: unknown): Dict | null => (x && typeof x === 'object' ? (x as Dict) : null);

/** pb-box.js renderZone (line 1026): the box's time zone, a warning when it is universal time, the general words on a box that does not say. */
function zoneText(info: BoxInfo | null): { text: string; warn: boolean } {
  const z = zoneInfo(info, -new Date().getTimezoneOffset());
  if (z.kind === 'utc') return { text: t('boxClockZoneUtc'), warn: true };
  if (z.kind === 'zone') return { text: t('boxClockZoneKnown', { z: ltr(z.label) }) + (z.differs ? ' ' + t('boxClockZoneDiffers') : ''), warn: false };
  return { text: t('boxClockZone'), warn: false };
}

export function HealthCard({ v, info, serverNow, clockOffsetMs }: { v: MyBoxView; info: BoxInfo | null; serverNow: number; clockOffsetMs: number }) {
  // The box stopped answering: its old readings ("Filtering: On", "last device seen just now") are not shown as if they were current.
  if (v.healthStale) {
    return (
      <Card title={t('boxHealthTitle')} testID="box-health">
        <View accessibilityLiveRegion="polite"><Notice kind="warn" testID="health-down">{t('boxHealthDown')}</Notice></View>
      </Card>
    );
  }
  const zone = zoneText(info);
  const h = v.health;
  const rows = [['boxFilterLabel', 'health-filter'], ['boxUptimeLabel', 'health-uptime'], ['boxTempLabel', 'health-temp'], ['boxMemLabel', 'health-memory'],
    ['boxLastSeenLabel', 'health-seen'], ['boxClockLabel', 'health-clock']];
  if (!h) {
    return (
      <Card title={t('boxHealthTitle')} testID="box-health">
        {rows.map(([k, id]) => <Reading key={k} label={t(k)} value="…" testID={id} />)}
        {zone.warn ? <Notice kind="warn">{zone.text}</Notice> : <Text variant="small">{zone.text}</Text>}
      </Card>
    );
  }
  const b = dict(h.blocking) && (h.blocking as Dict).blocking;
  const filter = b === 'enabled' ? { value: t('boxFilterOn'), tone: 'ok' as Tone }
    : b === 'disabled' ? { value: t('boxFilterOff'), note: t('boxFilterOffNote'), tone: 'bad' as Tone }
      : { value: h.blocking ? t('boxFilterUnknown') : t('boxNotAvailable'), tone: '' as Tone };
  const up = dict(h.system) && (h.system as Dict).uptime;
  const tp = temperature(h.sensors);
  const temp = !tp ? { value: h.sensors ? t('boxTempNone') : t('boxNotAvailable'), tone: '' as Tone }
    : tp.word === 'hot' ? { value: t('boxTempHot', { n: ltr(tp.c + ' °C') }), note: t('boxTempHotNote'), tone: 'bad' as Tone }
      : { value: t(tp.word === 'warm' ? 'boxTempWarm' : 'boxTempCool', { n: ltr(tp.c + ' °C') }), tone: (tp.word === 'warm' ? 'warn' : 'ok') as Tone };
  const mem = memory(h.system);
  const dev = lastDevice(h.devices);
  const seen = dev ? (dev.name ? t('boxLastSeenValue', { n: isolate(dev.name), t: agoText(serverNow - dev.lastQuery) }) : agoText(serverNow - dev.lastQuery))
    : (h.devices ? t('boxLastSeenNone') : t('boxNotAvailable'));
  // The box's own wall-clock time when box.json tells its offset; else this phone's idea of that moment.
  const gap = Math.round(clockOffsetMs / 1000), clockOk = Math.abs(gap) <= 120;
  const shown = latinDigits(boxWallTime(info, serverNow, locale())
    || new Date(serverNow * 1000).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }));
  const anyData = h.system || h.sensors || h.blocking || h.host || h.devices;
  return (
    <Card title={t('boxHealthTitle')} testID="box-health">
      <Reading label={t('boxFilterLabel')} value={filter.value} note={filter.note} tone={filter.tone} testID="health-filter" />
      <Reading label={t('boxUptimeLabel')} value={typeof up === 'number' && isFinite(up) ? durationText(up) : t('boxNotAvailable')} testID="health-uptime" />
      <Reading label={t('boxTempLabel')} value={temp.value} note={temp.note} tone={temp.tone} testID="health-temp" />
      <Reading label={t('boxMemLabel')} testID="health-memory"
        value={mem ? t(mem.word === 'full' ? 'boxMemFull' : mem.word === 'busy' ? 'boxMemBusy' : 'boxMemOk', { p: ltr(mem.percent + '%') }) : t('boxNotAvailable')}
        tone={mem ? (mem.word === 'ok' ? 'ok' : mem.word === 'busy' ? 'warn' : 'bad') : ''} />
      <Reading label={t('boxLastSeenLabel')} value={seen} testID="health-seen" />
      <Reading label={t('boxClockLabel')} value={isolate(shown)} tone={clockOk ? 'ok' : 'warn'} testID="health-clock"
        note={clockOk ? t('boxClockOk') : t('boxClockOff', { t: durationText(roundGap(gap)) })} />
      {zone.warn ? <Notice kind="warn" testID="health-zone">{zone.text}</Notice> : <Text variant="small" testID="health-zone">{zone.text}</Text>}
      {anyData ? null : <Text variant="small">{t('boxHealthNone')}</Text>}
    </Card>
  );
}

// ------------------------------------------------------------------ new addresses of blocked apps (renderLearn, line 1077)
export function LearnCard({ my, v, m }: { my: MyBox; v: MyBoxView; m: Model }) {
  const names: Record<string, string> = {};
  m.services.forEach((s) => { names[s.meta.id] = getLang() === 'ar' ? s.meta.ar : s.meta.name; });
  const rules = m.learned.filter((r) => !r.back).sort((a, b) =>
    (names[a.app] || a.app).localeCompare(names[b.app] || b.app) || (a.zone < b.zone ? -1 : a.zone > b.zone ? 1 : 0));
  const on = v.switching.learn ?? !!(v.st ? v.st.learn.on : m.state.learn.on);
  return (
    <Card title={t('boxLearnTitle')} testID="learned-card">
      <Text variant="small">{t('boxLearnLead')}</Text>
      <SwitchRow label={t('boxLearnSwitch')} value={on} disabled={v.switching.learn !== undefined}
        onChange={(next) => { void my.setSwitch('learn', next); }} testID="learn-switch" />
      <Text variant="small">{t('boxLearnLimits')}</Text>
      <Sub>{t('boxLearnListTitle')}</Sub>
      {rules.length ? rules.map((r) => (
        <View key={r.regex} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }} testID={'learned-' + r.zone}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="small">{names[r.app] || r.app}</Text>
            <Text ltr selectable>{r.zone}</Text>
          </View>
          <Button kind="plain" small label={t('boxLearnAllow')} accessibilityLabel={t('boxLearnAllow') + ': ' + r.zone}
            busy={v.allowing.indexOf(r.regex) >= 0} onPress={() => { void my.allowAgain(r); }} testID={'allow-again-' + r.zone} />
        </View>
      )) : <Text variant="small" testID="learned-none">{t('boxLearnNone')}</Text>}
      <Text variant="small">{t('boxLearnWrong')}</Text>
    </Card>
  );
}

// ------------------------------------------------------------------ addresses (renderNetwork, line 1041)
const ADDRESS_LABELS = { ip: ['boxNetIp', 'boxNetIpNote'], name: ['boxNetName', 'boxNetNameNote'], local: ['boxNetLocal', 'boxNetLocalNote'] } as const;

/** Copy, which says Copied for a moment (pb-box.js copyText, line 1427). */
function CopyButton({ what, value, session, testID }: { what: string; value: string; session: BoxSession; testID?: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  function copy() {
    Clipboard.setStringAsync(value).then(() => {
      setCopied(true);
      session.toast(t('boxCopied'));
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1800);
    }, () => session.toast(t('boxCopyFail'), true));
  }
  return <Button kind="plain" small icon="copy" label={t(copied ? 'boxCopied' : 'boxCopy')} accessibilityLabel={t('boxCopyAria', { what })} onPress={copy} testID={testID} />;
}

export function AddressesCard({ v, info, host, session }: { v: MyBoxView; info: BoxInfo | null; host: string; session: BoxSession }) {
  // The host the app talks to stands for the page's location (the box's own address, or a name the parent typed or Bonjour found).
  const where = parseHost(baseUrlFor(host));
  const h = dict(v.health ? v.health.host : null);
  const nodename = h && dict(h.host) && dict((h.host as Dict).uname) ? ((h.host as Dict).uname as Dict).nodename : undefined;
  const rows = addressRows({ hostname: where ? where.host : '', port: where && where.port ? String(where.port) : '', boxIp: info && info.ip, hosts: v.hosts, nodename });
  return (
    <Card title={t('boxNetTitle')} testID="box-addresses">
      <Text variant="small">{t('boxNetHint')}</Text>
      {rows.length ? rows.map((r) => {
        const [label, note] = ADDRESS_LABELS[r.kind];
        return (
          <View key={r.kind + r.value} style={{ gap: 2 }}>
            <Text variant="small">{t(label)}</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
              <View style={{ flex: 1 }}><Text variant="heading" ltr selectable testID={'address-' + r.kind}>{r.value}</Text></View>
              <CopyButton what={t(label)} value={r.value} session={session} testID={'copy-' + r.kind} />
            </View>
            <Text variant="small">{t(note)}</Text>
          </View>
        );
      }) : <Text variant="small">{t('boxNetNone')}</Text>}
    </Card>
  );
}

// ------------------------------------------------------------------ the parent password (onPassword, line 1450)
/** The screen gives it a new key each time the parent leaves the tab, so nothing typed here stays (pb-box.js clearSecrets, line 716). */
export function PasswordCard({ my, v }: { my: MyBox; v: MyBoxView }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [code, setCode] = useState('');
  const [codeShown, setCodeShown] = useState(false);
  const [error, setError] = useState('');
  const curRef = useRef<FieldInput>(null), nextRef = useRef<FieldInput>(null), againRef = useRef<FieldInput>(null), codeRef = useRef<FieldInput>(null);

  async function submit() {
    setError('');
    const r = await my.changePassword({ current, next, again, code, codeShown });
    if (r.ok) return;                                 // the session ended: the sign-in screen says the password was changed
    setCodeShown(r.showCode);
    setError(r.error);
    const field: Record<PasswordField, RefObject<FieldInput | null>> = { current: curRef, next: nextRef, again: againRef, code: codeRef };
    if (r.focus) { const f = field[r.focus]; setTimeout(() => f.current?.focus(), 50); }
  }
  const busy = v.passwordBusy;
  return (
    <Card title={t('boxPwTitle')} testID="box-password">
      <Text variant="small">{t('boxPwHint')}</Text>
      <Field inputRef={curRef} label={t('boxPwCurrent')} value={current} onChangeText={setCurrent} secureTextEntry textContentType="password"
        autoComplete="current-password" testID="pw-current" />
      <Field inputRef={nextRef} label={t('boxPwNew')} note={t('boxPwRule')} value={next} onChangeText={setNext} secureTextEntry textContentType="newPassword"
        autoComplete="new-password" testID="pw-new" />
      <Field inputRef={againRef} label={t('boxPwConfirm')} value={again} onChangeText={setAgain} secureTextEntry textContentType="newPassword"
        autoComplete="new-password" testID="pw-again" />
      {codeShown ? (
        <Field inputRef={codeRef} label={t('boxPwCode')} value={code} onChangeText={setCode} keyboardType="number-pad" maxLength={6} ltr
          textContentType="oneTimeCode" autoComplete="one-time-code" testID="pw-code" />
      ) : null}
      {error ? <View accessibilityLiveRegion="assertive"><Text variant="error" testID="pw-error">{error}</Text></View> : null}
      <Button label={t(busy ? 'boxPwChanging' : 'boxPwChange')} busy={busy} onPress={() => { void submit(); }} testID="pw-change" />
    </Card>
  );
}

// ------------------------------------------------------------------ backup and restore (onBackup, line 1495; onRestore, line 1543)
interface Picked { uri: string; name: string; size?: number }

export function BackupCard({ my, v }: { my: MyBox; v: MyBoxView }) {
  const [picked, setPicked] = useState<Picked | null>(null);
  const away = useAway();               // a restore is a file upload, which the relay does not carry (REMOTE-ACCESS.md)
  async function pick() {
    const r = await DocumentPicker.getDocumentAsync({ type: ['application/zip', 'application/x-zip-compressed'], copyToCacheDirectory: true, multiple: false })
      .catch(() => null);
    const a = r && !r.canceled ? r.assets[0] : null;
    if (a) setPicked({ uri: a.uri, name: a.name, size: a.size });
  }
  function restore() {
    if (!picked) return;
    const file = pickedFile(picked);
    if (my.tooBig(file)) { void my.restore(file); return; }       // said under the card, nothing asked or sent
    Alert.alert(t('boxRestoreTitle'), t('boxRestoreAsk', { f: ltr(picked.name) }), [
      { text: t('cancel'), style: 'cancel' },
      { text: t('boxRestoreButton'), style: 'destructive', onPress: () => { void my.restore(file).then((done) => { if (done) setPicked(null); }); } },
    ]);
  }
  const b = v.backup, r = v.restore;
  return (
    <Card title={t('boxBackupTitle')} testID="box-backup">
      <Text variant="small">{t('boxBackupHint')}</Text>
      <Notice kind="warn" icon="lock">{t('boxBackupPrivate')}</Notice>
      <Text variant="small">{t('myBoxBackupHow')}</Text>
      <View style={{ flexDirection: 'row' }}>
        <Button kind="plain" label={t(b.busy ? 'boxBackupBusy' : 'boxBackupDownload')} busy={b.busy} onPress={() => { void my.backup(); }} testID="backup" />
      </View>
      <Message message={b.message} testID="backup-message" />
      <Sub>{t('boxRestoreTitle')}</Sub>
      <Text variant="small">{t('boxRestoreHint')}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <Button kind="plain" small icon="file" label={t('boxRestorePick')} hint={t('hintPick')} disabled={r.busy || away} onPress={() => { void pick(); }} testID="restore-pick" />
        <View style={{ flex: 1 }} accessibilityLiveRegion="polite">
          <Text variant="small" testID="restore-name">{picked ? isolate(picked.name) : t('boxRestoreNone')}</Text>
        </View>
      </View>
      <View style={{ flexDirection: 'row' }}>
        <Button label={t(r.busy ? 'boxRestoreBusy' : 'boxRestoreButton')} hint={t('hintAsksFirst')} busy={r.busy} disabled={!picked || away} onPress={restore} testID="restore" />
      </View>
      {away ? <Text variant="small" testID="restore-away">{t('remoteAtHomeOnly')}</Text> : null}
      <Message message={r.message} testID="restore-message" />
    </Card>
  );
}

// ------------------------------------------------------------------ restart or shut down (renderPower, line 1120; onPower, line 1596)
export function PowerCard({ my, v }: { my: MyBox; v: MyBoxView }) {
  const ink = useToneInk();
  const away = useAway();
  function ask(action: PowerAction) {
    if (!my.canPower()) return;
    const name = t(action === 'reboot' ? 'boxRestart' : 'boxShutdown');
    // Away, a shut-down cannot be undone from here: the question says so (REMOTE-ACCESS.md).
    const text = t(action === 'reboot' ? 'boxRestartAsk' : 'boxShutdownAsk') + (away && action === 'poweroff' ? '\n\n' + t('remoteShutdownAway') : '');
    Alert.alert(name, text, [
      { text: t('cancel'), style: 'cancel' },
      { text: name, style: 'destructive', onPress: () => { void my.power(action); } },
    ]);
  }
  const p = v.power;
  return (
    <Card title={t('boxPowerTitle')} testID="box-power">
      <Text variant="small">{t('boxPowerHint')}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        <Button kind="plain" icon="refresh" label={t('boxRestart')} hint={t('hintAsksFirst')} disabled={p.disabled} onPress={() => ask('reboot')} testID="restart" />
        <Button kind="plain" icon="power" label={t('boxShutdown')} hint={t('hintAsksFirst')} disabled={p.disabled} onPress={() => ask('poweroff')} testID="shutdown" />
      </View>
      {p.message ? (
        <View accessibilityLiveRegion="polite"><Text variant="small" color={p.bad ? ink('bad') : undefined} testID="power-message">{t(p.message)}</Text></View>
      ) : null}
    </Card>
  );
}

// ------------------------------------------------------------------ the counter (renderCounter, line 1064)
export function CounterCard({ my, v }: { my: MyBox; v: MyBoxView }) {
  const st = v.st;
  if (!st) return null;
  const on = v.switching.counter ?? st.telemetry.on === true;
  const key = st.community ? counterOnlineKey(st.community.online) : null;
  const online = key && st.telemetry.on !== false && st.community ? t(key, { n: fmtNum(st.community.online) }) : '';
  return (
    <Card title={t('boxCounterTitle')} testID="box-counter">
      <Text variant="small">{t('boxCounterLead')}</Text>
      <SwitchRow label={t('boxCounterSwitch')} value={on} disabled={v.switching.counter !== undefined}
        onChange={(next) => { void my.setSwitch('counter', next); }} testID="counter-switch" />
      {online ? <Text testID="counter-online">{online}</Text> : null}
      <Sub>{t('boxCounterSentTitle')}</Sub>
      {['boxCounterSent1', 'boxCounterSent2', 'boxCounterSent3'].map((k) => <Text key={k} variant="small">{'•  ' + t(k)}</Text>)}
      <Text variant="small">{t('boxCounterKept')}</Text>
      <Text variant="small">{t('boxCounterForget')}</Text>
      <Sub>{t('boxCounterNotTitle')}</Sub>
      <Text variant="small">{t('boxCounterNot')}</Text>
    </Card>
  );
}

// ------------------------------------------------------------------ about (renderAbout, line 1097)
const LINKS: [LinkKey, string][] = [['home', 'boxLinkHome'], ['issues', 'boxLinkIssues'], ['releases', 'boxLinkReleases'], ['privacy', 'boxLinkPrivacy'],
  ['terms', 'boxLinkTerms'], ['license', 'boxLinkLicense'], ['support', 'boxLinkSupport'], ['buy', 'boxLinkBuy']];

export function AboutCard({ v }: { v: MyBoxView }) {
  const l = v.links || {};
  const app = (Constants.expoConfig && Constants.expoConfig.version) || '';
  return (
    <Card title={t('boxAboutTitle')} testID="box-about">
      <Text variant="heading" testID="about-version">{v.installed ? t('boxAboutVersion', { v: ltr(v.installed) }) : t('appName')}</Text>
      {app ? <Text variant="small">{t('myBoxAppVersion', { v: ltr(app) })}</Text> : null}
      {/* a box that does not say stays quiet: no empty row, no apology */}
      {v.pihole ? <Text variant="small" testID="about-pihole">{t('boxAboutPihole', { v: ltr(v.pihole) })}</Text> : null}
      <Sub>{t('myBoxLicences')}</Sub>
      <Text variant="small">{t('myBoxLicSinko')}</Text>
      <Text variant="small">{t('myBoxLicPihole')}</Text>
      <Text variant="small">{t('myBoxLicFont')}</Text>
      <View>
        {LINKS.filter(([k]) => l[k]).map(([k, label]) => (
          <Button key={k} kind="link" icon="external" label={t(label)} onPress={() => openInApp(l[k] as string)} testID={'link-' + k} />
        ))}
      </View>
      <Text variant="small">{t('boxAboutTrademark')}</Text>
    </Card>
  );
}
