// What the app does with a link from outside once the tabs are up (src/state/intents.ts): a widget's Turn internet off or on is done at
// once, quietly, and Home offers Undo for 5 seconds; a screen an alert asked for is opened.
import { router } from 'expo-router';
import { useEffect } from 'react';

import { t } from '../i18n';
import { connection, intents } from '../state/app';
import type { Controls } from '../state/controls';
import { useStore } from '../state/hooks';
import type { BoxView } from '../state/model';
import { ActionToast } from '../ui';

/** Opens a screen a link asked for: a tab is switched to (never pushed a second time), the add-device sheet is opened over it. */
export function openPath(path: string): void {
  if (path === '/home' || path === '/box') router.navigate(path);
  else router.push(path as never);
}

/** Takes what a link asked for as soon as the box's model is there and no other action runs. In the tabs' layout. */
export function useLinks(view: BoxView, controls: Controls | null): void {
  const pending = useStore(intents.pending);
  const ready = !!view.model && !view.busy && !!controls;
  useEffect(() => {
    if (!pending || !ready || !controls) return;
    const p = intents.take();
    if (!p) return;
    if (p.kind === 'open') { openPath(p.path); return; }
    // A widget shows the parent's own box: its Turn internet off or on never goes to the demo box.
    if (connection.inDemo()) { const s = connection.current.get().session; if (s) s.toast(t('demoWidget'), true); return; }
    router.navigate('/home');
    intents.dropUndo();
    void controls.setInternet(p.off, true).then((ok) => { if (ok) intents.offerUndo(p.off); });
  }, [pending, ready, controls]);
}

/** Undo after a widget switched the internet: Home's toast, for 5 seconds. */
export function UndoToast({ controls }: { controls: Controls | null }) {
  const undo = useStore(intents.undo);
  useEffect(() => {
    if (!undo) return undefined;
    const timer = setTimeout(() => { if (intents.undo.get() === undo) intents.dropUndo(); }, Math.max(0, undo.until - Date.now()));
    return () => clearTimeout(timer);
  }, [undo]);
  if (!undo) return null;
  return (
    <ActionToast text={t(undo.off ? 'internetOff' : 'internetOn')} action={t('undo')} testID="undo-toast"
      onAction={() => { intents.dropUndo(); if (controls) void controls.setInternet(!undo.off); }} />
  );
}
