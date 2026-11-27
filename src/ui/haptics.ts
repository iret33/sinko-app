// The phone's taps under the finger (expo-haptics): a light one when a switch, a chip or a day changes on the screen, and one for how an
// action on the box ended (the toast says the same in words). Nothing breaks on a phone without them.
import * as Haptics from 'expo-haptics';

export function hapticSelect(): void {
  Haptics.selectionAsync().catch(() => undefined);
}

export function hapticOutcome(ok: boolean): void {
  Haptics.notificationAsync(ok ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Error).catch(() => undefined);
}
