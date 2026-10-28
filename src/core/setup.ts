// The first run: the terms of use, the setup list on the main screen (which steps are done), and the number the router is given.
//
// Port of Sinko web/app.js: the terms of use (TERMS_VERSION, termsNeeded, the choices of showTerms and the write of agreeTerms, lines
// 602-642), routerPointsHere (line 1078), the list of renderSetup (line 1089) without the page's DOM, and the address of renderHelp
// (line 505). The page reads its globals (M, boxInfo, serverNowSec(), location.hostname); here they are arguments.
import { usableIpv4, type BoxInfo } from './box';
import type { Device, SinkoState } from './types';

/** app.js TERMS_VERSION (line 607): raised when the terms change, and every box asks again (Sinko docs/terms.md). */
export const TERMS_VERSION = 1;

/** app.js termsNeeded (line 608): the parent has not agreed to this version of the terms of use yet. */
export function termsNeeded(state: SinkoState): boolean {
  return state.terms.agreed < TERMS_VERSION;
}

/** The two choices of the terms screen. */
export interface TermsChoices {
  /** The counter is offered at all: box.json says a counter address is configured, as My box offers it only then. */
  counter: boolean;
  /** Learn new addresses of apps I block. */
  learn: boolean;
  /** Count this box in the anonymous Sinko counter (false when it is not offered). */
  count: boolean;
}

/**
 * How app.js showTerms (line 609) sets the choices: the first time, both start switched on, except the counter where the parent already
 * said no to it; after that (a new version of the terms) they start as the parent left them. A box with no counter address (or no
 * box.json) does not offer the counter.
 */
export function termsChoices(state: SinkoState, boxInfo: BoxInfo | null): TermsChoices {
  const counter = !!(boxInfo && boxInfo.counter === true);
  const first = state.terms.agreed === 0;
  return {
    counter,
    learn: first || state.learn.on,
    count: counter && (first ? state.telemetry.on !== false : state.telemetry.on === true),
  };
}

/**
 * What app.js agreeTerms (line 626) writes, in one write: this version of the terms, learning, and the counter's answer when it was
 * offered (otherwise the counter stays undecided, and sends nothing).
 */
export function agreeTerms(choices: TermsChoices): (st: SinkoState) => void {
  return (st) => {
    st.terms = { agreed: TERMS_VERSION };
    st.learn = { on: choices.learn };
    if (choices.counter) st.telemetry = { on: choices.count };
  };
}

/**
 * app.js routerPointsHere (line 1078): a device other than the parent's own phone (and other than the box itself) has asked the box
 * something in the last 7 days on the box's clock, so the router sends devices here. `nowSec` is the box's clock; `hostname` is the page's
 * location.hostname, for the app the address it talks to the box at.
 */
export function routerPointsHere(model: { devices: Device[]; myIp: string }, nowSec: number, hostname: string): boolean {
  return model.devices.some((d) => {
    if (!d.lastQuery || nowSec - d.lastQuery > 7 * 86400) return false;
    const ips = (d.ips || []).map((i) => i.ip);
    if (model.myIp && ips.indexOf(model.myIp) >= 0) return false;
    return !ips.some((ip) => ip === '127.0.0.1' || ip === '::1' || ip === hostname);
  });
}

export type SetupItemId = 'pw' | 'router' | 'child';
export interface SetupItem { id: SetupItemId; done: boolean }
export interface SetupList {
  items: SetupItem[];
  doneCount: number;
  /** Every item is done. */
  all: boolean;
  /** The page writes setup.done = true now (it also waits while a write of it is on its way). */
  save: boolean;
  /** The list is not shown: it was dismissed or finished before, or everything is done. */
  hide: boolean;
}

/**
 * The list of app.js renderSetup (line 1089): the parent password (always done: the page is signed in), the router and the first child's
 * device. (Until Sinko 3.2.1 a fourth step asked about the counter; the terms of use ask it now.) When everything is done the page
 * remembers it in setup.done, so the list does not come back if the router changes later.
 */
export function setupList(model: { devices: Device[]; myIp: string; kids: unknown[]; state: SinkoState }, nowSec: number,
  hostname: string): SetupList {
  const s = model.state;
  const items: SetupItem[] = [
    { id: 'pw', done: true },
    { id: 'router', done: routerPointsHere(model, nowSec, hostname) },
    { id: 'child', done: model.kids.length > 0 },
  ];
  const doneCount = items.filter((i) => i.done).length;
  const all = doneCount === items.length;
  return { items, doneCount, all, save: all && !s.setup.done, hide: s.setup.done || all };
}

/**
 * The number of app.js renderHelp (line 505): the box's own address from box.json, else the address the page was opened by when that is
 * a number a router could take (usableIpv4). Never a name: a router takes only numbers there. '' when there is none (helpBodyNoIp).
 */
export function routerAddress(boxInfo: BoxInfo | null, hostname: string): string {
  return (boxInfo && boxInfo.ip) || usableIpv4((hostname || '').toLowerCase());
}
