// What the first screens share: the brand at the top with the page's language switch, and the short in-between screens.
import { Alert, View } from 'react-native';

import { getLang, t, type Lang } from '../i18n';
import { isolate } from '../i18n/format';
import { language } from '../state/app';
import { Brand, Busy, Screen, space } from '../ui';

/**
 * Another language: Arabic is laid out right to left and English left to right, and React Native changes the direction only when the app
 * starts, so the app starts again (src/state/language.ts). The parent is asked first, in the language they read now.
 */
export function askLanguage(next: Lang): void {
  if (next === getLang()) return;
  const name = isolate(next === 'ar' ? t('langArabic') : t('langEnglish'));
  Alert.alert(t('langSwitchTitle', { lang: name }), t('langSwitchBody'), [
    { text: t('cancel'), style: 'cancel' },
    { text: t('langSwitchGo'), onPress: () => { void language.choose(next); } },
  ]);
}

/** The page's language button: it names the other language (STR langSwitch) and switches to it. */
export function switchLanguage(): void {
  askLanguage(getLang() === 'ar' ? 'en' : 'ar');
}

export function Top({ title, sub }: { title: string; sub?: string }) {
  return <Brand title={title} sub={sub} onLanguage={switchLanguage} languageLabel={t('langSwitch')} languageHint={t('langRestart')} />;
}

/** Before the boxes list has been read. */
export function Starting() {
  return <Screen><View /></Screen>;
}

export function Checking() {
  return (
    <Screen>
      <Top title={t('appName')} sub={t('tagline')} />
      <View style={{ paddingTop: space.xl }}><Busy label={t('lvLoading')} testID="checking" /></View>
    </Screen>
  );
}
