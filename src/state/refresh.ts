// Keeping the model of the selected box current while it is on screen: Sinko web/app.js start (line 1422: load, then startPolling),
// startPolling (line 1383) and its visibilitychange (line 1475). At once, then every 30 s while the app is in front and no action runs, and
// at once when the app comes back from the background. (After every action run() loads the model itself, and pull-to-refresh calls
// load().) The page skips a pass while one of its sheets is open; the app's sheets do not hold the model, so a pass behind them changes
// nothing that is being typed.
import type { AppStateLike } from '../core/poller';
import type { BoxSession } from './model';

/** app.js POLL_MS (line 16). */
export const POLL_MS = 30000;
/** A model loaded this recently is not loaded again at the start: the way in has just loaded it (app.js start loads once). */
export const FRESH_MS = 5000;

export interface RefreshDeps {
  session: BoxSession;
  appState: AppStateLike;
  setTimeout?: (f: () => void, ms: number) => unknown;
  clearTimeout?: (id: unknown) => void;
  now?: () => number;
}

/** Starts the refresh (the first load at once, unless the model is fresh); returns stop(). */
export function startRefresh(deps: RefreshDeps): () => void {
  const { session, appState } = deps;
  const later = deps.setTimeout || ((f, ms) => setTimeout(f, ms));
  const cancel = deps.clearTimeout || ((id) => { clearTimeout(id as ReturnType<typeof setTimeout>); });
  let timer: unknown = null;
  let stopped = false;
  let state = appState.currentState;
  const now = deps.now || Date.now;

  const idle = () => !session.view.get().busy;
  function plan(): void {
    if (stopped) return;
    if (timer !== null) cancel(timer);
    timer = later(pass, POLL_MS);
  }
  function pass(): void {
    timer = null;
    if (stopped) return;
    if (state === 'background' || !idle()) { plan(); return; }
    session.load().then(plan, plan);
  }

  const fresh = now() - session.view.get().loadedAt < FRESH_MS;
  if (state !== 'background' && idle() && !fresh) session.load().then(plan, plan); else plan();
  const sub = appState.addEventListener('change', (next) => {
    const back = state === 'background' && next !== 'background';
    state = next;
    if (!back || stopped) return;
    if (timer !== null) { cancel(timer); timer = null; }
    if (idle()) session.load().then(plan, plan); else plan();
  });
  return () => {
    stopped = true;
    if (timer !== null) cancel(timer);
    timer = null;
    sub.remove();
  };
}
