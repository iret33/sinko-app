// The main page's actions against one box: an app blocked or allowed, all of them, Homework, the internet off and on, Free time and Offline
// break, a child's device paused, resumed or removed, and bedtime. Sinko web/app.js applyRules (line 842), toggleService (line 866), setAll
// (line 873), homework (line 878), heroAction (line 884), startTimer (line 903), restoreTimer (line 922), endTimer (line 931), togglePause
// (line 933), removeKid (line 940) and saveBedtime (line 1048), with what each writes decided in src/core/controls.ts.
//
// Each goes through run() with the key of the control it was started from, so the screen shows the progress there and keeps every other
// control disabled until it is done. Each resolves true when it worked.
import type { Client } from '../api/client';
import {
  G, allMap, bedtimeProblem, currentMap, bedtimeSchedule, homeworkRules, newTimer, pauseGroups, removeRequest, restoreRules, ruleChanges, snapshot,
  timerActive, timerRules, toggleChange, TIMER_MAX, TIMER_MIN, type BedtimeForm, type TimerMode,
} from '../core';
import { getLang, t } from '../i18n';
import { isolate } from '../i18n/format';
import type { BoxSession, Model } from './model';

/** The keys of the controls (the view's `action` while one runs). */
export const actionKey = {
  service: (id: string) => 'svc:' + id,
  all: (blocked: boolean) => (blocked ? 'all:block' : 'all:allow'),
  homework: 'homework',
  hero: 'hero',
  timer: (mode: TimerMode) => 'timer:' + mode,
  pause: (client: string) => 'pause:' + client,
  remove: (client: string) => 'remove:' + client,
  bedtime: 'bedtime',
};

export interface Controls {
  /** app.js toggleService: false (nothing sent) while a timer runs. */
  toggleService(id: string): Promise<boolean>;
  setAll(blocked: boolean): Promise<boolean>;
  homework(): Promise<boolean>;
  /**
   * The hero's Turn off and Turn on (app.js heroAction): the apps stay as they are. `quiet`: no message when it worked (a widget's button:
   * Home offers Undo instead).
   */
  setInternet(off: boolean, quiet?: boolean): Promise<boolean>;
  /** `minutes` from 5 to 720 (core timerMinutes says which); started from the hero's sheet. */
  startTimer(mode: TimerMode, minutes: number): Promise<boolean>;
  /** The hero's End now. */
  endTimer(): Promise<boolean>;
  togglePause(client: string): Promise<boolean>;
  /** After the parent confirmed it (the page's confirmBox). */
  removeKid(client: string): Promise<boolean>;
  /** The form is checked first: a problem is said as the page says it, and nothing is sent. */
  saveBedtime(form: BedtimeForm): Promise<boolean>;
}

/** app.js svcName (line 430). */
function svcName(s: { name: string; ar: string }): string { return getLang() === 'ar' ? s.ar : s.name; }

export function createControls(session: BoxSession, client: Client): Controls {
  const model = (): Model | null => session.model();

  /** app.js applyRules (line 842): one group after another, each kept in the model as soon as it is written. */
  async function applyRules(blocked: Record<string, boolean>, offline?: boolean): Promise<void> {
    const m = model();
    if (!m) return;
    for (const c of ruleChanges(m, blocked, offline)) {
      await session.putGroup(c.group, c.enabled);
      if (c.service === null) m.offline = c.enabled;
      else m.services.forEach((s) => { if (s.meta.id === c.service) s.blocked = c.enabled; });
    }
  }

  /** app.js restoreTimer (line 922): the rules saved when the timer started, then no timer. */
  async function restoreTimer(): Promise<void> {
    const m = model();
    const r = m ? restoreRules(m.state) : null;
    if (!r) return;
    await applyRules(r.blocked, r.offline);
    await session.writeState((st) => { st.timer = null; });
  }

  /** app.js endTimerIfAny (line 930). */
  function endTimerIfAny(): Promise<void> {
    return timerActive(model()) ? restoreTimer() : Promise.resolve();
  }

  function kid(m: Model, c: string) { return m.kids.filter((x) => x.row.client === c)[0]; }

  return {
    toggleService(id) {
      const m = model();
      const c = m ? toggleChange(m, id) : null;
      if (!m || !c) return Promise.resolve(false);
      const s = m.services.filter((x) => x.meta.id === id)[0];
      return session.run(() => session.putGroup(c.group, c.enabled).then(() => { s.blocked = c.enabled; }),
        t(c.enabled ? 'nowBlocked' : 'nowAllowed', { n: svcName(s.meta) }), actionKey.service(id));
    },

    setAll(blocked) {
      const m = model();
      if (!m || timerActive(m)) return Promise.resolve(false);
      return session.run(() => applyRules(allMap(m.services, blocked)), t(blocked ? 'allBlocked' : 'allAllowed'), actionKey.all(blocked));
    },

    homework() {
      if (!model()) return Promise.resolve(false);
      return session.run(async () => {
        await endTimerIfAny();
        // After the timer ended: the state (scheduleActive) and the apps are what they are now.
        const r = homeworkRules(model() as Model);
        await applyRules(r.blocked, r.offline);
      }, t('homeworkOn'), actionKey.homework);
    },

    setInternet(off, quiet) {
      const m = model();
      if (!m || timerActive(m)) return Promise.resolve(false);
      return session.run(() => applyRules(currentMap(m.services), off), quiet ? undefined : t(off ? 'internetOff' : 'internetOn'), actionKey.hero);
    },

    startTimer(mode, minutes) {
      if (!model() || !(minutes >= TIMER_MIN && minutes <= TIMER_MAX)) return Promise.resolve(false);
      return session.run(async () => {
        await endTimerIfAny();
        const snap = snapshot(model() as Model);
        const r = timerRules(mode, snap);
        await applyRules(r.blocked, r.offline);
        await session.writeState((st) => { st.timer = newTimer(mode, minutes, client.clock.nowSec(), snap); });
      }, t(mode === 'free' ? 'freeOn' : 'breakOn'), actionKey.timer(mode));
    },

    endTimer() {
      if (!timerActive(model())) return Promise.resolve(false);
      return session.run(restoreTimer, t('timerEnded'), actionKey.hero);
    },

    togglePause(c) {
      const m = model();
      const k = m ? kid(m, c) : undefined;
      if (!m || !k) return Promise.resolve(false);
      const groups = pauseGroups(k, m.groups[G.paused].id);
      return session.run(() => session.putClient(k.row, groups), t(k.paused ? 'deviceResumed' : 'devicePaused', { n: isolate(k.name) }),
        actionKey.pause(c));
    },

    removeKid(c) {
      const m = model();
      const k = m ? kid(m, c) : undefined;
      if (!m || !k) return Promise.resolve(false);
      const r = removeRequest(k, m.groups);
      return session.run(async () => {
        if (r.method === 'PUT') { await session.putClient(k.row, r.body.groups); return; }
        await client.call('DELETE', r.path);
        // The page deletes the row with call() itself, so its run() clears no DNS cache afterwards. The app does, on purpose (as after
        // adding a device): the device's answers cached while it was a child's would otherwise stay blocked for a while.
        session.rulesChanged();
      }, t('deviceRemoved', { n: isolate(k.name) }), actionKey.remove(c));
    },

    saveBedtime(form) {
      const problem = bedtimeProblem(form);
      if (problem === 'invalid' || !model()) return Promise.resolve(false);
      if (problem) { session.toast(t(problem), true); return Promise.resolve(false); }
      const schedule = bedtimeSchedule(form);
      return session.run(() => session.writeState((st) => { st.schedule = schedule; }), t('bedtimeSaved'), actionKey.bedtime);
    },
  };
}
