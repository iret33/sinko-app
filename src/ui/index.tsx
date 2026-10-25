// The design system. Every screen is built from these, so colours, the font and spacing come from one place (theme.ts), every control is
// at least 44 pt, and each says what it is to VoiceOver and TalkBack (its role, its name, and whether it is on, chosen, busy or disabled).
import { createContext, useContext, useState, type ComponentRef, type ReactNode, type Ref } from 'react';
import {
  ActivityIndicator, I18nManager, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Switch, Text as RNText, TextInput, View,
  useWindowDimensions,
  type TextInputProps, type TextStyle, type ViewStyle,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { hapticSelect } from './haptics';
import { Icon, type IconName } from './icons';
import { Logo } from './logo';
import { TOUCH, descent, font, radius, space, type, useTheme } from './theme';

export * from './theme';
export * from './icons';
export * from './haptics';
export * from './motion';
export * from './progress';
export * from './logo';

/**
 * The text is large (Dynamic Type's bigger sizes, Android's font scale): rows of small tiles become one tile a row, so nothing is cut off.
 * The size from which they do.
 */
export const LARGE_TEXT = 1.35;
export function useLargeText(): boolean {
  return useWindowDimensions().fontScale >= LARGE_TEXT;
}

/** A word next to the title of every screen opened over another (a sheet), set by the root layout: "Demo" while the demo runs. */
export const HeaderBadge = createContext<string>('');

/** How far from the bottom a toast sits: above a tab bar that floats over the content (iOS), else a little above the edge. */
const ToastBottom = createContext<number>(space.xl);

/**
 * A screen of content. `onRefresh`: pull to refresh (it shows the spinner until the promise settles). `header`: the screen sits under a native
 * header (a tab's stack), which takes care of the top edge and the large title; otherwise the safe area does.
 */
export function Screen({ children, overlay, onRefresh, header }:
  { children: ReactNode; overlay?: ReactNode; onRefresh?: () => Promise<unknown>; header?: boolean }) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const [refreshing, setRefreshing] = useState(false);
  const refresh = onRefresh ? () => {
    setRefreshing(true);
    onRefresh().catch(() => undefined).then(() => setRefreshing(false));
  } : undefined;
  const scroll = (
    <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: space.xl * 2 }} keyboardShouldPersistTaps="handled"
      contentInsetAdjustmentBehavior={header ? 'automatic' : undefined} style={header ? undefined : { backgroundColor: c.pearl }}
      refreshControl={refresh ? <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={c.lagoon} colors={[c.lagoon]} /> : undefined}>
      {children}
    </ScrollView>
  );
  // Under a native header the scroll view is the screen's first view, so iOS folds the large title into the bar as it scrolls.
  if (header) return <ToastBottom.Provider value={Platform.OS === 'ios' ? insets.bottom + 64 : space.lg}>{scroll}{overlay}</ToastBottom.Provider>;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.pearl }} edges={['top', 'left', 'right']}>
      {scroll}
      {overlay}
    </SafeAreaView>
  );
}

/** The top of a screen that was opened from another: its title, and the way back (a link that says Back, or Close on a sheet). */
export function Header({ title, back, onBack, sub }: { title: string; back: string; onBack: () => void; sub?: string }) {
  const badge = useContext(HeaderBadge);
  const { c } = useTheme();
  return (
    <View style={{ gap: space.xs }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}>
        <Button kind="link" label={back} onPress={onBack} testID="back" />
        {badge ? (
          <View style={{ backgroundColor: c.dune, borderRadius: 999, paddingHorizontal: space.sm + 2, paddingVertical: 2 }} testID="header-badge">
            <RNText style={{ color: c.duneInk, fontSize: type.small, ...font(700) }}>{badge}</RNText>
          </View>
        ) : null}
      </View>
      <Text variant="title" role="header">{title}</Text>
      {sub ? <Text variant="small">{sub}</Text> : null}
    </View>
  );
}

/** A section of a screen: its heading, and the links or buttons that act on all of it (Allow all, Block all; Add device). */
export function Section({ title, actions, children, testID }: { title: string; actions?: ReactNode; children?: ReactNode; testID?: string }) {
  return (
    <View style={{ gap: space.sm, marginTop: space.sm }} testID={testID}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md, flexWrap: 'wrap' }}>
        <Text variant="section" role="header">{title}</Text>
        {actions ? <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center' }}>{actions}</View> : null}
      </View>
      {children}
    </View>
  );
}

/** Numbered steps. Each is a string, or anything to draw. */
export function Steps({ items, testID }: { items: ReactNode[]; testID?: string }) {
  const { c } = useTheme();
  return (
    <View style={{ gap: space.sm }} testID={testID}>
      {items.map((item, i) => (
        <View key={i} style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' }}>
          <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: c.lagoonSoft, alignItems: 'center', justifyContent: 'center' }}>
            <RNText maxFontSizeMultiplier={1.4} style={{ color: c.lagoonInk, fontSize: type.small, ...font(700) }}>{i + 1}</RNText>
          </View>
          <View style={{ flex: 1, gap: space.xs }}>{typeof item === 'string' ? <Text>{item}</Text> : item}</View>
        </View>
      ))}
    </View>
  );
}

/** A step of a checklist: a tick when it is done, a dot while it is not. */
export function Tick({ done }: { done: boolean }) {
  const { c } = useTheme();
  return (
    <View importantForAccessibility="no" accessibilityElementsHidden
      style={{ width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center',
        backgroundColor: done ? c.lagoon : 'transparent', borderWidth: done ? 0 : 2, borderColor: c.line }}>
      {done ? <Icon name="check" size={14} color="#FFFFFF" />
        : <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: c.ink2 }} />}
    </View>
  );
}

/** A row the parent picks one of (a device): pressed, it shows it is the chosen one. */
export function Pick({ title, lines, selected, onPress, testID }: { title: string; lines: string[]; selected: boolean; onPress: () => void; testID?: string }) {
  const { c } = useTheme();
  return (
    <Pressable accessibilityRole="radio" accessibilityState={{ selected }} onPress={onPress} testID={testID}
      accessibilityLabel={[title].concat(lines.filter(Boolean)).join(', ')}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.md, minHeight: TOUCH,
        borderWidth: selected ? 2 : 1, borderColor: selected ? c.lagoon : c.line, backgroundColor: selected ? c.lagoonSoft : c.surface,
        opacity: pressed ? 0.75 : 1 })}>
      <View style={{ width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: selected ? c.lagoon : c.ink2, alignItems: 'center', justifyContent: 'center' }}>
        {selected ? <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: c.lagoon }} /> : null}
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="heading">{title}</Text>
        {lines.filter(Boolean).map((l, i) => <Text key={i} variant="small">{l}</Text>)}
      </View>
    </Pressable>
  );
}

/** A short message at the bottom of the screen (the page's toast). Screen readers hear it at once. */
export function Toast({ text, error }: { text: string; error?: boolean }) {
  const { c } = useTheme();
  const bottom = useContext(ToastBottom);
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: space.lg, right: space.lg, bottom, alignItems: 'center' }}>
      <View accessibilityLiveRegion="polite" accessibilityRole={error ? 'alert' : 'text'} testID="toast"
        style={{ backgroundColor: error ? c.coral : c.ink, borderRadius: radius.md, paddingVertical: space.md, paddingHorizontal: space.lg,
          maxWidth: 448, boxShadow: '0 4px 16px rgba(0,0,0,0.2)' }}>
        <RNText style={{ color: error ? c.onCoral : c.pearl, fontSize: type.body, lineHeight: 21, textAlign: 'center', ...font(600),
          ...descent(type.body, 21) }}>{text}</RNText>
      </View>
    </View>
  );
}

/** A short message with one action (Undo) at the bottom of the screen, where the toast is. Screen readers hear it at once. */
export function ActionToast({ text, action, onAction, testID }: { text: string; action: string; onAction: () => void; testID?: string }) {
  const { c, scheme } = useTheme();
  const bottom = useContext(ToastBottom);
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: space.lg, right: space.lg, bottom, alignItems: 'center' }}>
      <View accessibilityLiveRegion="polite" testID={testID}
        style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, backgroundColor: c.ink, borderRadius: radius.md, paddingVertical: space.xs,
          paddingStart: space.lg, paddingEnd: space.xs, maxWidth: 448, boxShadow: '0 4px 16px rgba(0,0,0,0.2)' }}>
        <RNText style={{ color: c.pearl, fontSize: type.body, lineHeight: 21, flexShrink: 1, ...font(600), ...descent(type.body, 21) }}>{text}</RNText>
        <Pressable accessibilityRole="button" accessibilityLabel={action} onPress={onAction} testID={testID ? testID + '-action' : undefined}
          style={({ pressed }) => ({ minHeight: TOUCH, minWidth: TOUCH, justifyContent: 'center', paddingHorizontal: space.md, opacity: pressed ? 0.6 : 1 })}>
          {/* On the toast's ink: the light scheme's ink is dark, so its action is the dark scheme's lagoon, and the other way round. */}
          <RNText style={{ color: scheme === 'dark' ? '#0B5A54' : '#7FD3C8', fontSize: type.body, ...font(700) }}>{action}</RNText>
        </Pressable>
      </View>
    </View>
  );
}

/** A card. With `onPress` the whole card is one button (it leads somewhere: a chevron says so), named by `label`. */
export function Card({ title, children, onPress, label, hint, testID, tone }:
  { title?: string; children: ReactNode; onPress?: () => void; label?: string; hint?: string; testID?: string; tone?: 'plain' | 'chosen' }) {
  const { c } = useTheme();
  const box: ViewStyle = { backgroundColor: tone === 'chosen' ? c.lagoonSoft : c.surface, borderColor: tone === 'chosen' ? c.lagoon : c.line,
    borderWidth: 1, borderRadius: radius.lg, padding: space.lg, gap: space.sm };
  const body = (
    <>
      {title ? <Text variant="heading" role={onPress ? undefined : 'header'}>{title}</Text> : null}
      {children}
    </>
  );
  if (!onPress) return <View style={box} testID={testID}>{body}</View>;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityHint={hint} onPress={onPress} testID={testID}
      style={({ pressed }) => [box, { flexDirection: 'row', alignItems: 'center', opacity: pressed ? 0.75 : 1 }]}>
      <View style={{ flex: 1, gap: space.sm }}>{body}</View>
      <Icon name="forward" size={18} color={c.ink2} />
    </Pressable>
  );
}

type Variant = 'title' | 'section' | 'heading' | 'body' | 'small' | 'mono' | 'error' | 'address';
/**
 * How far a variant grows with the phone's text size. Reading text grows all the way; a title, already large, stops at twice its size, and
 * the box's address (one line of digits to copy) at 1.6 times, so neither runs off the screen at the largest accessibility sizes.
 */
const MAX_SCALE: Partial<Record<Variant, number>> = { title: 2, section: 2, address: 1.6 };
/** `ltr`: the text is an address or a number on its own, read left to right in Arabic too (it keeps the line's alignment). */
export function Text({ variant = 'body', children, selectable, testID, ltr, role, color, style }:
  { variant?: Variant; children: ReactNode; selectable?: boolean; testID?: string; ltr?: boolean; role?: 'header'; color?: string; style?: TextStyle }) {
  const { c } = useTheme();
  const styles: Record<Variant, TextStyle> = {
    title: { fontSize: type.title, color: c.ink, lineHeight: 32, ...font(700) },
    section: { fontSize: 19, color: c.ink, lineHeight: 26, ...font(700) },
    heading: { fontSize: type.heading, color: c.ink, lineHeight: 24, ...font(600) },
    body: { fontSize: type.body, color: c.ink, lineHeight: 22, ...font(400) },
    small: { fontSize: type.small, color: c.ink2, lineHeight: 19, ...font(400) },
    mono: { fontSize: type.mono, color: c.ink, fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }), lineHeight: 17,
      direction: 'ltr', writingDirection: 'ltr' },       // code reads left to right in Arabic too
    error: { fontSize: type.body, color: c.coralInk, lineHeight: 22, ...font(400) },
    address: { fontSize: type.address, color: c.ink, letterSpacing: 0.5, fontVariant: ['tabular-nums'], textAlign: 'center',
      writingDirection: 'ltr', ...font(700) },
  };
  // Android: room under the last line for the dots of ي (theme.ts descent), added to any bottom padding and margin the screen gave.
  const own: TextStyle = StyleSheet.flatten([styles[variant], style]) || {};
  const room = own.fontSize && typeof own.lineHeight === 'number' ? descent(own.fontSize, own.lineHeight, MAX_SCALE[variant]).paddingBottom : 0;
  const num = (...v: unknown[]) => (v.find((n) => typeof n === 'number') as number | undefined) || 0;
  const under = room ? { paddingBottom: num(own.paddingBottom, own.paddingVertical, own.padding) + room,
    marginBottom: num(own.marginBottom, own.marginVertical, own.margin) - room } : null;
  return (
    <RNText style={[styles[variant], ltr ? { writingDirection: 'ltr' } : null, color ? { color } : null, style, under]} selectable={selectable}
      testID={testID} accessibilityRole={role} maxFontSizeMultiplier={MAX_SCALE[variant]}>{children}</RNText>
  );
}

/** A label and its value on one line. */
export function Row({ label, value, testID }: { label: string; value: string; testID?: string }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.md }}>
      <Text variant="small">{label}</Text>
      <View style={{ flexShrink: 1 }}><Text testID={testID} selectable>{value}</Text></View>
    </View>
  );
}

export type ButtonKind = 'primary' | 'plain' | 'link' | 'danger' | 'hero';
/**
 * A button (the page's .btn: a pill at least 44 pt high). `busy`: the action it started is running (a spinner in it, and it says so to
 * screen readers). `tone`: the colour of a hero button's text, which sits on the hero's own colour.
 */
export function Button({ label, onPress, kind = 'primary', disabled, busy, testID, accessibilityLabel, hint, icon, small, wide, tone, role, selected }:
  { label: string; onPress: () => void; kind?: ButtonKind; disabled?: boolean; busy?: boolean; testID?: string; accessibilityLabel?: string;
    /** What it does, when its name alone does not say (screen readers say it after the name). */
    hint?: string;
    icon?: IconName; small?: boolean; wide?: boolean; tone?: string;
    /** One of a set (the language): a radio button, `selected` when it is the chosen one. */
    role?: 'radio'; selected?: boolean }) {
  const { c } = useTheme();
  const large = useLargeText();
  const link = kind === 'link';
  const off = disabled || busy;
  const bg = kind === 'primary' ? c.primary : kind === 'danger' ? c.coral : kind === 'hero' ? '#FFFFFF' : link ? 'transparent' : c.surface;
  const border = kind === 'primary' ? c.primary : kind === 'danger' ? c.coral : kind === 'plain' ? c.line : 'transparent';
  const ink = kind === 'primary' ? '#FFFFFF' : kind === 'danger' ? c.onCoral : kind === 'hero' ? (tone || '#17302E') : link ? c.lagoonInk : c.ink;
  return (
    <Pressable accessibilityRole={role || 'button'} disabled={off} onPress={onPress} testID={testID}
      accessibilityState={role ? { disabled: !!off, busy: !!busy, selected: !!selected } : { disabled: !!off, busy: !!busy }}
      accessibilityLabel={accessibilityLabel || label} accessibilityHint={hint}
      hitSlop={small || link ? { top: 6, bottom: 6, left: 4, right: 4 } : undefined}
      style={({ pressed }) => ({
        backgroundColor: bg, borderColor: border, borderWidth: link || kind === 'hero' ? 0 : 1, borderRadius: 999,
        minHeight: kind === 'hero' ? 50 : small ? 36 : TOUCH, paddingHorizontal: link ? space.xs : small ? space.md : space.lg + 2,
        alignItems: 'center', flexDirection: 'row', justifyContent: 'center', gap: space.sm, alignSelf: wide ? 'stretch' : link ? 'flex-start' : undefined,
        opacity: off && !busy ? 0.5 : pressed ? 0.7 : 1,
      })}>
      {busy ? <ActivityIndicator color={ink} size="small" /> : icon ? <Icon name={icon} size={small ? 16 : 18} color={ink} /> : null}
      {/* One line, a little smaller rather than cut when it is too long, except with large text, where the label wraps and centres its
          lines. */}
      <RNText numberOfLines={large ? undefined : 1} adjustsFontSizeToFit={!large} minimumFontScale={0.85}
        style={{ color: ink, fontSize: small ? type.small + 1 : kind === 'hero' ? 16 : type.body, flexShrink: large ? 1 : 0,
          textAlign: large && !link ? 'center' : undefined, ...font(600) }}>{label}</RNText>
    </Pressable>
  );
}

/** A button with only an icon (the page's .icon-btn): 44 pt, named by `label` for screen readers. */
export function IconButton({ icon, label, hint, onPress, disabled, busy, testID, color }:
  { icon: IconName; label: string; hint?: string; onPress: () => void; disabled?: boolean; busy?: boolean; testID?: string; color?: string }) {
  const { c } = useTheme();
  const off = disabled || busy;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityHint={hint} accessibilityState={{ disabled: !!off, busy: !!busy }}
      disabled={off} onPress={onPress} testID={testID}
      style={({ pressed }) => ({ width: TOUCH, height: TOUCH, borderRadius: TOUCH / 2, alignItems: 'center', justifyContent: 'center',
        backgroundColor: pressed ? c.pearl : 'transparent', opacity: off && !busy ? 0.5 : 1 })}>
      {busy ? <ActivityIndicator color={color || c.ink2} size="small" /> : <Icon name={icon} size={20} color={color || c.ink2} />}
    </Pressable>
  );
}

/** A small label in a pill (the page's .tag: Paused). */
export function Tag({ label }: { label: string }) {
  const { c } = useTheme();
  return (
    <View style={{ backgroundColor: c.coral, borderRadius: 999, paddingHorizontal: space.sm, paddingVertical: 1 }}>
      <RNText style={{ color: c.onCoral, fontSize: 12, ...font(700) }}>{label}</RNText>
    </View>
  );
}

/**
 * A chip that is on or off (the page's .chip and .day): a length of the timer, a night of bedtime. `label` is what it says, `name` what a
 * screen reader says when that is longer (Sunday for Sun).
 */
export function Chip({ label, name, selected, onPress, disabled, testID, flex, role = 'checkbox' }:
  { label: string; name?: string; selected: boolean; onPress: () => void; disabled?: boolean; testID?: string; flex?: boolean; role?: 'checkbox' | 'radio' }) {
  const { c } = useTheme();
  const on = role === 'radio' ? c.primary : c.pickOn;
  return (
    <Pressable accessibilityRole={role} accessibilityLabel={name || label} accessibilityState={role === 'radio' ? { selected, disabled: !!disabled } : { checked: selected, disabled: !!disabled }}
      disabled={disabled} testID={testID} onPress={() => { hapticSelect(); onPress(); }}
      style={({ pressed }) => ({ minHeight: TOUCH, minWidth: 52, paddingHorizontal: space.md, borderRadius: role === 'radio' ? radius.sm : 999,
        borderWidth: 1, borderColor: selected ? on : c.line, backgroundColor: selected ? on : role === 'radio' ? c.pearl : c.surface,
        alignItems: 'center', justifyContent: 'center', flex: flex ? 1 : undefined, opacity: disabled ? 0.5 : pressed ? 0.75 : 1 })}>
      <RNText style={{ color: selected ? '#FFFFFF' : c.ink, fontSize: type.body - 1, textAlign: 'center', ...font(600) }}>{label}</RNText>
    </Pressable>
  );
}

/** A switch with its label, and a note under it. The phone taps under the finger when it changes. */
export function SwitchRow({ label, value, onChange, note, disabled, testID, heading }:
  { label: string; value: boolean; onChange: (v: boolean) => void; note?: string; disabled?: boolean; testID?: string; heading?: boolean }) {
  const { c } = useTheme();
  return (
    <View style={{ gap: space.xs }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md, minHeight: TOUCH }}>
        <View style={{ flexShrink: 1 }}><Text variant={heading ? 'heading' : 'body'}>{label}</Text></View>
        <Switch value={value} onValueChange={(v) => { hapticSelect(); onChange(v); }} disabled={disabled} testID={testID} accessibilityLabel={label}
          trackColor={{ true: c.pickOn, false: c.field }} thumbColor={Platform.OS === 'android' ? '#FFFFFF' : undefined} ios_backgroundColor={c.field} />
      </View>
      {note ? <Text variant="small">{note}</Text> : null}
    </View>
  );
}

/** A calm box of text: information, a warning, or something that went wrong. With `onPress` it is a button that leads somewhere. */
export function Notice({ kind = 'info', title, children, testID, onPress, icon, hint }:
  { kind?: 'info' | 'warn' | 'error'; title?: string; children: ReactNode; testID?: string; onPress?: () => void; icon?: IconName; hint?: string }) {
  const { c } = useTheme();
  const bg = kind === 'error' ? c.coralSoft : kind === 'warn' ? c.dune : c.lagoonSoft;
  const ink = kind === 'error' ? c.coralInk : kind === 'warn' ? c.duneInk : c.lagoonInk;
  const content = (
    <>
      {icon ? <Icon name={icon} size={20} color={ink} /> : null}
      <View style={{ flex: 1, gap: space.xs }}>
        {title ? <RNText style={{ color: ink, fontSize: type.body, ...font(700) }}>{title}</RNText> : null}
        {typeof children === 'string' ? <RNText style={{ color: ink, fontSize: type.body - 1, lineHeight: 21, ...font(onPress ? 600 : 400),
          ...descent(type.body - 1, 21) }}>{children}</RNText> : children}
      </View>
      {onPress ? <Icon name="forward" size={16} color={ink} /> : null}
    </>
  );
  const box: ViewStyle = { backgroundColor: bg, borderRadius: radius.md, padding: space.md, gap: space.sm, flexDirection: 'row', alignItems: 'center', minHeight: TOUCH };
  if (onPress) {
    return (
      <Pressable accessibilityRole="button" accessibilityHint={hint} onPress={onPress} testID={testID} style={({ pressed }) => [box, { opacity: pressed ? 0.75 : 1 }]}>
        {content}
      </Pressable>
    );
  }
  return <View testID={testID} accessibilityRole={kind === 'error' ? 'alert' : undefined} style={box}>{content}</View>;
}

/** Something is going on: a spinner and what it is. */
export function Busy({ label, testID }: { label: string; testID?: string }) {
  const { c } = useTheme();
  return (
    <View testID={testID} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }} accessible accessibilityLabel={label}>
      <ActivityIndicator color={c.lagoon} />
      <Text variant="small">{label}</Text>
    </View>
  );
}

/** Sinko's name and tagline at the top of the first screens, with the page's language switch (it names the other language). */
export function Brand({ title, sub, onLanguage, languageLabel, languageHint }:
  { title: string; sub?: string; onLanguage?: () => void; languageLabel?: string; languageHint?: string }) {
  return (
    <View style={{ gap: space.xs, paddingTop: space.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Logo size={44} />
        {onLanguage && languageLabel ? <Button kind="link" label={languageLabel} hint={languageHint} onPress={onLanguage} testID="language" /> : null}
      </View>
      <Text variant="title" role="header">{title}</Text>
      {sub ? <Text variant="small">{sub}</Text> : null}
    </View>
  );
}

/** A tappable card: a box that was found. */
export function Choice({ title, lines, badge, onPress, hint, testID }:
  { title: string; lines: string[]; badge?: string; onPress: () => void; hint?: string; testID?: string }) {
  const { c } = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={[title, badge || ''].concat(lines).filter(Boolean).join(', ')} accessibilityHint={hint}
      onPress={onPress} testID={testID}
      style={({ pressed }) => ({ backgroundColor: c.surface, borderColor: c.lagoon, borderWidth: 1, borderRadius: radius.lg, padding: space.lg,
        gap: space.xs, opacity: pressed ? 0.75 : 1 })}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.sm }}>
        <Text variant="heading">{title}</Text>
        {badge ? <RNText style={{ color: c.lagoonInk, backgroundColor: c.lagoonSoft, fontSize: type.small, paddingHorizontal: space.sm, paddingVertical: 2,
          borderRadius: radius.sm, overflow: 'hidden', ...font(600) }}>{badge}</RNText> : null}
      </View>
      {lines.map((l, i) => <Text key={i} variant="small">{l}</Text>)}
    </Pressable>
  );
}

/** What a Field's inputRef holds: the native text input (its focus()). */
export type FieldInput = ComponentRef<typeof TextInput>;
/** A text field with its label above it, and a note under it. `inputRef` reaches the input (to give it the focus). */
export function Field({ label, ltr, note, inputRef, ...props }: TextInputProps & { label: string; ltr?: boolean; note?: string; inputRef?: Ref<FieldInput> }) {
  const { c } = useTheme();
  return (
    <View style={{ gap: space.xs }}>
      <Text variant="small">{label}</Text>
      <TextInput ref={inputRef} placeholderTextColor={c.ink2} autoCapitalize="none" autoCorrect={false} accessibilityLabel={label} accessibilityHint={note}
        {...props}
        style={{ borderColor: c.field, borderWidth: 1, borderRadius: radius.sm, paddingHorizontal: space.md, paddingVertical: space.sm + 2,
          minHeight: 46, fontSize: type.body, color: c.ink, backgroundColor: c.surface, ...font(400),
          // Text starts on the right in Arabic (iOS would put it on the left); an address reads left to right in both.
          ...(ltr ? { direction: 'ltr', writingDirection: 'ltr' } : { textAlign: I18nManager.isRTL ? 'right' : 'left' }) }} />
      {note ? <Text variant="small">{note}</Text> : null}
    </View>
  );
}
