// The widgets on Android (Jetpack Glance through expo-widgets with enableAndroid): Sinko's status (2 by 2) and Sinko's control (4 by 2).
// The props are src/state/snapshot.ts's WidgetProps.
//
// As on iOS (layouts.ios.tsx), the function marked 'widget' runs in the widget's own runtime, with only these components and modifiers,
// its props and its environment (on Android, only the colour scheme: so the time is the phone's clock when the widget is drawn). Glance has
// no links: a tap on a Button goes to the widget's provider with the Button's `target`, and Sinko's provider (plugins/with-widget-links.js)
// opens the app with that target when it is a sinko:// link. Glance has no gradients either: the hero's colour is a plain fill.
import { Box, Button, Column, Row, Spacer, Text } from '@expo/ui/jetpack-compose';
import { background, cornerRadius, fillMaxSize, fillMaxWidth, height, paddingAll } from '@expo/ui/jetpack-compose/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';

import type { WidgetProps } from '../state/snapshot';

export type WidgetKind = 'status' | 'control';
export type LayoutProps = WidgetProps & { kind: WidgetKind };

function SinkoLayout(p: LayoutProps, env: WidgetEnvironment) {
  'widget';
  const now = Date.now();
  let line = p.line, button = p.button, tone = p.status;
  (p.next || []).forEach((s) => { if (s.at <= now) { line = s.line; button = s.button; tone = s.status; } });
  const sameDay = p.at > 0 && new Date(now).toDateString() === new Date(p.at).toDateString();
  const asOf = p.at > 0 && now - p.at > 30 * 60000 ? (sameDay ? p.asOfTime : p.asOfDay) : '';
  const stopped = sameDay ? p.stoppedText : '–';
  const dark = env.colorScheme === 'dark';
  // The hero's colours (src/ui/theme.ts heroColors), light and dark: the darker end of each gradient.
  const fill = tone === 'off' || tone === 'bedtime' ? (dark ? '#1A2040' : '#1E2547') : tone === 'block' ? (dark ? '#262E5A' : '#2B3463')
    : (dark ? '#0A4742' : '#0B5A54');
  // A line of text across the widget, on the side of the reading direction (Glance's own direction is the phone's, not the app's).
  const align = p.rtl ? 'right' : 'left';
  const soft = '#FFFFFFC7';
  const home = 'sinko://home';

  const top = (
    <Column modifiers={[fillMaxWidth()]}>
      <Text color={soft} maxLines={1} style={{ fontSize: 13, fontWeight: '600', textAlign: align }} modifiers={[fillMaxWidth()]}>{p.boxName}</Text>
      <Spacer modifiers={[height(4)]} />
      <Text color="#FFFFFF" maxLines={3} style={{ fontSize: 19, fontWeight: 'bold', textAlign: align }} modifiers={[fillMaxWidth()]}>{line}</Text>
      {asOf ? <Text color={soft} maxLines={1} style={{ fontSize: 11, textAlign: align }} modifiers={[fillMaxWidth()]}>{asOf}</Text> : null}
    </Column>
  );

  if (p.kind === 'control') {
    return (
      <Column modifiers={[fillMaxSize(), background(fill), cornerRadius(22), paddingAll(14)]}>
        <Button {...{ target: home }} colors={{ containerColor: fill }} modifiers={[fillMaxWidth()]}>
          <Column modifiers={[fillMaxWidth()]}>
            {top}
            <Spacer modifiers={[height(6)]} />
            <Text color="#FFFFFF" maxLines={1} style={{ fontSize: 15, fontWeight: 'bold', textAlign: align }} modifiers={[fillMaxWidth()]}>
              {p.stoppedLabel + ': ' + stopped}</Text>
          </Column>
        </Button>
        <Spacer modifiers={[height(10)]} />
        <Row modifiers={[fillMaxWidth()]} horizontalArrangement={p.rtl ? 'end' : 'start'}>
          <Button {...{ target: button.url }} colors={{ containerColor: '#FFFFFF', contentColor: fill }}>
            <Text color={fill} style={{ fontSize: 15, fontWeight: 'bold' }}>{button.label}</Text>
          </Button>
        </Row>
      </Column>
    );
  }

  return (
    <Box modifiers={[fillMaxSize(), background(fill), cornerRadius(22)]}>
      <Button {...{ target: home }} colors={{ containerColor: fill }} modifiers={[fillMaxSize()]}>
        <Column modifiers={[fillMaxSize(), paddingAll(14)]}>{top}</Column>
      </Button>
    </Box>
  );
}

const initial: LayoutProps = {
  kind: 'status', status: 'none', until: 0, stoppedToday: -1, boxName: 'Sinko', at: 0, line: 'Sinko', button: { label: 'Sinko', url: 'sinko://home' },
  stoppedLabel: '', stoppedText: '–', asOfTime: '', asOfDay: '', next: [], rtl: false,
};

export const statusWidget = createWidget<LayoutProps>('SinkoStatus', SinkoLayout, initial);
export const controlWidget = createWidget<LayoutProps>('SinkoControl', SinkoLayout, { ...initial, kind: 'control' });
