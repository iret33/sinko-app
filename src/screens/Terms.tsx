// The page's #terms (Sinko web/index.html) with showTerms and agreeTerms (web/app.js lines 609-642): after the password is chosen or the
// parent signs in, the terms of use, until the parent agrees to this version of them (the connection's gate, src/state/connection.ts).
// The two choices start as showTerms sets them (termsChoices); "I agree, continue" writes them with the terms in one write.
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { safeLinks, type LinkKey } from '../core/box';
import { termsChoices, type TermsChoices } from '../core/setup';
import { t } from '../i18n';
import { connection } from '../state/app';
import { useStore } from '../state/hooks';
import { Button, Notice, Screen, SwitchRow, Text, space } from '../ui';
import { Top } from './common';
import { openInApp } from './myBoxParts';

const TERMS = ['terms1', 'terms2', 'terms3', 'terms4'];
const LINKS: [LinkKey, string][] = [['terms', 'termsLinkTerms'], ['privacy', 'termsLinkPrivacy']];

export function Terms() {
  const { session, client } = useStore(connection.current);
  const [initial] = useState<TermsChoices>(() => {
    const m = session ? session.model() : null;
    return m ? termsChoices(m.state, session!.view.get().boxInfo) : { counter: false, learn: true, count: false };
  });
  const [learn, setLearn] = useState(initial.learn);
  const [count, setCount] = useState(initial.count);
  const [links, setLinks] = useState<Partial<Record<LinkKey, string>>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    // The terms are on the screen itself: the links only add the long versions.
    client?.call<unknown>('GET', '/pb/links.json', { noSid: true, quiet401: true }).then((j) => { if (live) setLinks(safeLinks(j)); }, () => undefined);
    return () => { live = false; };
  }, [client]);

  async function agree() {
    setError('');
    setBusy(true);
    try {
      await connection.agreeTerms({ counter: initial.counter, learn, count: initial.counter && count });
    } catch (e) {
      setError(t('termsFail', { e: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Top title={t('termsTitle')} />
      <Text>{t('termsLead')}</Text>
      <View style={{ gap: space.sm }} testID="terms-list">
        {TERMS.map((k) => <Text key={k}>{'•  ' + t(k)}</Text>)}
      </View>
      {LINKS.some(([k]) => links[k]) ? (
        <View>
          {LINKS.filter(([k]) => links[k]).map(([k, label]) => (
            <Button key={k} kind="link" icon="external" label={t(label)} onPress={() => openInApp(links[k] as string)} testID={'terms-link-' + k} />
          ))}
        </View>
      ) : null}
      <Text variant="heading" role="header">{t('termsChoices')}</Text>
      <SwitchRow label={t('termsLearn')} value={learn} onChange={setLearn} note={t('termsLearnNote')} disabled={busy} testID="terms-learn" />
      {initial.counter ? (
        <SwitchRow label={t('termsCounter')} value={count} onChange={setCount} note={t('termsCounterNote')} disabled={busy} testID="terms-counter" />
      ) : null}
      <Text variant="small">{t('termsChange')}</Text>
      {error ? <Notice kind="error" testID="terms-error">{error}</Notice> : null}
      <View style={{ gap: space.sm }}>
        <Button label={busy ? t('termsBusy') : t('termsAgree')} busy={busy} onPress={() => { void agree(); }} testID="terms-agree" />
        {/* The page belongs to one box; the app knows several, and one box's terms must not keep the parent from the others. */}
        <Button kind="link" label={t('otherBox')} disabled={busy} onPress={() => connection.findAgain()} testID="terms-other-box" />
      </View>
    </Screen>
  );
}
