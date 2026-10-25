// The widgets on iOS (SwiftUI through expo-widgets): Sinko's status (systemSmall, and the Lock Screen's accessoryRectangular and
// accessoryInline) and Sinko's control (systemMedium). The props are src/state/snapshot.ts's WidgetProps.
//
// The function marked 'widget' is turned into a string at build time and runs in the widget's own JavaScript runtime: it may use only the
// components and modifiers below (globals there, imported here for their types), its props and its environment. No module-scope value,
// no hooks, no network. So what it works out (which change of the box has happened by the entry's date, "as of", the colours) is written
// out inside it; src/state/snapshot.ts widgetAt does the same for the tests.
import { HStack, Link, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import {
  background, containerBackground, font, foregroundStyle, frame, lineLimit, minimumScaleFactor, multilineTextAlignment, padding, shapes, widgetURL,
} from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';

import type { WidgetProps } from '../state/snapshot';

export type WidgetKind = 'status' | 'control';
export type LayoutProps = WidgetProps & { kind: WidgetKind };

function SinkoLayout(p: LayoutProps, env: WidgetEnvironment) {
  'widget';
  const now = env.date ? env.date.getTime() : Date.now();
  let line = p.line, button = p.button, tone = p.status;
  (p.next || []).forEach((s) => { if (s.at <= now) { line = s.line; button = s.button; tone = s.status; } });
  const sameDay = p.at > 0 && new Date(now).toDateString() === new Date(p.at).toDateString();
  const asOf = p.at > 0 && now - p.at > 30 * 60000 ? (sameDay ? p.asOfTime : p.asOfDay) : '';
  const stopped = sameDay ? p.stoppedText : '–';
  const dark = env.colorScheme === 'dark';
  // The hero's gradients (src/ui/theme.ts heroColors), light and dark.
  const ends = tone === 'off' || tone === 'bedtime' ? (dark ? ['#262E5A', '#1A2040'] : ['#2B3463', '#1E2547'])
    : tone === 'block' ? (dark ? ['#3A4580', '#262E5A'] : ['#3A4580', '#2B3463'])
      : tone === 'free' ? (dark ? ['#107A71', '#0A4742'] : ['#107A71', '#0B5A54'])
        : (dark ? ['#12726A', '#0A4742'] : ['#0F766E', '#0B5A54']);
  const fill = containerBackground({ type: 'linearGradient', colors: ends, startPoint: { x: 0, y: 0 }, endPoint: { x: 1, y: 1 } }, 'widget');
  const side = p.rtl ? 'trailing' : 'leading';
  const corner = p.rtl ? 'topTrailing' : 'topLeading';
  const soft = { type: 'color', color: '#FFFFFFC7' } as const;
  const home = 'sinko://home';
  const family = env.widgetFamily;

  // The Lock Screen draws these in its own style, on its own background.
  if (family === 'accessoryInline') {
    return <Text modifiers={[widgetURL(home), containerBackground('clear', 'widget')]}>{asOf ? line + ' · ' + asOf : line}</Text>;
  }
  if (family === 'accessoryRectangular') {
    return (
      <VStack alignment={side} spacing={1} modifiers={[frame({ maxWidth: Infinity, alignment: corner }), widgetURL(home),
        containerBackground('clear', 'widget')]}>
        <Text modifiers={[font({ textStyle: 'caption', weight: 'semibold' }), lineLimit(1)]}>{p.boxName}</Text>
        <Text modifiers={[font({ textStyle: 'headline' }), lineLimit(2), multilineTextAlignment(side), minimumScaleFactor(0.8)]}>{line}</Text>
        {asOf ? <Text modifiers={[font({ textStyle: 'caption2' }), lineLimit(1)]}>{asOf}</Text> : null}
      </VStack>
    );
  }

  const head = (
    <VStack alignment={side} spacing={4} modifiers={[frame({ maxWidth: Infinity, alignment: corner })]}>
      <Text modifiers={[font({ size: 13, weight: 'semibold' }), foregroundStyle(soft), lineLimit(1)]}>{p.boxName}</Text>
      <Text modifiers={[font({ size: 20, weight: 'bold' }), foregroundStyle('#FFFFFF'), lineLimit(3), multilineTextAlignment(side),
        minimumScaleFactor(0.7)]}>{line}</Text>
    </VStack>
  );
  const note = asOf ? <Text modifiers={[font({ size: 11 }), foregroundStyle(soft), lineLimit(1)]}>{asOf}</Text> : null;

  if (p.kind === 'control') {
    const count = (
      <VStack alignment={p.rtl ? 'leading' : 'trailing'} spacing={2}>
        <Text modifiers={[font({ size: 26, weight: 'bold' }), foregroundStyle('#FFFFFF'), lineLimit(1), minimumScaleFactor(0.6)]}>{stopped}</Text>
        <Text modifiers={[font({ size: 11, weight: 'semibold' }), foregroundStyle(soft), lineLimit(2), multilineTextAlignment(p.rtl ? 'leading' : 'trailing')]}>
          {p.stoppedLabel}</Text>
      </VStack>
    );
    return (
      <VStack alignment={side} spacing={6} modifiers={[frame({ maxWidth: Infinity, maxHeight: Infinity, alignment: corner }), fill, widgetURL(home)]}>
        <HStack alignment="top" spacing={12}>
          {p.rtl ? count : head}
          {p.rtl ? head : count}
        </HStack>
        <Spacer />
        <HStack alignment="center" spacing={8}>
          {p.rtl ? note : null}
          {p.rtl ? <Spacer /> : null}
          <Link destination={button.url}>
            <Text modifiers={[font({ size: 15, weight: 'semibold' }), foregroundStyle(ends[1]), padding({ horizontal: 14, vertical: 8 }),
              background('#FFFFFF', shapes.capsule())]}>{button.label}</Text>
          </Link>
          {p.rtl ? null : <Spacer />}
          {p.rtl ? null : note}
        </HStack>
      </VStack>
    );
  }

  return (
    <VStack alignment={side} spacing={4} modifiers={[frame({ maxWidth: Infinity, maxHeight: Infinity, alignment: corner }), fill, widgetURL(home)]}>
      {head}
      <Spacer />
      {note}
    </VStack>
  );
}

const initial: LayoutProps = {
  kind: 'status', status: 'none', until: 0, stoppedToday: -1, boxName: 'Sinko', at: 0, line: 'Sinko', button: { label: 'Sinko', url: 'sinko://home' },
  stoppedLabel: '', stoppedText: '–', asOfTime: '', asOfDay: '', next: [], rtl: false,
};

export const statusWidget = createWidget<LayoutProps>('SinkoStatus', SinkoLayout, initial);
export const controlWidget = createWidget<LayoutProps>('SinkoControl', SinkoLayout, { ...initial, kind: 'control' });
