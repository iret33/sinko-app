// The widgets: what they show is given to them here, from src/state/snapshot.ts's props. On iOS each widget gets a timeline (an entry now,
// one when it turns "as of", one at each change the box makes by itself, one at midnight), so it stays right while the app is closed; on
// Android, where there are no timelines, it gets the props, and redraw() has it work out again what to say by the phone's clock now.
import { Platform } from 'react-native';

import { timelineDates, type WidgetProps } from '../state/snapshot';
import { controlWidget, statusWidget, type LayoutProps } from './layouts';

const WIDGETS = [{ widget: statusWidget, kind: 'status' }, { widget: controlWidget, kind: 'control' }] as const;

/** Both widgets show `props` from now on. Never throws: a phone without widgets has nothing to show them on. */
export function publish(props: WidgetProps, nowMs: number = Date.now()): void {
  WIDGETS.forEach(({ widget, kind }) => {
    const p: LayoutProps = { ...props, kind };
    try {
      if (Platform.OS === 'ios') widget.updateTimeline(timelineDates(props, nowMs).map((d) => ({ date: new Date(d), props: p })));
      else widget.updateSnapshot(p);
    } catch { /* no widget support */ }
  });
}

/** Android: both widgets draw themselves again with the props they have ("as of", and the box's own changes, by the clock now). */
export function redraw(): void {
  if (Platform.OS !== 'android') return;
  WIDGETS.forEach(({ widget }) => { try { widget.reload(); } catch { /* no widget support */ } });
}
