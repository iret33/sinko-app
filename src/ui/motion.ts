// Whether the phone asks for less motion (iOS Reduce Motion, Android's Remove animations): the page's prefers-reduced-motion. With it the
// live picture's packets do not move and its numbers do not count up; everything they stand for is still shown.
import { useSyncExternalStore } from 'react';
import { AccessibilityInfo } from 'react-native';

let reduced = false;
let started = false;
const listeners = new Set<() => void>();

function set(v: boolean): void {
  if (v === reduced) return;
  reduced = v;
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void): () => void {
  if (!started) {
    started = true;
    AccessibilityInfo.isReduceMotionEnabled().then(set, () => undefined);
    AccessibilityInfo.addEventListener('reduceMotionChanged', set);
  }
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Reduce Motion is on now (false until the phone has said). */
export function reduceMotion(): boolean { return reduced; }

export function useReduceMotion(): boolean {
  return useSyncExternalStore(subscribe, reduceMotion, reduceMotion);
}
