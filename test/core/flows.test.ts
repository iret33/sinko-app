// What My box waits for (src/core/flows.ts, Sinko web/pb-box.js trackFlows, trackPower, markDown, goStale, sessionLost, renderUpdate and
// renderPower), on a fake clock: every way an update, a check, a restart and a shut-down can go, with the page's own timings.
import assert from 'node:assert/strict';

import { BoxFlows, POLL, UpdateBusyError, defaultState, timing, type BoxNow, type SinkoState } from '../../src/core';

const BOX = 1800000000;                  // the box's clock (s)
const VERSION = '3.1.0';

/** A phone with a clock that only moves when told, and the box's state as the scheduler leaves it. */
function setup() {
  let phone = 1000000;
  const flows = new BoxFlows(() => phone);
  const st = defaultState();
  st.update.checked = BOX - 3600;
  const now = (): BoxNow => ({ serverNow: BOX + (phone - 1000000) / 1000, version: VERSION });
  const arrive = (s: SinkoState = st) => flows.stateArrived(JSON.parse(JSON.stringify(s)) as SinkoState, now());
  flows.opened(st);
  return { flows, st, now, arrive, tick: (ms: number) => { phone += ms; }, phone: () => phone };
}

describe('an update this phone asked for (trackFlows)', () => {
  test('shown as starting at once, nothing judged before the write landed, then followed to the end', () => {
    const { flows, st, now, arrive, tick } = setup();
    st.update.latest = '3.2.0';
    assert.equal(flows.updateCard(now())!.phase, 'available');
    const mine = flows.askUpdate()!;
    assert.ok(mine);
    assert.equal(flows.askUpdate(), null, 'one at a time');
    assert.equal(flows.askCheck(), null);
    let card = flows.updateCard(now())!;
    assert.deepEqual([card.phase, card.v, card.locked], ['starting', '3.2.0', true], 'the old answer is not shown');
    assert.equal(flows.stateEvery(), POLL.fast);
    tick(10000);
    arrive();                                                  // the write has not landed: the state still says "available"
    assert.equal(flows.upd, mine, 'not judged');
    flows.updWritten(mine);
    st.update.request = 1;
    arrive();
    assert.equal(mine.seen, true, 'the box has it');
    st.update.request = null;
    Object.assign(st.update, { status: 'running', from: VERSION, to: '3.2.0', at: BOX });
    arrive();
    card = flows.updateCard(now())!;
    assert.deepEqual([card.phase, card.v], ['running', '3.2.0']);
    tick(60000);
    Object.assign(st.update, { status: 'ok', at: BOX + 70, latest: null });
    const out = arrive();
    assert.equal(flows.upd, null, 'over');
    assert.equal(out.updateEnded, true, 'look at the version again');
    assert.equal(arrive().updateEnded, false, 'once per result');
    assert.equal(flows.updateCard(now())!.phase, 'ok');
    assert.equal(flows.stateEvery(), POLL.state);
  });

  test('a failure or a run that stalled ends the wait too', () => {
    for (const end of ['failed', 'stalled'] as const) {
      const { flows, st, arrive, tick } = setup();
      st.update.latest = '3.2.0';
      const mine = flows.askUpdate()!;
      flows.updWritten(mine);
      Object.assign(st.update, { status: 'running', to: '3.2.0', at: BOX });
      arrive();
      if (end === 'failed') Object.assign(st.update, { status: 'failed', to: '3.2.0', at: BOX + 60, error: 'x', rolledBack: true });
      else tick((15 * 60 + 1) * 1000);                             // still "running" after 15 minutes: the runner died
      const out = arrive();
      assert.equal(flows.upd, null, end);
      assert.equal(out.updateEnded, false, end);
    }
  });

  test('a request that disappears without ever starting (withdrawn) ends the wait after 3 s, not before', () => {
    const { flows, arrive, tick } = setup();
    const mine = flows.askUpdate()!;
    flows.updWritten(mine);
    tick(2000);
    arrive();
    assert.equal(flows.upd, mine, 'the state may still be the one from before the write');
    tick(1500);
    arrive();
    assert.equal(flows.upd, null);
  });

  test('a late start at 90 s, and the request withdrawn after 6 minutes says so', () => {
    const { flows, st, now, arrive, tick } = setup();
    const mine = flows.askUpdate()!;
    flows.updWritten(mine);
    st.update.request = 5;
    arrive();
    tick(timing.startLate - 1000);
    assert.equal(flows.updateCard(now())!.lateStart, false);
    tick(2000);
    arrive();
    assert.deepEqual([flows.updateCard(now())!.phase, flows.updateCard(now())!.lateStart], ['starting', true]);
    flows.updateWithdrawn();                                     // src/core/sweep.ts decided, src/state wrote it
    assert.equal(flows.upd, null);
    assert.equal(flows.updateCard(now())!.notice, 'boxUpdateStuck');
    assert.equal(flows.askUpdate()!.kind, 'update', 'Try again');
    assert.equal(flows.notice, '', 'a new request clears the line');
  });

  test('a failed write: nothing is waited for', () => {
    const { flows } = setup();
    const mine = flows.askUpdate()!;
    flows.updFailed(mine);
    assert.equal(flows.upd, null);
  });
});

describe('a check this phone asked for (trackFlows)', () => {
  test('answered: update.checked moved', () => {
    const { flows, st, now, arrive, tick } = setup();
    const mine = flows.askCheck()!;
    assert.equal(mine.checkedBefore, BOX - 3600);
    assert.equal(flows.updateCard(now())!.checking, true);
    flows.updWritten(mine);
    st.update.checkRequest = 7;
    arrive();
    tick(3000);
    Object.assign(st.update, { checkRequest: null, checked: BOX + 3 });
    arrive();
    assert.equal(flows.upd, null);
    assert.equal(flows.notice, '');
  });

  test('the box cleared the request but checked did not move: "could not reach the internet" at 20 s, not before', () => {
    const { flows, st, arrive, tick } = setup();
    const mine = flows.askCheck()!;
    tick(5000);
    flows.updWritten(mine);                                       // counted from the write
    st.update.checkRequest = null;
    tick(timing.checkOffline - 1000);
    arrive();
    assert.equal(flows.upd, mine);
    tick(2000);
    arrive();
    assert.equal(flows.upd, null);
    assert.equal(flows.notice, 'boxCheckOffline');
  });

  test('the box did not even take the request: "has not answered yet" at 45 s', () => {
    const { flows, st, arrive, tick } = setup();
    const mine = flows.askCheck()!;
    flows.updWritten(mine);
    st.update.checkRequest = 9;
    tick(timing.checkOffline + 1000);
    arrive();
    assert.equal(flows.upd, mine, 'still asked for: no verdict at 20 s');
    tick(timing.checkSlow - timing.checkOffline);
    arrive();
    assert.equal(flows.notice, 'boxCheckSlow');
    assert.equal(flows.upd, null);
  });

  test('opening the screen again forgets the line', () => {
    const { flows, st } = setup();
    flows.notice = 'boxCheckSlow';
    flows.opened(st);
    assert.equal(flows.notice, '');
  });
});

describe('restart and shut down (trackPower, markDown)', () => {
  /** A restart this phone asked for and wrote. */
  function asked(action: 'reboot' | 'poweroff' = 'reboot') {
    const s = setup();
    const mine = s.flows.askPower(action)!;
    const write = s.flows.powerWrite(mine, () => 4242);
    write(s.st);
    s.flows.powerWritten(mine);
    return { ...s, mine };
  }

  test('the request is written with the action and a marker, and the buttons wait', () => {
    const { flows, st, mine } = asked('poweroff');
    assert.deepEqual(st.power, { request: 4242, action: 'poweroff' });
    assert.equal(mine.marker, 4242);
    assert.deepEqual(flows.powerCard(), { disabled: true, message: 'boxPowerSent', bad: false });
    assert.equal(flows.askPower('reboot'), null);
    assert.equal(flows.stateEvery(), POLL.fast);
  });

  test('the write itself refuses while an update is busy by what is stored now, and says so calmly', () => {
    const { flows, st } = setup();
    const mine = flows.askPower('reboot')!;
    st.update.status = 'running';
    assert.throws(() => flows.powerWrite(mine, () => 1)(st), UpdateBusyError);
    assert.equal(flows.powerFailed(mine, new UpdateBusyError()), 'dropped');
    assert.equal(flows.powerCard().message, 'boxPowerWaitUpdate', 'while the update runs: only "wait"');
    st.update.status = 'ok';
    flows.opened(st);
    assert.equal(flows.power, null, 'an old "was updating" is not shown again');
  });

  test('another failure of the write: nothing is waited for', () => {
    const { flows } = setup();
    const mine = flows.askPower('reboot')!;
    assert.equal(flows.powerFailed(mine, new Error('x')), 'failed');
    assert.equal(flows.power, null);
    assert.equal(flows.powerFailed(mine, new Error('x')), 'stale');
  });

  test('picked up: the box cleared the request, then went down and came back: sign in again', () => {
    const { flows, st, arrive, tick } = asked();
    tick(1500);
    arrive();
    assert.equal(flows.power!.stage, 'asked');
    st.power = { request: null, action: null };
    assert.equal(arrive().withdraw, null);
    assert.equal(flows.power!.stage, 'acted');
    assert.equal(flows.powerCard().message, 'boxPowerRestarting');
    tick(2000);
    assert.ok(flows.boxDown() > 0, 'the silence starts');
    assert.equal(flows.boxDown(), 0, 'already silent');
    tick(25000);
    assert.equal(arrive().backFromRestart, true);
  });

  test('the box went quiet before the request was seen picked up: that is it acting', () => {
    const { flows, arrive, tick } = asked();
    flows.boxDown();
    assert.deepEqual([flows.power!.stage, flows.power!.sawDown], ['acted', true]);
    tick(30000);
    assert.equal(arrive().backFromRestart, true);
  });

  test('a shut-down says when to unplug, and the box never comes back', () => {
    const { flows, st, arrive } = asked('poweroff');
    st.power = { request: null, action: null };
    arrive();
    assert.equal(flows.powerCard().message, 'boxPowerOff');
  });

  test('nobody picks the request up: stuck at 45 s, and this phone takes its own marker back', () => {
    const { flows, arrive, tick } = asked();
    tick(timing.powerStuck - 1000);
    assert.equal(arrive().withdraw, null);
    tick(2000);
    assert.equal(arrive().withdraw, 4242);
    assert.deepEqual(flows.powerCard(), { disabled: false, message: 'boxPowerStuck', bad: true });
  });

  test('an update started while the request waited: dropped, and taken back; cleared by the box during an update: dropped', () => {
    let s = asked();
    s.st.update.status = 'running';
    assert.equal(s.arrive().withdraw, 4242);
    assert.equal(s.flows.power!.stage, 'dropped');
    assert.equal(s.flows.powerCard().message, 'boxPowerWaitUpdate');
    s = asked();
    Object.assign(s.st.update, { status: 'running' });
    s.st.power = { request: null, action: null };
    assert.equal(s.arrive().withdraw, null, 'the box dropped it itself');
    assert.equal(s.flows.power!.stage, 'dropped');
    s.st.update.status = 'ok';
    s.arrive();
    assert.equal(s.flows.powerCard().message, 'boxPowerDropped');
  });

  test('during an update the box going quiet is not the restart', () => {
    const { flows, st, arrive } = asked();
    st.update.request = 77;                                         // an update is on its way
    arrive();
    flows.power!.stage = 'asked';
    flows.boxDown();
    assert.equal(flows.power!.stage, 'asked');
  });

  test('taken but never went down: stuck after 3 minutes', () => {
    const { flows, st, arrive, tick } = asked();
    st.power = { request: null, action: null };
    arrive();
    tick(timing.powerNoRestart - 1000);
    arrive();
    assert.equal(flows.power!.stage, 'acted');
    tick(2000);
    arrive();
    assert.equal(flows.power!.stage, 'stuck');
  });

  test('leaving the screen takes back a request that was written and not taken, and nothing else', () => {
    let s = asked();
    assert.equal(s.flows.leave(), 4242);
    assert.equal(s.flows.power, null);
    s = asked();
    s.st.power = { request: null, action: null };
    s.arrive();
    assert.equal(s.flows.leave(), null, 'the box has it');
    const t = setup();
    t.flows.askPower('reboot');
    assert.equal(t.flows.leave(), null, 'not written yet');
  });
});

describe('the box going quiet (markDown, goStale)', () => {
  test('the health card gives up its readings after 6 s of silence, and the update card says the box is restarting', () => {
    const { flows, now, arrive, tick } = setup();
    const started = flows.boxDown();
    assert.equal(flows.healthStale, false, 'a single dropped answer does not blank it');
    assert.equal(flows.updateCard(now())!.waiting, true);
    tick(timing.healthDown + 50);
    assert.equal(flows.goStale(started), true);
    assert.equal(flows.goStale(started), false, 'once');
    tick(timing.longDown);
    assert.equal(flows.updateCard(now())!.longDown, true);
    const out = arrive();
    assert.equal(out.readHealth, true, 'back: read the health now');
    assert.equal(flows.updateCard(now())!.waiting, false);
    flows.healthArrived();
    assert.equal(flows.healthStale, false);
  });

  test('a silence that ended before the 6 s does not blank anything', () => {
    const { flows, arrive, tick } = setup();
    const started = flows.boxDown();
    tick(2000);
    arrive();
    tick(5000);
    assert.equal(flows.goStale(started), false);
    flows.boxDown();
    tick(timing.healthDown);
    flows.boxDown();
    assert.equal(flows.healthStale, true, 'markDown itself notices a long silence');
  });
});

describe('a session the box forgot (sessionLost)', () => {
  test('after this phone\'s own restart: sign in again with the note', () => {
    const { flows, st } = setup();
    const mine = flows.askPower('reboot')!;
    flows.powerWrite(mine, () => 1)(st);
    flows.powerWritten(mine);
    assert.equal(flows.lost(), 'backNote');
  });

  test('during an update: said on the update card, with Sign in', () => {
    const { flows, now, st, arrive } = setup();
    st.update.status = 'running';
    st.update.at = BOX;
    arrive();
    assert.equal(flows.lost(), 'signedOut');
    assert.equal(flows.updateCard(now())!.signedOut, true);
    flows.opened(st);
    assert.equal(flows.signedOut, false);
  });

  test('otherwise: the session ends', () => {
    assert.equal(setup().flows.lost(), 'end');
  });
});
